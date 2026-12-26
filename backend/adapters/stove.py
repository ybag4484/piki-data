"""STOVE 공식 게시판(api.onstove.com cwms v3) JSON API 어댑터.

공개 목록 API (로그인 불필요)
  GET https://api.onstove.com/cwms/v3.0/article_group/BOARD/{board_seq}/article/list
      ?interaction_type_code=LIKE,DISLIKE,COMMENT,VIEW&content_yn=N&summary_yn=Y
      &sort_type_code=LATEST&headline_title_yn=Y&translation_yn=N&page=1&size=24

응답: {"code": 0, "message": "Success", "value": {"list": [
        {"article_id", "title", "summary", "create_datetime"(ms), ...}]}}
글 원문: https://page.onstove.com/{channel_path}/view/{article_id}
"""
from __future__ import annotations

from dataclasses import dataclass

from .base import ApiAdapter, NoticeRecord, excerpt, parse_epoch_ms, summary_bullets

STOVE_ARTICLE_API = "https://api.onstove.com/cwms/v3.0/article_group/BOARD/{board_seq}/article/list"


@dataclass(frozen=True)
class StoveBoard:
    board_seq: int
    label: str


class StoveBoardAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        channel_path: str,
        boards: list[StoveBoard],
        fetcher=None,
        page_size: int = 24,
        limit_per_source: int = 12,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.channel_path = channel_path.strip("/")
        self.boards = list(boards)
        self.page_size = page_size

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        for board in self.boards:
            url = STOVE_ARTICLE_API.format(board_seq=board.board_seq)
            params = {
                "interaction_type_code": "LIKE,DISLIKE,COMMENT,VIEW",
                "content_yn": "N",
                "summary_yn": "Y",
                "sort_type_code": "LATEST",
                "headline_title_yn": "Y",
                "translation_yn": "N",
                "page": 1,
                "size": self.page_size,
            }
            data = self.fetcher(url, params)
            if not isinstance(data, dict) or data.get("code") != 0:
                continue
            value = data.get("value")
            items = value.get("list") if isinstance(value, dict) else None
            if not isinstance(items, list):
                continue
            any_ok = True
            for item in items[: self.limit_per_source]:
                if not isinstance(item, dict):
                    continue
                article_id = item.get("article_id")
                title = item.get("title")
                if article_id is None or not title:
                    continue
                summary = item.get("summary") or ""
                records.append(
                    NoticeRecord(
                        title=str(title),
                        url=f"https://page.onstove.com/{self.channel_path}/view/{article_id}",
                        published_at=parse_epoch_ms(item.get("create_datetime")),
                        summary=excerpt(summary, 160),
                        bullets=summary_bullets(summary),
                        source_label=board.label,
                    )
                )
        return records, any_ok
