"""다음카페(Daum Cafe) 공식 게임카페 게시판 어댑터.

한국 서비스 공식 공지가 다음카페의 공개 게임카페 게시판으로만 올라오는 게임
(예: 오딘: 발할라 라이징 — https://m.cafe.daum.net/odin/CT9G)을 위한 어댑터입니다.

모바일 카페 페이지(https://m.cafe.daum.net/{cafe_path}/{fldid})의 HTML 안에는
글 목록이 `articles.push({...});` JavaScript 배열로 서버 렌더링되어 들어 있습니다
(로그인·앱 설치 불필요, 공개 게시판).

  articles.push({
      dataid: 2039,
      fldid: "CT9G",
      title: "12/23(수) 정기 점검 완료 안내",
      articleElapsedTime: "26.12.23",   // YY.MM.DD
      writerNickname: "CM토르",
      headCont: "공지사항",
      ...
  });

글 원문: https://cafe.daum.net/{cafe_path}/{fldid}/{dataid}
"""
from __future__ import annotations

import json as _json
import re
from dataclasses import dataclass
from urllib.parse import urljoin

from .base import ApiAdapter, NoticeRecord, clean_text, fetch_text, parse_datetime

_ARTICLE_BLOCK_RE = re.compile(r"articles\.push\(\{(.*?)\}\)\s*;", re.S)
_DATAID_RE = re.compile(r"dataid:\s*(\d+)")
_FLDID_RE = re.compile(r'fldid:\s*"([^"]+)"')
_TITLE_RE = re.compile(r'title:\s*"((?:[^"\\]|\\.)*)"')
_DATE_RE = re.compile(r'articleElapsedTime:\s*"([^"]*)"')
_HEAD_RE = re.compile(r'headCont:\s*"((?:[^"\\]|\\.)*)"')

MOBILE_BASE = "https://m.cafe.daum.net"
SITE_BASE = "https://cafe.daum.net"


@dataclass(frozen=True)
class DaumCafeBoard:
    fldid: str
    label: str = "다음카페 공식 공지"


def _json_unescape(raw: str) -> str:
    try:
        return str(_json.loads('"' + raw + '"'))
    except Exception:
        return raw


def parse_daum_cafe_articles(
    html: str,
    *,
    cafe_path: str,
    site_base: str = SITE_BASE,
    label: str = "다음카페 공식 공지",
    limit: int = 20,
) -> list[NoticeRecord]:
    """모바일 다음카페 게시판 HTML 안의 `articles.push({...})` 목록 → NoticeRecord."""
    records: list[NoticeRecord] = []
    seen: set[str] = set()
    for match in _ARTICLE_BLOCK_RE.finditer(html or ""):
        block = match.group(1)
        dataid_m = _DATAID_RE.search(block)
        title_m = _TITLE_RE.search(block)
        if not dataid_m or not title_m:
            continue
        dataid = dataid_m.group(1)
        fldid_m = _FLDID_RE.search(block)
        fldid = fldid_m.group(1) if fldid_m else ""
        title = clean_text(_json_unescape(title_m.group(1)))
        if not title:
            continue
        path = f"/{cafe_path}/{fldid}/{dataid}" if fldid else f"/{cafe_path}/{dataid}"
        url = urljoin(site_base.rstrip("/") + "/", path.lstrip("/"))
        if url in seen:
            continue
        seen.add(url)

        date_m = _DATE_RE.search(block)
        published = parse_datetime(date_m.group(1)) if date_m else None
        head_m = _HEAD_RE.search(block)
        head = _json_unescape(head_m.group(1)) if head_m else ""

        records.append(
            NoticeRecord(
                title=title,
                url=url,
                published_at=published,
                summary="",
                source_label=label or head or "다음카페 공식 공지",
            )
        )
        if len(records) >= limit:
            break
    return records


class DaumCafeAdapter(ApiAdapter):
    """다음카페 공개 게시판 여러 개(공지사항·업데이트 등)를 읽는 어댑터."""

    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        cafe_path: str,
        boards: list[DaumCafeBoard],
        site_base: str = SITE_BASE,
        mobile_base: str = MOBILE_BASE,
        fetcher=None,
        limit_per_source: int = 20,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.cafe_path = cafe_path
        self.boards = list(boards)
        self.site_base = site_base
        self.mobile_base = mobile_base.rstrip("/")
        # HTML 어댑터와 같이 텍스트를 돌려주는 fetcher 를 사용
        self.text_fetcher = fetcher or fetch_text

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        for board in self.boards:
            url = f"{self.mobile_base}/{self.cafe_path}/{board.fldid}"
            html = self.text_fetcher(url, encoding="utf-8")
            if not html:
                continue
            any_ok = True
            records.extend(
                parse_daum_cafe_articles(
                    html,
                    cafe_path=self.cafe_path,
                    site_base=self.site_base,
                    label=board.label,
                    limit=self.limit_per_source,
                )
            )
        return records, any_ok
