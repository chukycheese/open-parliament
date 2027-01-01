"""발언 수집 실패 알림 워크플로 배선 회귀 테스트 (이슈 #178).

"Collect speeches (minutes)" 단계의 ConnectTimeout이 continue-on-error에
흡수되어 Daily Pipeline은 성공, Watchdog은 무반응이었다. 다음을 검사한다.
1. daily-pipeline.yml: 발언 수집 단계에 id가 있고, 결과 요약 단계가 outcome을
   본다(잡은 계속 성공 — 연속 실패 알림은 Watchdog 몫).
2. pipeline-watchdog.yml: speech_watchdog.py를 실행하고 임계 초과 시 ci-alert에
   알린다.

YAML 파서 의존성을 피하려고 텍스트 수준 검사를 쓴다(test_daily_pipeline_workflow.py
와 같은 방식).
"""
import sys
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
DAILY = BASE / ".github" / "workflows" / "daily-pipeline.yml"
WATCHDOG = BASE / ".github" / "workflows" / "pipeline-watchdog.yml"

SPEECH_STEP = "- name: Collect speeches (minutes)"


def load(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def step_block(text: str, start_marker: str) -> str:
    """start_marker가 나타나는 단계부터 다음 `- name:` 직전까지의 블록."""
    start = text.index(start_marker)
    next_step = text.find("- name:", start + len(start_marker))
    return text[start:] if next_step < 0 else text[start:next_step]


class DailyPipelineSpeechStepTest(unittest.TestCase):
    def test_speech_step_has_id(self):
        text = load(DAILY)
        block = step_block(text, SPEECH_STEP)
        self.assertIn("id: collect_speeches", block)

    def test_speech_step_keeps_continue_on_error(self):
        # 실패해도 파이프라인 나머지는 계속 돈다 — 이 정책은 유지한다(이슈 #178).
        text = load(DAILY)
        block = step_block(text, SPEECH_STEP)
        self.assertIn("continue-on-error: true", block)

    def test_summary_step_reads_outcome(self):
        text = load(DAILY)
        block = step_block(text, "- name: Summarize speech collection result")
        self.assertIn("steps.collect_speeches.outcome", block)
        # 잡을 실패시키지 않는다.
        self.assertNotIn("exit 1", block)

    def test_summary_step_warns_on_failure(self):
        text = load(DAILY)
        block = step_block(text, "- name: Summarize speech collection result")
        self.assertIn('"failure"', block)
        self.assertIn("::warning::", block)
        self.assertIn("$GITHUB_STEP_SUMMARY", block)

    def test_summary_step_reports_status_json_on_success(self):
        text = load(DAILY)
        block = step_block(text, "- name: Summarize speech collection result")
        self.assertIn("logs/speech_status.json", block)

    def test_speech_step_condition_unchanged(self):
        # 발언 수집 단계 자체의 실행 조건은 건드리지 않는다.
        text = load(DAILY)
        block = step_block(text, SPEECH_STEP)
        self.assertIn(
            "if: ${{ inputs.skip_collect != true && !cancelled() && "
            "steps.download_db.outputs.has_bills_db == 'true' }}", block)


class WatchdogSpeechCheckTest(unittest.TestCase):
    def test_checkout_added(self):
        text = load(WATCHDOG)
        self.assertIn("uses: actions/checkout@", text)

    def test_runs_speech_watchdog_script(self):
        text = load(WATCHDOG)
        block = step_block(text, "- name: Check consecutive speech collection failures")
        self.assertIn("python3 speech_watchdog.py", block)
        self.assertIn("--runs-json runs.json", block)
        self.assertIn("--out speech_watchdog_result.json", block)

    def test_alert_gate_wires_result_json(self):
        text = load(WATCHDOG)
        block = step_block(text, "- name: Alert if speech collection failed 3+ days in a row")
        self.assertIn("speech_watchdog_result.json", block)
        self.assertIn('["alert"]', block)
        self.assertIn("ci-alert", block)

    def test_script_step_name_matches_workflow_step(self):
        # 스크립트가 찾는 단계 이름이 daily-pipeline.yml의 실제 단계 이름과 같아야 한다.
        import speech_watchdog

        self.assertIn(f"- name: {speech_watchdog.SPEECH_STEP_NAME}", load(DAILY))

    def test_status_marker_strings_match(self):
        # Watchdog이 잡 로그에서 찾는 마커와 fetch_speeches.py가 찍는 마커가
        # 같은 문자열이어야 한다. 어느 쪽만 바뀌면 실패가 조용히 무시된다.
        import fetch_speeches
        import speech_watchdog

        self.assertEqual(speech_watchdog.MARKER_OK, fetch_speeches.STATUS_MARKER_OK)
        self.assertEqual(speech_watchdog.MARKER_FAILED, fetch_speeches.STATUS_MARKER_FAILED)

    def test_speech_script_prints_marker_on_both_paths(self):
        # 성공·실패 양쪽 경로에서 마커를 찍어야 Watchdog 판별이 가능하다.
        import fetch_speeches

        source = (BASE / "fetch_speeches.py").read_text(encoding="utf-8")
        self.assertIn("print(STATUS_MARKER_OK)", source)
        self.assertIn("print(STATUS_MARKER_FAILED)", source)
        self.assertIn(f'STATUS_MARKER_OK = "{fetch_speeches.STATUS_MARKER_OK}"', source)
        self.assertIn(f'STATUS_MARKER_FAILED = "{fetch_speeches.STATUS_MARKER_FAILED}"', source)


if __name__ == "__main__":
    unittest.main()
