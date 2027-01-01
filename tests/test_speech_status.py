"""fetch_speeches 상태 기록·타임아웃 회귀 테스트 (이슈 #178).

record.assembly.go.kr이 GitHub 러너에서 3일 연속 ConnectTimeout으로 실패해도
continue-on-error에 흡수되어 파이프라인은 성공 처리됐다. 실행 결과를 상태
JSON으로 남기고, 블록된 연결을 빠르게 실패 처리하는지 검사한다.

실행: python -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_speeches  # noqa: E402


class ClientTimeoutTest(unittest.TestCase):
    """연결과 읽기 타임아웃이 분리되어 있는지 검사 (이슈 #178)."""

    def test_connect_timeout_is_capped(self):
        client = fetch_speeches._client()
        try:
            self.assertEqual(client.timeout.connect, 15.0)
            self.assertEqual(client.timeout.read, 120.0)
            self.assertEqual(client.timeout.write, 120.0)
        finally:
            client.close()

    def test_env_overrides(self):
        original_connect = fetch_speeches.DEFAULT_CONNECT_TIMEOUT
        original_read = fetch_speeches.DEFAULT_READ_TIMEOUT
        fetch_speeches.DEFAULT_CONNECT_TIMEOUT = 5.0
        fetch_speeches.DEFAULT_READ_TIMEOUT = 30.0
        try:
            client = fetch_speeches._client()
            try:
                self.assertEqual(client.timeout.connect, 5.0)
                self.assertEqual(client.timeout.read, 30.0)
            finally:
                client.close()
        finally:
            fetch_speeches.DEFAULT_CONNECT_TIMEOUT = original_connect
            fetch_speeches.DEFAULT_READ_TIMEOUT = original_read


class WriteStatusTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "logs", "speech_status.json")

    def test_creates_parent_dirs_and_valid_json(self):
        status = fetch_speeches.record_success(
            {"since": "2026-07-04", "listed": 500, "collected": 40, "speeches": 16858,
             "chars": 4200000, "matched": 15000, "failed": []},
            "2027-01-01T00:00:00Z", "2027-01-01T00:05:00Z", path=self.path)
        with open(self.path, encoding="utf-8") as fp:
            stored = json.load(fp)
        self.assertEqual(stored, status)
        self.assertTrue(stored["ok"])
        self.assertEqual(stored["consecutive_failures"], 0)
        self.assertEqual(stored["last_success_at"], "2027-01-01T00:05:00Z")
        self.assertEqual(stored["failed_meetings"], 0)
        self.assertEqual(stored["collected"], 40)

    def test_failure_increments_consecutive_failures(self):
        fetch_speeches.record_failure("httpx.ConnectTimeout: timed out",
                                      "2027-01-01T00:00:00Z", "2027-01-01T00:01:00Z",
                                      path=self.path)
        status = fetch_speeches.record_failure("httpx.ConnectTimeout: timed out",
                                               "2027-01-02T00:00:00Z",
                                               "2027-01-02T00:01:00Z", path=self.path)
        with open(self.path, encoding="utf-8") as fp:
            stored = json.load(fp)
        self.assertFalse(stored["ok"])
        self.assertEqual(stored["consecutive_failures"], 2)
        self.assertIsNone(stored["last_success_at"])
        self.assertIn("ConnectTimeout", stored["error"])
        self.assertEqual(status["consecutive_failures"], 2)

    def test_failure_after_success_keeps_last_success_at(self):
        fetch_speeches.record_success(
            {"since": "2026-07-04", "listed": 1, "collected": 1, "speeches": 10,
             "chars": 100, "matched": 5, "failed": []},
            "2026-12-28T00:00:00Z", "2026-12-28T00:05:00Z", path=self.path)
        status = fetch_speeches.record_failure("httpx.ConnectTimeout: timed out",
                                               "2026-12-29T00:00:00Z",
                                               "2026-12-29T00:01:00Z", path=self.path)
        self.assertEqual(status["last_success_at"], "2026-12-28T00:05:00Z")
        self.assertEqual(status["consecutive_failures"], 1)

    def test_success_after_failures_resets_and_records_streak(self):
        for _ in range(3):
            fetch_speeches.record_failure("boom", "2027-01-01T00:00:00Z",
                                          "2027-01-01T00:01:00Z", path=self.path)
        status = fetch_speeches.record_success(
            {"since": "2026-07-04", "listed": 1, "collected": 1, "speeches": 10,
             "chars": 100, "matched": 5, "failed": []},
            "2027-01-02T00:00:00Z", "2027-01-02T00:05:00Z", path=self.path)
        self.assertEqual(status["consecutive_failures"], 0)
        self.assertEqual(status["failed_streak"], 3)
        with open(self.path, encoding="utf-8") as fp:
            stored = json.load(fp)
        self.assertEqual(stored["last_success_at"], "2027-01-02T00:05:00Z")

    def test_corrupt_previous_file_is_ignored(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        with open(self.path, "w", encoding="utf-8") as fp:
            fp.write("not json{")
        status = fetch_speeches.record_failure("boom", "2027-01-01T00:00:00Z",
                                               "2027-01-01T00:01:00Z", path=self.path)
        self.assertEqual(status["consecutive_failures"], 1)

    def test_write_error_does_not_raise(self):
        # 디렉터리를 파일 경로로 쓰면 OSError가 나지만, 상태 기록 실패가
        # 수집 자체를 막으면 안 된다.
        blocked = os.path.join(self.dir, "blocked")
        with open(blocked, "w", encoding="utf-8") as fp:
            fp.write("x")
        fetch_speeches.write_status({"ok": True}, path=os.path.join(blocked, "nested.json"))

    def test_read_status_missing_file(self):
        self.assertEqual(fetch_speeches.read_status(os.path.join(self.dir, "nope.json")), {})


if __name__ == "__main__":
    unittest.main()
