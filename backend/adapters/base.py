"""쌀먹비서 피키 — 공식 공지/이벤트 스타터 어댑터 공통 모듈.

설계 메모
- 각 게임사 공식 게시판의 **목록 페이지 HTML** 에서 <a> 링크의 제목을 읽어
  `점검` / `라이브` / `쿠폰` 키워드로 자동 분류합니다. (로그인·결제 불필요한 공개 페이지만)
- 게시판이 JavaScript 로만 렌더링되거나 구조가 바뀌면 빈 결과가 나올 수 있습니다.
  이때는 adapters/<game>.py 의 Source URL / href_hints 를 조정하거나,
  공식 JSON API·RSS(예: 유튜브 채널 RSS)를 추가해 확장하세요. (스타터 어댑터)
- 새 소식 판정은 `url`(+게임 ID) 기반의 안정적인 `id` 로 하므로, 같은 글은 여러 번
  긁어도 한 번만 알림/푸시됩니다.
"""
from __future__ import annotations

import hashlib
import html as _html
import json as _json
import logging
import os
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import urljoin, urlparse

KST = timezone(timedelta(hours=9))
log = logging.getLogger("piki.scraper")

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/126.0 Mobile Safari/537.36 PikiSsalmeokBot/1.0"
)

MAINT_KEYWORDS = ("점검", "정검", "서버 점검", "긴급 점검", "임시점검")
LIVE_KEYWORDS = (
    "라이브",
    "방송",
    "쇼케이스",
    "온에어",
    "AMA",
    "디렉터",
    "유튜브",
    "중계",
    "간담회",
)
COUPON_KEYWORDS = ("쿠폰", "프로모션 코드", "초대 코드", "교환 코드", "보상 코드")

NAV_WORDS = {
    "공지사항",
    "공지",
    "이벤트",
    "업데이트",
    "전체보기",
    "더보기",
    "더 보기",
    "목록",
    "이전",
    "다음",
    "검색",
    "로그인",
    "회원가입",
    "고객센터",
    "이용약관",
    "개인정보처리방침",
    "운영정책",
    "자주 묻는 질문",
}

_CODE_RE = re.compile(r"\b[A-Z0-9]{6,20}\b")
_CODE_BLOCKLIST = {
    "NOTICE",
    "EVENT",
    "UPDATE",
    "SERVER",
    "ANDROID",
    "GOOGLE",
    "COUPON",
    "MAINTENANCE",
    "PATCH",
    "SEASON",
    "GLOBAL",
    "NEXON",
    "NETMARBLE",
    "YOUTUBE",
    "DISCORD",
}


def alert_id(game_id: str, key: str) -> str:
    digest = hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]
    return f"{game_id}-{digest}"


def classify_title(title: str) -> str | None:
    """제목에서 알림 종류 추정 — 우선순위: 점검 → 라이브 → 쿠폰"""
    t = (title or "").lower()
    if any(k.lower() in t for k in MAINT_KEYWORDS):
        return "maint"
    if any(k.lower() in t for k in LIVE_KEYWORDS):
        return "live"
    if any(k.lower() in t for k in COUPON_KEYWORDS):
        return "coupon"
    return None


def infer_status_and_tone(title: str, kind: str) -> tuple[str, str]:
    """제목의 표현으로 상태·색상 tone 추정"""
    t = title or ""
    if "연장" in t:
        return "연장", "red"
    if any(w in t for w in ("완료", "종료", "해제")):
        return "완료", "green"
    if any(w in t for w in ("임시", "긴급")):
        return ("임시 점검" if kind == "maint" else "긴급"), "amber"
    if any(w in t for w in ("사전", "예고", "예정")):
        return "예정", "amber"
    if any(w in t for w in ("진행", "오픈", "시작")):
        return "진행 중", "amber"
    if kind == "coupon":
        return "쿠폰", "green"
    if kind == "live":
        return "라이브", "amber"
    return "새 소식", "neutral"


