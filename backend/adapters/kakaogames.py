"""카카오게임즈 공식 게시판(web-api.kakaogame.com/supportreal) JSON API 어댑터.

공개 목록 API (로그인 불필요)
  공지: GET https://web-api.kakaogame.com/supportreal/v2/notice
          ?appId={appId}&country={country}&lang=ko&market=googlePlay&type=notice&cnt=10
        → {"noticeList": [{"seq", "title", "begin_time"(ISO UTC), ...}]}
  이벤트: GET https://web-api.kakaogame.com/supportreal/v2/event
          ?appId={appId}&country=KR&lang=ko&market=googlePlay&cnt=10
        → {"eventList": [{"seq", "title", "begin_time", "end_time", ...}]}
글 원문: https://bbs.kakaogames.com/{locale}/{appId}/notice/detail?id={seq}
         https://bbs.kakaogames.com/{locale}/{appId}/event/detail?id={seq}
"""
from __future__ import annotations

from .base import ApiAdapter, NoticeRecord, parse_datetime

SUPPORT_API = "https://web-api.kakaogame.com/supportreal/v2"


class KakaoGamesAdapter(ApiAdapter):
    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        app_id: str,
        locale: str = "ko",
        lang: str = "ko",
        notice_country: str = "en",
        event_country: str = "KR",
        include_notice: bool = True,
        include_event: bool = True,
        cnt: int = 10,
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
        self.app_id = str(app_id)
        self.locale = locale
        self.lang = lang
        self.notice_country = notice_country
        self.event_country = event_country
        self.include_notice = include_notice
        self.include_event = include_event
        self.cnt = cnt

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        records: list[NoticeRecord] = []
        any_ok = False
        base = f"https://bbs.kakaogames.com/{self.locale}/{self.app_id}"

        if self.include_notice:
            data = self.fetcher(
                f"{SUPPORT_API}/notice",
                {
                    "appId": self.app_id,
                    "country": self.notice_country,
                    "lang": self.lang,
                    "market": "googlePlay",
                    "type": "notice",
                    "cnt": self.cnt,
                },
            )
            items = data.get("noticeList") if isinstance(data, dict) else None
            if isinstance(items, list):
                any_ok = True
                for item in items[: self.limit_per_source]:
                    if not isinstance(item, dict):
                        continue
                    seq = item.get("seq")
                    title = item.get("title")
                    if seq is None or not title:
                        continue
                    records.append(
                        NoticeRecord(
                            title=str(title),
                            url=f"{base}/notice/detail?id={seq}",
                            published_at=parse_datetime(item.get("begin_time")),
                            source_label="카카오게임즈 공지",
                        )
                    )

        if self.include_event:
            data = self.fetcher(
                f"{SUPPORT_API}/event",
                {
                    "appId": self.app_id,
                    "country": self.event_country,
                    "lang": self.lang,
                    "market": "googlePlay",
                    "cnt": self.cnt,
                },
            )
            items = data.get("eventList") if isinstance(data, dict) else None
            if isinstance(items, list):
                any_ok = True
                for item in items[: self.limit_per_source]:
                    if not isinstance(item, dict):
                        continue
                    seq = item.get("seq")
                    title = item.get("title")
                    if seq is None or not title:
                        continue
                    records.append(
                        NoticeRecord(
                            title=str(title),
                            url=f"{base}/event/detail?id={seq}",
                            published_at=parse_datetime(item.get("begin_time")),
                            source_label="카카오게임즈 이벤트",
                        )
                    )

        return records, any_ok


class KakaoNewsApiAdapter(ApiAdapter):
    """카카오게임즈 개별 게임 사이트 내부 뉴스 API (예: 패스 오브 엑자일 2).

    GET https://poe2.kakaogames.com/internal-api/news?sort=new&limit=24&offset=0&include[]=relatedLanguages
    응답: {"data": [{"id", "title", "type", "createTime"(ISO), ...}], "meta": {"pagination": ...}}
    글 원문: https://poe2.kakaogames.com/kr/news/{id}
    """

    def __init__(
        self,
        *,
        game_id: str,
        game_name: str,
        barotem_id: str | None,
        news_url: str,
        site_base: str,
        view_path: str = "/kr/news/{id}",
        label: str = "공식 새소식",
        limit: int = 24,
        fetcher=None,
        limit_per_source: int = 30,
    ) -> None:
        super().__init__(
            game_id=game_id,
            game_name=game_name,
            barotem_id=barotem_id,
            fetcher=fetcher,
            limit_per_source=limit_per_source,
        )
        self.news_url = news_url
        self.site_base = site_base.rstrip("/")
        self.view_path = view_path
        self.label = label
        self.limit = limit

    def fetch_records(self) -> tuple[list[NoticeRecord], bool]:
        params = {
            "sort": "new",
            "limit": self.limit,
            "offset": 0,
            "include[]": "relatedLanguages",
        }
        data = self.fetcher(self.news_url, params)
        items = data.get("data") if isinstance(data, dict) else None
        if not isinstance(items, list):
            return [], False
        records: list[NoticeRecord] = []
        for item in items[: self.limit_per_source]:
            if not isinstance(item, dict):
                continue
            post_id = item.get("id")
            title = item.get("title")
            if post_id is None or not title:
                continue
            records.append(
                NoticeRecord(
                    title=str(title),
                    url=f"{self.site_base}{self.view_path.replace('{id}', str(post_id))}",
                    published_at=parse_datetime(item.get("createTime")),
                    source_label=self.label,
                )
            )
        return records, True
