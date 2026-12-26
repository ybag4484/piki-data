"""NCSoft 플레이nc 공식 게시판(api-community.plaync.com) JSON API 어댑터.

공개 목록 API (로그인 불필요)
  GET https://api-community.plaync.com/{service}/board/{board}/article/search/moreArticle
      ?isVote=true&moreSize=18&moreDirection=BEFORE&previousArticleId=0

응답: {"contentList": [{"id", "title", "summary", "timestamps": {"postedAt", ...}, ...}], ...}
글 원문: config.view_url_template (예: https://lineagem.plaync.com/board/notice/view?articleId={article_id})

service / board 조합 (2026-12-26 사이트 실제 요청에서 확인)
  리니지M       : lineagem / notice
  리니지 클래식  : linclassic / notice_ko
  아이온2       : aion2 / notice_ko
  리니지        : lineage1 / notice
"""
from __future__ import annotations

from .base import ApiAdapter, NoticeRecord, excerpt, parse_datetime, summary_bullets


class PlayNCBoardAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        service: str,
        board: str,
        view_url_template: str,
        label: str = "NC 공식 공지",
        more_size: int = 18,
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
        self.service = service
        self.board = board
        self.view_url_template = view_url_template
        self.label = label
        self.more_size = more_size

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        url = (
            f"https://api-community.plaync.com/{self.service}/board/{self.board}"
            "/article/search/moreArticle"
        )
        params = {
            "isVote": "true",
            "moreSize": self.more_size,
            "moreDirection": "BEFORE",
            "previousArticleId": 0,
        }
        data = self.fetcher(url, params)
        items = data.get("contentList") if isinstance(data, dict) else None
        if not isinstance(items, list):
            return [], False

        records: list[NoticeRecord] = []
        for item in items[: self.limit_per_source]:
            if not isinstance(item, dict):
                continue
            article_id = item.get("id")
            title = item.get("title")
            if not article_id or not title:
                continue
            ts = item.get("timestamps") if isinstance(item.get("timestamps"), dict) else {}
            published = parse_datetime(
                ts.get("postedAt") or ts.get("publishedAt") or ts.get("postDateTime")
            )
            summary = item.get("summary") or ""
            records.append(
                NoticeRecord(
                    title=str(title),
                    url=self.view_url_template.replace("{article_id}", str(article_id)),
                    published_at=published,
                    summary=excerpt(summary, 160),
                    bullets=summary_bullets(summary),
                    source_label=self.label,
                )
            )
        return records, True
