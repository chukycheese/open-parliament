"""backfill.py / summarize_bill.py 의 순수 로직 단위 테스트 (이슈 #7).

실행: python -m unittest discover -s tests -v
"""
import io
import sqlite3
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import httpx
import openai

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import backfill  # noqa: E402
import db  # noqa: E402
import summarize_bill  # noqa: E402


class RunExitCodeTest(unittest.TestCase):
    def test_no_failures(self):
        self.assertEqual(backfill.run_exit_code(200, 0), 0)

    def test_minor_failures_do_not_fail_the_job(self):
        # 소수 실패로 job 을 실패시키면 R2 업로드·배포까지 멈춘다
        self.assertEqual(backfill.run_exit_code(200, 20), 0)
        self.assertEqual(backfill.run_exit_code(2, 1), 0)  # 정확히 50%는 경고

    def test_major_failures_fail_the_job(self):
        self.assertEqual(backfill.run_exit_code(200, 120), 1)
        self.assertEqual(backfill.run_exit_code(10, 10), 0)  # 표본 20건 미만은 게이트 없음
        self.assertEqual(backfill.run_exit_code(40, 40), 1)

    def test_nothing_processed(self):
        self.assertEqual(backfill.run_exit_code(0, 0), 0)

    def test_rate_limited_failures_are_not_permanent(self):
        # 429 만으로 실패한 실행은 쿼터 문제 — job 을 실패시키지 않는다 (이슈 #61)
        self.assertEqual(backfill.run_exit_code(100, 80, rate_limited=80), 0)
        self.assertEqual(backfill.run_exit_code(100, 100, rate_limited=95), 0)
        # 429 가 아닌 영구 실패가 절반을 넘으면 그대로 실패
        self.assertEqual(backfill.run_exit_code(100, 70, rate_limited=10), 1)
        self.assertEqual(backfill.run_exit_code(100, 50, rate_limited=10), 0)

    def test_tiny_sample_never_trips_the_gate(self):
        # 진단용 limit=1 실행에서 1건 실패 = 100% 로 ci(alert) 이슈가 열렸다
        self.assertEqual(backfill.run_exit_code(1, 1), 0)
        self.assertEqual(backfill.run_exit_code(backfill.MIN_SAMPLE_FOR_GATE - 1, 20), 0)
        self.assertEqual(backfill.run_exit_code(backfill.MIN_SAMPLE_FOR_GATE, 20), 1)

    def test_source_unavailable_bills_excluded_from_gate_ratio(self):
        # #127 재현: 94건 중 원문 미공개 59건 + 정상 저장 35건 -> 평가 가능 35건 중 영구 실패 0건
        self.assertEqual(backfill.run_exit_code(94, 59, source_unavailable=59), 0)
        # 나머지 35건마저 LLM/파서 장애로 실패하면 35/35 = 100%로 게이트 작동 유지
        self.assertEqual(backfill.run_exit_code(94, 94, source_unavailable=59), 1)
        # 원문 미공개 제외 후 평가 가능 표본이 MIN_SAMPLE_FOR_GATE 미만이면 통과
        self.assertEqual(backfill.run_exit_code(30, 25, source_unavailable=25), 0)


class RateLimitDetectTest(unittest.TestCase):
    def test_recognises_quota_errors(self):
        self.assertTrue(backfill.is_rate_limit_error("Error code: 429 - quota"))
        self.assertTrue(backfill.is_rate_limit_error("summary: RateLimitError('slow down')"))
        self.assertTrue(backfill.is_rate_limit_error("Too Many Requests"))
        self.assertTrue(backfill.is_rate_limit_error("rate limit exceeded"))

    def test_ignores_other_errors(self):
        self.assertFalse(backfill.is_rate_limit_error("parse: 파일 없음"))
        self.assertFalse(backfill.is_rate_limit_error(""))
        self.assertFalse(backfill.is_rate_limit_error(None))

    def test_recognises_withdrawn_and_source_unavailable(self):
        self.assertTrue(backfill.is_withdrawn_error("parse: 원문 없음 (철회)"))
        self.assertFalse(backfill.is_withdrawn_error("parse: 원문 미공개 (다운로드 HTTP 400)"))
        self.assertTrue(backfill.is_source_unavailable_error("parse: 원문 없음 (철회)"))
        self.assertTrue(backfill.is_source_unavailable_error("parse: 원문 미공개 (빈 응답)"))
        self.assertTrue(backfill.is_source_unavailable_error("parse: 다운로드 HTTP 400"))
        self.assertTrue(backfill.is_source_unavailable_error("parse: 다운로드 HTTP 404"))
        self.assertFalse(backfill.is_source_unavailable_error("parse: 다운로드 HTTP 500"))
        self.assertFalse(backfill.is_source_unavailable_error("summary: ConnectionError"))


