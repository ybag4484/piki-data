#!/usr/bin/env python3
"""쌀먹비서 피키 — 10분 주기 공식 공지 스크래퍼.

두 가지 방식으로 씁니다.

1) GitHub Actions 무료($0) 경로 — DB/서버 불필요
     python scraper.py --export ../public
   → public/alerts.json · coupons.json · schedules.json 을 갱신합니다.
     (GitHub Pages 로 서빙하면 앱의 EXPO_PUBLIC_API_URL 만 맞추면 끝)

2) FastAPI 서버 내부 모드 — SQLite + 푸시 발송
     python scraper.py --db ./data/piki.sqlite3
   → 새로 처음 본 알림만 골라 등록된 기기(Expo Push Token)로 푸시합니다.

새 게임을 추가하려면 backend/adapters/<game>.py 를 만들고
backend/adapters/__init__.py 의 ALL_ADAPTERS 에 등록하세요.
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from adapters import get_adapters, list_games, registry_summary  # noqa: E402
from adapters.base import extract_coupon_codes  # noqa: E402

log = logging.getLogger("piki.scraper")

KST = timezone(timedelta(hours=9))
DEFAULT_PUBLIC_DIR = BACKEND_DIR.parent / "public"
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "piki.sqlite3"

MAX_STATIC_ALERTS = 120
MAX_STATIC_COUPONS = 200


def now_iso() -> str:
    return datetime.now(KST).isoformat(timespec="seconds")


@dataclass
class ScrapeResult:
    generated_at: str
    adapters_ok: int = 0
    adapters_total: int = 0
    alerts_found: int = 0
    coupons_found: int = 0
    new_alerts: int = 0
    new_coupons: int = 0
    adapter_errors: list[str] = field(default_factory=list)
    per_game: list[dict[str, Any]] = field(default_factory=list)
    push: dict[str, Any] = field(default_factory=dict)
    exported: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


# ---------------------------------------------------------------------------
# 수집
# ---------------------------------------------------------------------------
def collect_from_adapters(
    game_ids: list[str] | set[str] | tuple[str, ...] | None = None,
) -> tuple[list[dict], list[str], int, int, list[dict[str, Any]]]:
    """활성 어댑터를 실행 → (알림 목록, 오류 목록, 성공 수, 전체 수, 게임별 결과)"""
    alerts: list[dict] = []
    errors: list[str] = []
    per_game: list[dict[str, Any]] = []
    ok = 0
    adapters = get_adapters(game_ids)
    for adapter in adapters:
        try:
            if hasattr(adapter, "fetch_with_status"):
                found, fetched = adapter.fetch_with_status()
            else:
                found, fetched = adapter.fetch_alerts(), True
            if fetched:
                ok += 1
            else:
                errors.append(f"{adapter.game_id}: 게시판 응답 없음")
            alerts.extend(a.to_dict() for a in found)
            stats = getattr(adapter, "last_stats", {}) or {}
            per_game.append(
                {
                    "id": adapter.game_id,
                    "name": adapter.game_name,
                    "fetched": bool(fetched),
                    "scanned": int(stats.get("records", 0) or 0),
                    "candidates": len(found),
                    "notice": int(stats.get("notice", 0) or 0),
                    "samples": [a.title for a in found[:2]],
                }
            )
            log.info(
                "%s: %d개 후보 (fetched=%s, scanned=%s)",
                adapter.game_id,
                len(found),
                fetched,
                stats.get("records", 0),
            )
        except Exception as exc:  # 어댑터 하나가 실패해도 나머지는 계속
            errors.append(f"{adapter.game_id}: {exc}")
            per_game.append(
                {
                    "id": adapter.game_id,
                    "name": adapter.game_name,
                    "fetched": False,
                    "scanned": 0,
                    "candidates": 0,
                    "notice": 0,
                    "samples": [],
                    "error": str(exc),
                }
            )
            log.warning("어댑터 실패 %s: %s", adapter.game_id, exc)
    return alerts, errors, ok, len(adapters), per_game


def coupons_from_alerts(alerts: list[dict]) -> list[dict]:
    """쿠폰 알림 제목/상세에서 대문자+숫자 코드를 보조 추출 (스타터 수준)"""
    out: list[dict] = []
    seen: set[str] = set()
    for alert in alerts:
        if alert.get("kind") != "coupon":
            continue
        text = f"{alert.get('title', '')} {alert.get('detail', '')}"
        for code in extract_coupon_codes(text):
            if code in seen:
                continue
            seen.add(code)
            out.append(
                {
                    "id": f"remote-{code}",
                    "game": alert.get("game", ""),
                    "code": code,
                    "reward": str(alert.get("title", ""))[:80],
                    "used": False,
                    "createdAt": alert.get("timestamp") or now_iso(),
                    "source": "remote",
                }
            )
    return out


# ---------------------------------------------------------------------------
# 정적 JSON (GitHub Pages $0 경로)
# ---------------------------------------------------------------------------
def _read_json(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def existing_alert_ids(alerts_path: Path) -> set[str] | None:
    """이전에 공개된 alerts.json 에 있던 알림 id 집합. 파일이 없으면 None(기준선 없음) """
    data = _read_json(alerts_path)
    if not data or not isinstance(data.get("alerts"), list):
        return None
    out: set[str] = set()
    for item in data["alerts"]:
        if isinstance(item, dict) and item.get("id") is not None:
            out.add(str(item["id"]))
    return out


def notify_fcm_new_alerts(
    new_alerts: list[dict],
    export_dir: Path,
) -> dict[str, Any]:
    """새로 추가된 알림만 0원 FCM 토픽(piki_{gameId}_{kind})으로 푸시.

    - FCM_SERVICE_ACCOUNT_JSON 이 없으면 안전하게 skip (스크래퍼는 계속 정상 종료)
    - 어떤 오류가 나도 예외를 올리지 않고 결과 dict 로 돌려줍니다.
    """
    if not new_alerts:
        return {"skipped": True, "sent": 0, "reason": "no_new_alerts"}
    try:
        from fcm_push import notify_new_alerts_topics

        cache_path = export_dir.parent / ".fcm_sent_cache.json"
        return notify_new_alerts_topics(new_alerts, cache_path=cache_path)
    except Exception as exc:  # 푸시 실패가 수집/배포를 막지 않도록
        log.warning("FCM 푸시 발송 중 오류: %s", exc)
        return {"ok": False, "sent": 0, "error": str(exc)}


def _merge_by_id(
    existing: list[dict],
    incoming: list[dict],
    sort_key: str | None = None,
    descending: bool = True,
    cap: int = 120,
) -> list[dict]:
    merged: dict[str, dict] = {}
    for item in existing:
        if isinstance(item, dict) and item.get("id") is not None:
            merged[str(item["id"])] = item
    for item in incoming:
        if not isinstance(item, dict) or item.get("id") is None:
            continue
        key = str(item["id"])
        old = merged.get(key)
        merged[key] = {**old, **item} if old else item
    out = list(merged.values())
    if sort_key:
        out.sort(key=lambda x: str(x.get(sort_key) or x.get("time") or ""), reverse=descending)
    return out[:cap]


def _merge_coupons(existing: list[dict], incoming: list[dict], cap: int = 200) -> list[dict]:
    by_code: dict[str, dict] = {}
    for item in existing:
        if isinstance(item, dict) and item.get("code"):
            by_code[str(item["code"]).upper()] = item
    for item in incoming:
        if not isinstance(item, dict) or not item.get("code"):
            continue
        code = str(item["code"]).upper()
        old = by_code.get(code)
        if old:
            updated = {**old, **{k: v for k, v in item.items() if k != "id"}}
            updated["code"] = code
            by_code[code] = updated
        else:
            by_code[code] = {**item, "code": code}
    out = list(by_code.values())
    out.sort(key=lambda c: str(c.get("createdAt") or ""), reverse=True)
    return out[:cap]


def export_static(
    export_dir: Path,
    scraped_alerts: list[dict],
    scraped_coupons: list[dict],
    checked_at: str,
    success: bool,
) -> list[str]:
    """public/alerts.json · coupons.json · schedules.json 갱신 (기존 데이터와 병합)

    - 수집에 성공한 어댑터가 하나도 없고 기존 파일이 있으면 그대로 유지합니다.
    - 내용이 실제로 바뀐 파일만 다시 씁니다(매 실행 불필요한 커밋 방지).
    - 반환값은 이번에 새로 쓴 파일 경로 목록입니다.
    """
    alerts_path = export_dir / "alerts.json"
    coupons_path = export_dir / "coupons.json"
    schedules_path = export_dir / "schedules.json"

    if not success and alerts_path.exists():
        log.warning("수집 성공한 어댑터가 없어 기존 public JSON 을 유지합니다.")
        return []

    export_dir.mkdir(parents=True, exist_ok=True)
    exported: list[str] = []

    # --- alerts.json ---
    prev_alerts = _read_json(alerts_path) or {}
    prev_list = prev_alerts.get("alerts") if isinstance(prev_alerts.get("alerts"), list) else []
    merged_alerts = _merge_by_id(
        prev_list,
        scraped_alerts,
        sort_key="timestamp",
        descending=True,
        cap=MAX_STATIC_ALERTS,
    )
    if merged_alerts != prev_list or not alerts_path.exists():
        _write_json(
            alerts_path,
            {
                "generatedAt": checked_at,
                "lastCheckedAt": checked_at,
                "source": "scraper",
                "alerts": merged_alerts,
            },
        )
        exported.append(str(alerts_path))

    # --- coupons.json ---
    prev_coupons = _read_json(coupons_path) or {}
    prev_coupon_list = (
        prev_coupons.get("coupons") if isinstance(prev_coupons.get("coupons"), list) else []
    )
    merged_coupons = _merge_coupons(prev_coupon_list, scraped_coupons, cap=MAX_STATIC_COUPONS)
    if merged_coupons != prev_coupon_list or not coupons_path.exists():
        _write_json(
            coupons_path,
            {
                "generatedAt": checked_at,
                "lastCheckedAt": checked_at,
                "source": "scraper",
                "coupons": merged_coupons,
            },
        )
        exported.append(str(coupons_path))

    # --- schedules.json (일정 파서 확장 전까지 기존 항목 유지, 없을 때만 빈 파일 생성) ---
    if not schedules_path.exists():
        _write_json(
            schedules_path,
            {
                "generatedAt": checked_at,
                "lastCheckedAt": checked_at,
                "source": "scraper",
                "schedules": [],
            },
        )
        exported.append(str(schedules_path))

    # GitHub Pages 에서 Jekyll 처리 건너뛰기
    nojekyll = export_dir / ".nojekyll"
    if not nojekyll.exists():
        nojekyll.write_text("", encoding="utf-8")

    if not exported:
        log.info("변경된 데이터가 없어 public JSON 을 다시 쓰지 않았습니다.")
    return exported


# ---------------------------------------------------------------------------
# 메인 실행
# ---------------------------------------------------------------------------
def run_scrape(
    export_dir: Path | str | None = None,
    db_path: Path | str | None = None,
    send_push: bool = True,
    dry_run: bool = False,
    game_ids: list[str] | None = None,
) -> ScrapeResult:
    checked_at = now_iso()
    result = ScrapeResult(generated_at=checked_at)

    scraped_alerts, errors, ok_count, total, per_game = collect_from_adapters(game_ids)
    result.adapter_errors = errors
    result.adapters_ok = ok_count
    result.adapters_total = total
    result.alerts_found = len(scraped_alerts)
    result.per_game = per_game

    scraped_coupons = coupons_from_alerts(scraped_alerts)
    result.coupons_found = len(scraped_coupons)

    # 1) SQLite + 푸시 (서버 모드)
    if db_path and not dry_run:
        from db import Database

        database = Database(db_path)
        try:
            new_alerts = database.upsert_alerts(scraped_alerts)
            new_coupons = database.upsert_coupons(scraped_coupons)
            result.new_alerts = len(new_alerts)
            result.new_coupons = len(new_coupons)
            database.set_meta("last_scrape_at", checked_at)
            if ok_count > 0:
                database.set_meta("last_scrape_ok_at", checked_at)
            if send_push and new_alerts:
                tokens = database.list_device_tokens()
                if tokens:
                    from push import notify_new_alerts

                    result.push = notify_new_alerts(tokens, new_alerts)
                else:
                    result.push = {
                        "alerts": len(new_alerts),
                        "sent": 0,
                        "reason": "no_devices",
                    }
        finally:
            database.close()

    # 2) 정적 JSON (GitHub Actions / GitHub Pages $0 경로) + 새 알림 FCM 토픽 푸시
    if export_dir is not None and not dry_run:
        export_path = Path(export_dir)
        # 푸시 전에 이전 공개 목록과 비교해야 "새 알림"을 알 수 있음
        prev_ids = existing_alert_ids(export_path / "alerts.json")
        result.exported = export_static(
            export_path,
            scraped_alerts,
            scraped_coupons,
            checked_at,
            success=ok_count > 0,
        )
        if send_push and ok_count > 0 and prev_ids is not None:
            newly_added = [
                a for a in scraped_alerts if str(a.get("id")) not in prev_ids
            ]
            if newly_added:
                result.push = notify_fcm_new_alerts(newly_added, export_path)

    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="쌀먹비서 피키 10분 주기 공지 스크래퍼")
    parser.add_argument(
        "--export",
        type=Path,
        default=DEFAULT_PUBLIC_DIR,
        help="정적 JSON 출력 폴더 (기본: <프로젝트>/public)",
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=None,
        help="SQLite DB 경로 (지정하면 서버 모드: DB 저장 + 새 소식 푸시)",
    )
    parser.add_argument("--no-push", action="store_true", help="푸시 발송 생략")
    parser.add_argument("--dry-run", action="store_true", help="파일을 쓰지 않고 결과만 출력")
    parser.add_argument(
        "--games",
        default=None,
        help="쉼표로 구분한 게임 id 만 수집 (예: sol-enchant,roadnine,zeus)",
    )
    parser.add_argument(
        "--list-games",
        action="store_true",
        help="games_registry.json 의 30개 게임과 상태를 출력하고 종료",
    )
    args = parser.parse_args(argv)

    if args.list_games:
        games = list_games()
        print(
            json.dumps(
                {
                    "total": len(games),
                    "summary": registry_summary(),
                    "games": [
                        {
                            "id": g.get("id"),
                            "name": g.get("name"),
                            "platform": g.get("platform"),
                            "status": g.get("status"),
                            "rank_source": g.get("rank_source"),
                        }
                        for g in games
                    ],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    game_ids = None
    if args.games:
        game_ids = [g.strip() for g in args.games.split(",") if g.strip()]

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    result = run_scrape(
        export_dir=None if args.dry_run else args.export,
        db_path=args.db,
        send_push=not args.no_push,
        dry_run=args.dry_run,
        game_ids=game_ids,
    )
    print(json.dumps(result.to_dict(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
