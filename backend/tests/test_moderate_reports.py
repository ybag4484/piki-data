"""관리자 스크립트(moderate_reports) 오프라인 단위 테스트."""
from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import moderate_reports as mr  # noqa: E402


def _doc(doc_id: str, **fields) -> dict:
    return {"id": doc_id, "_name": f"projects/demo/databases/(default)/documents/questions/{doc_id}", **fields}


class DecodeTests(unittest.TestCase):
    def test_decode_document(self):
        raw = {
            "name": "projects/demo/databases/(default)/documents/questions/q1",
            "fields": {
                "title": {"stringValue": "리니지M 점검 시간?"},
                "body": {"stringValue": "궁금해요"},
                "reportCount": {"integerValue": "2"},
                "hidden": {"booleanValue": False},
                "answered": {"integerValue": "0"},
                "createdAtMs": {"doubleValue": 123.0},
                "game": {"nullValue": None},
                "tags": {"arrayValue": {"values": [{"stringValue": "점검"}]}},
            },
        }
        doc = mr.decode_document(raw)
        self.assertEqual(doc["id"], "q1")
        self.assertEqual(doc["title"], "리니지M 점검 시간?")
        self.assertEqual(doc["reportCount"], 2)
        self.assertIs(doc["hidden"], False)
        self.assertEqual(doc["createdAtMs"], 123.0)
        self.assertIsNone(doc["game"])
        self.assertEqual(doc["tags"], ["점검"])


class SuspiciousTests(unittest.TestCase):
    def test_url_and_spam_keywords(self):
        self.assertEqual(mr.suspicious_reasons("정기점검 안내", "수요일 새벽에 진행돼요"), [])
        reasons = mr.suspicious_reasons("고수익 부업", "텔레그램으로 오세요 https://spam.example/x")
        joined = " / ".join(reasons)
        self.assertIn("외부링크 포함", joined)
        self.assertIn("스팸 키워드", joined)
        self.assertIn("텔레그램", joined)

    def test_repeat_chars(self):
        reasons = mr.suspicious_reasons("ㅋㅋㅋ", "ㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋ")
        self.assertIn("반복 문자 도배", reasons)


class PlanTests(unittest.TestCase):
    def test_summarize_and_plan(self):
        reports = [
            {"targetType": "question", "targetId": "q1", "questionId": None, "reporterUid": "u1", "category": "광고·외부링크"},
            {"targetType": "question", "targetId": "q1", "questionId": None, "reporterUid": "u2", "category": "스팸·도배"},
            {"targetType": "question", "targetId": "q1", "questionId": None, "reporterUid": "u3", "category": "스팸·도배"},
            {"targetType": "answer", "targetId": "a1", "questionId": "q2", "reporterUid": "u1", "category": "욕설·비방"},
            {"targetType": "answer", "targetId": "a2", "questionId": "q2", "reporterUid": "u1", "category": "기타"},
            {"targetType": "answer", "targetId": "a2", "questionId": "q2", "reporterUid": "u2", "category": "기타"},
            {"targetType": "answer", "targetId": "a2", "questionId": "q2", "reporterUid": "u3", "category": "기타"},
        ]
        summary = mr.summarize_reports(reports)
        self.assertEqual(summary["question:q1"]["count"], 3)
        self.assertEqual(sorted(summary["question:q1"]["categories"]), ["광고·외부링크", "스팸·도배"])
        self.assertEqual(summary["answer:a2"]["questionId"], "q2")

        questions = [
            _doc("q1", title="대리작업 합니다", body="카톡 주세요", reportCount=2, hidden=False, authorNickname="스팸"),
            _doc("q2", title="쿠폰 질문", body="쿠폰이 안 먹어요", reportCount=0, hidden=False, authorNickname="나"),
            _doc("q3", title="이미 숨김", body="이미 숨김", reportCount=3, hidden=True, authorNickname="누군가"),
        ]
        answers = {
            "q1": [],
            "q2": [
                _doc("a1", body="텔레그램으로 연락 주세요", reportCount=1, hidden=False, authorNickname="답변자1"),
                _doc("a2", body="방문해 주세요 www.ads.example", reportCount=0, hidden=False, authorNickname="답변자2"),
            ],
            "q3": [],
        }
        plan = mr.build_moderation_plan(questions, answers, summary, min_reports=3)
        reported_ids = {e["targetId"] for e in plan["reported"]}
        self.assertIn("q1", reported_ids)  # 신고 3회 누적
        self.assertIn("a2", reported_ids)  # 신고 3회 누적
        self.assertNotIn("a1", reported_ids)
        suspicious_ids = {e["targetId"] for e in plan["suspicious"]}
        self.assertEqual(suspicious_ids, {"a1"})  # 신고 1회뿐이지만 스팸 키워드 의심
        hidden_ids = {e["targetId"] for e in plan["hidden"]}
        self.assertEqual(hidden_ids, {"q3"})
        # q1 은 신고 누적과 스팸 키워드 모두 있지만 reported 로 한 번만 계획
        q1_entries = [e for e in plan["reported"] if e["targetId"] == "q1"]
        self.assertEqual(len(q1_entries), 1)
        self.assertIn("신고 3회 누적", q1_entries[0]["reasons"])
        # 의심 글은 hidden=false 상태
        self.assertTrue(all(e["hidden"] is False for e in plan["suspicious"]))


class MainTests(unittest.TestCase):
    def test_main_without_firebase_is_safe_skip(self):
        buf = io.StringIO()
        with mock.patch.dict(os.environ, {"FCM_SERVICE_ACCOUNT_JSON": ""}, clear=False), \
             contextlib.redirect_stdout(buf):
            code = mr.main([])
        self.assertEqual(code, 0)
        payload = json.loads(buf.getvalue())
        self.assertTrue(payload["skipped"])
        self.assertEqual(payload["reason"], "firebase_not_configured")


if __name__ == "__main__":
    unittest.main()