def extract_coupon_codes(text: str) -> list[str]:
    """공지 본문/제목에서 대문자+숫자 조합의 쿠폰 코드처럼 보이는 문자열 추출 (보조 기능)"""
    out: list[str] = []
    for match in _CODE_RE.findall(text or ""):
        code = match.upper()
        if code in _CODE_BLOCKLIST:
            continue
        if not any(ch.isdigit() for ch in code):
            continue
        if not any(ch.isalpha() for ch in code):
            continue
        if code not in out:
            out.append(code)
    return out


def fetch_html(url: str, timeout: float | None = None) -> str | None:
    """공개 페이지 HTML 다운로드 (실패 시 None — 예외를 밖으로 던지지 않음)"""
    try:
        import httpx
    except Exception as exc:  # pragma: no cover - 설치 안내용
        log.warning("httpx 가 설치되어 있지 않습니다: %s", exc)
        return None

    if timeout is None:
        try:
            timeout = float(os.getenv("SCRAPE_TIMEOUT", "15"))
        except ValueError:
            timeout = 15.0

    headers = {
        "User-Agent": os.getenv("SCRAPE_USER_AGENT", DEFAULT_USER_AGENT),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
    }
    try:
        with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as client:
            resp = client.get(url)
            resp.raise_for_status()
            return resp.text
    except Exception as exc:
        log.warning("HTTP 요청 실패 %s: %s", url, exc)
        return None


@dataclass(frozen=True)
class Source:
    """확인할 공식 게시판 목록 페이지"""

    url: str
    label: str = ""
    href_hints: tuple[str, ...] = ()


@dataclass(frozen=True)
class NoticeLink:
    title: str
    url: str


def parse_notice_links(
    html: str,
    page_url: str,
    limit: int = 12,
    href_hints: tuple[str, ...] = (),
) -> list[NoticeLink]:
    """목록 페이지 HTML 에서 게시글 링크 후보 추출 (문서 순서 = 보통 최신순)"""
    try:
        from bs4 import BeautifulSoup
    except Exception as exc:  # pragma: no cover
        log.warning("beautifulsoup4 가 설치되어 있지 않습니다: %s", exc)
        return []

    soup = BeautifulSoup(html or "", "html.parser")
    page = urlparse(page_url)
    page_path = page.path.rstrip("/")

    results: list[NoticeLink] = []
    seen: set[str] = set()

    for anchor in soup.find_all("a", href=True):
        href = str(anchor.get("href") or "").strip()
        if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        title = " ".join(anchor.get_text(" ", strip=True).split())
        if len(title) < 6 or title in NAV_WORDS:
            continue

        url = urljoin(page_url, href)
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            continue
        # 현재 목록 페이지로 돌아가는 자기 링크 제외
        if parsed.netloc == page.netloc and parsed.path.rstrip("/") == page_path and not parsed.query:
            continue
        if href_hints and not any(h.lower() in url.lower() for h in href_hints):
            continue

        key = url.split("#")[0]
        if key in seen:
            continue
        seen.add(key)
        results.append(NoticeLink(title=title, url=key))
        if len(results) >= limit:
            break

    return results


@dataclass
class ParsedAlert:
    game_id: str
    game: str
    kind: str
    title: str
    url: str
    barotem_id: str | None = None
    status: str = "새 소식"
    tone: str = "neutral"
    detail: str = ""
    time: str = ""
    timestamp: str = ""
    summary: list[str] | None = None
    source: str = "remote"

    @property
    def id(self) -> str:
        return alert_id(self.game_id, self.url or self.title)

    def to_dict(self) -> dict:
        data: dict = {
            "id": self.id,
            "game": self.game,
            "kind": self.kind,
            "status": self.status,
            "tone": self.tone,
            "title": self.title,
            "detail": self.detail,
            "time": self.time,
            "source": self.source,
        }
        if self.barotem_id:
            data["barotemId"] = self.barotem_id
        if self.timestamp:
            data["timestamp"] = self.timestamp
        if self.url:
            data["url"] = self.url
        if self.summary:
            data["summary"] = self.summary
        return data


