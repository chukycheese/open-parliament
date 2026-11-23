"""
요약 품질 린터 — 프롬프트가 아니라 결정적 규칙으로 요약 품질을 강제한다.

규칙:
- empty_field        (hard)    필수 서술 필드가 비어 있음
- enumeration_only   (hard)    영향 필드가 문장이 아닌 대상 나열
- run_on             (hard)    한 줄 요약이 200자를 넘는 만연체
- meta_commentary    (hard)    법안 내용이 아닌 작성 지침에 대한 메타 발언
- conversational     (autofix) "네/아니요," 등 대화체 접두어 제거
- subjective         (warn)    평가성 수식어 (원칙: 평가·점수 없음)

hard 위반은 재시도를 유발하고, warn은 로그만 남긴다.
"""
import re
from dataclasses import dataclass
from typing import List

PREFIX = re.compile(r"^(네|아니요|아니오|예|응|아니)\s*[,.!]?\s*")
SUBJECTIVE_WORDS = ("획기적", "혁신적", "탁월", "매우", "대단히", "놀라운", "극적으로")
SENTENCE_ENDINGS = ("다", "함", "음", "됨", "임", "것", "예정", "없음")
META_COMMENTARY = re.compile(
    r"(작성|기술|서술|제외|답변)(해야|하겠|이어야|하지)|문체|지침에 따라|프롬프트|질문에"
    r"|구조화(한|된) 데이터|제시된 법안|제안이유와 주요 내용을"
)
ONE_LINE_MAX = 200

HARD_CODES = {"empty_field", "enumeration_only", "run_on", "meta_commentary"}


@dataclass
class Issue:
    code: str
    field: str
    message: str

    @property
    def hard(self) -> bool:
        return self.code in HARD_CODES


def autofix(summary) -> List[Issue]:
    """고칠 수 있는 위반은 그 자리에서 수정하고, 수정 내역을 반환한다."""
    fixed = []
    impact = summary.stakeholder_impact
    for field in ("citizens", "industry"):
        value = getattr(impact, field)
        cleaned = PREFIX.sub("", value).strip()
        if cleaned != value:
            setattr(impact, field, cleaned)
            fixed.append(Issue("conversational", field, "대화체 접두어 제거"))
    return fixed


def lint(summary) -> List[Issue]:
    """요약 객체를 검사해 위반 목록을 반환한다."""
    issues: List[Issue] = []

    required = {
        "one_line_summary": summary.one_line_summary,
        "issues_and_debates": summary.issues_and_debates,
        "stakeholder_citizens": summary.stakeholder_impact.citizens,
        "stakeholder_industry": summary.stakeholder_impact.industry,
    }
    for field, value in required.items():
        if not (value or "").strip():
            issues.append(Issue("empty_field", field, "필수 필드가 비어 있음"))

    if len(summary.one_line_summary or "") > ONE_LINE_MAX:
        issues.append(Issue(
            "run_on", "one_line_summary",
            f"한 줄 요약 {len(summary.one_line_summary)}자 > {ONE_LINE_MAX}자",
        ))

    if not summary.key_points:
        issues.append(Issue("empty_field", "key_points", "주요 골자 없음"))
    if not summary.tags:
        issues.append(Issue("empty_field", "tags", "태그 없음"))

    for field in ("citizens", "industry"):
        value = (getattr(summary.stakeholder_impact, field) or "").strip()
        if not value or value == "직접적인 변화 없음":
            continue
        ends_like_sentence = value.rstrip(". ").endswith(SENTENCE_ENDINGS)
        list_like = value.count(",") >= 2 or value.rstrip(". ").endswith("등")
        if list_like and not ends_like_sentence:
            issues.append(Issue("enumeration_only", field, "문장이 아닌 대상 나열"))

    for field, value in required.items():
        if META_COMMENTARY.search(value or ""):
            issues.append(Issue("meta_commentary", field, "법안 내용이 아닌 지침 관련 메타 발언"))
        for word in SUBJECTIVE_WORDS:
            if word in (value or ""):
                issues.append(Issue("subjective", field, f"평가성 수식어: {word}"))

    return issues