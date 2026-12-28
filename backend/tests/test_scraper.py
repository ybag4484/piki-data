"""쌀먹비서 피키 백엔드 오프라인 단위 테스트.

실행:
    python3 -m unittest discover -s backend/tests -v
(표준 라이브러리만으로 동작. beautifulsoup4 가 없으면 해당 테스트만 건너뜁니다.)
"""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import db as dbmod  # noqa: E402
import scraper  # noqa: E402
from adapters.base import (  # noqa: E402
    ParsedAlert,
    Source,
    StarterAdapter,
    alert_id,
    classify_title,
    extract_coupon_codes,
    infer_status_and_tone,
)


class ClassifyTests(unittest.TestCase):
    def test_classify_title_priorities(self):
        self.assertEqual(classify_title("12월 30일 정기점검 안내"), "maint")
        self.assertEqual(classify_title("긴급 점검 연장 안내"), "maint")
        self.assertEqual(classify_title("디렉터 라이브 방송 예고"), "live")
        self.assertEqual(classify_title("일상초월 쇼케이스 종합 안내"), "live")
        self.assertEqual(classify_title("신규 쿠폰 코드 공개"), "coupon")
        self.assertIsNone(classify_title("패치노트 안내"))

    def test_infer_status_and_tone(self):
        self.assertEqual(infer_status_and_tone("점검 연장 안내", "maint"), ("연장", "red"))
        self.assertEqual(infer_status_and_tone("점검 완료", "maint"), ("완료", "green"))
        self.assertEqual(infer_status_and_tone("임시 점검 안내", "maint"), ("임시 점검", "amber"))
        self.assertEqual(infer_status_and_tone("정기점검 예정", "maint"), ("예정", "amber"))
        self.assertEqual(infer_status_and_tone("점검 시작", "maint"), ("진행 중", "amber"))
        self.assertEqual(infer_status_and_tone("새 쿠폰 공개", "coupon"), ("쿠폰", "green"))

    def test_extract_coupon_codes(self):
        codes = extract_coupon_codes("기존 서버 LNONAIRNOW1 / LORDTOGETHER2, NOTICE, EVENT, 123456")
        self.assertIn("LNONAIRNOW1", codes)
        self.assertIn("LORDTOGETHER2", codes)
        self.assertNotIn("NOTICE", codes)
        self.assertNotIn("EVENT", codes)
        self.assertNotIn("123456", codes)  # 문자 없는 숫자열 제외

    def test_alert_id_is_stable(self):
        self.assertEqual(alert_id("sol", "https://a.example/1"), alert_id("sol", "https://a.example/1"))
        self.assertNotEqual(alert_id("sol", "https://a.example/1"), alert_id("sol", "https://a.example/2"))

    def test_parsed_alert_to_dict(self):
        alert = ParsedAlert(
            game_id="demo",
            game="데모 게임",
            kind="live",
            title="디렉터 라이브 방송 예고",
            url="https://demo.example/view/2",
            barotem_id="1",
            status="예정",
            tone="amber",
            detail="공식 포럼",
            time="12/26 16:00",
            timestamp="2026-12-26T16:00:00+09:00",
            summary=["한 줄 요약"],
        )
        data = alert.to_dict()
        self.assertEqual(data["id"], alert.id)
        self.assertEqual(data["kind"], "live")
        self.assertEqual(data["barotemId"], "1")
        self.assertEqual(data["summary"], ["한 줄 요약"])


