"""서버 렌더링(SSR) 공식 공지 게시판용 범용 HTML 어댑터.

공개 JSON API 없이 HTML 목록만 제공하는 공식 게시판(넥슨·스마일게이트·블리자드·컴투스 등)을
게임별 설정(config)만 바꿔 재사용하기 위한 플랫폼 어댑터입니다.

게임별 config 주요 필드 (games_registry.json 의 config)
  pages            : [{"url": 목록 주소, "label": "표시 이름"}]
  item_selector    : 글 1건의 CSS 선택자 (없으면 모든 <a href> 를 직접 훑음)
  link_selector    : item 안의 링크 선택자 (기본 a[href])
  link_regex       : 글 링크로 인정할 href 정규식
  onclick_regex    : 링크 대신 onclick="goView(123,...)" 형태인 사이트용 (그룹1을 url_template 에 채움)
  url_template     : 예) https://notice.nexon.com/Notice/NoticeView?sn={1}
  title_selector   : 제목 요소 선택자 (없으면 링크 텍스트)
  title_strip_regex: 제목에서 잘라낼 꼬리말 정규식
  date_selector    : 날짜 요소 선택자 (없으면 item 전체 텍스트에서 date_regex 로 추출)
  date_regex       : 날짜 정규식 (그룹1 또는 전체 매치를 날짜로 사용)
  summary_selector : 요약 요소 선택자 (선택)
  encoding         : 페이지 인코딩 (예: euc-kr — 없으면 utf-8/euc-kr 자동)
"""
from __future__ import annotations

import json as _json
import re
from dataclasses import dataclass

from .base import (
    ApiAdapter,
    NoticeRecord,
    clean_text,
    excerpt,
    fetch_text,
    parse_datetime,
)
from urllib.parse import urljoin


@dataclass(frozen=True)
class HtmlPage:
    url: str
    label: str = "공식 공지"


def _get_text(tag) -> str:
    if tag is None:
        return ""
    return " ".join(tag.get_text(" ", strip=True).split())


def parse_html_board(html: str, page_url: str, config: dict, limit: int = 12) -> list[NoticeRecord]:
    """HTML 목록 페이지 → NoticeRecord 목록 (BeautifulSoup 필요)."""
    try:
        from bs4 import BeautifulSoup
    except Exception:  # pragma: no cover
        return []

    soup = BeautifulSoup(html or "", "html.parser")
    if config.get("item_selector"):
        items = soup.select(config["item_selector"])
    else:
        items = soup.find_all("a", href=True)

    link_re = re.compile(config["link_regex"]) if config.get("link_regex") else None
    onclick_re = re.compile(config["onclick_regex"]) if config.get("onclick_regex") else None
    date_re = re.compile(config["date_regex"]) if config.get("date_regex") else None
    label = config.get("label") or "공식 공지"

    records: list[NoticeRecord] = []
    seen: set[str] = set()
    for item in items:
        anchor = None
        url = ""
        if onclick_re is not None:
            onclick = item.get("onclick") or ""
            if not onclick:
                child = item.find(attrs={"onclick": True})
                onclick = child.get("onclick") if child else ""
            match = onclick_re.search(onclick)
            if not match:
                continue
            url = config.get("url_template", "")
            for idx, group in enumerate(match.groups(), start=1):
                url = url.replace("{" + str(idx) + "}", group or "")
            if not url:
                continue
        else:
            candidates = []
            if config.get("link_selector"):
                candidates = list(item.select(config["link_selector"]))
            if not candidates:
                if getattr(item, "name", None) == "a" and item.get("href"):
                    candidates = [item]
                elif hasattr(item, "find_all"):
                    candidates = item.find_all("a", href=True)
            anchor = None
            for cand in candidates:
                cand_href = (cand.get("href") or "").strip()
                if not cand_href or cand_href.startswith(("javascript:", "#")):
                    continue
                if link_re is not None and not link_re.search(cand_href):
                    continue
                anchor = cand
                break
            if anchor is None:
                continue
            href = (anchor.get("href") or "").strip()
            url = urljoin(page_url, href).split("#")[0]

        title = ""
        if config.get("title_selector") and hasattr(item, "select_one"):
            title = _get_text(item.select_one(config["title_selector"]))
        if not title and anchor is not None:
            title = _get_text(anchor)
        if not title and hasattr(item, "get_text"):
            title = _get_text(item)
        title = clean_text(title)
        if config.get("title_strip_regex"):
            title = re.sub(config["title_strip_regex"], "", title).strip()
        if not title:
            continue

        date_text = ""
        if config.get("date_selector") and hasattr(item, "select_one"):
            date_text = _get_text(item.select_one(config["date_selector"]))
        if not date_text and hasattr(item, "get_text"):
            date_text = _get_text(item)
        if not date_text and anchor is not None:
            date_text = _get_text(anchor)
        published = None
        if date_text:
            match = date_re.search(date_text) if date_re else None
            if match:
                published = parse_datetime(match.group(1) if match.groups() else match.group(0))
            else:
                published = parse_datetime(date_text[:80])
        if published is None and anchor is not None:
            # 목록 행(<li>) 안에 날짜가 링크 바깥에 있는 사이트 (예: 마비노기)
            parent = getattr(anchor, "parent", None)
            for _ in range(3):
                if parent is None:
                    break
                parent_text = _get_text(parent)
                match = date_re.search(parent_text) if date_re else None
                if match:
                    published = parse_datetime(match.group(1) if match.groups() else match.group(0))
                    if published is not None:
                        break
                parent = getattr(parent, "parent", None)

        summary = ""
        if config.get("summary_selector") and hasattr(item, "select_one"):
            summary = excerpt(_get_text(item.select_one(config["summary_selector"])), 160)

        if url in seen:
            continue
        seen.add(url)
        records.append(
            NoticeRecord(
                title=title,
                url=url,
                published_at=published,
                summary=summary,
                source_label=label,
            )
        )
        if len(records) >= limit:
            break
    return records


class HtmlBoardAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        pages: list[HtmlPage],
        config: dict | None = None,
        fetcher=None,
        limit_per_source: int = 12,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.pages = list(pages)
        self.config = dict(config or {})
        # HTML 어댑터의 fetcher 는 텍스트를 돌려주는 함수
        self.text_fetcher = fetcher or fetch_text

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        encoding = self.config.get("encoding")
        for page in self.pages:
            cfg = dict(self.config)
            cfg["label"] = page.label or self.config.get("label") or "공식 공지"
            html = self.text_fetcher(page.url, encoding=encoding)
            if not html:
                continue
            any_ok = True
            records.extend(
                parse_html_board(html, page.url, cfg, limit=self.limit_per_source)
            )
        return records, any_ok


# ---------------------------------------------------------------------------
# Mapleland (maple.land) — Next.js RSC 페이로드에 글 목록이 들어 있는 게시판
# ---------------------------------------------------------------------------
_MAPLELAND_POST_RE = re.compile(
    r'\{"id":(\d+),"documentId":"([^"]+)","title":"((?:[^"\\]|\\.)*)","category":"[^"]*",'
    r'"views":\d+,"createdAt":"([^"]*)"'
)


def parse_mapleland_rsc(html: str, limit: int = 12) -> list[NoticeRecord]:
    text = re.sub(r'\\+"', '"', html or "")
    records: list[NoticeRecord] = []
    seen: set[str] = set()
    for match in _MAPLELAND_POST_RE.finditer(text):
        title = match.group(3)
        try:
            title = _json.loads('"' + title + '"')
        except Exception:
            pass
        url = f"https://maple.land/board/notices/{match.group(2)}"
        if url in seen:
            continue
        seen.add(url)
        records.append(
            NoticeRecord(
                title=title,
                url=url,
                published_at=parse_datetime(match.group(4)),
                source_label="Mapleland 공지사항",
            )
        )
        if len(records) >= limit:
            break
    return records


class MaplelandAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        url: str = "https://maple.land/board/notices",
        fetcher=None,
        limit_per_source: int = 12,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.url = url
        self.text_fetcher = fetcher or fetch_text

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        html = self.text_fetcher(self.url, encoding="utf-8")
        if not html:
            return [], False
        return parse_mapleland_rsc(html, limit=self.limit_per_source), True
