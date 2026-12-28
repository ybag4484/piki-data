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
import html
import json
import logging
import os
import re
import sys
import urllib.request
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from adapters import get_adapters, list_games, registry_summary  # noqa: E402
from adapters.base import extract_coupon_codes  # noqa: E402
from coupon_utils import is_coupon_expired  # noqa: E402

log = logging.getLogger("piki.scraper")

KST = timezone(timedelta(hours=9))
DEFAULT_PUBLIC_DIR = BACKEND_DIR.parent / "public"
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "piki.sqlite3"

MAX_STATIC_ALERTS = 120
MAX_STATIC_COUPONS = 200

# ---------------------------------------------------------------------------
# 요약 정제 (규칙 기반) + 선택형 무료 Gemini 요약 (urllib 만 사용 · 외부 패키지 없음)
# ---------------------------------------------------------------------------
MAX_SUMMARY_ITEMS = 4
MAX_SUMMARY_LEN = 150
DEFAULT_GEMINI_MODEL = "gemini-3.6-flash"
GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
GEMINI_MODELS_URL = "https://generativelanguage.googleapis.com/v1beta/models"

# 인사말 · 상투구 · 빈 요약으로 볼 문구
SUMMARY_BOILERPLATE_RE = re.compile(
    r"(안녕하세요|안녕하십니까|운영팀\s*입니다|운영팀입니다|감사합니다|감사드립니다|"
    r"자세한\s*내용|아래에서\s*확인|아래에서\s*자세|확인하실\s*수\s*있|확인해\s*주|"
    r"안내\s*드립니다|안내드립니다|말씀\s*드립니다|불편을\s*드려|사과의?\s*말씀|양해|"
    r"감지된\s*새\s*글|공식\s*게시판에서|참고해\s*주|부탁드립니다|드리겠습니다|"
    r"진행하고\s*있습니다|제공하기\s*위해|준비하였습니다|죄송함과|감사의\s*마음|기다려\s*주심|"
    r"보상을\s*준비|노력하겠습니다|최선을\s*다하겠습니다)"
)
# 문장이 아니라 조사/연결어로 끊긴 단편 (예: "…파괴된 장비 복구가 가능한 Ctrl+Z 쿠폰이")
_FRAGMENT_TAIL_RE = re.compile(
    r"(이|가|은|는|을|를|의|과|와|도|에|에서|부터|까지|로|으로|이며|하며|하고|되어|인해|하여)\s*$"
)
# 문장 종결로 볼 수 있는 끝 (날짜·시간·숫자·닫는 괄호 포함)
_SENTENCE_END_RE = re.compile(r"(다|요|음|함|됨|\)|\]|%|!|\?|…|\.|[0-9])\s*$")
_DATE_TIME_HINT_RE = re.compile(r"(\d{1,2}\s*[/.월]|\d{1,2}:\d{2}|\d+\s*시|~\s*\d)")
# 문장이 인사/자기소개로 끝나는 짧은 줄 (예: "다시, 낭만의 전장으로 RF 온라인 넥스트입니다.")
SUMMARY_SELF_INTRO_END_RE = re.compile(r"(입니다|이오니|드립니다)\.?\s*$")
# 쿠폰 코드 뭉치 (대문자+숫자 8자 이상, 글자·숫자 모두 포함) — 쿠폰함에만 두고 요약에서는 제거
COUPON_CODE_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9])(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*[0-9])[A-Z0-9]{8,}(?![A-Za-z0-9])")
_NON_WORD_RE = re.compile(r"[^0-9a-z가-힣]+")
_BULLET_PREFIX_RE = re.compile(r"^[\s\-•·*▶■◇◈▶▷●○◦▪︎]+|^\d+[.)]\s*")
_WS_RE = re.compile(r"\s+")

# Gemini 요약 대상: 모든 알림 종류(maint · live · coupon). 쿠폰 코드는 프롬프트·정제에서 제외
GEMINI_ELIGIBLE_KINDS = ("maint", "live", "coupon")
KIND_LABEL_FOR_PROMPT = {"maint": "점검", "live": "라이브/쇼케이스", "coupon": "쿠폰"}
KIND_LABEL_KO = {"maint": "점검", "live": "방송", "coupon": "쿠폰"}
MAX_FALLBACK_ITEMS = 3

# 본문 발췌(detail) → 문장 단위 분리용
_HTML_TAG_RE = re.compile(r"</?[a-zA-Z][^>]{0,200}>")
_BLOCK_BREAK_RE = re.compile(r"(?i)<br\s*/?>|</p\s*>|</div\s*>|</li\s*>|</tr\s*>")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
_BULLET_SPLIT_RE = re.compile(r"(?=[■◈▶●○◆◇•])")
# 폴백 요약용 제목 정리: 앞의 [안내]/[완료]/[공지]/(수정) 같은 꼬리표, 뒤의 (완료)/(수정)
_TITLE_NOISE_PREFIX_RE = re.compile(r"^\s*(?:\[[^\]]{1,16}\]\s*|\([^)]{1,12}\)\s*|■\s*|▶\s*|●\s*)+")
_TITLE_NOISE_SUFFIX_RE = re.compile(r"\s*[\(\[]\s*(?:수정|완료|내용\s*수정|점검\s*완료)\s*[\)\]]\s*$")
_TRUNCATED_SEP_RE = re.compile(r"(?:\s[-·|/]\s|\s·\s|,\s)")