@dataclass
class StarterAdapter:
    """게임 하나의 공식 게시판 목록을 훑어 알림 후보를 만드는 스타터 어댑터"""

    game_id: str
    game_name: str
    barotem_id: str | None
    sources: list[Source]
    fetcher: Callable[[str], str | None] = fetch_html
    limit_per_source: int = 12

    def fetch_with_status(self) -> tuple[list[ParsedAlert], bool]:
        """(알림 후보 목록, 게시판 HTML 을 하나라도 읽었는지 여부) 반환"""
        alerts: list[ParsedAlert] = []
        seen: set[str] = set()
        now = datetime.now(KST)
        any_fetched = False

        for source in self.sources:
            html = self.fetcher(source.url)
            if not html:
                continue
            any_fetched = True
            links = parse_notice_links(
                html,
                source.url,
                limit=self.limit_per_source,
                href_hints=source.href_hints,
            )
            for link in links:
                kind = classify_title(link.title)
                if kind is None or link.url in seen:
                    continue
                seen.add(link.url)
                status, tone = infer_status_and_tone(link.title, kind)
                alerts.append(
                    ParsedAlert(
                        game_id=self.game_id,
                        game=self.game_name,
                        barotem_id=self.barotem_id,
                        kind=kind,
                        title=link.title,
                        url=link.url,
                        status=status,
                        tone=tone,
                        detail=(
                            f"{source.label} 공식 게시판에서 감지된 새 글"
                            if source.label
                            else "공식 게시판에서 감지된 새 글"
                        ),
                        time=now.strftime("%m/%d %H:%M"),
                        timestamp=now.isoformat(timespec="seconds"),
                    )
                )
        return alerts, any_fetched

    def fetch_alerts(self) -> list[ParsedAlert]:
        alerts, _ = self.fetch_with_status()
        return alerts


# ---------------------------------------------------------------------------
# 공식 JSON API / 서버 렌더링 HTML 게시판 어댑터 공통 기능 (30게임 확장)
# ---------------------------------------------------------------------------
API_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

_last_request_at = 0.0


def _request_timeout(timeout: float | None = None) -> float:
    if timeout is not None:
        return float(timeout)
    try:
        return float(os.getenv("SCRAPE_TIMEOUT", "15"))
    except ValueError:
        return 15.0


def _polite_wait() -> None:
    """서버에 부담을 주지 않도록 요청 간 최소 간격을 둡니다 (기본 0.3초)."""
    global _last_request_at
    try:
        interval = float(os.getenv("SCRAPE_MIN_REQUEST_INTERVAL", "0.3"))
    except ValueError:
        interval = 0.3
    if interval <= 0:
        return
    now = time.monotonic()
    wait = interval - (now - _last_request_at)
    if wait > 0:
        time.sleep(wait)
    _last_request_at = time.monotonic()


def _http_get_bytes(
    url: str,
    params: dict | None = None,
    headers: dict | None = None,
    timeout: float | None = None,
) -> bytes | None:
    """공개 GET 요청 (실패 시 로그만 남기고 None — 예외를 밖으로 던지지 않음)"""
    try:
        import httpx
    except Exception as exc:  # pragma: no cover - 설치 안내용
        log.warning("httpx 가 설치되어 있지 않습니다: %s", exc)
        return None

    req_headers = {
        "User-Agent": os.getenv("SCRAPE_USER_AGENT", API_USER_AGENT),
        "Accept": "application/json, text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
    }
    if headers:
        req_headers.update(headers)
    _polite_wait()
    try:
        with httpx.Client(timeout=_request_timeout(timeout), follow_redirects=True, headers=req_headers) as client:
            resp = client.get(url, params=params)
            resp.raise_for_status()
            return resp.content
    except Exception as exc:
        log.warning("HTTP 요청 실패 %s: %s", url, exc)
        return None


