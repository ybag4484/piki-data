"""게임 레지스트리 + 플랫폼 어댑터(JSON/HTML) 오프라인 단위 테스트."""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from adapters import registry as reg  # noqa: E402
from adapters.com2us import ZeusAdapter, ZeusBoard  # noqa: E402
from adapters.daum_cafe import (  # noqa: E402
    DaumCafeAdapter,
    DaumCafeBoard,
    parse_daum_cafe_articles,
)
from adapters.html_board import (  # noqa: E402
    HtmlBoardAdapter,
    HtmlPage,
    parse_html_board,
    parse_mapleland_rsc,
)
from adapters.kakaogames import KakaoGamesAdapter, KakaoNewsApiAdapter  # noqa: E402
from adapters.netmarble_forum import ForumMenu, NetmarbleForumAdapter  # noqa: E402
from adapters.plaync import PlayNCBoardAdapter  # noqa: E402
from adapters.stove import StoveBoard, StoveBoardAdapter  # noqa: E402
import scraper  # noqa: E402


class RegistryTests(unittest.TestCase):
    def test_registry_has_expected_unique_games(self):
        games = reg.list_games()
        self.assertEqual(len(games), 31)
        ids = [g["id"] for g in games]
        self.assertEqual(len(ids), len(set(ids)))
        statuses = reg.registry_summary()
        self.assertEqual(sum(statuses.values()), 31)
        for status in statuses:
            self.assertIn(status, ("live", "partial", "blocked", "pending"))
        self.assertGreaterEqual(statuses.get("live", 0), 15)

    def test_eclipse_stove_entry_is_live(self):
        game = reg.get_game("eclipse")
        self.assertIsNotNone(game)
        self.assertEqual(game["name"], "이클립스:더 어웨이크닝")
        self.assertEqual(game["barotem_id"], "4076")
        self.assertEqual(game["platform"], "stove")
        self.assertEqual(game["status"], "live")
        board_seqs = [b["board_seq"] for b in game["config"]["boards"]]
        self.assertEqual(board_seqs, [146438, 146439, 146698, 148603])
        adapter = reg.build_adapter(game)
        self.assertIsNotNone(adapter)
        self.assertEqual(adapter.channel_path, "eclipse/kr")

    def test_every_game_has_required_metadata(self):
        for game in reg.list_games():
            for key in ("id", "name", "rank_source", "platform", "official_url", "endpoint", "status"):
                self.assertIn(key, game, game.get("id"))
            self.assertIn(game["rank_source"], ("바로템", "아이템매니아", "둘 다", "초기 5종(사용자 선택)"))
            if game["status"] in ("live", "partial"):
                self.assertTrue(game.get("endpoint"), game["id"])
                self.assertTrue(game.get("official_url"), game["id"])
                adapter = reg.build_adapter(game)
                self.assertIsNotNone(adapter, game["id"])
                self.assertTrue(hasattr(adapter, "fetch_with_status"))
                self.assertEqual(adapter.game_id, game["id"])
            else:
                self.assertIsNone(reg.build_adapter(game), game["id"])

    def test_selection_contains_barotem_hot10_and_initial_five(self):
        games = {g["id"]: g for g in reg.list_games()}
        hot = [g for g in games.values() if g.get("barotem_hot_rank")]
        self.assertEqual(sorted(g["barotem_hot_rank"] for g in hot), list(range(1, 11)))
        for gid in ("sol-enchant", "roadnine", "rf-next", "zeus", "dokkaebi"):
            self.assertIn(gid, games)
            self.assertIn(games[gid]["status"], ("live", "partial"))

    def test_active_adapters_respect_registry_filter(self):
        ids = ["sol-enchant", "roadnine"]
        adapters = reg.get_adapters(ids)
        self.assertEqual(sorted(a.game_id for a in adapters), sorted(ids))
        all_active = reg.get_adapters()
        self.assertEqual(
            len(all_active),
            len([g for g in reg.list_games() if g["status"] in ("live", "partial")]),
        )


