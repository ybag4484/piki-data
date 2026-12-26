"""넷마블 공식 포럼(forum.netmarble.com) 공지/이벤트 JSON API 어댑터.

공개 목록 API (로그인 불필요, 브라우저가 실제로 호출하는 주소)
  GET https://forum.netmarble.com/api/game/{gameCode}/official/forum/{forumId}/article/list
      ?rows=15&start=0&viewType=pv&menuSeq={menuSeq}&sort=NEW

응답: {"code": 0, "msg": "OK", "articleList": [{"id", "menuSeq", "title", "content", "regDate", ...}]}
글 원문: https://forum.netmarble.com/{sitePath}/view/{menuSeq}/{id}
"""
from __future__ import annotations

from dataclasses import dataclass

from .base import ApiAdapter, NoticeRecord, excerpt, parse_epoch_ms, summary_bullets

FORUM_BASE = "https://forum.netmarble.com"


@dataclass(frozen=True)
class ForumMenu:
    menu_seq: int
    label: str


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

    def article_list_url(self) -> str:
        return (
            f"{FORUM_BASE}/api/game/{self.game_code}/official/forum/"
            f"{self.forum_id}/article/list"
        )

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
            for item in items[: self.limit_per_source]:
                if not isinstance(item, dict):
                    continue
                article_id = item.get("id")
                title = item.get("title")
                if article_id is None or not title:
                    continue
                menu_seq = item.get("menuSeq") or menu.menu_seq
                content = item.get("content") or ""
                records.append(
                    NoticeRecord(
                        title=str(title),
                        url=f"{FORUM_BASE}/{self.site_path}/view/{menu_seq}/{article_id}",
                        published_at=parse_epoch_ms(item.get("regDate") or item.get("addDate")),
                        summary=excerpt(content, 160),
                        bullets=summary_bullets(content),
                        source_label=menu.label,
                    )
                )
        return records, any_ok