def _summary_as_lines(value: Any) -> list[str]:
    """summary 값(list/str/None) → 줄 목록"""
    if value is None:
        return []
    if isinstance(value, str):
        return [part for part in re.split(r"[\r\n]+", value)]
    if isinstance(value, (list, tuple)):
        out: list[str] = []
        for item in value:
            if isinstance(item, str):
                out.extend(re.split(r"[\r\n]+", item))
            elif item is not None:
                out.append(str(item))
        return out
    return [str(value)]


def _has_summary_lines(value: Any) -> bool:
    return any(len(_WS_RE.sub(" ", str(x)).strip()) >= 4 for x in _summary_as_lines(value))


def _normalize_for_compare(text: str) -> str:
    lowered = (text or "").lower()
    lowered = re.sub(r"\[(완료|안내|공지|수정|이벤트|점검|당첨자\s*안내|노바)\]", " ", lowered)
    return _NON_WORD_RE.sub("", lowered)


def _is_title_repeat(line: str, title: str) -> bool:
    """제목과 거의 같은 줄(반복)인지"""
    a = _normalize_for_compare(line)
    b = _normalize_for_compare(title)
    if not a or not b:
        return False
    if len(a) >= 8 and (a in b or b in a):
        return True
    if min(len(a), len(b)) < 8:
        return False
    return SequenceMatcher(None, a, b).ratio() >= 0.72


def _is_boilerplate_line(line: str) -> bool:
    if SUMMARY_BOILERPLATE_RE.search(line):
        return True
    # 짧은 자기소개/인사 문장: "다시, 낭만의 전장으로 RF 온라인 넥스트입니다." / "리니지 클래식입니다."
    if len(line) <= 60 and SUMMARY_SELF_INTRO_END_RE.search(line):
        return True
    # 게임명·영문 슬로건만 있는 줄 (예: "리니지M – UNBREAKABLE: 불굴의 의지")
    latin = [c for c in line if ("A" <= c <= "Z") or ("a" <= c <= "z")]
    upper = [c for c in latin if "A" <= c <= "Z"]
    if len(upper) >= 6 and latin and (len(upper) / len(latin)) >= 0.75 and not _DATE_TIME_HINT_RE.search(line):
        return True
    # 문장이 아닌 조각 (날짜·시간 정보도 없는 짧은 단편)
    stripped = line.strip()
    if len(stripped) <= 80 and not _DATE_TIME_HINT_RE.search(stripped):
        if _FRAGMENT_TAIL_RE.search(stripped) and not _SENTENCE_END_RE.search(stripped):
            return True
    return False


def _strip_coupon_codes_from_line(line: str) -> str:
    """줄 안의 쿠폰 코드 토큰만 지우고 나머지 내용은 살립니다. 코드 목록만 있던 라벨 줄은 """
    stripped = COUPON_CODE_TOKEN_RE.sub(" ", line)
    stripped = re.sub(r"\s*([·,/|]\s*){2,}", " · ", stripped)
    stripped = _WS_RE.sub(" ", stripped).strip()
    # 코드 목록만 있던 라벨 줄(예: "기존 서버 5종: CODE1 · CODE2")은 남는 내용이 없음
    if re.fullmatch(r"[^:]{0,40}:\s*[·,/|\s]*", stripped):
        return ""
    stripped = stripped.strip(" ·,/|:-")
    if not stripped:
        return ""
    if len(re.sub(r"[^0-9A-Za-z가-힣]", "", stripped)) < 4:
        return ""
    return stripped


def _repair_truncated_line(line: str) -> str:
    """발췌본이 문장·단어 중간에서 잘린 줄(…로 끝남)을 정리합니다.

    - 문장이 끝난 뒤 붙은 말줄임(예: "…준비합니다.…")은 …만 떼고 살립니다.
    - 중간에서 잘린 조각(예: "감사합…", "점검 보상 지급 일정 12월 23일(수) 09:…")은
      마지막 구분자 앞까지의 온전한 부분만 남기고, 남는 게 없으면 버립니다.
    """
    if not line.endswith("…"):
        return line
    core = line[:-1].rstrip()
    if not core:
        return ""
    if core[-1] in ".!?)]%다요음함됨":
        return core
    best = ""
    for m in _TRUNCATED_SEP_RE.finditer(core):
        cand = core[: m.start()].strip(" ·-,")
        if len(cand) >= 15:
            best = cand
    if best and not best.endswith((":", "-", "·", ",")):
        return best
    return ""