class StarterAdapterTests(unittest.TestCase):
    def test_fake_fetcher_filters_and_classifies(self):
        try:
            import bs4  # noqa: F401
        except Exception:
            self.skipTest("beautifulsoup4 미설치")

        html = """
        <html><body>
          <a href="/view/1">2026년 12월 30일 정기점검 예정 안내</a>
          <a href="/view/2">디렉터 라이브 방송 예고</a>
          <a href="/view/3">신규 쿠폰 코드 LNONAIRNOW1 공개</a>
          <a href="/list">공지사항</a>
          <a href="#">점검 안내 더보기</a>
          <a href="/view/4">점검 안내</a>
        </body></html>
        """
        adapter = StarterAdapter(
            game_id="demo",
            game_name="데모 게임",
            barotem_id="1",
            sources=[Source("https://demo.example/list", "공식 공지", href_hints=("/view/",))],
            fetcher=lambda _url: html,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertTrue(fetched)
        self.assertEqual(len(alerts), 3)
        self.assertEqual({a.kind for a in alerts}, {"maint", "live", "coupon"})
        for alert in alerts:
            self.assertTrue(alert.url.startswith("https://demo.example/view/"))

    def test_no_response_marks_not_fetched(self):
        adapter = StarterAdapter(
            game_id="demo",
            game_name="데모 게임",
            barotem_id=None,
            sources=[Source("https://demo.example/list")],
            fetcher=lambda _url: None,
        )
        alerts, fetched = adapter.fetch_with_status()
        self.assertFalse(fetched)
        self.assertEqual(alerts, [])


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.database = dbmod.Database(":memory:")

    def tearDown(self):
        self.database.close()

    def test_upsert_alerts_reports_only_new(self):
        alert = {
            "id": "a1",
            "game": "SOL:enchant (솔인챈트)",
            "kind": "maint",
            "title": "12월 30일 정기점검 예정",
            "tone": "amber",
            "status": "예정",
            "detail": "06:00~09:00",
            "time": "12/30 06:00",
            "timestamp": "2026-12-30T06:00:00+09:00",
            "summary": ["인터 월드 매칭 종료"],
        }
        self.assertEqual(len(self.database.upsert_alerts([alert])), 1)
        self.assertEqual(len(self.database.upsert_alerts([alert])), 0)
        listed = self.database.list_alerts()
        self.assertEqual(listed[0]["id"], "a1")
        self.assertEqual(listed[0]["summary"], ["인터 월드 매칭 종료"])

    def test_coupons_upsert_by_code(self):
        new = self.database.upsert_coupons(
            [{"id": "remote-ABC123", "game": "데모", "code": "abc123", "reward": "보상"}]
        )
        self.assertEqual(len(new), 1)
        again = self.database.upsert_coupons([{"game": "데모", "code": "ABC123", "reward": "보상2"}])
        self.assertEqual(len(again), 0)
        coupons = self.database.list_coupons()
        self.assertEqual(coupons[0]["code"], "ABC123")
        self.assertEqual(coupons[0]["reward"], "보상2")

    def test_device_register_upsert_and_tokens(self):
        token = "ExponentPushToken[test-token-1234]"
        first = self.database.register_device(token, "android", "1.0.0", [{"id": "g1"}])
        second = self.database.register_device(token, "android", "1.0.1", [])
        self.assertEqual(first["deviceId"], second["deviceId"])
        self.assertEqual(self.database.count_devices(), 1)
        self.assertEqual(self.database.list_device_tokens(), [token])

    def test_meta_roundtrip(self):
        self.assertIsNone(self.database.get_meta("last_scrape_at"))
        self.database.set_meta("last_scrape_at", "2026-12-26T16:00:00+09:00")
        self.assertEqual(self.database.get_meta("last_scrape_at"), "2026-12-26T16:00:00+09:00")
        self.database.set_meta("last_scrape_at", "2026-12-26T17:00:00+09:00")
        self.assertEqual(self.database.get_meta("last_scrape_at"), "2026-12-26T17:00:00+09:00")


class ExportTests(unittest.TestCase):
    def test_export_merges_existing_alerts_by_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            (out / "alerts.json").write_text(
                json.dumps(
                    {
                        "generatedAt": "old",
                        "alerts": [
                            {
                                "id": "seed-1",
                                "title": "기존 글",
                                "timestamp": "2026-12-01T00:00:00+09:00",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            exported = scraper.export_static(
                out,
                [{"id": "new-1", "title": "새 글", "timestamp": "2026-12-26T15:00:00+09:00"}],
                [{"id": "remote-CODE123", "game": "데모", "code": "CODE123", "createdAt": "2026-12-26T15:00:00+09:00"}],
                "2026-12-26T16:00:00+09:00",
                success=True,
            )
            self.assertEqual(len(exported), 3)

            alerts = json.loads((out / "alerts.json").read_text(encoding="utf-8"))
            self.assertEqual([a["id"] for a in alerts["alerts"]], ["new-1", "seed-1"])
            self.assertEqual(alerts["generatedAt"], "2026-12-26T16:00:00+09:00")

            coupons = json.loads((out / "coupons.json").read_text(encoding="utf-8"))
            self.assertEqual([c["code"] for c in coupons["coupons"]], ["CODE123"])

            schedules = json.loads((out / "schedules.json").read_text(encoding="utf-8"))
            self.assertEqual(schedules["schedules"], [])
            self.assertTrue((out / ".nojekyll").exists())

            # 같은 데이터를 다시 수집하면 변경이 없어 파일을 다시 쓰지 않음
            again = scraper.export_static(
                out,
                [{"id": "new-1", "title": "새 글", "timestamp": "2026-12-26T15:00:00+09:00"}],
                [{"id": "remote-CODE123", "game": "데모", "code": "CODE123", "createdAt": "2026-12-26T15:00:00+09:00"}],
                "2026-12-26T17:00:00+09:00",
                success=True,
            )
            self.assertEqual(again, [])
            alerts_after = json.loads((out / "alerts.json").read_text(encoding="utf-8"))
            self.assertEqual(alerts_after["generatedAt"], "2026-12-26T16:00:00+09:00")

    def test_export_preserves_seed_coupon_reward_when_same_code_is_scraped(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            seed_coupon = {
                "id": "rf-xmas2026",
                "game": "RF온라인 넥스트",
                "code": "XMAS2026",
                "reward": "크레딧 500만 · 무기명 신용 주화 2,000",
                "expiresAt": "2026-12-31T23:59:59+09:00",
                "used": False,
                "createdAt": "2026-12-26T10:00:00+09:00",
                "source": "seed",
            }
            (out / "coupons.json").write_text(
                json.dumps({"generatedAt": "old", "coupons": [seed_coupon]}, ensure_ascii=False),
                encoding="utf-8",
            )
            scraper.export_static(
                out,
                [],
                [
                    {
                        "id": "remote-XMAS2026",
                        "game": "RF온라인 넥스트",
                        "code": "XMAS2026",
                        "reward": "[RF 온라인 넥스트] 개발자 노트 #19",
                        "used": False,
                        "createdAt": "2026-12-03T17:00:06+09:00",
                        "source": "remote",
                        "barotemId": "3614",
                    }
                ],
                "2026-12-28T09:20:00+09:00",
                success=True,
            )
            coupons = json.loads((out / "coupons.json").read_text(encoding="utf-8"))["coupons"]
            self.assertEqual(len(coupons), 1)
            merged = coupons[0]
            self.assertEqual(merged["id"], "rf-xmas2026")
            self.assertEqual(merged["code"], "XMAS2026")
            # seed 보상·기한·생성일·출처는 유지되고, 스크래퍼가 보강한 barotemId만 더해짐
            self.assertEqual(merged["reward"], "크레딧 500만 · 무기명 신용 주화 2,000")
            self.assertEqual(merged["expiresAt"], "2026-12-31T23:59:59+09:00")
            self.assertEqual(merged["createdAt"], "2026-12-26T10:00:00+09:00")
            self.assertEqual(merged["source"], "seed")
            self.assertEqual(merged["barotemId"], "3614")

    def test_export_keeps_existing_when_no_adapter_succeeded(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            original = {"generatedAt": "old", "alerts": [{"id": "keep", "title": "유지"}]}
            (out / "alerts.json").write_text(json.dumps(original, ensure_ascii=False), encoding="utf-8")
            exported = scraper.export_static(out, [], [], "2026-12-26T16:00:00+09:00", success=False)
            self.assertEqual(exported, [])
            after = json.loads((out / "alerts.json").read_text(encoding="utf-8"))
            self.assertEqual(after, original)

    def test_run_scrape_dry_run_returns_result(self):
        from unittest import mock

        active = scraper.get_adapters()
        with mock.patch.object(
            scraper,
            "collect_from_adapters",
            return_value=([], [], 0, len(active), []),
        ):
            result = scraper.run_scrape(export_dir=None, db_path=None, send_push=False, dry_run=True)
        self.assertEqual(result.adapters_total, len(active))
        self.assertGreaterEqual(result.adapters_total, 1)
        self.assertEqual(result.exported, [])


if __name__ == "__main__":
    unittest.main()
