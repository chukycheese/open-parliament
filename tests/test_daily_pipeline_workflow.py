"""daily-pipeline.yml의 bills.db 존재 확인 방식 회귀 테스트 (이슈 #176).

실행: python -m unittest discover -s tests -v

2026-12-30 daily-pipeline 실패
(https://github.com/chukycheese/open-parliament/actions/runs/52854424245)처럼
단계 조건의 `hashFiles('bills.db')` 평가가 120초를 넘으면 runner가
"The template is not valid" 오류로 단계를 실패 처리하고, 이는
continue-on-error: true로도 흡수되지 않아 잡 전체가 실패한다.
390MiB+ bills.db를 매 실행 15회 해시하는 대신, DB 다운로드 단계에서
존재 여부를 한 번만 확인해 `has_bills_db` output으로 전파하는 방식으로
바꿨는지 검사한다.

YAML 파서 의존성을 피하려고 텍스트 수준 검사를 쓴다. 조건식은 워크플로
전체에서 한 줄 문자열로 유지된다(개행 없음).
"""
import sys
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
WORKFLOW = BASE / ".github" / "workflows" / "daily-pipeline.yml"


def load_workflow_text() -> str:
    return WORKFLOW.read_text(encoding="utf-8")


class NoBillsDbHashFilesTest(unittest.TestCase):
    """조건 평가마다 bills.db를 재해시하는 hashFiles 패턴 금지."""

    def test_hash_files_bills_db_removed(self):
        text = load_workflow_text()
        self.assertNotIn(
            "hashFiles('bills.db')",
            text,
            "hashFiles('bills.db')는 120초 템플릿 타임아웃으로 잡 전체를 실패시킬 수 "
            "있습니다(이슈 #176). steps.download_db.outputs.has_bills_db를 사용하세요.",
        )

    def test_bills_dlt_duckdb_hash_files_untouched(self):
        # bills_dlt.duckdb는 dlt 수집 실패 시 삭제될 수 있어 다운로드 시점
        # 존재 여부로 대체할 수 없다 — 단 1회 평가는 그대로 유지한다.
        text = load_workflow_text()
        self.assertEqual(text.count("hashFiles('bills_dlt.duckdb')"), 1)


class DownloadDbOutputTest(unittest.TestCase):
    """download_db 단계가 has_bills_db output을 제대로 방출하는지 검사."""

    def test_download_step_has_id_and_output(self):
        text = load_workflow_text()
        self.assertIn("id: download_db", text)
        self.assertIn('"has_bills_db=true" >> "$GITHUB_OUTPUT"', text)
        self.assertIn('"has_bills_db=false" >> "$GITHUB_OUTPUT"', text)

    def test_output_emitted_in_download_step_block(self):
        # output 방출이 download_db 단계 블록 안에 있어야 한다.
        text = load_workflow_text()
        start = text.index("id: download_db")
        end = text.index("- name:", start)
        block = text[start:end]
        self.assertIn("if [ -f bills.db ]; then", block)
        self.assertIn('"has_bills_db=true" >> "$GITHUB_OUTPUT"', block)


class DownstreamConditionsTest(unittest.TestCase):
    """기존 hashFiles 조건 15곳이 모두 output 조건으로 바뀌었는지 검사."""

    def test_all_fifteen_conditions_reference_output(self):
        text = load_workflow_text()
        count = text.count("steps.download_db.outputs.has_bills_db == 'true'")
        self.assertEqual(
            count,
            15,
            "bills.db 존재 확인이 필요한 단계 조건은 15곳이며 모두 "
            "steps.download_db.outputs.has_bills_db로 바뀌어야 합니다.",
        )

    def test_conditions_are_single_line(self):
        # GitHub Actions 템플릿 표현식이 개행으로 깨지지 않았는지 간단한 가드.
        for line in load_workflow_text().splitlines():
            if "steps.download_db.outputs.has_bills_db" in line:
                self.assertIn("${{", line)
                self.assertIn("}}", line)


if __name__ == "__main__":
    unittest.main()
