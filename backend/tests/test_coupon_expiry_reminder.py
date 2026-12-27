"""쿠폰 만료 판정(KST) · 기한 지난 쿠폰 자동 제외 · 마지막 날 1회 리마인드 푸시 단위 테스트.

실행:
    python3 -m unittest discover -s backend/tests -v
(모든 테스트는 오프라인 — FCM 발송은 mock 으로 대체)
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import coupon_reminder  # noqa: E402
import coupon_utils  # noqa: E402
import db as dbmod  # noqa: E402
import fcm_push  # noqa: E402
import scraper  # noqa: E402

SA = {"client_email": "bot@demo", "private_key": "k", "project_id": "demo-proj"}


def _coupon(
    code: str = "CODE1",
    game: str = "로드나인",
    expires: str | None = "2026-12-27",
    reward: str | None = None,
    coupon_id: str | None = None,
) -> dict:
    data = {
        "id": coupon_id or f"remote-{code}",
        "game": game,
        "code": code,
        "used": False,
        "createdAt": "2026-12-26T10:00:00+09:00",
        "source": "remote",
    }
    if expires is not None:
        data["expiresAt"] = expires
    if reward is not None:
        data["reward"] = reward
    return data


class FakeSender:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict]] = []

    def __call__(self, project_id: str, token: str, message: dict):
        self.calls.append((project_id, token, message))
        return {"name": "ok"}


class CouponExpiryTests(unittest.TestCase):
    def test_date_only_is_valid_until_end_of_day_kst(self):
        # 날짜만('YYYY-MM-DD') → KST 그날 23:59:59 까지 유효, 다음날 00:00:00 부터 만료
        expires = "2026-12-27"
        self.assertFalse(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T00:00:00+09:00")
        )
        # UTC 자정(2026-12-27T00:00:00Z = KST 09:00)에도 아직 유효해야 함 (하루 일찍 사라짐 방지)
        self.assertFalse(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T09:00:00+09:00")
        )
        self.assertFalse(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T23:59:59+09:00")
        )
        self.assertTrue(
            coupon_utils.is_coupon_expired(expires, "2026-12-28T00:00:00+09:00")
        )
        # UTC 표기로도 같은 순간 판정
        self.assertTrue(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T15:00:00Z")
        )

    def test_datetime_iso_compares_instant(self):
        expires = "2026-12-27T23:59:00+09:00"
        self.assertFalse(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T22:00:00+09:00")
        )
        self.assertFalse(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T23:59:00+09:00")
        )
        self.assertTrue(
            coupon_utils.is_coupon_expired(expires, "2026-12-27T23:59:01+09:00")
        )
        self.assertTrue(
            coupon_utils.is_coupon_expired(expires, "2026-12-28T00:00:00+09:00")
        )

    def test_missing_or_unparseable_is_not_expired(self):
        for value in (None, "", "기한 없음", "2026-13-40", "2026-02-30", "not a date"):
            self.assertFalse(
                coupon_utils.is_coupon_expired(value, "2026-12-27T09:00:00+09:00"),
                msg=f"{value!r} 은 만료 아님",
            )

    def test_parse_exposes_kst_date_and_time(self):
        info = coupon_utils.parse_coupon_expiry("2026-12-27T23:59:00+09:00")
        assert info is not None
        self.assertEqual(info.date_kst.isoformat(), "2026-12-27")
        self.assertFalse(info.date_only)
        self.assertEqual((info.hour, info.minute), (23, 59))

        date_only = coupon_utils.parse_coupon_expiry("2026-12-27")
        assert date_only is not None
        self.assertEqual(date_only.date_kst.isoformat(), "2026-12-27")
        self.assertTrue(date_only.date_only)
        self.assertEqual(date_only.boundary.isoformat(), "2026-12-28T00:00:00+09:00")


class CouponExportFilterTests(unittest.TestCase):
    def test_merge_coupons_drops_expired(self):
        now = "2026-12-27T09:00:00+09:00"
        existing = [
            _coupon("OLD", expires="2026-12-26T23:59:00+09:00"),
            _coupon("PERP", expires=None),
            _coupon("FUTURE", expires="2026-12-28T23:59:00+09:00"),
        ]
        incoming = [
            _coupon("OLD2", expires="2026-12-26"),
            _coupon("NEW", expires=None),
        ]
        merged = scraper._merge_coupons(existing, incoming, now=now)
        self.assertEqual(
            sorted(c["code"] for c in merged), ["FUTURE", "NEW", "PERP"]
        )

    def test_export_static_excludes_expired_and_preserves_push_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            prev_doc = {
                "generatedAt": "old",
                "lastCheckedAt": "old",
                "source": "seed",
                "coupons": [
                    _coupon("EXPIRED", expires="2026-12-26T23:59:00+09:00"),
                    _coupon("PERP", expires=None, reward="기한 없음"),
                ],
                "last_day_push_sent": ["OLD:2026-12-26"],
            }
            (out / "coupons.json").write_text(
                json.dumps(prev_doc, ensure_ascii=False), encoding="utf-8"
            )
            exported = scraper.export_static(
                out,
                [],
                [_coupon("NEW", expires=None, reward="새 쿠폰")],
                "2026-12-27T09:00:00+09:00",
                success=True,
            )
            self.assertIn(str(out / "coupons.json"), exported)
            doc = json.loads((out / "coupons.json").read_text(encoding="utf-8"))
            self.assertEqual(sorted(c["code"] for c in doc["coupons"]), ["NEW", "PERP"])
            self.assertEqual(doc["last_day_push_sent"], ["OLD:2026-12-26"])

            # 같은 데이터로 다시 내보내면 변경 없음 → 파일도 그대로 (state 보존)
            again = scraper.export_static(
                out,
                [],
                [_coupon("NEW", expires=None, reward="새 쿠폰")],
                "2026-12-27T10:00:00+09:00",
                success=True,
            )
            self.assertEqual(again, [])
            doc_after = json.loads((out / "coupons.json").read_text(encoding="utf-8"))
            self.assertEqual(doc_after, doc)

    def test_database_list_coupons_excludes_expired(self):
        database = dbmod.Database(":memory:")
        try:
            database.upsert_coupons(
                [
                    _coupon("OLD", expires="2026-12-26T23:59:00+09:00"),
                    _coupon("TODAY", expires="2026-12-27T23:59:00+09:00"),
                    _coupon("PERP", expires=None),
                ]
            )
            now = "2026-12-27T09:00:00+09:00"
            codes = [c["code"] for c in database.list_coupons(now=now)]
            self.assertEqual(sorted(codes), ["PERP", "TODAY"])
            # 그날 23:59 이 지나면 TODAY 도 목록에서 빠짐
            later = "2026-12-28T00:00:00+09:00"
            codes_later = [c["code"] for c in database.list_coupons(now=later)]
            self.assertEqual(codes_later, ["PERP"])
        finally:
            database.close()


class LastDayReminderTests(unittest.TestCase):
    def _notify(self, coupons, now, **kwargs):
        sender = FakeSender()
        result = coupon_reminder.notify_last_day_coupons(
            coupons,
            now=now,
            service_account=SA,
            token_provider=lambda _sa: "tok-123",
            sender=sender,
            **kwargs,
        )
        return result, sender

    def test_today_expiry_0900_sends_once_and_records_state(self):
        state: list[str] = []
        result, sender = self._notify(
            [_coupon("LORD1", expires="2026-12-27T23:59:00+09:00")],
            "2026-12-27T09:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertTrue(result["ok"])
        self.assertFalse(result["skipped"])
        self.assertEqual(result["sent"], 1)
        self.assertEqual(result["candidates"], ["LORD1"])
        self.assertEqual(state, ["LORD1:2026-12-27"])
        self.assertEqual(len(sender.calls), 1)

        project_id, token, message = sender.calls[0]
        self.assertEqual(project_id, "demo-proj")
        self.assertEqual(token, "tok-123")
        self.assertEqual(message["topic"], "piki_bt-3484_coupon")
        self.assertEqual(message["notification"]["title"], "[로드나인] 쿠폰 오늘 마감")
        self.assertEqual(
            message["notification"]["body"],
            "LORD1 — 오늘(12/27) 23:59 마감이에요. 마감 전 입력해 주세요.",
        )
        self.assertEqual(message["data"]["couponCode"], "LORD1")
        self.assertEqual(message["data"]["reminder"], "last_day")
        self.assertEqual(message["android"]["notification"]["channel_id"], "alerts")

    def test_second_run_same_day_is_deduplicated(self):
        state: list[str] = []
        first, sender1 = self._notify(
            [_coupon("CODE1", expires="2026-12-27T23:59:00+09:00")],
            "2026-12-27T09:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertEqual(first["sent"], 1)
        self.assertEqual(len(sender1.calls), 1)

        second, sender2 = self._notify(
            [_coupon("CODE1", expires="2026-12-27T23:59:00+09:00")],
            "2026-12-27T09:10:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertTrue(second["skipped"])
        self.assertEqual(second["reason"], "already_sent")
        self.assertEqual(second["sent"], 0)
        self.assertEqual(second["duplicates"], 1)
        self.assertEqual(len(sender2.calls), 0)
        self.assertEqual(state, ["CODE1:2026-12-27"])

        # 다음 날에도 그 쿠폰이 남아 있어도 이미 만료돼 대상 아님
        next_day, sender3 = self._notify(
            [_coupon("CODE1", expires="2026-12-27T23:59:00+09:00")],
            "2026-12-28T09:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertEqual(next_day["sent"], 0)
        self.assertEqual(next_day["reason"], "no_coupons_due")
        self.assertEqual(len(sender3.calls), 0)

    def test_0300_is_deferred_not_sent(self):
        state: list[str] = []
        result, sender = self._notify(
            [_coupon("CODE1", expires="2026-12-27")],
            "2026-12-27T03:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertTrue(result["skipped"])
        self.assertTrue(result["deferred"])
        self.assertEqual(result["reason"], "quiet_hours")
        self.assertEqual(result["sent"], 0)
        self.assertEqual(len(sender.calls), 0)
        self.assertEqual(state, [])  # 보류 → state 기록 안 함 → 08:00 이후 다시 시도

        # 08:00 이 되면 첫 실행에서 발송
        later, sender2 = self._notify(
            [_coupon("CODE1", expires="2026-12-27")],
            "2026-12-27T08:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
        )
        self.assertEqual(later["sent"], 1)
        self.assertEqual(len(sender2.calls), 1)
        self.assertEqual(state, ["CODE1:2026-12-27"])

    def test_tomorrow_yesterday_missing_unparseable_not_sent(self):
        coupons = [
            _coupon("TOMORROW", expires="2026-12-28T23:59:00+09:00"),
            _coupon("YESTERDAY", expires="2026-12-26T23:59:00+09:00"),
            _coupon("YESTERDAY_D", expires="2026-12-26"),
            _coupon("PERP", expires=None),
            _coupon("TEXT", expires="기한 없음"),
            _coupon("EXPIRED_TODAY", expires="2026-12-27T08:30:00+09:00"),
        ]
        result, sender = self._notify(coupons, "2026-12-27T09:00:00+09:00")
        self.assertEqual(result["candidates"], [])
        self.assertEqual(result["sent"], 0)
        self.assertTrue(result["skipped"])
        self.assertEqual(result["reason"], "no_coupons_due")
        self.assertEqual(len(sender.calls), 0)

    def test_date_only_today_uses_last_day_wording_with_reward(self):
        result, sender = self._notify(
            [_coupon("DATEONLY", game="SOL:enchant (솔인챈트)", expires="2026-12-27", reward="신규 모험가 패키지")],
            "2026-12-27T09:00:00+09:00",
        )
        self.assertEqual(result["sent"], 1)
        message = sender.calls[0][2]
        self.assertEqual(message["topic"], "piki_bt-3967_coupon")
        self.assertEqual(
            message["notification"]["body"],
            "DATEONLY — 오늘(12/27) 마지막 날이에요. 마감 전 입력해 주세요. · 신규 모험가 패키지",
        )

    def test_skip_without_service_account_does_not_record_state(self):
        state: list[str] = []
        with mock.patch.dict(os.environ, {"FCM_SERVICE_ACCOUNT_JSON": ""}, clear=False):
            result = coupon_reminder.notify_last_day_coupons(
                [_coupon("CODE1", expires="2026-12-27")],
                now="2026-12-27T09:00:00+09:00",
                sent_keys=state,
                on_sent=state.extend,
            )
        self.assertTrue(result["ok"])
        self.assertTrue(result["skipped"])
        self.assertEqual(result["reason"], "not_configured")
        self.assertEqual(result["sent"], 0)
        self.assertEqual(state, [])

    def test_dry_run_and_push_disabled_skip_safely(self):
        state: list[str] = []
        dry, dry_sender = self._notify(
            [_coupon("CODE1", expires="2026-12-27")],
            "2026-12-27T09:00:00+09:00",
            sent_keys=state,
            on_sent=state.extend,
            dry_run=True,
        )
        self.assertEqual(dry["reason"], "dry_run")
        self.assertEqual(dry["sent"], 0)
        self.assertEqual(dry["candidates"], ["CODE1"])
        self.assertEqual(len(dry_sender.calls), 0)
        self.assertEqual(state, [])

        with mock.patch.dict(os.environ, {"PUSH_ENABLED": "0"}, clear=False):
            disabled, sender2 = self._notify(
                [_coupon("CODE1", expires="2026-12-27")],
                "2026-12-27T09:00:00+09:00",
                sent_keys=state,
                on_sent=state.extend,
            )
        self.assertEqual(disabled["reason"], "push_disabled")
        self.assertEqual(disabled["sent"], 0)
        self.assertEqual(len(sender2.calls), 0)
        self.assertEqual(state, [])

    def test_export_helper_persists_state_in_coupons_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            doc = {
                "generatedAt": "old",
                "lastCheckedAt": "old",
                "source": "scraper",
                "coupons": [
                    _coupon("CODE1", expires="2026-12-27"),
                    _coupon("PERP", expires=None),
                ],
            }
            (out / "coupons.json").write_text(
                json.dumps(doc, ensure_ascii=False), encoding="utf-8"
            )
            sender = FakeSender()
            first = coupon_reminder.notify_last_day_coupons_for_export(
                out,
                now="2026-12-27T09:00:00+09:00",
                service_account=SA,
                token_provider=lambda _sa: "tok",
                sender=sender,
            )
            self.assertEqual(first["sent"], 1)
            saved = json.loads((out / "coupons.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["last_day_push_sent"], ["CODE1:2026-12-27"])
            self.assertEqual(len(saved["coupons"]), 2)
            self.assertEqual(saved["generatedAt"], "old")

            second = coupon_reminder.notify_last_day_coupons_for_export(
                out,
                now="2026-12-27T09:10:00+09:00",
                service_account=SA,
                token_provider=lambda _sa: "tok",
                sender=sender,
            )
            self.assertEqual(second["sent"], 0)
            self.assertEqual(second["reason"], "already_sent")
            self.assertEqual(len(sender.calls), 1)


class RunScrapeCouponReminderTests(unittest.TestCase):
    def test_export_mode_sends_once_and_records_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            alert = {
                "id": "old-1",
                "game": "로드나인",
                "kind": "live",
                "title": "기존 글",
                "timestamp": "2026-12-27T08:00:00+09:00",
            }
            (export_dir / "alerts.json").write_text(
                json.dumps({"alerts": [alert]}, ensure_ascii=False), encoding="utf-8"
            )
            (export_dir / "coupons.json").write_text(
                json.dumps(
                    {
                        "generatedAt": "old",
                        "coupons": [
                            _coupon("LORDTODAY", expires="2026-12-27"),
                            _coupon("PERP", expires=None),
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            per_game = [
                {
                    "id": "roadnine",
                    "name": "로드나인",
                    "fetched": True,
                    "scanned": 1,
                    "candidates": 1,
                    "notice": 1,
                    "samples": [],
                }
            ]
            sender = FakeSender()
            with mock.patch.object(
                scraper, "collect_from_adapters", return_value=([alert], [], 1, 1, per_game)
            ), mock.patch.object(
                scraper, "now_iso", return_value="2026-12-27T09:00:00+09:00"
            ), mock.patch.dict(
                os.environ, {"FCM_SERVICE_ACCOUNT_JSON": "", "PUSH_ENABLED": "1"}, clear=False
            ), mock.patch.object(
                fcm_push, "load_service_account", return_value=SA
            ), mock.patch.object(
                fcm_push, "fetch_access_token", return_value="tok"
            ), mock.patch.object(
                fcm_push, "send_fcm_message", side_effect=sender
            ):
                first = scraper.run_scrape(export_dir=export_dir, send_push=True)
                second = scraper.run_scrape(export_dir=export_dir, send_push=True)

            self.assertEqual(first.coupon_reminder.get("sent"), 1)
            self.assertEqual(first.coupon_reminder.get("candidates"), ["LORDTODAY"])
            self.assertEqual(second.coupon_reminder.get("sent"), 0)
            self.assertEqual(second.coupon_reminder.get("reason"), "already_sent")
            self.assertEqual(len(sender.calls), 1)
            self.assertEqual(sender.calls[0][2]["topic"], "piki_bt-3484_coupon")

            doc = json.loads((export_dir / "coupons.json").read_text(encoding="utf-8"))
            self.assertEqual(doc.get("last_day_push_sent"), ["LORDTODAY:2026-12-27"])
            self.assertEqual(sorted(c["code"] for c in doc["coupons"]), ["LORDTODAY", "PERP"])

    def test_db_mode_sends_once_and_records_meta_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "piki.sqlite3"
            seed_db = dbmod.Database(db_path)
            seed_db.upsert_coupons(
                [
                    _coupon("DBTODAY", expires="2026-12-27T23:59:00+09:00"),
                    _coupon("DBOLD", expires="2026-12-26T23:59:00+09:00"),
                ]
            )
            seed_db.close()

            sender = FakeSender()
            with mock.patch.object(
                scraper, "collect_from_adapters", return_value=([], [], 1, 1, [])
            ), mock.patch.object(
                scraper, "now_iso", return_value="2026-12-27T09:00:00+09:00"
            ), mock.patch.dict(
                os.environ, {"FCM_SERVICE_ACCOUNT_JSON": "", "PUSH_ENABLED": "1"}, clear=False
            ), mock.patch.object(
                fcm_push, "load_service_account", return_value=SA
            ), mock.patch.object(
                fcm_push, "fetch_access_token", return_value="tok"
            ), mock.patch.object(
                fcm_push, "send_fcm_message", side_effect=sender
            ):
                first = scraper.run_scrape(db_path=db_path, send_push=True)
                second = scraper.run_scrape(db_path=db_path, send_push=True)

            self.assertEqual(first.coupon_reminder.get("sent"), 1)
            self.assertEqual(second.coupon_reminder.get("sent"), 0)
            self.assertEqual(second.coupon_reminder.get("reason"), "already_sent")
            self.assertEqual(len(sender.calls), 1)

            check_db = dbmod.Database(db_path)
            try:
                raw = check_db.get_meta("last_day_push_sent")
                self.assertEqual(json.loads(raw), ["DBTODAY:2026-12-27"])
                # 기한 지난 쿠폰은 API 목록에서도 제외
                self.assertEqual(
                    [c["code"] for c in check_db.list_coupons(now="2026-12-27T09:00:00+09:00")],
                    ["DBTODAY"],
                )
            finally:
                check_db.close()

    def test_dry_run_reports_candidates_without_sending(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            (export_dir / "coupons.json").write_text(
                json.dumps({"coupons": [_coupon("DRY1", expires="2026-12-27")]}),
                encoding="utf-8",
            )
            with mock.patch.object(
                scraper, "collect_from_adapters", return_value=([], [], 1, 1, [])
            ), mock.patch.object(
                scraper, "now_iso", return_value="2026-12-27T09:00:00+09:00"
            ), mock.patch.object(fcm_push, "send_fcm_message") as mocked_send:
                result = scraper.run_scrape(
                    export_dir=export_dir, send_push=True, dry_run=True
                )
            self.assertEqual(result.coupon_reminder.get("reason"), "dry_run")
            self.assertEqual(result.coupon_reminder.get("candidates"), ["DRY1"])
            self.assertEqual(result.coupon_reminder.get("sent"), 0)
            mocked_send.assert_not_called()
            # dry-run 은 파일을 쓰지 않음
            doc = json.loads((export_dir / "coupons.json").read_text(encoding="utf-8"))
            self.assertNotIn("last_day_push_sent", doc)


if __name__ == "__main__":
    unittest.main()