class FakeFetcher:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def __call__(self, url, params=None):
        self.calls.append((url, params or {}))
        for key, value in self.responses.items():
            if key in url:
                return value(params if callable(value) else params) if callable(value) else value
        return None


class JsonAdapterTests(unittest.TestCase):
    def test_netmarble_forum_adapter(self):
        payload = {
            "code": 0,
            "articleList": [
                {
                    "id": 101,
                    "menuSeq": 2,
                    "title": "[공지] 12월 30일(수) 정기점검 예정 안내",
                    "content": "안녕하세요.\n\n점검 일정을 안내합니다.",
                    "regDate": 1798266600000,
                },
                {
                    "id": 102,
                    "menuSeq": 2,
                    "title": "운영 정책 안내",
                    "content": "일반 공지",
                    "regDate": 1798266500000,
                },
            ],
        }
        fetcher = FakeFetcher({"article/list": payload})
        adapter = NetmarbleForumAdapter(
            game_id="sol-enchant",
            game_name="SOL:enchant",
            barotem_id="3967",
            game_code="sol",
            forum_id="sol",
            site_path="sol",
            menus=[ForumMenu(2, "공지사항")],
            fetcher=fetcher,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        alert = alerts[0]
        self.assertEqual(alert.kind, "maint")
        self.assertEqual(alert.url, "https://forum.netmarble.com/sol/view/2/101")
        self.assertTrue(alert.timestamp.endswith("+09:00"))
        self.assertTrue(alert.time)
        self.assertEqual(alert.barotem_id, "3967")
        self.assertEqual(adapter.last_stats["notice"], 1)

    def test_netmarble_forum_detail_fetch_extracts_coupon_from_dev_note(self):
        list_payload = {
            "code": 0,
            "articleList": [
                {
                    "id": 23358,
                    "menuSeq": 27,
                    "title": "[RF 온라인 넥스트] 개발자 노트 #19",
                    # 목록 API 는 앞부분만 잘린 미리보기만 내려줌 (쿠폰 코드 없음)
                    "content": "안녕하세요, RF 온라인 넥스트 개발실입니다. ... 12월 업데이트 소식을 지금 ...",
                    "regDate": 1796284806906,
                },
                {
                    "id": 23185,
                    "menuSeq": 27,
                    "title": "[RF 온라인 넥스트] 홍PD의 개발 노트#10",
                    "content": "미리보기만 있는 글",
                    "regDate": 1794475817265,
                },
            ],
        }
        detail_payload = {
            "code": 0,
            "article": {
                "id": 23358,
                "menuSeq": 27,
                "title": "[RF 온라인 넥스트] 개발자 노트 #19",
                "content": "<p>개발자 노트 본문</p><table><tr><td>XMAS2026</td><td>5,000,000 크레딧</td></tr></table>",
            },
        }
        fetcher = FakeFetcher(
            {
                "article/23358": detail_payload,
                "article/list": list_payload,
            }
        )
        adapter = NetmarbleForumAdapter(
            game_id="rf-next",
            game_name="RF온라인 넥스트",
            barotem_id="3614",
            game_code="rfnext",
            forum_id="rfonlinenext",
            site_path="rfonlinenext",
            menus=[ForumMenu(27, "넷마블 공식 포럼 개발자 노트", fetch_detail=True)],
            fetcher=fetcher,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        # 기본 detail_limit=1: 2번째 글은 상세 조회 대상이 아니고 제목에 키워드도 없어 notice 로 제외됨
        self.assertEqual(len(alerts), 1)
        alert = alerts[0]
        self.assertEqual(alert.kind, "coupon")
        self.assertEqual(alert.url, "https://forum.netmarble.com/rfonlinenext/view/27/23358")
        self.assertIn("XMAS2026", alert.detail)
        # 요청 수 제한: 목록 1회 + 상세는 기본 detail_limit(1)건만
        detail_calls = [c for c in fetcher.calls if "/article/23358" in c[0]]
        self.assertEqual(len(detail_calls), 1)
        self.assertEqual(detail_calls[0][1].get("menuSeq"), 27)
        self.assertEqual(len(fetcher.calls), 2)
        # 추출된 쿠폰이 쿠폰함 후보(coupons_from_alerts)로 이어짐
        coupons = scraper.coupons_from_alerts([alert.to_dict()])
        self.assertEqual([c["code"] for c in coupons], ["XMAS2026"])

    def test_netmarble_forum_without_detail_flag_skips_detail_calls(self):
        payload = {
            "code": 0,
            "articleList": [
                {
                    "id": 23358,
                    "menuSeq": 27,
                    "title": "[RF 온라인 넥스트] 개발자 노트 #19",
                    "content": "미리보기만 있는 글",
                    "regDate": 1796284806906,
                }
            ],
        }
        fetcher = FakeFetcher({"article/list": payload})
        adapter = NetmarbleForumAdapter(
            game_id="rf-next",
            game_name="RF온라인 넥스트",
            barotem_id="3614",
            game_code="rfnext",
            forum_id="rfonlinenext",
            site_path="rfonlinenext",
            menus=[ForumMenu(27, "넷마블 공식 포럼 개발자 노트")],
            fetcher=fetcher,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(alerts, [])
        self.assertEqual(len(fetcher.calls), 1)

    def test_stove_board_adapter(self):
        payload = {
            "code": 0,
            "value": {
                "list": [
                    {
                        "article_id": "14692622",
                        "title": "‘로드나잇 온에어 11화’ 라이브 쿠폰 지급 안내",
                        "summary": "라이브 방송 쿠폰 안내입니다.",
                        "create_datetime": 1798027103145,
                    }
                ]
            },
        }
        adapter = StoveBoardAdapter(
            game_id="roadnine",
            game_name="로드나인",
            barotem_id="3484",
            channel_path="l9/global",
            boards=[StoveBoard(128074, "STOVE 공지")],
            fetcher=FakeFetcher({"article_group": payload}),
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0].kind, "live")
        self.assertEqual(alerts[0].url, "https://page.onstove.com/l9/global/view/14692622")

    def test_kakaogames_adapter_notice_and_event(self):
        responses = {
            "/v2/notice": {
                "noticeList": [
                    {
                        "seq": 8360,
                        "title": "12월 24일(목) 일상초월 쇼케이스 ‘도깨비전’ 종합 안내",
                        "begin_time": "2026-12-24T10:35:00.000Z",
                    }
                ]
            },
            "/v2/event": {
                "eventList": [
                    {
                        "seq": 3959,
                        "title": "쇼케이스 기념 특별 선물",
                        "begin_time": "2026-12-24T09:00:00.000Z",
                    }
                ]
            },
        }
        adapter = KakaoGamesAdapter(
            game_id="dokkaebi",
            game_name="도깨비의세계",
            barotem_id="4112",
            app_id="1329429",
            fetcher=FakeFetcher(responses),
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 2)
        self.assertEqual({a.kind for a in alerts}, {"live"})
        urls = {a.url for a in alerts}
        self.assertIn("https://bbs.kakaogames.com/ko/1329429/notice/detail?id=8360", urls)
        self.assertIn("https://bbs.kakaogames.com/ko/1329429/event/detail?id=3959", urls)

    def test_plaync_adapter(self):
        payload = {
            "contentList": [
                {
                    "id": "abc123",
                    "title": "[안내][완료] 12월 23일(수) 리니지M 정기점검 안내",
                    "summary": "리니지M 정기점검 안내입니다.",
                    "timestamps": {"postedAt": "2026-12-22T06:00:00.000Z"},
                }
            ]
        }
        adapter = PlayNCBoardAdapter(
            game_id="lineage-m",
            game_name="리니지M",
            barotem_id="1",
            service="lineagem",
            board="notice",
            view_url_template="https://lineagem.plaync.com/board/notice/view?articleId={article_id}",
            fetcher=FakeFetcher({"api-community": payload}),
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0].kind, "maint")
        self.assertEqual(
            alerts[0].url,
            "https://lineagem.plaync.com/board/notice/view?articleId=abc123",
        )

    def test_zeus_adapter(self):
        payload = {
            "data": {
                "items": [
                    {
                        "id": 16651,
                        "publicId": "47d0e1f2",
                        "title": "12월 23일(수) 업데이트 점검 안내 (완료)",
                        "content": "<p>점검 안내 본문</p>",
                        "publish": {"publishAt": "2026-12-21T18:00:00+09:00"},
                    }
                ]
            }
        }
        adapter = ZeusAdapter(
            game_id="zeus",
            game_name="제우스:오만의 신",
            barotem_id="4075",
            boards=[ZeusBoard(1, "공지사항")],
            fetcher=FakeFetcher({"api/posts": payload}),
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0].url, "https://zeus.com2us.com/p/47d0e1f2")
        self.assertEqual(alerts[0].status, "완료")

    def test_kakao_news_api_adapter(self):
        payload = {
            "data": [
                {
                    "id": 23618,
                    "title": "[완료] 12월 24일(목) 서비스 점검 안내",
                    "createTime": "2026-12-23T09:27:00+00:00",
                }
            ]
        }
        adapter = KakaoNewsApiAdapter(
            game_id="poe2",
            game_name="패스 오브 엑자일 2",
            barotem_id="3580",
            news_url="https://poe2.kakaogames.com/internal-api/news",
            site_base="https://poe2.kakaogames.com",
            fetcher=FakeFetcher({"internal-api": payload}),
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0].url, "https://poe2.kakaogames.com/kr/news/23618")
        self.assertEqual(alerts[0].kind, "maint")


