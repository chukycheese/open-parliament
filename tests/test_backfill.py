"""backfill.py / summarize_bill.py 의 순수 로직 단위 테스트 (이슈 #7).

실행: python -m unittest discover -s tests -v
"""
import sys
import unittest
from pathlib import Path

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
        self.assertEqual(backfill.run_exit_code(10, 10), 1)

    def test_nothing_processed(self):
        self.assertEqual(backfill.run_exit_code(0, 0), 0)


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


if __name__ == "__main__":
    unittest.main()