def fetch_json(
    url: str,
    params: dict | None = None,
    *,
    headers: dict | None = None,
    timeout: float | None = None,
) -> Any | None:
    """공개 JSON GET 요청 → 파싱된 객체 (실패 시 None)"""
    content = _http_get_bytes(url, params=params, headers=headers, timeout=timeout)
    if content is None:
        return None
    try:
        return _json.loads(content.decode("utf-8", errors="replace"))
    except Exception as exc:
        log.warning("JSON 파싱 실패 %s: %s", url, exc)
        return None


def fetch_text(
    url: str,
    params: dict | None = None,
    *,
    encoding: str | None = None,
    headers: dict | None = None,
    timeout: float | None = None,
) -> str | None:
    """공개 HTML GET 요청 → 문자열 (euc-kr 등 레거시 인코딩 대응)"""
    content = _http_get_bytes(url, params=params, headers=headers, timeout=timeout)
    if content is None:
        return None
    for enc in [encoding, "utf-8", "euc-kr", "cp949"]:
        if not enc:
            continue
        try:
            return content.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return content.decode("utf-8", errors="replace")


_WS_RE = re.compile(r"\s+")
_TAG_RE = re.compile(r"<[^>]+>")
_BLOCK_BREAK_RE = re.compile(r"(?i)<br\s*/?>|</p\s*>|</div\s*>|</li\s*>|</tr\s*>")


def clean_text(value: Any) -> str:
    """HTML 엔티티 해제 + 태그 제거 + 공백 정리한 한 줄 제목"""
    if value is None:
        return ""
    text = _html.unescape(str(value))
    text = _TAG_RE.sub(" ", text)
    return _WS_RE.sub(" ", _html.unescape(text)).strip()


def plain_lines(value: Any) -> list[str]:
    """본문(HTML/텍스트)을 짧은 줄 목록으로 정리"""
    if value is None:
        return []
    text = str(value)
    text = _BLOCK_BREAK_RE.sub("\n", text)
    text = _TAG_RE.sub(" ", text)
    text = _html.unescape(text)
    lines: list[str] = []
    for raw in text.splitlines():
        line = _WS_RE.sub(" ", raw).strip(" \t\r\n·•-*")
        if len(line) >= 2:
            lines.append(line)
    return lines


def excerpt(value: Any, limit: int = 160) -> str:
    """알림 상세 한 줄 미리보기"""
    lines = plain_lines(value)
    text = " ".join(lines) if lines else clean_text(value)
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + "…"


def summary_bullets(value: Any, max_items: int = 3, max_len: int = 110) -> list[str] | None:
    """본문에서 '내용 요약 보기'용 짧은 bullet 추출 (잡음 줄 제외)"""
    out: list[str] = []
    seen: set[str] = set()
    for line in plain_lines(value):
        if len(line) < 4:
            continue
        key = line[:60]
        if key in seen:
            continue
        seen.add(key)
        out.append(line[:max_len] + ("…" if len(line) > max_len else ""))
        if len(out) >= max_items:
            break
    return out or None


def parse_epoch_ms(value: Any) -> datetime | None:
    """에폭(ms 또는 s) → KST datetime"""
    try:
        if value is None or value == "":
            return None
        num = float(value)
    except (TypeError, ValueError):
        return None
    if num <= 0:
        return None
    if num > 1e11:  # milliseconds
        num /= 1000.0
    try:
        return datetime.fromtimestamp(num, tz=KST)
    except (OverflowError, OSError, ValueError):
        return None


def _to_kst(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=KST)
    return dt.astimezone(KST)


