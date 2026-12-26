"""0원 FCM 토픽 푸시 모듈(fcm_push) + 스크래퍼 연동 오프라인 단위 테스트.

실행:
    python3 -m unittest discover -s backend/tests -v
"""
from __future__ import annotations

import base64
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

import fcm_push  # noqa: E402
import scraper  # noqa: E402


def _alert(alert_id: str, kind: str = "maint", barotem_id: str | None = "3967") -> dict:
    data = {
        "id": alert_id,
        "game": "SOL:enchant (솔인챈트)",
        "kind": kind,
        "status": "예정",
        "tone": "amber",
        "title": "12/27 정기점검 안내",
        "detail": "공식 포럼",
        "time": "12/27 04:00",
        "url": "https://example.com/notice/1",
        "timestamp": "2026-12-27T04:00:00+09:00",
    }
    if barotem_id is not None:
        data["barotemId"] = barotem_id
    return data


class TopicTests(unittest.TestCase):
    def test_game_topic_slug_matches_app_rule(self):
        self.assertEqual(fcm_push.game_topic_slug(barotem_id="3967"), "bt-3967")
        self.assertEqual(fcm_push.game_topic_slug(barotem_id=None, game_id="SOL_Enchant!"), "sol_enchant")
        # 영문 id 가 없으면 영문 이름(공백·기호 제거)을 사용
        self.assertEqual(fcm_push.game_topic_slug(barotem_id=None, name="SOL:enchant (솔인챈트)"), "solenchant")
        # 한글 이름만 있으면 djb2 해시 fallback (FCM 토픽은 ASCII 만 허용)
        korean_only = fcm_push.game_topic_slug(barotem_id=None, name="로드나인")
        self.assertEqual(korean_only, "g" + fcm_push.djb2_hex("로드나인")[:8])
        self.assertRegex(korean_only, r"^g[0-9a-f]{8}$")
        self.assertEqual(fcm_push.game_topic_slug(barotem_id=None, game_id=""), "g" + fcm_push.djb2_hex("game")[:8])

    def test_djb2_is_deterministic_8_hex(self):
        value = fcm_push.djb2_hex("로드나인")
        self.assertEqual(len(value), 8)
        self.assertEqual(value, fcm_push.djb2_hex("로드나인"))
        self.assertRegex(value, r"^[0-9a-f]{8}$")

    def test_topic_for_alert(self):
        self.assertEqual(fcm_push.topic_for_alert(_alert("a1", "maint")), "piki_bt-3967_maint")
        self.assertEqual(fcm_push.topic_for_alert(_alert("a2", "live")), "piki_bt-3967_live")
        self.assertEqual(fcm_push.topic_for_alert(_alert("a3", "coupon")), "piki_bt-3967_coupon")
        self.assertIsNone(fcm_push.topic_for_alert(_alert("a4", "patch")))
        # barotemId 가 없으면 gameId/이름 기반 slug
        no_bid = _alert("a5", "maint", barotem_id=None)
        self.assertEqual(fcm_push.topic_for_alert(no_bid), "piki_solenchant_maint")
        korean_only = _alert("a6", "coupon", barotem_id=None)
        korean_only["game"] = "로드나인"
        self.assertEqual(
            fcm_push.topic_for_alert(korean_only),
            "piki_g" + fcm_push.djb2_hex("로드나인")[:8] + "_coupon",
        )


class MessageTests(unittest.TestCase):
    def test_build_topic_message(self):
        msg = fcm_push.build_topic_message(_alert("a1", "maint"))
        self.assertIsNotNone(msg)
        assert msg is not None
        self.assertEqual(msg["topic"], "piki_bt-3967_maint")
        self.assertEqual(msg["notification"]["title"], "[점검] SOL:enchant (솔인챈트)")
        self.assertIn("12/27 정기점검 안내", msg["notification"]["body"])
        self.assertIn("예정", msg["notification"]["body"])
        self.assertEqual(msg["data"]["alertId"], "a1")
        self.assertEqual(msg["data"]["kind"], "maint")
        self.assertEqual(msg["data"]["url"], "https://example.com/notice/1")
        self.assertEqual(msg["android"]["notification"]["channel_id"], "alerts")
        self.assertEqual(msg["android"]["priority"], "high")

    def test_build_topic_message_invalid_kind(self):
        self.assertIsNone(fcm_push.build_topic_message(_alert("a1", "unknown")))


