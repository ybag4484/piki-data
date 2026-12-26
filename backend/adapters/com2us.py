"""컴투스(제우스: 오만의 신) 공식 게시판 JSON API 어댑터.

공개 목록 API (zeus.com2us.com Next.js 사이트가 실제로 호출하는 주소)
  GET https://zeus.com2us.com/api/posts?boardId={boardId}&page=1&pageSize=12&limit=12&sortBy=latest
응답: {"data": {"items": [{"id", "publicId", "title", "content", "publish": {"publishAt"},
                            "createdAt", ...}]}, "meta": {...}}
글 원문: https://zeus.com2us.com/p/{publicId}
boardId: 1 = 공지사항(news/notice), 14 = 업데이트(news/update)
"""
from __future__ import annotations

from dataclasses import dataclass

from .base import ApiAdapter, NoticeRecord, excerpt, parse_datetime, summary_bullets

ZEUS_POSTS_API = "https://zeus.com2us.com/api/posts"


@dataclass(frozen=True)
class ZeusBoard:
    board_id: int
    label: str


class ZeusAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        boards: list[ZeusBoard],
        site_base: str = "https://zeus.com2us.com",
        fetcher=None,
        page_size: int = 12,
        limit_per_source: int = 12,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.boards = list(boards)
        self.site_base = site_base.rstrip("/")
        self.page_size = page_size

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        for board in self.boards:
            params = {
                "boardId": board.board_id,
                "page": 1,
                "pageSize": self.page_size,
                "limit": self.page_size,
                "sortBy": "latest",
            }
            data = self.fetcher(ZEUS_POSTS_API, params)
            payload = data.get("data") if isinstance(data, dict) else None
            items = payload.get("items") if isinstance(payload, dict) else None
            if not isinstance(items, list):
                continue
            any_ok = True
            for item in items[: self.limit_per_source]:
                if not isinstance(item, dict):
                    continue
                title = item.get("title")
                public_id = item.get("publicId")
                post_id = item.get("id")
                if not title or (public_id is None and post_id is None):
                    continue
                url = (
                    f"{self.site_base}/p/{public_id}"
                    if public_id
                    else f"{self.site_base}/p/{post_id}"
                )
                publish = item.get("publish") if isinstance(item.get("publish"), dict) else {}
                published = parse_datetime(publish.get("publishAt") or item.get("createdAt"))
                content = item.get("content") or ""
                records.append(
                    NoticeRecord(
                        title=str(title),
                        url=url,
                        published_at=published,
                        summary=excerpt(content, 160),
                        bullets=summary_bullets(content),
                        source_label=board.label,
                    )
                )
        return records, any_ok