class DefaultsTest(unittest.TestCase):
    def test_default_limit_is_a_realistic_batch(self):
        self.assertGreaterEqual(backfill.DEFAULT_LIMIT, 150)
        self.assertLessEqual(backfill.DEFAULT_LIMIT, 200)

    def test_default_budget_fits_job_timeout(self):
        self.assertLessEqual(backfill.DEFAULT_MAX_SECONDS, 4 * 3600)
        self.assertGreater(backfill.DEFAULT_MAX_SECONDS, 0)

    def test_workers_are_positive(self):
        self.assertGreaterEqual(backfill.DEFAULT_WORKERS, 1)


class FmtDurationTest(unittest.TestCase):
    def test_formats(self):
        self.assertEqual(backfill.fmt_duration(45), "45초")
        self.assertEqual(backfill.fmt_duration(90), "1분 30초")
        self.assertEqual(backfill.fmt_duration(3.5 * 3600), "3시간 30분")


class RateLimiterTest(unittest.TestCase):
    def test_penalize_slows_down_but_has_a_floor(self):
        limiter = summarize_bill.RateLimiter(20, min_rpm=5)
        before = limiter.interval
        limiter.penalize()
        self.assertGreater(limiter.interval, before)
        for _ in range(100):
            limiter.penalize()
        self.assertEqual(limiter.rpm, 5)

    def test_reward_recovers_toward_cap_only(self):
        limiter = summarize_bill.RateLimiter(20)
        limiter.penalize()
        for _ in range(100):
            limiter.reward()
        self.assertEqual(limiter.rpm, 20)

    def test_disabled_limiter_is_noop(self):
        limiter = summarize_bill.RateLimiter(0)
        limiter.wait()
        limiter.penalize()
        limiter.reward()
        self.assertEqual(limiter.rpm, 0)


class RetryAfterTest(unittest.TestCase):
    class _Response:
        def __init__(self, headers):
            self.headers = headers

    class _Exc(Exception):
        def __init__(self, headers=None):
            super().__init__("429")
            if headers is not None:
                self.response = self._make(headers)

        @staticmethod
        def _make(headers):
            return RetryAfterTest._Response(headers)

    def test_reads_header(self):
        exc = self._Exc({"retry-after": "12"})
        self.assertEqual(summarize_bill._retry_after(exc), 12.0)

    def test_missing_header(self):
        self.assertIsNone(summarize_bill._retry_after(self._Exc()))
        self.assertIsNone(summarize_bill._retry_after(self._Exc({"x-other": "1"})))

    def test_bad_header(self):
        self.assertIsNone(summarize_bill._retry_after(self._Exc({"retry-after": "soon"})))


class SummarizeRateLimitPropagationTest(unittest.TestCase):
    def test_rate_limit_error_propagates_without_lint_loop_amplification(self):
        req = httpx.Request("POST", "https://example.com/v1/chat/completions")
        resp = httpx.Response(429, request=req)
        rate_err = openai.RateLimitError("429", response=resp, body=None)

        with mock.patch("summarize_bill._parse_with_retry", side_effect=rate_err) as m_parse:
            with self.assertRaises(openai.RateLimitError):
                summarize_bill.summarize_bill("테스트 법안", "원문 내용", client=mock.MagicMock())
        self.assertEqual(m_parse.call_count, 1)


