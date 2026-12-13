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
            "제시된 법안은 기상 현상에 대한 관측 및 예측 능력을 강화하고 기후 위기 감시의 정확도를 높이는 데 중점을 둔다.",
            "기존 북한자료는 국가정보원의 지침에 따라 특수자료로 폐쇄 관리되었으나 개방 필요성이 제기되었다.",
            "현행법상 공모 지원 대상 선정 결과 공개 여부가 내부 지침에 따라 달라 투명성 확보에 한계가 있다.",
            "현행법은 대상 연령을 명시하지 않아 지침에 따라 자의적으로 연령 제한이 적용되어 불균등하다.",
            "정부는 기본계획에 안전관리 내용을 포함해야 하며 정기 실태조사를 실시한다.",
            "지원 대상 심사에서 불합리한 평가 항목을 제외해야 한다는 지적이 제기되었다.",
        ]
        for text in cases:
            summary = _Summary(issues_and_debates=text)
            codes = [issue.code for issue in lint(summary)]
            self.assertNotIn("meta_commentary", codes, msg=f"false positive on: {text}")

    def test_allows_legitimate_bill_content_with_overlap(self):
        cases = [
            "제안이유와 주요 내용을 둘러싼 논란이 있다.",
            "정부는 해당 내용을 포함하겠다고 밝혔다.",
            "이 법안은 구조화된 데이터를 제출하도록 규정한다.",
            "프롬프트 기술을 활용한 서비스 규정이 포함되어 있다.",
            "위원회는 해당 의안을 기술해야 하는 의무를 가진다.",
            "정부는 기본계획에 안전관리 내용을 포함해야 하며 정기 실태조사를 실시한다.",
        ]
        for text in cases:
            summary = _Summary(issues_and_debates=text)
            codes = [issue.code for issue in lint(summary)]
            self.assertNotIn("meta_commentary", codes, msg=f"false positive on: {text}")

    def test_flags_genuine_meta_commentary(self):
        cases = [
            "요약을 작성해야 하는 법안이다.",
            "프롬프트 지침에 따라 정리한 결과이다.",
            "작성 지침에 따라 간략히 정리함.",
            "위 지침에 따라 핵심만 서술함.",
            "문체로 서술하겠습니다.",
            "주요 내용을 서술하겠습니다.",
            "구조화된 데이터로만 생성함.",
            "제안이유와 주요 내용을 바탕으로 작성함.",
            "사용자 질문에 해당하는 항목이다.",
            "요약에는 다음 내용을 포함해야 한다.",
        ]
        for text in cases:
            summary = _Summary(issues_and_debates=text)
            codes = [issue.code for issue in lint(summary)]
            self.assertIn("meta_commentary", codes, msg=f"missed meta commentary: {text}")


if __name__ == "__main__":
    unittest.main()