def parse_datetime(value: Any) -> datetime | None:
    """ISO 8601 / 에폭 / YYYY.MM.DD / YY.MM.DD 문자열 → KST datetime"""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return parse_epoch_ms(value)
    s = str(value).strip()
    if not s:
        return None
    if s.isdigit():
        return parse_epoch_ms(s)
    try:
        s2 = s[:-1] + "+00:00" if s.endswith("Z") else s
        return _to_kst(datetime.fromisoformat(s2))
    except ValueError:
        pass
    m = re.search(
        r"(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?",
        s,
    )
    if m:
        try:
            return datetime(
                int(m.group(1)),
                int(m.group(2)),
                int(m.group(3)),
                int(m.group(4) or 0),
                int(m.group(5) or 0),
                int(m.group(6) or 0),
                tzinfo=KST,
            )
        except ValueError:
            return None
    m = re.search(r"\b(\d{2})\.(\d{1,2})\.(\d{1,2})\b", s)
    if m:
        try:
            return datetime(2000 + int(m.group(1)), int(m.group(2)), int(m.group(3)), tzinfo=KST)
        except ValueError:
            return None
    return None


def classify_kind(title: str) -> str:
    """제목 분류: maint / live / coupon, 해당 없으면 일반 notice"""
    return classify_title(title) or "notice"


@dataclass
class NoticeRecord:
    """플랫폼 API/HTML 에서 뽑아낸 공지 1건 (어댑터 공통 중간 표현)"""

    title: str
    url: str
    published_at: datetime | None = None
    summary: str = ""
    bullets: list[str] | None = None
    source_label: str = ""
    # 어댑터가 본문 단서로 종류를 확정한 경우 (예: 개발자 노트 본문에 쿠폰 코드가 있는 경우 'coupon')
    kind: str | None = None


class ApiAdapter:
    """JSON API / HTML 게시판을 읽어 ParsedAlert 로 바꾸는 공통 베이스.

    - `notice`(일반 공지)로 분류된 글은 앱 알림판의 AlertKind(maint|live|coupon)에
      맞지 않으므로 알림 후보에서 제외하고 `last_stats['notice']` 에 개수만 남깁니다.
    - `fetcher(url, params=None)` 를 주입하면 네트워크 없이 파싱 로직을 테스트할 수 있습니다.
    """

    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None = None,
        fetcher: Callable[..., Any] | None = None,
        limit_per_source: int = 12,
    ) -> None:
        self.game_id = game_id
        self.game_name = game_name
        self.barotem_id = barotem_id
        self.fetcher = fetcher or fetch_json
        self.limit_per_source = limit_per_source
        self.last_stats: dict[str, int] = {}

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:  # pragma: no cover - 구현 필요
        raise NotImplementedError

    def fetch_with_status(self) -> tuple[list[ParsedAlert], bool]:
        records, fetched = self.fetch_records()
        alerts: list[ParsedAlert] = []
        seen: set[str] = set()
        notices = 0
        for rec in records:
            title = clean_text(rec.title)
            url = (rec.url or "").split("#")[0].strip()
            if not title or not url or url in seen:
                continue
            seen.add(url)
            kind = rec.kind or classify_kind(title)
            if kind == "notice":
                notices += 1
                continue
            status, tone = infer_status_and_tone(title, kind)
            published = _to_kst(rec.published_at) if rec.published_at else None
            fallback_detail = f"{rec.source_label}에서 감지된 새 글" if rec.source_label else "공식 게시판에서 감지된 새 글"
            alerts.append(
                ParsedAlert(
                    game_id=self.game_id,
                    game=self.game_name,
                    barotem_id=self.barotem_id,
                    kind=kind,
                    title=title,
                    url=url,
                    status=status,
                    tone=tone,
                    detail=rec.summary or fallback_detail,
                    time=published.strftime("%m/%d %H:%M") if published else "",
                    timestamp=published.isoformat(timespec="seconds") if published else "",
                    summary=rec.bullets,
                )
            )
        self.last_stats = {
            "records": len(records),
            "actionable": len(alerts),
            "notice": notices,
        }
        return alerts, fetched

    def fetch_alerts(self) -> list[ParsedAlert]:
        alerts, _ = self.fetch_with_status()
        return alerts