class BackfillRunControlTest(unittest.TestCase):
    def test_checkpoint_runs_between_batches(self):
        bills = [{"bill_id": f"B{i}", "bill_name": f"법안{i}"} for i in range(4)]

        def fake_batch(_status, limit=10):
            return [bills.pop(0) for _ in range(min(limit, len(bills)))]

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 4, "summarized": 0, "failed": 0}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch("backfill.process_one", return_value={"ok": True, "stage": "saved", "seconds": 0.01, "usage": []}),
            mock.patch("backfill.mark_backlog"),
            mock.patch("backfill.log_run"),
            mock.patch("backfill._run_checkpoint", return_value=True) as m_ckpt,
        ):
            code = backfill.run(
                limit=4,
                workers=1,
                max_seconds=60,
                checkpoint_every=2,
                checkpoint_cmd="echo ckpt",
            )

        self.assertEqual(code, 0)
        self.assertGreaterEqual(m_ckpt.call_count, 1)
        m_ckpt.assert_called_with("echo ckpt")

    def test_time_budget_stops_cleanly_during_batch(self):
        bills = [{"bill_id": f"B{i}", "bill_name": f"법안{i}"} for i in range(6)]
        tick = iter([0.0, 0.1, 0.2, 2.0, 2.0, 2.0, 2.0])

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 6, "summarized": 0, "failed": 0}),
            mock.patch("backfill.get_backlog_batch", return_value=bills[:4]),
            mock.patch("backfill.process_one", return_value={"ok": True, "stage": "saved", "seconds": 0.01, "usage": []}),
            mock.patch("backfill.mark_backlog"),
            mock.patch("backfill.log_run") as m_log,
            mock.patch("backfill.time.monotonic", side_effect=lambda: next(tick, 2.0)),
        ):
            code = backfill.run(limit=6, workers=1, max_seconds=1.0)

        self.assertEqual(code, 0)
        logged = m_log.call_args.args[0]
        self.assertTrue(logged["timed_out"])
        self.assertLess(logged["saved"], 6)

    def test_429_only_failures_do_not_fail_the_run(self):
        bills = [{"bill_id": f"R{i}", "bill_name": f"법안{i}"} for i in range(30)]

        def fake_batch(_status, limit=10):
            return [bills.pop(0) for _ in range(min(limit, len(bills)))]

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 30, "summarized": 0, "failed": 0}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch(
                "backfill.process_one",
                return_value={"ok": False, "stage": "summary",
                              "error": "Error code: 429 - quota exceeded", "seconds": 0.01, "usage": []},
            ),
            mock.patch("backfill.mark_backlog"),
            mock.patch("backfill.log_run") as m_log,
        ):
            code = backfill.run(limit=30, workers=1, max_seconds=60)

        self.assertEqual(code, 0)
        logged = m_log.call_args.args[0]
        self.assertEqual(logged["rate_limited"], logged["failed"])
        self.assertEqual(logged["permanent_failed"], 0)

    def test_permanent_failures_still_fail_the_run(self):
        bills = [{"bill_id": f"P{i}", "bill_name": f"법안{i}"} for i in range(30)]

        def fake_batch(_status, limit=10):
            return [bills.pop(0) for _ in range(min(limit, len(bills)))]

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 30, "summarized": 0, "failed": 0}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch(
                "backfill.process_one",
                return_value={"ok": False, "stage": "parse", "error": "파일 없음",
                              "seconds": 0.01, "usage": []},
            ),
            mock.patch("backfill.mark_backlog"),
            mock.patch("backfill.log_run"),
        ):
            code = backfill.run(limit=30, workers=1, max_seconds=60)

        self.assertEqual(code, 1)

    def test_fast_non_429_failure_logs_error_and_tracks_blocked(self):
        bills = [{"bill_id": "FAST1", "bill_no": "2200100", "bill_name": "즉시 실패 법안"}]

        def fake_batch(_status, limit=10):
            return [bills.pop(0)] if bills else []

        buf = io.StringIO()
        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 1, "blocked": 1}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch(
                "backfill.process_one",
                return_value={
                    "ok": False,
                    "stage": "parse",
                    "error": "원문 파일을 찾지 못했습니다",
                    "seconds": 0.12,
                    "usage": [],
                },
            ),
            mock.patch("backfill.mark_backlog", return_value="blocked") as m_mark,
            mock.patch("backfill.log_run") as m_log,
            redirect_stdout(buf),
        ):
            code = backfill.run(limit=1, workers=1, max_seconds=60)

        self.assertEqual(code, 0)
        m_mark.assert_called_once_with(
            "FAST1",
            "failed",
            "parse: 원문 파일을 찾지 못했습니다",
            is_rate_limit=False,
        )
        out = buf.getvalue()
        self.assertIn("FAST1", out)
        self.assertIn("[blocked]", out)
        self.assertIn("parse: 원문 파일을 찾지 못했습니다", out)
        self.assertEqual(m_log.call_args.args[0]["blocked"], 1)

    def test_429_passes_is_rate_limit_true(self):
        bills = [{"bill_id": "RL1", "bill_no": "2200101", "bill_name": "한도 초과 법안"}]

        def fake_batch(_status, limit=10):
            return [bills.pop(0)] if bills else []

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 1, "failed": 0}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch(
                "backfill.process_one",
                return_value={
                    "ok": False,
                    "stage": "summary",
                    "error": "Error code: 429 - quota",
                    "seconds": 0.5,
                    "usage": [],
                },
            ),
            mock.patch("backfill.mark_backlog", return_value="failed") as m_mark,
            mock.patch("backfill.log_run"),
        ):
            backfill.run(limit=1, workers=1, max_seconds=60)

        m_mark.assert_called_once_with(
            "RL1",
            "failed",
            "summary: Error code: 429 - quota",
            is_rate_limit=True,
        )

    def test_unreleased_source_bills_do_not_trip_failure_gate(self):
        bills = [{"bill_id": f"B{i}", "bill_name": f"법안{i}"} for i in range(94)]
        outcomes = [{"ok": True, "stage": "saved", "seconds": 0.01, "usage": []} for _ in range(35)] + [
            {"ok": False, "stage": "parse", "error": "원문 미공개 (다운로드 HTTP 400)", "seconds": 0.01, "usage": []}
            for _ in range(59)
        ]

        def fake_batch(_status, limit=10):
            return [bills.pop(0) for _ in range(min(limit, len(bills)))]

        def fake_process(_bill, _client):
            return outcomes.pop(0)

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 94, "summarized": 35, "failed": 59}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch("backfill.process_one", side_effect=fake_process),
            mock.patch("backfill.mark_backlog", return_value="failed"),
            mock.patch("backfill.log_run") as m_log,
        ):
            code = backfill.run(limit=94, workers=1, max_seconds=60)

        self.assertEqual(code, 0)
        logged = m_log.call_args.args[0]
        self.assertEqual(logged["source_unavailable"], 59)
        self.assertEqual(logged["evaluable"], 35)
        self.assertEqual(logged["permanent_failed"], 0)

    def test_withdrawn_bill_passes_block_threshold_one(self):
        bills = [{"bill_id": "W1", "bill_no": "2200102", "bill_name": "철회된 법안"}]

        def fake_batch(_status, limit=10):
            return [bills.pop(0)] if bills else []

        with (
            mock.patch("backfill.init_db"),
            mock.patch("backfill.init_backlog_table"),
            mock.patch("backfill.sync_analyzed_backlog"),
            mock.patch("backfill.get_nim_client", return_value=object()),
            mock.patch("backfill.backlog_stats", return_value={"pending": 1, "blocked": 1}),
            mock.patch("backfill.get_backlog_batch", side_effect=fake_batch),
            mock.patch(
                "backfill.process_one",
                return_value={
                    "ok": False,
                    "stage": "parse",
                    "error": "원문 없음 (철회)",
                    "seconds": 0.2,
                    "usage": [],
                },
            ),
            mock.patch("backfill.mark_backlog", return_value="blocked") as m_mark,
            mock.patch("backfill.log_run") as m_log,
        ):
            code = backfill.run(limit=1, workers=1, max_seconds=60)

        self.assertEqual(code, 0)
        m_mark.assert_called_once_with(
            "W1",
            "failed",
            "parse: 원문 없음 (철회)",
            is_rate_limit=False,
            block_threshold=1,
        )
        self.assertEqual(m_log.call_args.args[0]["blocked"], 1)
        self.assertEqual(m_log.call_args.args[0]["source_unavailable"], 1)