class DaumCafeTests(unittest.TestCase):
    SAMPLE_HTML = """
    <script>
      var articles = [];
      articles.push({
        dataid: 2037,
        fldid: "CT9G",
        title: "12/23(수) 정기 점검 완료 안내",
        viewCount: Number("2821"),
        writerNickname: "CM토르",
        articleElapsedTime: "26.12.23",
        headCont: "공지사항",
        bbsDepth: "000Wrzzzzzzzzzzzzzzzzzzzzzzzzz"
      });
      articles.push({
        dataid: 2026,
        fldid: "CT9G",
        title: "오딘의 복구 쿠폰 3종 깜짝 추가 선물 안내",
        viewCount: Number("12000"),
        writerNickname: "CM토르",
        articleElapsedTime: "26.12.16",
        headCont: "공지사항"
      });
      articles.push({
        dataid: 2039,
        fldid: "CT9G",
        title: "클래스 변경 시즌 16 안내",
        articleElapsedTime: "26.12.23",
        headCont: "공지사항"
      });
    </script>
    """

    def test_parse_daum_cafe_articles(self):
        records = parse_daum_cafe_articles(self.SAMPLE_HTML, cafe_path="odin")
        self.assertEqual(len(records), 3)
        self.assertEqual(records[0].title, "12/23(수) 정기 점검 완료 안내")
        self.assertEqual(records[0].url, "https://cafe.daum.net/odin/CT9G/2037")
        self.assertEqual(records[0].published_at.year, 2026)
        self.assertEqual(records[0].published_at.month, 12)
        self.assertEqual(records[0].published_at.day, 23)

    def test_daum_cafe_adapter_filters_actionable(self):
        adapter = DaumCafeAdapter(
            game_id="odin",
            game_name="오딘: 발할라 라이징",
            barotem_id="2958",
            cafe_path="odin",
            boards=[DaumCafeBoard("CT9G", "오딘 다음카페 공지사항")],
            fetcher=lambda url, encoding=None: self.SAMPLE_HTML,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual({a.kind for a in alerts}, {"maint", "coupon"})
        self.assertEqual(len(alerts), 2)
        self.assertEqual(alerts[0].url, "https://cafe.daum.net/odin/CT9G/2037")
        self.assertEqual(alerts[0].status, "완료")
        self.assertEqual(alerts[0].barotem_id, "2958")
        self.assertEqual(adapter.last_stats["notice"], 1)

class HtmlBoardTests(unittest.TestCase):
    def setUp(self):
        try:
            import bs4  # noqa: F401
        except Exception:
            self.skipTest("beautifulsoup4 미설치")

    def test_parse_link_list_html(self):
        html = """
        <div class="news_board"><ul>
          <li><p><a href="/News/Notice/All/150706"><span>[점검완료] 12/23(수) 서버점검</span></a></p>
              <div class="heart_date"><dd>2026.12.23</dd></div></li>
          <li><p><a href="/News/Notice/All/150701"><span>운영 정책 안내</span></a></p>
              <div class="heart_date"><dd>2026.12.22</dd></div></li>
        </ul></div>
        """
        cfg = {
            "item_selector": "div.news_board > ul > li",
            "link_selector": "a[href]",
            "link_regex": "/News/Notice/All/\\d+",
            "title_selector": "span",
            "date_selector": ".heart_date",
            "date_regex": "20\\d{2}\\.\\d{2}\\.\\d{2}",
        }
        records = parse_html_board(html, "https://maplestory.nexon.com/News/Notice", cfg)
        self.assertEqual(len(records), 2)
        self.assertEqual(records[0].url, "https://maplestory.nexon.com/News/Notice/All/150706")
        self.assertEqual(records[0].title, "[점검완료] 12/23(수) 서버점검")
        self.assertEqual(records[0].published_at.year, 2026)

    def test_parse_onclick_rows(self):
        html = """
        <table><tbody>
          <tr onclick="goView(150690, 1, 94227, ''); return false;">
            <td class="cate">[공지]</td><td class="tit"><a>12/23(수) 서든어택 정기점검 안내</a></td>
            <td class="date">2026-12-21</td></tr>
        </tbody></table>
        """
        cfg = {
            "item_selector": "tr[onclick]",
            "onclick_regex": "goView\\((\\d+)",
            "url_template": "https://notice.nexon.com/Notice/NoticeView?sn={1}",
            "title_selector": "td.tit",
            "date_selector": "td.date",
            "date_regex": "20\\d{2}-\\d{2}-\\d{2}",
        }
        records = parse_html_board(
            html, "https://notice.nexon.com/Notice/NoticeList?maskgamecode=94227", cfg
        )
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].url, "https://notice.nexon.com/Notice/NoticeView?sn=150690")
        self.assertEqual(records[0].title, "12/23(수) 서든어택 정기점검 안내")
        self.assertEqual(records[0].published_at.month, 12)

    def test_html_board_adapter_uses_fetcher(self):
        html = '<ul><li><a href="/board/1/10">[안내] 12/23 점검 안내</a></li></ul>'
        adapter = HtmlBoardAdapter(
            game_id="demo",
            game_name="데모",
            barotem_id=None,
            pages=[HtmlPage("https://cpbv-community.com2us.com/", "공식 커뮤니티")],
            config={
                "item_selector": "ul > li",
                "link_regex": "/board/1/\\d+",
            },
            fetcher=lambda url, encoding=None: html,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0].kind, "maint")
        self.assertEqual(alerts[0].url, "https://cpbv-community.com2us.com/board/1/10")

    def test_parse_mapleland_rsc(self):
        html = (
            '<script>self.__next_f.push([1,"{\\"posts\\":['
            '{\\"id\\":1962,\\"documentId\\":\\"wt8elk9nvjtpvwg8hpg57epz\\",'
            '\\"title\\":\\"2026년 12월 24일(목) 무중단 배포 안내\\",\\"category\\":\\"점검\\",'
            '\\"views\\":7353,\\"createdAt\\":\\"2026-12-24\\"}]}"])</script>'
        )
        records = parse_mapleland_rsc(html)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].title, "2026년 12월 24일(목) 무중단 배포 안내")
        self.assertEqual(
            records[0].url, "https://maple.land/board/notices/wt8elk9nvjtpvwg8hpg57epz"
        )

    def test_registry_html_configs_build(self):
        for game in reg.list_games():
            if game["status"] in ("live", "partial"):
                adapter = reg.build_adapter(game)
                self.assertIsNotNone(adapter)


if __name__ == "__main__":
    unittest.main()
