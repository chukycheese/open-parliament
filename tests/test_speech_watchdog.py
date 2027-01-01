"""speech_watchdog 연속 실패 집계 회귀 테스트 (이슈 #178).

"Collect speeches (minutes)" 단계는 continue-on-error라 잡도 단계도 API상
success로 기록된다(2027-01-01 run 53048318519 확인). 잡 로그의
SPEECH_COLLECT_STATUS 마커로 연속 실패를 세는 로직을 검사한다.

실행: python -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import speech_watchdog  # noqa: E402


def run(run_id, conclusion="success", created="2026-12-31T22:26:30Z"):
    return {"id": run_id, "conclusion": conclusion, "created_at": created,
            "html_url": f"https://github.com/chukycheese/open-parliament/actions/runs/{run_id}"}


PIPELINE_JOB = {"id": 100, "name": "pipeline"}


def jobs_fetcher():
    def fetch(_run):
        return [PIPELINE_JOB]
    return fetch


def log_fetcher(logs):
    """실행 순서대로 (최신 먼저) 잡 로그를 돌려주는 fetch_log 콜백.

    None은 로그를 못 읽은(만료 등) 경우를 흉내 낸다.
    """
    queue = list(logs)

    def fetch(_job):
        return queue.pop(0) if queue else None
    return fetch


FAILED_LOG = "##[group]Run uv run python fetch_speeches.py\n" \
    "SPEECH_COLLECT_STATUS: failed\n" \
    "##[error]Process completed with exit code 1.\n"
OK_LOG = "##[group]Run uv run python fetch_speeches.py\n" \
    "SPEECH_COLLECT_STATUS: ok\n"
# 마커 도입 전 실행의 실제 로그 형태(2026-12-31 run 53048318519 축약).
LEGACY_FAILED_LOG = "2026-12-31T22:31:59Z ##[group]Run uv run python fetch_speeches.py\n" \
    "httpx.ConnectTimeout: timed out\n" \
    "Traceback (most recent call last):\n" \
    "  File \"fetch_speeches.py\", line 664, in collect\n" \
    "2026-12-31T22:38:07Z ##[error]Process completed with exit code 1.\n" \
    "2026-12-31T22:38:08Z ##[group]Run uv run python fetch_member_profiles.py\n"
LEGACY_OK_LOG = "##[group]Run uv run python fetch_speeches.py\n" \
    "기간 2026-07-04 이후 · 목록 500건 · 이번 40건 · 발언 16,858건\n" \
    "##[group]Run uv run python fetch_member_profiles.py\n"


class SpeechStatusFromLogTest(unittest.TestCase):
    def test_failed_marker(self):
        self.assertIs(speech_watchdog.speech_status_from_log(FAILED_LOG), False)

    def test_ok_marker(self):
        self.assertIs(speech_watchdog.speech_status_from_log(OK_LOG), True)

    def test_missing_marker_is_unknown(self):
        self.assertIsNone(speech_watchdog.speech_status_from_log("##[error]exit code 1"))
        self.assertIsNone(speech_watchdog.speech_status_from_log(""))
        self.assertIsNone(speech_watchdog.speech_status_from_log(None))

    def test_both_markers_use_last_occurrence(self):
        log = OK_LOG + "재실행\n" + FAILED_LOG
        self.assertIs(speech_watchdog.speech_status_from_log(log), False)
        log = FAILED_LOG + "재실행\n" + OK_LOG
        self.assertIs(speech_watchdog.speech_status_from_log(log), True)

    def test_legacy_log_failure_is_detected(self):
        # 마커 도입 전 실행도 실패 표식(##[error])으로 판별한다 — 2026-12-29~31
        # 연속 실패를 Watchdog이 놓치지 않게 한다(이슈 #178).
        self.assertIs(speech_watchdog.speech_status_from_log(LEGACY_FAILED_LOG), False)

    def test_legacy_log_success_is_detected(self):
        self.assertIs(speech_watchdog.speech_status_from_log(LEGACY_OK_LOG), True)

    def test_legacy_step_missing_is_unknown(self):
        # 단계가 생략된 실행(그룹 자체가 없음)은 상태를 알 수 없다.
        log = "##[group]Run uv run python fetch_votes.py\n##[error]Process completed with exit code 1.\n"
        self.assertIsNone(speech_watchdog.speech_status_from_log(log))

    def test_marker_takes_precedence_over_legacy_error(self):
        # 마커가 있으면 레거시 판별은 하지 않는다(마커가 더 정확하다).
        log = LEGACY_FAILED_LOG + "\n" + OK_LOG
        self.assertIs(speech_watchdog.speech_status_from_log(log), True)


class ConsecutiveFailuresTest(unittest.TestCase):
    def test_three_failures_alert(self):
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2), run(3), run(4)],
            jobs_fetcher(), log_fetcher([FAILED_LOG, FAILED_LOG, FAILED_LOG, OK_LOG]))
        self.assertEqual(result["consecutive_failures"], 3)
        self.assertEqual(result["latest_failure"]["run_id"], 1)
        self.assertIn("actions/runs/1", result["latest_failure"]["url"])
        self.assertEqual(result["checked_runs"], 4)

    def test_stops_at_success(self):
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2), run(3)],
            jobs_fetcher(), log_fetcher([FAILED_LOG, OK_LOG, FAILED_LOG]))
        self.assertEqual(result["consecutive_failures"], 1)

    def test_missing_marker_stops_counting(self):
        # 오래된 워크플로 개정본이나 로그 만료는 상태를 알 수 없다 — 실패로 세지 않는다.
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2)], jobs_fetcher(), log_fetcher(["no marker", FAILED_LOG]))
        self.assertEqual(result["consecutive_failures"], 0)

    def test_unreadable_log_stops_counting(self):
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2)], jobs_fetcher(), log_fetcher([None, FAILED_LOG]))
        self.assertEqual(result["consecutive_failures"], 0)

    def test_cancelled_runs_are_skipped(self):
        # 취소된 실행은 잡 결과 자체가 없으므로 연속 실패 집계에서 건너뛴다.
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2, conclusion="cancelled"), run(3)],
            jobs_fetcher(), log_fetcher([FAILED_LOG, FAILED_LOG]))
        self.assertEqual(result["consecutive_failures"], 2)
        self.assertEqual(result["latest_failure"]["run_id"], 1)

    def test_missing_pipeline_job_stops_counting(self):
        def empty_jobs(_run):
            return []
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2)], empty_jobs, log_fetcher([FAILED_LOG]))
        self.assertEqual(result["consecutive_failures"], 0)
        self.assertEqual(result["checked_runs"], 1)

    def test_no_runs(self):
        result = speech_watchdog.count_consecutive_speech_failures(
            [], jobs_fetcher(), log_fetcher([]))
        self.assertEqual(result["consecutive_failures"], 0)
        self.assertIsNone(result["latest_failure"])

    def test_max_runs_caps_checked_runs(self):
        result = speech_watchdog.count_consecutive_speech_failures(
            [run(1), run(2), run(3), run(4)], jobs_fetcher(),
            log_fetcher([FAILED_LOG] * 4), max_runs=2)
        self.assertEqual(result["consecutive_failures"], 2)
        self.assertEqual(result["checked_runs"], 2)


class BuildResultTest(unittest.TestCase):
    def test_alert_at_threshold(self):
        result = speech_watchdog.build_result(
            [run(1), run(2), run(3)], threshold=3, max_runs=7,
            checked_at="2027-01-01T01:00:00Z", fetch_jobs=jobs_fetcher(),
            fetch_log=log_fetcher([FAILED_LOG, FAILED_LOG, FAILED_LOG]))
        self.assertTrue(result["alert"])
        self.assertEqual(result["threshold"], 3)

    def test_no_alert_below_threshold(self):
        result = speech_watchdog.build_result(
            [run(1), run(2)], threshold=3, max_runs=7,
            checked_at="2027-01-01T01:00:00Z", fetch_jobs=jobs_fetcher(),
            fetch_log=log_fetcher([FAILED_LOG, OK_LOG]))
        self.assertFalse(result["alert"])


class MainTest(unittest.TestCase):
    def test_main_writes_result_json(self):
        dir_ = tempfile.mkdtemp()
        runs_json = os.path.join(dir_, "runs.json")
        out_json = os.path.join(dir_, "speech_watchdog_result.json")
        with open(runs_json, "w", encoding="utf-8") as fp:
            json.dump({"workflow_runs": [run(1), run(2), run(3)]}, fp)
        code = speech_watchdog.main(
            ["--runs-json", runs_json, "--out", out_json, "--threshold", "3"],
            fetch_jobs=jobs_fetcher(),
            fetch_log=log_fetcher([FAILED_LOG, FAILED_LOG, FAILED_LOG]))
        self.assertEqual(code, 0)
        with open(out_json, encoding="utf-8") as fp:
            result = json.load(fp)
        self.assertTrue(result["alert"])
        self.assertEqual(result["consecutive_failures"], 3)
        self.assertTrue(result["checked_at"].endswith("Z"))

    def test_main_missing_runs_file_is_not_fatal(self):
        dir_ = tempfile.mkdtemp()
        out_json = os.path.join(dir_, "speech_watchdog_result.json")
        code = speech_watchdog.main(
            ["--runs-json", os.path.join(dir_, "gone.json"), "--out", out_json],
            fetch_jobs=jobs_fetcher(), fetch_log=log_fetcher([]))
        self.assertEqual(code, 0)
        with open(out_json, encoding="utf-8") as fp:
            result = json.load(fp)
        self.assertFalse(result["alert"])
        self.assertEqual(result["consecutive_failures"], 0)


if __name__ == "__main__":
    unittest.main()