class BacklogLivelockTest(unittest.TestCase):
    def _seed(self, db_path: str):
        db.init_backlog_table(db_path)
        db.upsert_backlog(
            [
                {
                    "bill_id": "NEW_FAIL",
                    "bill_no": "2200999",
                    "bill_name": "반복 실패 최신 법안",
                    "propose_date": "2026-12-08",
                },
                {
                    "bill_id": "FRESH_OLD",
                    "bill_no": "2200500",
                    "bill_name": "신규 대기 법안",
                    "propose_date": "2026-12-01",
                },
                {
                    "bill_id": "RATE_LIMIT",
                    "bill_no": "2200800",
                    "bill_name": "429 한도 초과 법안",
                    "propose_date": "2026-12-05",
                },
            ],
            db_path=db_path,
        )

    def test_migrates_legacy_bill_backlog_without_non_429_column(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = str(Path(tmp) / "legacy.db")
            conn = sqlite3.connect(db_path)
            conn.execute("""
                CREATE TABLE bill_backlog (
                    bill_id TEXT PRIMARY KEY,
                    bill_no TEXT,
                    bill_name TEXT,
                    proposer TEXT,
                    propose_date TEXT,
                    committee TEXT,
                    detail_link TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    attempts INTEGER NOT NULL DEFAULT 0,
                    error TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)
            conn.execute(
                "INSERT INTO bill_backlog (bill_id, bill_no, bill_name, propose_date) "
                "VALUES ('LEG1', '2200001', '기존 법안', '2026-11-01')"
            )
            conn.commit()
            conn.close()

            db.init_backlog_table(db_path)
            batch = db.get_backlog_batch("pending", limit=10, db_path=db_path)
            self.assertEqual(len(batch), 1)
            self.assertEqual(batch[0]["non_429_failures"], 0)

    def test_non_429_failures_deprioritize_then_block_after_three_attempts(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = str(Path(tmp) / "bills.db")
            self._seed(db_path)

            # 1차·2차 비-429 실패: failed 상태이며 retry-failed 시 뒤로 밀린다
            self.assertEqual(
                db.mark_backlog("NEW_FAIL", "failed", "parse: 없음", db_path=db_path, is_rate_limit=False),
                "failed",
            )
            self.assertEqual(db.reset_failed_backlog(db_path=db_path), 1)
            order = [r["bill_id"] for r in db.get_backlog_batch("pending", limit=10, db_path=db_path)]
            self.assertEqual(order, ["RATE_LIMIT", "FRESH_OLD", "NEW_FAIL"])

            self.assertEqual(
                db.mark_backlog("NEW_FAIL", "failed", "parse: 없음", db_path=db_path, is_rate_limit=False),
                "failed",
            )
            db.reset_failed_backlog(db_path=db_path)

            # 3차 비-429 실패: blocked 로 격리되며 retry-failed 로 돌아오지 않는다
            self.assertEqual(
                db.mark_backlog("NEW_FAIL", "failed", "parse: 없음", db_path=db_path, is_rate_limit=False),
                "blocked",
            )
            self.assertEqual(db.reset_failed_backlog(db_path=db_path), 0)
            order_after_block = [
                r["bill_id"] for r in db.get_backlog_batch("pending", limit=10, db_path=db_path)
            ]
            self.assertNotIn("NEW_FAIL", order_after_block)
            self.assertEqual(db.backlog_stats(db_path=db_path).get("blocked"), 1)

            # 명시적 include_blocked=True 일 때만 복구된다
            self.assertEqual(db.reset_failed_backlog(db_path=db_path, include_blocked=True), 1)
            order_recovered = [
                r["bill_id"] for r in db.get_backlog_batch("pending", limit=10, db_path=db_path)
            ]
            self.assertEqual(order_recovered[0], "NEW_FAIL")

    def test_429_failures_remain_retryable_and_never_block(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = str(Path(tmp) / "bills.db")
            self._seed(db_path)

            for _ in range(5):
                status = db.mark_backlog(
                    "RATE_LIMIT",
                    "failed",
                    "summary: Error code: 429 - quota",
                    db_path=db_path,
                    is_rate_limit=True,
                )
                self.assertEqual(status, "failed")
                self.assertEqual(db.reset_failed_backlog(db_path=db_path), 1)

            rows = {r["bill_id"]: r for r in db.get_backlog_batch("pending", limit=10, db_path=db_path)}
            self.assertIn("RATE_LIMIT", rows)
            self.assertEqual(rows["RATE_LIMIT"]["attempts"], 5)
            self.assertEqual(rows["RATE_LIMIT"]["non_429_failures"], 0)
            self.assertEqual(db.backlog_stats(db_path=db_path).get("blocked", 0), 0)

    def test_success_resets_non_429_failure_counter(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = str(Path(tmp) / "bills.db")
            self._seed(db_path)

            db.mark_backlog("NEW_FAIL", "failed", "parse: 일시 오류", db_path=db_path, is_rate_limit=False)
            db.mark_backlog("NEW_FAIL", "failed", "parse: 일시 오류", db_path=db_path, is_rate_limit=False)
            db.mark_backlog("NEW_FAIL", "summarized", None, db_path=db_path)

            row = db.get_backlog_batch("summarized", limit=10, db_path=db_path)[0]
            self.assertEqual(row["bill_id"], "NEW_FAIL")
            self.assertEqual(row["non_429_failures"], 0)
            self.assertIsNone(row["error"])


if __name__ == "__main__":
    unittest.main()
