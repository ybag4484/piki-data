"""요약 정제(clean_summary_lines) · 선택형 무료 Gemini 요약 · 캐시/폴백 단위 테스트.

실행:
    python3 -m unittest discover -s backend/tests -v
(모든 테스트는 오프라인 — HTTP 는 mock 으로 대체)
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import scraper  # noqa: E402

DK_TITLE = "12/24 일상초월 쇼케이스 '도깨비전' 종합 안내"
DK_CURATED = [
    "1/6(수) 개선 4종: 도술 강화 통합(기존 재료 전량 반환), 비경 소탕 추가, 상점·재화 통폐합, 분신 소환(사냥 중 본체 다른 콘텐츠 가능)",
    "1월 일상초월 업데이트: 실패 없는 초월·경지, 융합 도술 12종, 신규 지역 귀수사, 4vs4 결투장, 낚시·채집·요리 생활 콘텐츠, 혼례",
    "2월~4월 로드맵: 2월 타바로 놀이터·흥부와 놀부·낙화의 전장 시즌2 / 3월 8인 카오스 레이드·로그라이크 던전 / 4월 배틀로얄·8개 문파 연합 대전",
    "쇼케이스 보상 & 일정: 12/30 점검 전 우편 선물 수령, 1/5 23:59까지 사전예약(설빔 의복·룰렛), 1/6 신규 서버 '금옥' 오픈",
]


def _alert(alert_id: str, kind: str = "live", title: str = "12/27 라이브 방송 안내", summary=None, **extra) -> dict:
    data = {
        "id": alert_id,
        "game": "로드나인",
        "kind": kind,
        "status": "예정",
        "tone": "amber",
        "title": title,
        "detail": "공식 게시판에서 감지된 새 글",
        "time": "12/27 20:00",
        "url": "https://example.com/1",
        "timestamp": "2026-12-27T20:00:00+09:00",
    }
    if summary is not None:
        data["summary"] = summary
    data.update(extra)
    return data


class CleanSummaryLinesTests(unittest.TestCase):
    def test_removes_greetings_and_boilerplate(self):
        lines = [
            "안녕하세요.",
            "다시, 낭만의 전장으로 RF 온라인 넥스트입니다.",
            "ALL CLASS MMORPG 로드나인 안녕하세요. 로드나인 운영팀입니다.",
            "자세한 내용은 아래에서 확인하실 수 있습니다.",
            "임시점검에 대해 안내 드립니다.",
            "리니지 클래식은 안정된 서비스를 제공하기 위해 매주 정기 점검을 진행하고 있습니다.",
            "로드나인 공지사항에서 감지된 새 글",
        ]
        self.assertEqual(
            scraper.clean_summary_lines(lines, title="[완료] 12월 23일(수) 정기 점검 안내", kind="maint"),
            [],
        )

    def test_removes_coupon_code_lines_only(self):
        lines = [
            "기존 서버 5종: LNONAIRNOW1 · LORDTOGETHER2 · MERRYXMASLORD3 · LORDNEWYEAR4 · THANKULORD4EVER5",
            "하칸 서버 5종: LNHKONAIRNOW1 · HKLORDTOGETHER2",
            "모든 쿠폰 사용 기한: 2026-12-26(토) 23:59까지",
            "1/6(수) 신규 서버 '금옥' 오픈 예정",
        ]
        cleaned = scraper.clean_summary_lines(lines, title="로드나잇 온에어 11화 · 라이브 쿠폰 10종 공개", kind="live")
        self.assertEqual(
            cleaned,
            [
                "모든 쿠폰 사용 기한: 2026-12-26(토) 23:59까지",
                "1/6(수) 신규 서버 '금옥' 오픈 예정",
            ],
        )

    def test_removes_title_repeat_and_slogan_and_fragment(self):
        lines = [
            "12/27 라이브 방송 안내",  # 제목 반복
            "12/27(일) 라이브 방송 안내 공개",  # 제목과 거의 같음
            "리니지M – UNBREAKABLE: 불굴의 의지",  # 영문 슬로건
            "강화로 인해 파괴된 장비 복구가 가능한 Ctrl+Z 쿠폰이",  # 조각(조사로 끝)
            "12/27 20:00부터 라이브 방송 시작, 신규 지역 '귀수사' 공개",  # 핵심
        ]
        cleaned = scraper.clean_summary_lines(lines, title="12/27 라이브 방송 안내", kind="live")
        self.assertEqual(cleaned, ["12/27 20:00부터 라이브 방송 시작, 신규 지역 '귀수사' 공개"])

    def test_keeps_curated_dokkaebi_four_lines(self):
        cleaned = scraper.clean_summary_lines(DK_CURATED, title=DK_TITLE, game="도깨비의세계", kind="live")
        self.assertEqual(cleaned, DK_CURATED)

    def test_empty_and_garbage_inputs(self):
        self.assertEqual(scraper.clean_summary_lines(None, title="t"), [])
        self.assertEqual(scraper.clean_summary_lines([], title="t"), [])
        self.assertEqual(scraper.clean_summary_lines(["--", "!!", "…", "ㅋ"], title="t"), [])
        self.assertEqual(scraper.clean_summary_lines("안녕하세요.\n\n운영팀입니다.", title="t"), [])

    def test_limits_items_and_dedupes(self):
        lines = [
            "1월 업데이트: 신규 지역 귀수사 추가",
            "1월 업데이트: 신규 지역 귀수사 추가",  # 중복
            "2월 로드맵: 8인 카오스 레이드 공개 예정",
            "3월 로드맵: 배틀로얄 모드 추가 예정",
            "4월 로드맵: 8개 문파 연합 대전 예정",
            "5월 로드맵: 다섯 번째 소식입니다 정리",
        ]
        cleaned = scraper.clean_summary_lines(lines, title="업데이트 로드맵", max_items=4)
        self.assertEqual(len(cleaned), 4)
        self.assertEqual(cleaned[0], "1월 업데이트: 신규 지역 귀수사 추가")


class GeminiParseTests(unittest.TestCase):
    def test_extract_json_array(self):
        self.assertEqual(scraper.extract_json_array('["a 줄입니다", "b 줄입니다"]'), ["a 줄입니다", "b 줄입니다"])
        self.assertEqual(
            scraper.extract_json_array('```json\n["1/6 개선: 도술 강화 통합", "1월 업데이트: 신규 지역"]\n```'),
            ["1/6 개선: 도술 강화 통합", "1월 업데이트: 신규 지역"],
        )
        self.assertIsNone(scraper.extract_json_array("설명만 있고 배열 없음"))
        self.assertIsNone(scraper.extract_json_array("[broken json"))
        self.assertIsNone(scraper.extract_json_array(None))
        self.assertIsNone(scraper.extract_json_array('{"a": 1}'))

    def test_prompt_rules(self):
        prompt = scraper.build_gemini_prompt(
            _alert("a1", "live", "라이브 방송 안내"), "기존 서버 5종: LNONAIRNOW1 · LORDTOGETHER2"
        )
        self.assertIn("쿠폰 코드", prompt)
        self.assertIn("절대 쓰지 마라", prompt)
        self.assertIn("인사말", prompt)
        self.assertIn("JSON", prompt)
        self.assertIn("제목: 라이브 방송 안내", prompt)

    def test_should_gemini_summarize(self):
        self.assertTrue(scraper.should_gemini_summarize(_alert("a", "live")))
        self.assertTrue(scraper.should_gemini_summarize(_alert("b", "maint", "[안내] 점검 연장 안내")))
        self.assertTrue(scraper.should_gemini_summarize(_alert("c", "maint", "12월 업데이트 점검 안내")))
        self.assertFalse(scraper.should_gemini_summarize(_alert("d", "maint", "12월 23일(수) 정기점검 안내")))
        self.assertFalse(scraper.should_gemini_summarize(_alert("e", "coupon", "새 쿠폰 공개")))

    def test_summarizer_calls_api_and_parses(self):
        calls: list[tuple] = []

        def fake_post(url, payload, headers, timeout):
            calls.append((url, payload, headers, timeout))
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '```json\n["1/6(수) 개선: 도술 강화 통합·비경 소탕", '
                                    '"1월 일상초월: 신규 지역 귀수사·4vs4 결투장"]\n```'
                                }
                            ]
                        }
                    }
                ]
            }

        g = scraper.GeminiSummarizer("test-key", model="gemini-2.5-flash", post_json=fake_post, max_calls=3)
        lines = g.summarize(_alert("a", "live"), "본문 내용 일부: 1/6 개선 4종 ...")
        self.assertEqual(
            lines,
            ["1/6(수) 개선: 도술 강화 통합·비경 소탕", "1월 일상초월: 신규 지역 귀수사·4vs4 결투장"],
        )
        self.assertEqual(g.calls, 1)
        url, payload, headers, _timeout = calls[0]
        self.assertIn("gemini-2.5-flash:generateContent", url)
        self.assertEqual(headers.get("x-goog-api-key"), "test-key")
        self.assertEqual(payload["generationConfig"]["responseMimeType"], "application/json")
        self.assertIn("본문 내용 일부", payload["contents"][0]["parts"][0]["text"])

    def test_summarizer_handles_errors_and_quota(self):
        def failing_post(*_args, **_kwargs):
            raise RuntimeError("429 Too Many Requests")

        g = scraper.GeminiSummarizer("test-key", post_json=failing_post, max_calls=2)
        self.assertIsNone(g.summarize(_alert("a"), "본문 내용" * 10))  # 예외 → None (폴백)
        self.assertIsNone(g.summarize(_alert("b"), "본문 내용" * 10))
        self.assertEqual(g.calls, 2)
        # max_calls 초과 → 호출하지 않음
        self.assertFalse(g.enabled())
        self.assertIsNone(g.summarize(_alert("c"), "본문 내용" * 10))
        self.assertEqual(g.calls, 2)

    def test_make_summarizer_env(self):
        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
            self.assertIsNone(scraper.make_gemini_summarizer())
        with mock.patch.dict(
            "os.environ", {"GEMINI_API_KEY": "k", "GEMINI_MODEL": "", "GEMINI_MAX_CALLS": "5"}, clear=False
        ):
            g = scraper.make_gemini_summarizer()
            self.assertIsNotNone(g)
            self.assertEqual(g.model, "gemini-3.6-flash")
            self.assertEqual(g.max_calls, 5)
        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": "k", "GEMINI_MODEL": "gemini-2.0-flash"}, clear=False):
            self.assertEqual(scraper.make_gemini_summarizer().model, "gemini-2.0-flash")


class RefineSummariesTests(unittest.TestCase):
    def test_cleans_dirty_and_blanks_empty(self):
        alerts = [
            _alert("a1", "maint", "12월 23일 정기점검 안내", ["안녕하세요.", "리니지M – UNBREAKABLE: 불굴의 의지"]),
            _alert("a2", "live", "12/27 라이브 방송 안내", ["12/27 20:00 라이브 방송 시작, 쿠폰 지급 예정"]),
        ]
        stats = scraper.refine_alert_summaries(alerts)
        self.assertEqual(alerts[0]["summary"], [])
        self.assertNotIn("summarySource", alerts[0])
        self.assertEqual(alerts[1]["summary"], ["12/27 20:00 라이브 방송 시작, 쿠폰 지급 예정"])
        self.assertEqual(alerts[1]["summarySource"], "rules")
        self.assertEqual(stats["rules"], 1)
        self.assertEqual(stats["empty"], 1)

    def test_curated_cache_never_overwritten_even_with_gemini(self):
        prev = {
            "dk-1": {
                "id": "dk-1",
                "summary": DK_CURATED,
                "summarySource": "curated",
            }
        }
        gemini = mock.Mock()
        gemini.enabled.return_value = True
        alerts = [_alert("dk-1", "live", DK_TITLE, ["안녕하세요.", "상시 쿠폰 3종 사용 가능"])]
        stats = scraper.refine_alert_summaries(alerts, prev_by_id=prev, gemini=gemini)
        self.assertEqual(alerts[0]["summary"], DK_CURATED)
        self.assertEqual(alerts[0]["summarySource"], "curated")
        self.assertEqual(stats["curated"], 1)
        gemini.summarize.assert_not_called()

    def test_gemini_cache_reused_without_new_call(self):
        prev = {
            "g-1": {
                "id": "g-1",
                "summary": ["1/6 개선: 도술 강화 통합", "1월 업데이트: 신규 지역 귀수사"],
                "summarySource": "gemini",
            }
        }
        gemini = mock.Mock()
        gemini.enabled.return_value = True
        alerts = [_alert("g-1", "live", "라이브 안내", ["안녕하세요.", "자세한 내용은 아래에서 확인"])]
        stats = scraper.refine_alert_summaries(alerts, prev_by_id=prev, gemini=gemini)
        self.assertEqual(alerts[0]["summarySource"], "gemini")
        self.assertEqual(alerts[0]["summary"], prev["g-1"]["summary"])
        self.assertEqual(stats["cached_gemini"], 1)
        gemini.summarize.assert_not_called()

    def test_gemini_used_for_live_and_falls_back_on_failure(self):
        gemini = mock.Mock()
        gemini.enabled.return_value = True
        gemini.summarize.return_value = ["1/6(수) 개선 4종: 도술 강화 통합·비경 소탕", "1월 일상초월: 신규 지역 귀수사 공개"]
        alerts = [_alert("live-1", "live", "12/24 쇼케이스 안내", ["안녕하세요.", "운영팀입니다."])]
        stats = scraper.refine_alert_summaries(alerts, gemini=gemini)
        self.assertEqual(alerts[0]["summarySource"], "gemini")
        self.assertEqual(len(alerts[0]["summary"]), 2)
        self.assertEqual(stats["gemini"], 1)
        gemini.summarize.assert_called_once()

        # Gemini 실패 → 규칙 정제 결과 유지
        gemini2 = mock.Mock()
        gemini2.enabled.return_value = True
        gemini2.summarize.return_value = None
        alerts2 = [_alert("live-2", "live", "12/27 라이브 안내", ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])]
        stats2 = scraper.refine_alert_summaries(alerts2, gemini=gemini2)
        self.assertEqual(alerts2[0]["summary"], ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])
        self.assertEqual(alerts2[0]["summarySource"], "rules")
        self.assertEqual(stats2["gemini_failed"], 1)

        # Gemini 출력도 인사말·쿠폰 코드·제목 반복이면 규칙 정제로 걸러짐
        gemini3 = mock.Mock()
        gemini3.enabled.return_value = True
        gemini3.summarize.return_value = ["안녕하세요.", "쿠폰 코드: LNONAIRNOW1 · LORDTOGETHER2", "12/27 라이브 안내"]
        alerts3 = [_alert("live-3", "live", "12/27 라이브 안내", ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])]
        scraper.refine_alert_summaries(alerts3, gemini=gemini3)
        self.assertEqual(alerts3[0]["summarySource"], "rules")
        self.assertEqual(alerts3[0]["summary"], ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])

    def test_coupon_alerts_never_sent_to_gemini(self):
        gemini = mock.Mock()
        gemini.enabled.return_value = True
        alerts = [_alert("c-1", "coupon", "새 쿠폰 공개 안내", ["새 쿠폰 코드가 공개되었습니다 사용해 보세요"])]
        scraper.refine_alert_summaries(alerts, gemini=gemini)
        gemini.summarize.assert_not_called()

    def test_no_summary_key_stays_absent(self):
        alerts = [_alert("plain-1", "maint", "12월 23일 정기점검 안내")]
        scraper.refine_alert_summaries(alerts)
        self.assertNotIn("summary", alerts[0])


class CleanExportFileTests(unittest.TestCase):
    def test_clean_export_file_keeps_curated_and_cleans_others(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "alerts.json"
            doc = {
                "generatedAt": "2026-12-26T21:00:00+09:00",
                "alerts": [
                    _alert("dk-1", "live", DK_TITLE, DK_CURATED, summarySource="curated"),
                    _alert("dirty-1", "coupon", "12월 30일 Ctrl+Z 쿠폰 안내", ["안녕하세요.", "다시, 낭만의 전장으로 RF 온라인 넥스트입니다."]),
                    _alert("good-1", "live", "12/27 라이브 안내", ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"]),
                ],
            }
            path.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
            res = scraper.clean_export_file(path)
            self.assertTrue(res["ok"])
            self.assertTrue(res["changed"])
            after = json.loads(path.read_text(encoding="utf-8"))
            by_id = {a["id"]: a for a in after["alerts"]}
            self.assertEqual(by_id["dk-1"]["summary"], DK_CURATED)
            self.assertEqual(by_id["dk-1"]["summarySource"], "curated")
            self.assertEqual(by_id["dirty-1"]["summary"], [])
            self.assertEqual(by_id["good-1"]["summary"], ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])
            self.assertEqual(by_id["good-1"]["summarySource"], "rules")
            # 두 번째 실행은 변경 없음 (멱등)
            res2 = scraper.clean_export_file(path)
            self.assertFalse(res2["changed"])


class RunScrapeSummaryIntegrationTests(unittest.TestCase):
    def test_run_scrape_uses_gemini_then_caches_on_next_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            per_game = [{"id": "l9", "name": "로드나인", "fetched": True, "scanned": 1, "candidates": 1, "notice": 1, "samples": []}]
            live_alert = _alert("live-new", "live", "12/27 라이브 방송 예고", ["안녕하세요.", "운영팀입니다."])
            live_alert["detail"] = "12/27(일) 20:00 라이브 방송에서 신규 지역 귀수사와 4vs4 결투장을 공개합니다."

            calls = {"n": 0}

            def fake_post(url, payload, headers, timeout):
                calls["n"] += 1
                return {
                    "candidates": [
                        {"content": {"parts": [{"text": '["12/27 20:00 라이브: 신규 지역 귀수사·4vs4 결투장 공개"]'}]}}
                    ]
                }

            fake_summarizer = scraper.GeminiSummarizer("test-key", post_json=fake_post, max_calls=5)
            with mock.patch.object(scraper, "collect_from_adapters", return_value=([live_alert], [], 1, 1, per_game)), \
                 mock.patch.object(scraper, "notify_fcm_new_alerts", return_value={"ok": True, "sent": 0}), \
                 mock.patch.object(scraper, "make_gemini_summarizer", return_value=fake_summarizer):
                # 기준선 파일 없음 → 푸시는 skip 되지만 요약/Gemini 는 동작
                scraper.run_scrape(export_dir=export_dir, send_push=True)

            written = json.loads((export_dir / "alerts.json").read_text(encoding="utf-8"))
            entry = next(a for a in written["alerts"] if a["id"] == "live-new")
            self.assertEqual(entry["summary"], ["12/27 20:00 라이브: 신규 지역 귀수사·4vs4 결투장 공개"])
            self.assertEqual(entry["summarySource"], "gemini")
            self.assertEqual(calls["n"], 1)

            # 두 번째 실행: 같은 알림은 gemini 캐시 재사용 → HTTP 호출 없음
            live_again = _alert("live-new", "live", "12/27 라이브 방송 예고", ["안녕하세요.", "운영팀입니다."])
            live_again["detail"] = live_alert["detail"]
            fake_summarizer.calls = 0
            with mock.patch.object(scraper, "collect_from_adapters", return_value=([live_again], [], 1, 1, per_game)), \
                 mock.patch.object(scraper, "notify_fcm_new_alerts", return_value={"ok": True, "sent": 0}), \
                 mock.patch.object(scraper, "make_gemini_summarizer", return_value=fake_summarizer):
                result = scraper.run_scrape(export_dir=export_dir, send_push=True)
            self.assertEqual(calls["n"], 1)
            self.assertEqual(fake_summarizer.calls, 0)
            self.assertEqual(result.summary_stats.get("cached_gemini"), 1)

    def test_run_scrape_falls_back_to_rules_when_gemini_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            per_game = [{"id": "l9", "name": "로드나인", "fetched": True, "scanned": 1, "candidates": 1, "notice": 1, "samples": []}]
            live_alert = _alert("live-fb", "live", "12/27 라이브 방송 예고", ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])

            def boom(*_args, **_kwargs):
                raise OSError("network down")

            failing = scraper.GeminiSummarizer("test-key", post_json=boom, max_calls=5)
            with mock.patch.object(scraper, "collect_from_adapters", return_value=([live_alert], [], 1, 1, per_game)), \
                 mock.patch.object(scraper, "notify_fcm_new_alerts", return_value={"ok": True, "sent": 0}), \
                 mock.patch.object(scraper, "make_gemini_summarizer", return_value=failing):
                result = scraper.run_scrape(export_dir=export_dir, send_push=True)

            written = json.loads((export_dir / "alerts.json").read_text(encoding="utf-8"))
            entry = next(a for a in written["alerts"] if a["id"] == "live-fb")
            self.assertEqual(entry["summary"], ["12/27 20:00 라이브 방송 시작, 신규 콘텐츠 공개"])
            self.assertEqual(entry["summarySource"], "rules")
            self.assertEqual(result.summary_stats.get("gemini_failed"), 1)


if __name__ == "__main__":
    unittest.main()