class ServiceAccountTests(unittest.TestCase):
    def test_missing_env_returns_none(self):
        with mock.patch.dict(os.environ, {"FCM_SERVICE_ACCOUNT_JSON": ""}, clear=False):
            self.assertIsNone(fcm_push.load_service_account())

    def test_load_from_json_string_and_file(self):
        sa = {"client_email": "bot@demo.iam.gserviceaccount.com", "private_key": "-----BEGIN-----", "project_id": "demo-proj"}
        self.assertEqual(fcm_push.load_service_account(json.dumps(sa)), sa)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sa.json"
            path.write_text(json.dumps(sa), encoding="utf-8")
            self.assertEqual(fcm_push.load_service_account(str(path)), sa)
            self.assertIsNone(fcm_push.load_service_account(str(Path(tmp) / "missing.json")))
        self.assertIsNone(fcm_push.load_service_account("not json at all"))
        self.assertIsNone(fcm_push.load_service_account(json.dumps({"client_email": "x"})))

    def test_project_id_prefers_env(self):
        sa = {"project_id": "from-sa"}
        with mock.patch.dict(os.environ, {"FCM_PROJECT_ID": ""}, clear=False):
            self.assertEqual(fcm_push.project_id_for(sa), "from-sa")
        with mock.patch.dict(os.environ, {"FCM_PROJECT_ID": "from-env"}, clear=False):
            self.assertEqual(fcm_push.project_id_for(sa), "from-env")

    def test_build_jwt_rs256_signature_verifies(self):
        try:
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding, rsa
        except Exception:
            self.skipTest("cryptography 미설치")
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ).decode("ascii")
        sa = {"client_email": "bot@demo.iam.gserviceaccount.com", "private_key": pem}
        token = fcm_push.build_jwt(sa, now=1_800_000_000)
        header_b64, claims_b64, sig_b64 = token.split(".")
        pad = lambda s: s + "=" * (-len(s) % 4)  # noqa: E731
        header = json.loads(base64.urlsafe_b64decode(pad(header_b64)))
        claims = json.loads(base64.urlsafe_b64decode(pad(claims_b64)))
        self.assertEqual(header, {"alg": "RS256", "typ": "JWT"})
        self.assertEqual(claims["iss"], sa["client_email"])
        self.assertEqual(claims["scope"], fcm_push.FCM_SCOPE)
        self.assertEqual(claims["aud"], fcm_push.FCM_TOKEN_URI)
        self.assertEqual(claims["iat"], 1_800_000_000)
        self.assertEqual(claims["exp"], 1_800_003_600)
        key.public_key().verify(
            base64.urlsafe_b64decode(pad(sig_b64)),
            f"{header_b64}.{claims_b64}".encode("ascii"),
            padding.PKCS1v15(),
            hashes.SHA256(),
        )