def clean_summary_lines(
    value: Any,
    *,
    title: str = "",
    game: str = "",
    kind: str = "",
    max_items: int = MAX_SUMMARY_ITEMS,
    max_len: int = MAX_SUMMARY_LEN,
) -> list[str]:
    """'내용 요약 보기'용 요약 줄을 규칙으로 정제합니다.

    제거 대상
      · 인사말·상투구 ("안녕하세요", "~운영팀입니다", "~입니다.", "자세한 내용은 아래에서…", "감지된 새 글" 등)
      · 쿠폰 코드 뭉치 (대문자+숫자 8자 이상 — 쿠폰함에만 표시. 줄에 다른 내용이 있으면 코드만 지우고 살림)
      · 제목을 거의 그대로 반복하는 줄
      · 빈 줄 · 중복 줄 · 너무 짧은 줄 · 문장 중간에서 잘린 발췌 조각
    실질적인 핵심 문장이 하나도 남지 않으면 빈 목록([])을 돌려줍니다.
    (알림의 최종 summary 는 build_rules_summary 가 이 결과가 비면 폴백 줄로 채웁니다.)
    """
    out: list[str] = []
    seen: set[str] = set()
    for raw in _summary_as_lines(value):
        line = _WS_RE.sub(" ", str(raw)).strip(" \t\r\n·•-*")
        line = _BULLET_PREFIX_RE.sub("", line).strip()
        if len(line) < 4:
            continue
        if not re.search(r"[가-힣A-Za-z0-9]", line):
            continue
        if COUPON_CODE_TOKEN_RE.search(line):
            # 쿠폰 코드는 요약에서 제외 (코드는 coupons/coupon.json → 앱 쿠폰함에만)
            line = _strip_coupon_codes_from_line(line)
            if not line:
                continue
        line = _repair_truncated_line(line)
        if not line:
            continue
        if _is_boilerplate_line(line):
            continue
        if _is_title_repeat(line, title):
            continue
        if len(line) > max_len:
            line = line[: max_len - 1].rstrip() + "…"
        key = _normalize_for_compare(line)[:40]
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(line)
        if len(out) >= max_items:
            break
    return out


def _split_detail_units(value: Any) -> list[str]:
    """본문 발췌(detail)를 HTML 정리 후 문장·소제목 단위로 나눕니다."""
    if value is None:
        return []
    text = _BLOCK_BREAK_RE.sub("\n", str(value))
    text = _HTML_TAG_RE.sub(" ", text)
    text = html.unescape(text)
    units: list[str] = []
    for raw_line in re.split(r"[\r\n]+", text):
        line = _WS_RE.sub(" ", raw_line).strip()
        if not line:
            continue
        for piece in _BULLET_SPLIT_RE.split(line):
            piece = piece.strip(" \t·•-*■◈▶●○◆◇")
            if not piece:
                continue
            for sentence in _SENTENCE_SPLIT_RE.split(piece):
                sentence = sentence.strip()
                if len(sentence) >= 4:
                    units.append(sentence)
    return units


def _clean_fallback_title(title: Any, *, max_len: int = MAX_SUMMARY_LEN) -> str:
    """폴백 요약용 제목: HTML·쿠폰 코드·앞뒤 꼬리표([안내], (완료) 등)를 정리"""
    text = _HTML_TAG_RE.sub(" ", str(title or ""))
    text = html.unescape(text)
    text = _WS_RE.sub(" ", text).strip()
    text = COUPON_CODE_TOKEN_RE.sub(" ", text)
    text = _TITLE_NOISE_PREFIX_RE.sub("", text).strip()
    text = _TITLE_NOISE_SUFFIX_RE.sub("", text).strip()
    text = _WS_RE.sub(" ", text).strip(" ·-")
    if len(text) > max_len:
        text = text[: max_len - 1].rstrip() + "…"
    return text


def _fallback_meta_line(alert: dict[str, Any]) -> str:
    """폴백 첫 줄: 종류 · 상태 · 일시 (예: "점검 · 완료 · 12/26 00:00")"""
    kind = str(alert.get("kind") or "").strip().lower()
    status = str(alert.get("status") or "").strip()
    time_text = str(alert.get("time") or "").strip()
    label = KIND_LABEL_KO.get(kind, "공지")
    if kind == "maint" and status == "새 소식":
        label = "공지"
    parts = [label]
    if status and status not in ("새 소식", "라이브", "쿠폰", "요약") and status != label:
        parts.append(status)
    if time_text:
        parts.append(time_text)
    if not status and not time_text:
        return ""
    return " · ".join(parts)


def fallback_summary_lines(
    alert: dict[str, Any],
    *,
    max_items: int = MAX_FALLBACK_ITEMS,
    max_len: int = MAX_SUMMARY_LEN,
) -> list[str]:
    """본문에서 뽑을 핵심 줄이 없을 때도 알림이 항상 1~3줄 요약을 갖도록 만드는 폴백.

    종류·상태·일시 메타 줄 + 정리한 제목을 씁니다. (HTML·쿠폰 코드·꼬리표 없음)
    """
    out: list[str] = []
    meta = _fallback_meta_line(alert)
    title = _clean_fallback_title(alert.get("title"), max_len=max_len)
    if meta:
        out.append(meta[:max_len])
    if title and title != meta:
        out.append(title)
    if not out:
        game = _WS_RE.sub(" ", _HTML_TAG_RE.sub(" ", html.unescape(str(alert.get("game") or "")))).strip()
        out.append(f"{game} 새 알림" if game else "새 알림")
    return out[:max_items]


def build_rules_summary(
    alert: dict[str, Any],
    *,
    max_items: int = MAX_SUMMARY_ITEMS,
    max_len: int = MAX_SUMMARY_LEN,
) -> list[str]:
    """규칙 기반 요약 — 항상 1줄 이상 비어 있지 않습니다.

    1) 알림의 summary 원문 + 본문 발췌(detail)를 문장 단위로 정제 (인사말·쿠폰 코드·제목 반복 제거)
    2) 남는 줄이 없으면 fallback_summary_lines (종류·상태·일시 + 제목) 로 채웁니다.
    """
    title = str(alert.get("title") or "")
    game = str(alert.get("game") or "")
    kind = str(alert.get("kind") or "")
    candidates = [*_summary_as_lines(alert.get("summary")), *_split_detail_units(alert.get("detail"))]
    cleaned = clean_summary_lines(
        candidates, title=title, game=game, kind=kind, max_items=max_items, max_len=max_len
    )
    if cleaned:
        return cleaned
    return fallback_summary_lines(alert, max_len=max_len)


