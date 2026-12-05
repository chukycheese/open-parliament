import sys
import unittest
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from summary_lint import lint


@dataclass
class _Impact:
    citizens: str = "국민 생활 편익이 확대됨."
    industry: str = "관련 산업계의 부담이 완화됨."


@dataclass
class _Summary:
    one_line_summary: str = "법률상 의무를 명확히 정비하는 개정안이다."
    key_points: List[str] = field(
        default_factory=lambda: ["기준 정비함.", "절차 보완함.", "감독 강화함."]
    )
    stakeholder_impact: _Impact = field(default_factory=_Impact)
    issues_and_debates: str = "적용 범위 명확화가 주요 쟁점이다."
    tags: List[str] = field(default_factory=lambda: ["#법제", "#정비", "#의정"])


class SummaryLintTest(unittest.TestCase):
    def test_allows_statutory_korean_phrases(self):
        cases = [
            "사업자는 보고서를 서면으로 작성해야 하는 의무가 있다.",
            "소규모 사업장은 과징금 부과 대상에서 제외해야 한다는 주장이다.",
            "국무위원은 국회 대정부질문에 성실히 답변해야 한다.",
        ]
        for text in cases:
            summary = _Summary(issues_and_debates=text)
            codes = [issue.code for issue in lint(summary)]
            self.assertNotIn("meta_commentary", codes, msg=f"false positive on: {text}")

    def test_flags_genuine_meta_commentary(self):
        cases = [
            "요약을 작성해야 하는 법안이다.",
            "프롬프트 지침에 따라 정리한 결과이다.",
            "문체로 서술하겠습니다.",
            "구조화된 데이터로만 생성함.",
            "제안이유와 주요 내용을 바탕으로 작성함.",
            "사용자 질문에 해당하는 항목이다.",
        ]
        for text in cases:
            summary = _Summary(issues_and_debates=text)
            codes = [issue.code for issue in lint(summary)]
            self.assertIn("meta_commentary", codes, msg=f"missed meta commentary: {text}")


if __name__ == "__main__":
    unittest.main()
