#!/usr/bin/env python3
"""`가짜 AI` 커뮤니티 관리자 스크립트 (초안) — 신고 누적 글 · 스팸/외부링크 의심 글 조회/정리

Firebase(Firestore)를 연결한 뒤에만 동작합니다.
- `FIREBASE_PROJECT_ID` (또는 서비스 계정 JSON 의 project_id)
- `FCM_SERVICE_ACCOUNT_JSON` (FCM 푸시와 같은 서비스 계정 JSON 문자열/파일 경로 — Firestore 권한 포함)

사용 예:
    python3 backend/moderate_reports.py                 # 조회만 (dry-run)
    python3 backend/moderate_reports.py --json          # 결과를 JSON 으로 출력
    python3 backend/moderate_reports.py --apply         # 신고 3회 누적 · 의심 글을 hidden=true 로 숨김
    python3 backend/moderate_reports.py --min-reports 3 --limit 200

동작
  1) `reports` 컬렉션을 읽어 글(question)/답변(answer)별 신고 횟수와 카테고리를 집계
  2) `questions` 와 `questions/{id}/answers` 를 읽어 신고 누적(>= min-reports) 글, 숨김 처리된 글,
     스팸/외부링크가 의심되는 글(제목·본문 패턴)을 목록화
  3) `--apply` 이면 해당 문서의 `hidden` 필드를 true 로 PATCH (삭제는 하지 않음 — 되돌릴 수 있게)

환경변수가 없으면 아무것도 하지 않고 안내만 출력합니다. (0원/무에러)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fcm_push import build_jwt, load_service_account, project_id_for  # noqa: E402

FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore"
FIRESTORE_BASE = "https://firestore.googleapis.com/v1"
TOKEN_URI = "https://oauth2.googleapis.com/token"

# 스팸/외부링크 의심 패턴 (한국어 커뮤니티 기준 경량 휴리스틱)
URL_PATTERN = re.compile(r"(https?://|www\.|\.(com|net|kr|me|ly|gg|xyz|shop)\b)", re.IGNORECASE)
SPAM_KEYWORDS = [
    "카톡",
    "카카오톡",
    "텔레그램",
    "오픈톡",
    "오픈채팅",
    "대리작업",
    "작업장",
    "환전",
    "입금",
    "선입금",
    "수익보장",
    "원금보장",
    "고수익",
    "부업",
    "먹튀",
    "도박",
    "성인",
    "VPN",
    "매크로 판매",
    "계정 판매",
    "계정 매입",
]
REPEAT_RUN_PATTERN = re.compile(r"(.)\1{9,}")  # 같은 글자 10회 이상 반복


def decode_value(value: Any) -> Any:
    """Firestore REST Value → 파이썬 값 (필요한 타입만)"""
    if not isinstance(value, dict):
        return value
    if "stringValue" in value:
        return value["stringValue"]
    if "integerValue" in value:
        try:
            return int(value["integerValue"])
        except Exception:
            return value["integerValue"]
    if "doubleValue" in value:
        try:
            return float(value["doubleValue"])
        except Exception:
            return value["doubleValue"]
    if "booleanValue" in value:
        return bool(value["booleanValue"])
    if "timestampValue" in value:
        return value["timestampValue"]
    if "nullValue" in value:
        return None
    if "arrayValue" in value:
        return [decode_value(v) for v in value["arrayValue"].get("values", [])]
    if "mapValue" in value:
        return {k: decode_value(v) for k, v in value["mapValue"].get("fields", {}).items()}
    return None


def decode_document(doc: dict[str, Any]) -> dict[str, Any]:
    """Firestore REST Document → {'id', 'name', ...fields}"""
    name = str(doc.get("name", ""))
    fields = {k: decode_value(v) for k, v in (doc.get("fields") or {}).items()}
    fields["id"] = name.rsplit("/", 1)[-1] if name else fields.get("id", "")
    fields["_name"] = name
    return fields


def suspicious_reasons(title: str, body: str) -> list[str]:
    """스팸/외부링크 의심 사유 목록 (비어 있으면 정상)"""
    text = f"{title or ''} {body or ''}".strip()
    reasons: list[str] = []
    if not text:
        return reasons
    if URL_PATTERN.search(text):
        reasons.append("외부링크 포함")
    hits = [kw for kw in SPAM_KEYWORDS if kw.lower() in text.lower()]
    if hits:
        reasons.append(f"스팸 키워드: {', '.join(hits[:4])}")
    if REPEAT_RUN_PATTERN.search(text):
        reasons.append("반복 문자 도배")
    return reasons


def summarize_reports(reports: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """신고 목록 → 대상별 집계

    반환: { 'question:<id>' or 'answer:<id>': {'targetType','targetId','questionId','count','categories':[...]} }
    """
    summary: dict[str, dict[str, Any]] = {}
    for r in reports:
        target_type = str(r.get("targetType") or "")
        target_id = str(r.get("targetId") or "")
        if target_type not in {"question", "answer"} or not target_id:
            continue
        key = f"{target_type}:{target_id}"
        entry = summary.setdefault(
            key,
            {
                "targetType": target_type,
                "targetId": target_id,
                "questionId": r.get("questionId"),
                "count": 0,
                "categories": [],
                "reporters": [],
            },
        )
        entry["count"] += 1
        category = str(r.get("category") or "기타")
        if category not in entry["categories"]:
            entry["categories"].append(category)
        reporter = r.get("reporterUid")
        if reporter and reporter not in entry["reporters"]:
            entry["reporters"].append(reporter)
    return summary


def build_moderation_plan(
    questions: list[dict[str, Any]],
    answers_by_question: dict[str, list[dict[str, Any]]],
    report_summary: dict[str, dict[str, Any]],
    min_reports: int = 3,
) -> dict[str, list[dict[str, Any]]]:
    """조회 결과 → 정리 계획 (숨김 대상 / 의심 / 이미 숨김)

    순수 함수라서 오프라인 테스트가 가능합니다.
    """
    plan: dict[str, list[dict[str, Any]]] = {
        "reported": [],   # 신고 누적 (>= min_reports) — 숨김 대상
        "suspicious": [],  # 스팸/외부링크 의심 — 숨김 대상(검토 권장)
        "hidden": [],      # 이미 hidden=true
    }

    def add_entry(target_type: str, doc: dict[str, Any], question_id: str | None, reasons: list[str]) -> None:
        key = f"{target_type}:{doc.get('id')}"
        report = report_summary.get(key, {})
        report_count = max(int(doc.get("reportCount") or 0), int(report.get("count") or 0))
        if report_count >= min_reports:
            reasons = [*reasons, f"신고 {report_count}회 누적"]
        excerpt = str(doc.get("title") or doc.get("body") or "")[:80]
        entry = {
            "targetType": target_type,
            "targetId": doc.get("id"),
            "questionId": question_id if target_type == "answer" else None,
            "documentName": doc.get("_name"),
            "authorNickname": doc.get("authorNickname"),
            "reportCount": report_count,
            "categories": report.get("categories", []),
            "hidden": bool(doc.get("hidden")),
            "excerpt": excerpt,
            "_reasons": reasons,
        }
        if entry["hidden"]:
            entry["reasons"] = reasons
            plan["hidden"].append(entry)
            return
        if report_count >= min_reports:
            entry["reasons"] = [r for r in reasons if r.startswith("신고")]
            plan["reported"].append(entry)
        elif reasons:
            entry["reasons"] = reasons
            plan["suspicious"].append(entry)

    for q in questions:
        text_reasons = suspicious_reasons(str(q.get("title") or ""), str(q.get("body") or ""))
        add_entry("question", q, None, text_reasons)
        for a in answers_by_question.get(str(q.get("id")), []):
            a_reasons = suspicious_reasons("", str(a.get("body") or ""))
            add_entry("answer", a, str(q.get("id")), a_reasons)

    return plan


# ---------------------------------------------------------------------------
# Firestore REST 호출 (온라인 전용)
# ---------------------------------------------------------------------------
def fetch_firestore_token(service_account: dict[str, Any], timeout: float = 10.0) -> str:
    import httpx

    assertion = build_jwt(service_account, scope=FIRESTORE_SCOPE)
    token_uri = service_account.get("token_uri") or TOKEN_URI
    res = httpx.post(
        token_uri,
        data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion},
        timeout=timeout,
    )
    res.raise_for_status()
    token = (res.json() or {}).get("access_token")
    if not token:
        raise RuntimeError("Firestore 액세스 토큰을 받지 못했습니다")
    return str(token)


def list_documents(project_id: str, access_token: str, collection_path: str, page_size: int = 100) -> list[dict[str, Any]]:
    import httpx

    url = f"{FIRESTORE_BASE}/projects/{project_id}/databases/(default)/documents/{collection_path}"
    docs: list[dict[str, Any]] = []
    page_token: str | None = None
    while True:
        params: dict[str, Any] = {"pageSize": page_size}
        if page_token:
            params["pageToken"] = page_token
        res = httpx.get(url, params=params, headers={"Authorization": f"Bearer {access_token}"}, timeout=15.0)
        res.raise_for_status()
        payload = res.json() or {}
        docs.extend(decode_document(d) for d in payload.get("documents", []))
        page_token = payload.get("nextPageToken")
        if not page_token:
            break
    return docs


def patch_hidden(document_name: str, access_token: str, hidden: bool = True) -> None:
    """문서의 hidden 필드만 PATCH (삭제하지 않음)"""
    import httpx

    res = httpx.patch(
        f"{FIRESTORE_BASE}/{document_name}",
        params={"updateMask.fieldPaths": "hidden"},
        headers={"Authorization": f"Bearer {access_token}"},
        json={"fields": {"hidden": {"booleanValue": hidden}}},
        timeout=15.0,
    )
    res.raise_for_status()


def run(project_id: str, access_token: str, min_reports: int = 3, apply: bool = False) -> dict[str, Any]:
    reports = list_documents(project_id, access_token, "reports", page_size=200)
    questions = list_documents(project_id, access_token, "questions", page_size=100)
    answers_by_question: dict[str, list[dict[str, Any]]] = {}
    for q in questions:
        answers_by_question[str(q.get("id"))] = list_documents(
            project_id, access_token, f"questions/{q.get('id')}/answers", page_size=100
        )

    summary = summarize_reports(reports)
    plan = build_moderation_plan(questions, answers_by_question, summary, min_reports=min_reports)

    applied: list[str] = []
    if apply:
        for entry in [*plan["reported"], *plan["suspicious"]]:
            name = entry.get("documentName")
            if name:
                patch_hidden(str(name), access_token, True)
                applied.append(str(name))

    return {
        "ok": True,
        "dryRun": not apply,
        "reports": len(reports),
        "questions": len(questions),
        "answers": sum(len(v) for v in answers_by_question.values()),
        "hiddenNow": [e["documentName"] for e in plan["reported"] + plan["suspicious"]] if not apply else applied,
        "plan": plan,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="가짜 AI 커뮤니티 신고/스팸 정리 관리자 스크립트 (초안)")
    parser.add_argument("--apply", action="store_true", help="대상 글을 실제로 hidden=true 로 숨김 (기본은 조회만)")
    parser.add_argument("--json", action="store_true", help="결과를 JSON 으로 출력")
    parser.add_argument("--min-reports", type=int, default=3, help="숨김 기준 신고 누적 수 (기본 3)")
    parser.add_argument("--limit", type=int, default=100, help="질문 조회 최대 수 (기본 100)")
    args = parser.parse_args(argv)

    service_account = load_service_account()
    project_id = project_id_for(service_account) if service_account else ""
    if not service_account or not project_id:
        message = {
            "ok": False,
            "skipped": True,
            "reason": "firebase_not_configured",
            "howTo": "FIREBASE_SETUP.md 대로 Firebase 연결 후 FCM_SERVICE_ACCOUNT_JSON · FIREBASE_PROJECT_ID 를 설정하세요.",
        }
        print(json.dumps(message, ensure_ascii=False, indent=2))
        return 0

    try:
        token = fetch_firestore_token(service_account)
        result = run(project_id, token, min_reports=args.min_reports, apply=args.apply)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False, indent=2))
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        plan = result["plan"]
        print(f"[moderate_reports] dryRun={result['dryRun']} reports={result['reports']} questions={result['questions']}")
        for label, items in (
            ("신고 누적(숨김 대상)", plan["reported"]),
            ("스팸/외부링크 의심", plan["suspicious"]),
            ("이미 숨김", plan["hidden"]),
        ):
            print(f"\n== {label}: {len(items)}건 ==")
            for item in items:
                print(
                    f"  - [{item['targetType']}] {item['targetId']} · {item.get('authorNickname') or '-'}"
                    f" · 신고 {item['reportCount']} · {', '.join(item.get('reasons', [])) or '-'}"
                    f" · “{item['excerpt']}”"
                )
        if args.apply:
            print(f"\n숨김 처리 완료: {len(result['hiddenNow'])}건")
        else:
            print("\n(조회만 했습니다. 실제 숨김은 --apply)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