class NotifyTests(unittest.TestCase):
    def test_skip_without_service_account(self):
        with mock.patch.dict(os.environ, {"FCM_SERVICE_ACCOUNT_JSON": "", "PUSH_ENABLED": "1"}, clear=False):
            res = fcm_push.notify_new_alerts_topics([_alert("a1")])
        self.assertTrue(res["ok"])
        self.assertTrue(res["skipped"])
        self.assertEqual(res["sent"], 0)
        self.assertEqual(res["reason"], "not_configured")

    def test_skip_when_push_disabled(self):
        sa = {"client_email": "bot@demo", "private_key": "k", "project_id": "demo-proj"}
        with mock.patch.dict(os.environ, {"PUSH_ENABLED": "0"}, clear=False):
            res = fcm_push.notify_new_alerts_topics([_alert("a1")], service_account=sa)
        self.assertTrue(res["skipped"])
        self.assertEqual(res["reason"], "push_disabled")

    def test_sends_new_alerts_once_with_dedupe(self):
        sa = {"client_email": "bot@demo", "private_key": "k", "project_id": "demo-proj"}
        calls: list[tuple[str, str, dict]] = []

        def fake_sender(project_id: str, token: str, message: dict):
            calls.append((project_id, token, message))
            return {"name": "ok"}

        alerts = [
            _alert("new-1", "maint"),
            _alert("new-2", "coupon"),
            _alert("new-1", "maint"),  # 같은 배치 내 중복 id
            _alert("bad-kind", "patch"),  # 잘못된 종류 → 건너뜀
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cache_path = Path(tmp) / "sent.json"
            with mock.patch.dict(os.environ, {"FCM_PROJECT_ID": "", "PUSH_ENABLED": "1"}, clear=False):
                res = fcm_push.notify_new_alerts_topics(
                    alerts,
                    service_account=sa,
                    token_provider=lambda _sa: "tok-123",
                    sender=fake_sender,
                    cache_path=cache_path,
                )
                self.assertTrue(res["ok"])
                self.assertFalse(res["skipped"])
                self.assertEqual(res["sent"], 2)
                self.assertEqual(res["duplicates"], 1)
                self.assertEqual(res["invalid"], 1)
                self.assertEqual(res["topics"], ["piki_bt-3967_coupon", "piki_bt-3967_maint"])
                self.assertEqual(len(calls), 2)
                self.assertEqual(calls[0][0], "demo-proj")
                self.assertEqual(calls[0][1], "tok-123")
                self.assertEqual(calls[0][2]["topic"], "piki_bt-3967_maint")
                self.assertEqual(calls[1][2]["topic"], "piki_bt-3967_coupon")

                # 캐시 파일에 성공한 id 저장 → 두 번째 호출은 중복으로 skip
                saved = json.loads(cache_path.read_text(encoding="utf-8"))
                self.assertEqual(saved, ["new-1", "new-2"])

                again = fcm_push.notify_new_alerts_topics(
                    alerts[:2],
                    service_account=sa,
                    token_provider=lambda _sa: "tok-123",
                    sender=fake_sender,
                    cache_path=cache_path,
                )
                self.assertTrue(again["skipped"])
                self.assertEqual(again["reason"], "no_new_topics")
                self.assertEqual(again["sent"], 0)
                self.assertEqual(len(calls), 2)

    def test_token_failure_is_reported_not_raised(self):
        sa = {"client_email": "bot@demo", "private_key": "k", "project_id": "demo-proj"}

        def bad_token(_sa):
            raise RuntimeError("token endpoint down")

        with tempfile.TemporaryDirectory() as tmp:
            res = fcm_push.notify_new_alerts_topics(
                [_alert("new-1")],
                service_account=sa,
                token_provider=bad_token,
                sender=lambda *_: None,
                cache_path=Path(tmp) / "sent.json",
            )
        self.assertFalse(res["ok"])
        self.assertEqual(res["sent"], 0)
        self.assertEqual(res["reason"], "token_failed")

    def test_sender_failure_keeps_other_sends_and_does_not_cache_failed(self):
        sa = {"client_email": "bot@demo", "private_key": "k", "project_id": "demo-proj"}

        def flaky_sender(project_id: str, token: str, message: dict):
            if message["topic"].endswith("_coupon"):
                raise RuntimeError("boom")
            return {}

        with tempfile.TemporaryDirectory() as tmp:
            cache_path = Path(tmp) / "sent.json"
            res = fcm_push.notify_new_alerts_topics(
                [_alert("m1", "maint"), _alert("c1", "coupon")],
                service_account=sa,
                token_provider=lambda _sa: "tok",
                sender=flaky_sender,
                cache_path=cache_path,
            )
            saved = json.loads(cache_path.read_text(encoding="utf-8"))
        self.assertFalse(res["ok"])
        self.assertEqual(res["sent"], 1)
        self.assertEqual(res["failed"], 1)
        self.assertEqual(saved, ["m1"])


class ScraperIntegrationTests(unittest.TestCase):
    def test_existing_alert_ids(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "alerts.json"
            self.assertIsNone(scraper.existing_alert_ids(path))
            path.write_text(json.dumps({"alerts": [{"id": "a"}, {"id": "b"}, {"title": "no id"}]}), encoding="utf-8")
            self.assertEqual(scraper.existing_alert_ids(path), {"a", "b"})

    def test_notify_fcm_new_alerts_skips_without_config(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(
            os.environ, {"FCM_SERVICE_ACCOUNT_JSON": ""}, clear=False
        ):
            res = scraper.notify_fcm_new_alerts([_alert("n1")], Path(tmp) / "public")
        self.assertEqual(res["sent"], 0)
        self.assertTrue(res.get("skipped", True))

    def test_run_scrape_pushes_only_newly_added_alerts(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            prev = {"generatedAt": "old", "alerts": [_alert("old-1", "maint")]}
            (export_dir / "alerts.json").write_text(json.dumps(prev, ensure_ascii=False), encoding="utf-8")

            collected = [_alert("old-1", "maint"), _alert("new-1", "coupon")]
            per_game = [{"id": "sol", "name": "SOL", "fetched": True, "scanned": 2, "candidates": 2, "notice": 2, "samples": []}]

            captured: dict = {}

            def fake_notify(new_alerts, export_path):
                captured["ids"] = [a["id"] for a in new_alerts]
                captured["dir"] = str(export_path)
                return {"ok": True, "sent": len(new_alerts)}

            with mock.patch.object(scraper, "collect_from_adapters", return_value=(collected, [], 1, 1, per_game)), \
                 mock.patch.object(scraper, "notify_fcm_new_alerts", side_effect=fake_notify):
                result = scraper.run_scrape(export_dir=export_dir, send_push=True)

            self.assertEqual(captured.get("ids"), ["new-1"])
            self.assertEqual(result.push.get("sent"), 1)
            written = json.loads((export_dir / "alerts.json").read_text(encoding="utf-8"))
            self.assertEqual({a["id"] for a in written["alerts"]}, {"old-1", "new-1"})

    def test_run_scrape_no_push_when_no_baseline_or_no_push_flag(self):
        with tempfile.TemporaryDirectory() as tmp:
            export_dir = Path(tmp) / "public"
            export_dir.mkdir()
            per_game = [{"id": "sol", "name": "SOL", "fetched": True, "scanned": 1, "candidates": 1, "notice": 1, "samples": []}]
            with mock.patch.object(scraper, "collect_from_adapters", return_value=([_alert("n1")], [], 1, 1, per_game)), \
                 mock.patch.object(scraper, "notify_fcm_new_alerts") as mocked:
                # 기준선(alerts.json)이 없으면 기존 글 전체를 푸시하지 않도록 호출하지 않음
                scraper.run_scrape(export_dir=export_dir, send_push=True)
                mocked.assert_not_called()

                # --no-push 상당 (send_push=False)
                (export_dir / "alerts.json").write_text(json.dumps({"alerts": []}), encoding="utf-8")
                scraper.run_scrape(export_dir=export_dir, send_push=False)
                mocked.assert_not_called()


if __name__ == "__main__":
    unittest.main()
