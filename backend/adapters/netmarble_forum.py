"""넷마블 공식 포럼(forum.netmarble.com) 공지/이벤트 JSON API 어댑터.

공개 목록 API (로그인 불필요, 브라우저가 실제로 호출하는 주소)
  GET https://forum.netmarble.com/api/game/{gameCode}/official/forum/{forumId}/article/list
      ?rows=15&start=0&viewType=pv&menuSeq={menuSeq}&sort=NEW

응답: {"code": 0, "msg": "OK", "articleList": [{"id", "menuSeq", "title", "content", "regDate", ...}]}
글 원문: https://forum.netmarble.com/{sitePath}/view/{menuSeq}/{id}

본문 상세 API (개발자 노트처럼 목록 content 가 짧게 잘려 오는 게시판 보강용)
  GET https://forum.netmarble.com/api/game/{gameCode}/official/forum/{forumId}/article/{id}?menuSeq={menuSeq}
  → {"code": 0, "article": {"id", "title", "content": "<전체 HTML 본문>", "regDate", ...}}

`fetch_detail=True` 인 메뉴(예: RF온라인 넥스트 개발자 노트 menuSeq=27)는 최신 글부터
`detail_limit` 건(기본 1건)만 상세 API로 본문을 보강해, 목록 미리보기에 보이지 않는 쿠폰
코드를 놓치지 않습니다. 요청 수는 메뉴당 `detail_limit` 건으로 제한되며, 오래된 개발자
노트의 기한 지난 쿠폰이 쿠폰함에 섞이지 않도록 기본은 최신 1건만 확인합니다.
"""
from __future__ import annotations

from dataclasses import dataclass

from .base import (
    ApiAdapter,
    NoticeRecord,
    classify_kind,
    clean_text,
    excerpt,
    extract_coupon_codes,
    parse_epoch_ms,
    summary_bullets,
)

FORUM_BASE = "https://forum.netmarble.com"


@dataclass(frozen=True)
class ForumMenu:
    menu_seq: int
    label: str
    # True 면 최근 글의 상세 API(article/{id})로 전체 본문을 읽어 쿠폰 코드까지 확인
    fetch_detail: bool = False


class NetmarbleForumAdapter(ApiAdapter):
    """게임 하나의 넷마블 공식 포럼 게시판 여러 개를 읽는 어댑터."""

    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        game_code: str,
        forum_id: str,
        site_path: str,
        menus: list[ForumMenu],
        fetcher=None,
        rows: int = 15,
        limit_per_source: int = 12,
        detail_limit: int = 1,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.game_code = game_code
        self.forum_id = forum_id
        self.site_path = site_path
        self.menus = list(menus)
        self.rows = rows
        self.detail_limit = max(0, int(detail_limit))

    def article_list_url(self) -> str:
        return (
            f"{FORUM_BASE}/api/game/{self.game_code}/official/forum/"
            f"{self.forum_id}/article/list"
        )

    def article_detail_url(self, article_id) -> str:
        return (
            f"{FORUM_BASE}/api/game/{self.game_code}/official/forum/"
            f"{self.forum_id}/article/{article_id}"
        )

    def _fetch_detail_content(self, article_id, menu_seq: int) -> str:
        """상세 API 로 글 전체 본문(HTML)을 읽습니다. 실패 시 빈 문자열."""
        data = self.fetcher(self.article_detail_url(article_id), {"menuSeq": menu_seq})
        if not isinstance(data, dict) or data.get("code") != 0:
            return ""
        article = data.get("article")
        if not isinstance(article, dict):
            return ""
        content = article.get("content")
        return str(content) if content else ""

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        url = self.article_list_url()
        for menu in self.menus:
            params = {
                "rows": self.rows,
                "start": 0,
                "viewType": "pv",
                "menuSeq": menu.menu_seq,
                "sort": "NEW",
            }
            data = self.fetcher(url, params)
            if not isinstance(data, dict) or data.get("code") != 0:
                continue
            items = data.get("articleList")
            if not isinstance(items, list):
                continue
            any_ok = True
            for idx, item in enumerate(items[: self.limit_per_source]):
                if not isinstance(item, dict):
                    continue
                article_id = item.get("id")
                title = item.get("title")
                if article_id is None or not title:
                    continue
                menu_seq = item.get("menuSeq") or menu.menu_seq
                content = item.get("content") or ""

                # 목록 content 는 앞부분만 잘려 오는 게시판(개발자 노트 등)은 최근 글 본문을 상세 API로 보강
                detail_loaded = False
                if menu.fetch_detail and idx < self.detail_limit:
                    detail_content = self._fetch_detail_content(article_id, menu_seq)
                    if detail_content:
                        content = detail_content
                        detail_loaded = True

                codes = extract_coupon_codes(clean_text(content)) if detail_loaded else []
                summary = excerpt(content, 160)
                if codes:
                    code_line = f"쿠폰 코드: {', '.join(codes)}"
                    rest = excerpt(content, max(30, 160 - len(code_line) - 3))
                    summary = f"{code_line} · {rest}" if rest else code_line

                # 제목에 키워드가 없어도 본문에 쿠폰 코드가 있으면 쿠폰 알림으로 분류
                kind_override = "coupon" if codes and classify_kind(title) == "notice" else None

                records.append(
                    NoticeRecord(
                        title=str(title),
                        url=f"{FORUM_BASE}/{self.site_path}/view/{menu_seq}/{article_id}",
                        published_at=parse_epoch_ms(item.get("regDate") or item.get("addDate")),
                        summary=summary,
                        bullets=summary_bullets(content),
                        source_label=menu.label,
                        kind=kind_override,
                    )
                )
        return records, any_ok
