"""backfill.py / summarize_bill.py 의 순수 로직 단위 테스트 (이슈 #7).

실행: python -m unittest discover -s tests -v
"""
import sys
import unittest
from pathlib import Path
from unittest import mock

import httpx
import openai

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import backfill  # noqa: E402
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


if __name__ == "__main__":
    unittest.main()