def should_gemini_summarize(alert: dict[str, Any]) -> bool:
    """Gemini 요약 대상인지 — 점검(maint) · 라이브(live) · 쿠폰(coupon) 전부 대상"""
    kind = str(alert.get("kind") or "").strip().lower()
    if kind in GEMINI_ELIGIBLE_KINDS:
        return True
    return bool(str(alert.get("title") or "").strip())


def _http_post_json(
    url: str,
    payload: dict[str, Any],
    headers: dict[str, str],
    timeout: float = 20.0,
) -> dict[str, Any]:
    """urllib.request 만으로 JSON POST (외부 패키지 없음). 테스트에서는 이 함수를 monkeypatch."""
    import urllib.request

    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:  # noqa: S310 (고정 https 주소)
        raw = res.read().decode("utf-8", errors="replace")
    parsed = json.loads(raw)
    return parsed if isinstance(parsed, dict) else {}


def extract_json_array(text: str | None) -> list[str] | None:
    """Gemini 응답 텍스트에서 JSON 문자열 배열 추출 (```json 코드펜스 허용)"""
    if not text:
        return None
    s = str(text).strip()
    if s.startswith("```"):
        s = re.sub(r"^```[a-zA-Z]*\s*", "", s)
        s = re.sub(r"\s*```$", "", s).strip()
    start = s.find("[")
    end = s.rfind("]")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(s[start : end + 1])
    except Exception:
        return None
    if not isinstance(parsed, list):
        return None
    out: list[str] = []
    for item in parsed:
        if isinstance(item, (str, int, float)):
            text_item = str(item).strip()
            if len(text_item) >= 4:
                out.append(text_item)
    return out or None


def build_gemini_prompt(alert: dict[str, Any], source_text: str) -> str:
    kind = str(alert.get("kind") or "").strip().lower()
    kind_label = KIND_LABEL_FOR_PROMPT.get(kind, kind or "공지")
    game = str(alert.get("game") or "").strip()
    title = str(alert.get("title") or "").strip()
    status = str(alert.get("status") or "").strip()
    time_text = str(alert.get("time") or "").strip()
    extra = ""
    if status:
        extra += f"\n상태: {status}"
    if time_text:
        extra += f"\n일시: {time_text}"
    return (
        "너는 한국 게임 공지 요약 도우미다. 아래 공지(제목·상태·일시·본문 발췌)를 읽고, 유저가 실제로 알아야 할 핵심만 "
        "한국어 불릿 1~4줄로 압축해 JSON 문자열 배열로만 답해라.\n\n"
        "절대 규칙:\n"
        "1) 인사말·상투구 금지: \"안녕하세요\", \"운영팀입니다\", \"~입니다\", \"감사합니다\", "
        "\"자세한 내용은 아래에서 확인\", \"안내드립니다\", \"불편을 드려 죄송\" 같은 문장\n"
        "2) 제목을 그대로 반복하지 마라\n"
        "3) 쿠폰 코드(대문자+숫자 조합의 코드, 예: ABC123XYZ)는 절대 쓰지 마라 — 쿠폰 코드는 앱의 쿠폰함에 따로 "
        "정리된다. 쿠폰 글은 보상·사용 기한·받는 곳/방법처럼 유저가 실제로 써야 할 내용만 요약해라.\n"
        "4) 날짜·시간, 개선사항, 신규 콘텐츠, 로드맵, 보상 수령 기한처럼 유저가 실제로 써야 할 정보만\n"
        "5) 각 줄 90자 이내, 최대 4줄. 설명·머리말 없이 JSON 배열만 출력. "
        '예: ["1/6(수) 개선: ...", "1월 업데이트: ..."]\n'
        "6) 주어진 제목·상태·일시·본문에 없는 내용은 지어내지 마라. 본문이 짧으면 제목·상태·일시에서 "
        "확인되는 사실만 간결하게 써라.\n\n"
        f"게임: {game}\n종류: {kind_label}{extra}\n제목: {title}\n본문 발췌:\n{source_text[:1500]}"
    )


class GeminiSummarizer:
    """선택형 무료 티어 Gemini API 요약기 (urllib.request 만 사용)

    - `GEMINI_API_KEY` 가 있을 때만 생성/호출됩니다.
    - 실패(HTTP 오류·할당량 초과·JSON 파싱 실패)는 None 을 돌려주고, 호출한 쪽이 규칙 정제로 폴백합니다.
    """

    def __init__(
        self,
        api_key: str,
        model: str | None = None,
        timeout: float = 20.0,
        max_calls: int = 8,
        post_json: Any = None,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model = (model or os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL
        self.timeout = timeout
        self.max_calls = max(0, int(max_calls))
        self.calls = 0
        self._post = post_json or _http_post_json
        self._discovery_done = False
        self._fallback_models: list[str] = []

    def _discover_flash_models(self) -> list[str]:
        if self._discovery_done:
            return self._fallback_models
        if self._post is not _http_post_json:
            return []
        self._discovery_done = True
        try:
            req = urllib.request.Request(
                GEMINI_MODELS_URL,
                headers={"x-goog-api-key": self.api_key},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
            models = data.get("models") or []
            candidates: list[str] = []
            for m in models:
                if not isinstance(m, dict):
                    continue
                methods = m.get("supportedGenerationMethods") or []
                if "generateContent" not in methods:
                    continue
                name = str(m.get("name") or "").removeprefix("models/").strip()
                if not name:
                    continue
                if (
                    "flash" in name.lower()
                    and not any(
                        bad in name.lower()
                        for bad in ("tts", "image", "audio", "embedding", "omni", "robotics", "computer", "live", "native", "transcribe", "veo", "imagen")
                    )
                ):
                    candidates.append(name)
            if not candidates:
                return []
            def _rank(n: str) -> tuple[int, str]:
                nl = n.lower()
                if "flash-latest" in nl:
                    return (1, n)
                if "preview" in nl or "exp" in nl or "lite" in nl:
                    return (2, n)
                return (0, n)
            tier0 = sorted([c for c in candidates if _rank(c)[0] == 0], reverse=True)
            tier1 = sorted([c for c in candidates if _rank(c)[0] == 1], reverse=True)
            tier2 = sorted([c for c in candidates if _rank(c)[0] == 2], reverse=True)
            self._fallback_models = tier0 + tier1 + tier2
            log.info("Gemini 모델 후보 목록: %s", self._fallback_models[:6])
            return self._fallback_models
        except Exception as exc:
            log.warning("Gemini 모델 목록 조회 실패: %s", exc)
            return []

    def _pick_next_model(self, tried: set[str]) -> str | None:
        for m in self._discover_flash_models():
            if m not in tried:
                return m
        return None

    def enabled(self) -> bool:
        return bool(self.api_key) and self.calls < self.max_calls

    def summarize(self, alert: dict[str, Any], source_text: str) -> list[str] | None:
        if not self.enabled():
            return None
        self.calls += 1
        payload = {
            "contents": [{"role": "user", "parts": [{"text": build_gemini_prompt(alert, source_text)}]}],
            "generationConfig": {
                "temperature": 0.2,
                "maxOutputTokens": 512,
                "responseMimeType": "application/json",
            },
        }
        headers = {"x-goog-api-key": self.api_key}
        tried: set[str] = set()
        for _ in range(3):
            tried.add(self.model)
            try:
                url = GEMINI_ENDPOINT.format(model=self.model)
                res = self._post(url, payload, headers, self.timeout)
                candidates = (res or {}).get("candidates") or []
                content = (candidates[0].get("content") if candidates and isinstance(candidates[0], dict) else None) or {}
                parts = content.get("parts") or []
                text = "\n".join(
                    str(part.get("text") or "") for part in parts if isinstance(part, dict)
                )
                return extract_json_array(text)
            except Exception as exc:  # 할당량 초과 · 혼잡 · 네트워크 · HTTP 4xx/5xx → 다음 모델 또는 규칙 폴백
                msg = str(exc)
                if any(tok in msg for tok in ("404", "429", "503", "timed out")):
                    alt = self._pick_next_model(tried)
                    if alt:
                        log.info("Gemini 모델 전환: %s -> %s (%s)", self.model, alt, msg[:60])
                        self.model = alt
                        continue
                log.warning("Gemini 요약 실패 (model=%s, 규칙 정제로 폴백): %s", self.model, exc)
                return None
        return None


def make_gemini_summarizer() -> GeminiSummarizer | None:
    """환경변수 GEMINI_API_KEY 가 있으면 GeminiSummarizer, 없으면 None"""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        max_calls = int(os.getenv("GEMINI_MAX_CALLS", "8") or "8")
    except ValueError:
        max_calls = 8
    try:
        timeout = float(os.getenv("GEMINI_TIMEOUT", "20") or "20")
    except ValueError:
        timeout = 20.0
    model = os.getenv("GEMINI_MODEL", "").strip() or DEFAULT_GEMINI_MODEL
    return GeminiSummarizer(api_key, model=model, timeout=timeout, max_calls=max_calls)


def _rules_lines_look_clean(lines: list[str], max_items: int = MAX_SUMMARY_ITEMS) -> bool:
    """이미 rules 로 저장된 요약 줄이 정제된 상태인지 (인사말·쿠폰 코드·너무 긴 줄이 없는지)"""
    if not lines or len(lines) > max_items:
        return False
    for line in lines:
        if len(str(line).strip()) < 4:
            return False
        if COUPON_CODE_TOKEN_RE.search(line):
            return False
        if _is_boilerplate_line(line):
            return False
        if len(line) > MAX_SUMMARY_LEN + 1:
            return False
    return True


def _gemini_source_text(alert: dict[str, Any]) -> str:
    """Gemini 프롬프트에 넣을 본문 재료 — 현재 요약 줄 + 본문 발췌(detail)"""
    parts = [*_summary_as_lines(alert.get("summary")), str(alert.get("detail") or "")]
    return "\n".join(part for part in parts if part and part.strip())


def refine_alert_summaries(
    alerts: list[dict[str, Any]],
    *,
    prev_by_id: dict[str, dict[str, Any]] | None = None,
    gemini: GeminiSummarizer | None = None,
    max_items: int = MAX_SUMMARY_ITEMS,
) -> dict[str, int]:
    """알림 목록의 summary 를 정제합니다. (모든 알림 규칙 요약 보장 + 선택적 Gemini)

    캐시 재사용
      · 이전 alerts.json 의 summarySource 가 `curated`(수동 큐레이션) 또는 `gemini` 이고 내용이 있으면
        재요약하지 않고 그대로 재사용합니다. `curated` 는 절대 덮어쓰지 않습니다.
      · 이미 `rules` 요약이 있는 알림은 그 요약을 유지합니다. (매 실행 같은 결과 → 불필요한 커밋 방지)
    즉시 규칙 요약
      · 요약이 없거나 비어 있는 알림도 build_rules_summary 로 1~3줄 이상의 요약을 바로 갖습니다.
        (종류·상태·일시 + 제목 / 본문 발췌의 핵심 문장, 인사말·쿠폰 코드·제목 반복은 제거)
    Gemini 백필
      · GEMINI_API_KEY 가 있으면 `maint` · `live` · `coupon` 전부 대상으로, 실행당 GEMINI_MAX_CALLS 안에서
         1순위: 기존에 요약이 없던 알림 → 최신순
         2순위: 규칙 요약만 있던 알림 → 최신순
        순으로 Gemini 요약으로 승격합니다. 실패·할당량 초과·키 없음이면 규칙 요약을 그대로 유지합니다.
    """
    stats = {
        "curated": 0,
        "cached_gemini": 0,
        "gemini": 0,
        "gemini_failed": 0,
        "rules": 0,
        "empty": 0,
    }
    prev_map = prev_by_id or {}
    pending: list[tuple[dict[str, Any], str, bool]] = []  # (alert, source_text, 이미 요약이 있던 알림인지)
    for alert in alerts:
        if not isinstance(alert, dict):
            continue
        alert_id = str(alert.get("id") or "")
        own_source = str(alert.get("summarySource") or "")
        own_summary = alert.get("summary")

        # 0) 이미 이 알림 자체가 curated 로 표시돼 있으면 그대로 유지
        if own_source == "curated" and _has_summary_lines(own_summary):
            alert["summary"] = _summary_as_lines(own_summary)[:max_items]
            alert["summarySource"] = "curated"
            stats["curated"] += 1
            continue

        # 1) 이전 파일의 캐시(curated / gemini / rules) 재사용
        prev = prev_map.get(alert_id) if alert_id else None
        if isinstance(prev, dict):
            prev_source = str(prev.get("summarySource") or "")
            prev_summary = prev.get("summary")
            if prev_source == "curated" and _has_summary_lines(prev_summary):
                alert["summary"] = _summary_as_lines(prev_summary)[:max_items]
                alert["summarySource"] = "curated"
                stats["curated"] += 1
                continue
            if prev_source == "gemini" and _has_summary_lines(prev_summary):
                alert["summary"] = _summary_as_lines(prev_summary)[:max_items]
                alert["summarySource"] = "gemini"
                stats["cached_gemini"] += 1
                continue
            if prev_source == "rules" and _has_summary_lines(prev_summary) and not _has_summary_lines(own_summary):
                prev_lines = _summary_as_lines(prev_summary)[:max_items]
                if _rules_lines_look_clean(prev_lines, max_items):
                    alert["summary"] = prev_lines
                    alert["summarySource"] = "rules"
                    pending.append((alert, _gemini_source_text(alert), True))
                    continue

        own_lines = _summary_as_lines(own_summary)
        had_summary = _has_summary_lines(own_summary)
        if own_source == "rules" and had_summary and _rules_lines_look_clean(own_lines[:max_items], max_items):
            # 이미 정제된 규칙 요약이 있으면 그대로 유지 (다음 Gemini 백필 후보로만 등록)
            alert["summary"] = own_lines[:max_items]
            alert["summarySource"] = "rules"
        else:
            # 즉시 규칙 요약 — 비어 있지 않게 보장 (rules 로 저장돼 있어도 인사말·코드가 섞였으면 다시 정제)
            alert["summary"] = build_rules_summary(alert, max_items=max_items)
            alert["summarySource"] = "rules"
        pending.append((alert, _gemini_source_text(alert), had_summary))

    # 2) 선택형 Gemini 요약·백필 (모든 종류 대상, GEMINI_MAX_CALLS 안에서)
    if pending and gemini is not None:
        ordered = sorted(pending, key=lambda item: str(item[0].get("timestamp") or ""), reverse=True)
        ordered = sorted(ordered, key=lambda item: 1 if item[2] else 0)  # 요약 없던 알림 먼저
        for alert, source_text, _had in ordered:
            if not gemini.enabled():
                break
            if not should_gemini_summarize(alert):
                continue
            title = str(alert.get("title") or "")
            game = str(alert.get("game") or "")
            kind = str(alert.get("kind") or "")
            if len((title + "\n" + source_text).strip()) < 10:
                continue
            ai_lines = gemini.summarize(alert, source_text)
            ai_clean = clean_summary_lines(
                ai_lines or [], title=title, game=game, kind=kind, max_items=max_items
            )
            if ai_clean:
                alert["summary"] = ai_clean
                alert["summarySource"] = "gemini"
                stats["gemini"] += 1
            else:
                stats["gemini_failed"] += 1

    for alert, _source_text, _had in pending:
        if alert.get("summarySource") == "rules":
            stats["rules"] += 1
    return stats


def clean_export_file(alerts_path: Path, gemini: GeminiSummarizer | None = None) -> dict[str, Any]:
    """기존 public/alerts.json 을 다시 수집하지 않고 요약만 정제 (--clean-only)"""
    doc = _read_json(alerts_path)
    if not doc or not isinstance(doc.get("alerts"), list):
        return {"ok": False, "reason": "alerts.json 없음 또는 형식 오류"}
    alerts = [a for a in doc["alerts"] if isinstance(a, dict)]
    prev_by_id = {str(a.get("id")): a for a in alerts if a.get("id") is not None}
    before = json.dumps(alerts, ensure_ascii=False, sort_keys=True)
    stats = refine_alert_summaries(alerts, prev_by_id=prev_by_id, gemini=gemini)
    after = json.dumps(alerts, ensure_ascii=False, sort_keys=True)
    changed = before != after
    if changed:
        doc["alerts"] = alerts
        _write_json(alerts_path, doc)
    return {"ok": True, "alerts": len(alerts), "changed": changed, "summaryStats": stats}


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
    coupon_reminder: dict[str, Any] = field(default_factory=dict)
    summary_stats: dict[str, Any] = field(default_factory=dict)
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
            item = {
                "id": f"remote-{code}",
                "game": alert.get("game", ""),
                "code": code,
                "reward": str(alert.get("title", ""))[:80],
                "used": False,
                "createdAt": alert.get("timestamp") or now_iso(),
                "source": "remote",
            }
            if alert.get("barotemId"):
                item["barotemId"] = str(alert["barotemId"])
            out.append(item)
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


def _merge_coupons(
    existing: list[dict],
    incoming: list[dict],
    cap: int = 200,
    now: str | None = None,
) -> list[dict]:
    """쿠폰 병합 — 기한이 지난 쿠폰은 내보내지 않음 (expiresAt 없음/파싱 불가는 유지)."""
    by_code: dict[str, dict] = {}
    for item in existing:
        if (
            isinstance(item, dict)
            and item.get("code")
            and not is_coupon_expired(item.get("expiresAt"), now)
        ):
            by_code[str(item["code"]).upper()] = item
    for item in incoming:
        if not isinstance(item, dict) or not item.get("code"):
            continue
        if is_coupon_expired(item.get("expiresAt"), now):
            continue
        code = str(item["code"]).upper()
        old = by_code.get(code)
        if old:
            updated = {**old, **{k: v for k, v in item.items() if k != "id"}}
            updated["code"] = code
            # 직접 정리한 seed 쿠폰의 보상·마감일은 자동 추출(알림 제목) 값으로 덮지 않음
            if old.get("source") == "seed":
                for keep in ("reward", "expiresAt", "createdAt", "source"):
                    if old.get(keep) not in (None, ""):
                        updated[keep] = old[keep]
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
    # run_scrape 에서는 합친 목록 전체를 이미 정제(Gemini 백필 포함)했고,
    # export_static 을 직접 부를 때도 curated/gemini 캐시는 유지하며
    # 요약이 비어 있는 알림에는 즉시 규칙 요약을 채워 넣습니다. (빈 summary 없음)
    scraped_ids = {
        str(a.get("id")) for a in scraped_alerts if isinstance(a, dict) and a.get("id") is not None
    }
    for item in merged_alerts:
        if not isinstance(item, dict):
            continue
        source = str(item.get("summarySource") or "")
        if source in ("gemini", "curated") and _has_summary_lines(item.get("summary")):
            continue  # 캐시 재사용 (curated 는 절대 덮어쓰지 않음)
        if str(item.get("id")) in scraped_ids and _has_summary_lines(item.get("summary")):
            continue  # run_scrape 에서 방금 정제한 항목
        if source == "rules" and _has_summary_lines(item.get("summary")):
            continue  # 이미 규칙 요약이 있으면 그대로 (매 실행 같은 결과 → 불필요한 커밋 방지)
        item["summary"] = build_rules_summary(item)
        item["summarySource"] = "rules"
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

    # --- coupons.json (기한이 지난 쿠폰은 자동 제외) ---
    prev_coupons = _read_json(coupons_path) or {}
    prev_coupon_list = (
        prev_coupons.get("coupons") if isinstance(prev_coupons.get("coupons"), list) else []
    )
    merged_coupons = _merge_coupons(
        prev_coupon_list, scraped_coupons, cap=MAX_STATIC_COUPONS, now=checked_at
    )
    if merged_coupons != prev_coupon_list or not coupons_path.exists():
        coupon_doc: dict[str, Any] = {
            "generatedAt": checked_at,
            "lastCheckedAt": checked_at,
            "source": "scraper",
            "coupons": merged_coupons,
        }
        # 쿠폰 마감일 푸시 중복 방지 state 는 public/coupons.json 커밋으로 실행 간 보존됨
        prev_push_state = prev_coupons.get("last_day_push_sent")
        if isinstance(prev_push_state, list) and prev_push_state:
            coupon_doc["last_day_push_sent"] = prev_push_state
        _write_json(coupons_path, coupon_doc)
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

    # 요약 정제·백필: 모든 알림(maint · live · coupon)에 비어 있지 않은 규칙 요약을 즉시 보장하고,
    # GEMINI_API_KEY 가 있으면 GEMINI_MAX_CALLS 안에서 최신순으로 Gemini 요약으로 승격합니다.
    # (이번에 수집된 알림 + 기존 alerts.json 전체를 합친 목록을 대상 → 기존 알림도 점진적으로 백필)
    # 이전 alerts.json 에 curated/gemini 요약이 있으면 재요약하지 않고 캐시 재사용
    prev_by_id: dict[str, dict[str, Any]] = {}
    prev_items: list[dict[str, Any]] = []
    if export_dir is not None and not dry_run:
        prev_doc = _read_json(Path(export_dir) / "alerts.json") or {}
        raw_prev = prev_doc.get("alerts") if isinstance(prev_doc.get("alerts"), list) else []
        prev_items = [item for item in raw_prev if isinstance(item, dict)]
        for item in prev_items:
            if item.get("id") is not None:
                prev_by_id[str(item["id"])] = item
    gemini = make_gemini_summarizer() if not dry_run else None
    if export_dir is not None and not dry_run and ok_count > 0:
        refine_targets = _merge_by_id(
            prev_items,
            scraped_alerts,
            sort_key="timestamp",
            descending=True,
            cap=MAX_STATIC_ALERTS,
        )
    else:
        refine_targets = scraped_alerts
    result.summary_stats = refine_alert_summaries(
        refine_targets, prev_by_id=prev_by_id or None, gemini=gemini
    )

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
            # 쿠폰 마지막 날(마감 당일) 1회 리마인드 푸시 — state 는 meta 테이블 `last_day_push_sent`
            if send_push:
                try:
                    from coupon_reminder import (
                        STATE_KEY as COUPON_STATE_KEY,
                        notify_last_day_coupons,
                        state_from_json,
                        state_to_json,
                    )

                    result.coupon_reminder = notify_last_day_coupons(
                        database.list_coupons(500, now=checked_at),
                        now=checked_at,
                        sent_keys=state_from_json(database.get_meta(COUPON_STATE_KEY)),
                        on_sent=lambda keys: database.set_meta(
                            COUPON_STATE_KEY, state_to_json(keys)
                        ),
                    )
                except Exception as exc:
                    log.warning("쿠폰 마감일 푸시 처리 중 오류: %s", exc)
                    result.coupon_reminder = {"ok": False, "sent": 0, "error": str(exc)}
        finally:
            database.close()

    # 2) 정적 JSON (GitHub Actions / GitHub Pages $0 경로) + 새 알림 FCM 토픽 푸시
    if export_dir is not None and not dry_run:
        export_path = Path(export_dir)
        # 푸시 전에 이전 공개 목록과 비교해야 "새 알림"을 알 수 있음
        prev_ids = existing_alert_ids(export_path / "alerts.json")
        result.exported = export_static(
            export_path,
            refine_targets,
            scraped_coupons,
            checked_at,
            success=ok_count > 0,
        )
        if send_push and ok_count > 0 and prev_ids is not None:
            newly_added = [
                a for a in refine_targets if str(a.get("id")) not in prev_ids
            ]
            if newly_added:
                result.push = notify_fcm_new_alerts(newly_added, export_path)
        # 쿠폰 마지막 날(마감 당일) 1회 리마인드 푸시 — KST 08:00~23:59, state 는 coupons.json 문서
        if send_push:
            try:
                from coupon_reminder import notify_last_day_coupons_for_export

                result.coupon_reminder = notify_last_day_coupons_for_export(
                    export_path, now=checked_at
                )
            except Exception as exc:
                log.warning("쿠폰 마감일 푸시 처리 중 오류: %s", exc)
                result.coupon_reminder = {"ok": False, "sent": 0, "error": str(exc)}

    # dry-run: 실제 발송·state 저장 없이 오늘 마감 쿠폰 후보만 요약
    if dry_run and send_push:
        try:
            from coupon_reminder import notify_last_day_coupons

            dry_coupons = list(scraped_coupons)
            if export_dir is not None:
                prev_doc = _read_json(Path(export_dir) / "coupons.json") or {}
                prev_list = (
                    prev_doc.get("coupons") if isinstance(prev_doc.get("coupons"), list) else []
                )
                dry_coupons = [*prev_list, *dry_coupons]
            result.coupon_reminder = notify_last_day_coupons(
                dry_coupons, now=checked_at, dry_run=True
            )
        except Exception as exc:
            result.coupon_reminder = {"ok": False, "sent": 0, "error": str(exc)}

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
        "--clean-only",
        action="store_true",
        help="수집 없이 --export 폴더의 alerts.json 요약만 정제 (인사말·쿠폰 코드·제목 반복 제거 · curated/gemini 캐시 유지)",
    )
    parser.add_argument(
        "--list-games",
        action="store_true",
        help="games_registry.json 의 31개 게임과 상태를 출력하고 종료",
    )
    args = parser.parse_args(argv)

    if args.clean_only:
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
        export_path = Path(args.export)
        gemini = make_gemini_summarizer() if os.getenv("GEMINI_API_KEY", "").strip() else None
        out = clean_export_file(export_path / "alerts.json", gemini=gemini)
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return 0 if out.get("ok") else 1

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
