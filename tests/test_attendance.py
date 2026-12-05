"""출결 파일 파싱 단위 테스트 (이슈 #25).

실제 서식 두 가지(본회의 xlsx, 위원회 pdf의 표·목록)를 각각 재현한다.
실행: python -m unittest discover -s tests -v
"""
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_attendance  # noqa: E402


class NormalizePeriodTest(unittest.TestCase):
    def test_plenary(self):
        self.assertEqual(fetch_attendance._normalize_period("제438회국회(임시회) 본회의 출결현황"), "제438회")
        self.assertEqual(fetch_attendance._normalize_period("제414회(임시회) 본회의 출결현황"), "제414회")

    def test_committee(self):
        self.assertEqual(fetch_attendance._normalize_period("2026년도 10월 상임위원회 출결 현황"), "2026-10")
        self.assertEqual(fetch_attendance._normalize_period("2024년 9월 중 특위 출결현황 수정"), "2024-09")

    def test_unknown(self):
        self.assertIsNone(fetch_attendance._normalize_period("출결현황 안내"))


def build_plenary_xlsx() -> bytes:
    """제438회 파일과 같은 모양의 작은 xlsx를 만든다."""
    from openpyxl import Workbook

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "22대"
    sheet.append([None] * 16)
    sheet.append(["구분", None, "438회(임시)"] + [None] * 13)
    sheet.append([
        "의원명", "소속정당", "1차(본회의)", "2차(본회의)", "회의일수", "출석", "결석",
        "청가", "출장", "결석신고서", "회의일수", "출석", "결석", "청가", "출장", "결석신고서",
    ])
    sheet.append([None, None, "(2026년08월20일)", "(2026년08월26일)"] + [None] * 12)
    sheet.append(["강경숙", "조국혁신당", "출석", "출석", 2, 2, 0, 0, 0, 0, 119, 113, 1, 1, 4, 0])
    sheet.append(["강대식", "국민의힘", "출장", "출석", 2, 1, 0, 0, 1, 0, 119, 102, 14, 0, 3, 0])
    sheet.append(["천하람", "개혁신당", "청가", "결석신고서", 2, 0, 1, 2, 1, 1, 119, 90, 5, 20, 2, 2])
    sheet.append(["총 계", None] + [None] * 14)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


class PlenaryXlsxTest(unittest.TestCase):
    def test_reads_session_totals_not_cumulative(self):
        parsed = fetch_attendance.parse_plenary_xlsx(build_plenary_xlsx())
        self.assertEqual(parsed["periods"], ["제438회"])
        self.assertEqual(parsed["meeting_dates"], ["2026-08-20", "2026-08-26"])
        rows = {row["member_name"]: row for row in parsed["members"]}
        self.assertEqual(set(rows), {"강경숙", "강대식", "천하람"})

        self.assertEqual(rows["강경숙"]["meetings"], 2)
        self.assertEqual(rows["강경숙"]["attended"], 2)
        self.assertTrue(rows["강경숙"]["consistent"])

        self.assertEqual(rows["강대식"]["attended"], 1)
        self.assertEqual(rows["강대식"]["trip"], 1)
        self.assertEqual(rows["강대식"]["party"], "국민의힘")

        # 합계 0+1+2+1+1=5 가 회의일수 2와 달라 불일치로 표시한다
        self.assertFalse(rows["천하람"]["consistent"])
        self.assertEqual(rows["천하람"]["leave"], 2)

    def test_ignores_total_rows(self):
        parsed = fetch_attendance.parse_plenary_xlsx(build_plenary_xlsx())
        self.assertNotIn("총 계", [row["member_name"] for row in parsed["members"]])


COMMITTEE_BLOCK_PAGES = [
    "\n".join([
        "(24/28) (24/28) (23/28)",
        "10월 02일 10월 21일 10월 30일",
        "제2차 제3차 제4차",
        "한병도(韓秉道) 출석 출석 출석 3 3 0 0 0 0",
        "김승수(金承洙) 출석 출석 출석 3 3 0 0 0 0",
        "천하람(千하람) 청가 청가 청가 3 0 0 3 0 0",
        "김기웅(金基雄) 결석 출석 출석 3 2 1 0 0 0",
        "국회운영위원회",
        "의원명",
        "제439회",
        "회의일수 출석 결석 청가서 출장 결석신고서",
    ]),
    "\n".join([
        "(16/18) (17/18)",
        "10월 06일 10월 22일",
        "제9차 제10차",
        "서영교(徐瑛敎) 출석 출석 2 2 0 0 0 0",
        "법제사법위원회",
        "의원명",
        "제439회",
        "회의일수 출석 결석 청가서 출장 결석신고서",
    ]),
]

COMMITTEE_LIST_PAGES = [
    "\n".join([
        "번호 회의날짜 위원회 회의구분 회의 정당 의원명 청가서/결석신고서 승인여부 출결현황",
        "1 2026-09-16 국회운영위원회 전체회의 439 더불어민주당 한병도(韓秉道) 출석",
        "2 2026-09-16 국회운영위원회 전체회의 439 더불어민주당 천준호(千俊鎬) 출석",
        "10 2026-09-16 국회운영위원회 전체회의 439 더불어민주당 부승찬(夫勝粲) 결석신고서 결석",
        "11 2026-09-17 국회운영위원회 전체회의 439 더불어민주당 김태규(金泰圭) 청가",
        "12 2026-09-17 국회운영위원회 소위회의 439 국민의힘 김태규(金泰圭) 청가",
        "13 2026-09-18 국회운영위원회 전체회의 439 국민의힘 천하람(千하람) 출장",
    ]),
]


class CommitteePdfTest(unittest.TestCase):
    def test_block_format(self):
        parsed = fetch_attendance._parse_committee_blocks(COMMITTEE_BLOCK_PAGES, "2026-10")
        self.assertEqual(parsed["committees"], ["국회운영위원회", "법제사법위원회"])
        rows = {(r["scope"], r["member_name"]): r for r in parsed["members"]}
        self.assertEqual(rows[("국회운영위원회", "한병도")]["meetings"], 3)
        self.assertEqual(rows[("국회운영위원회", "한병도")]["attended"], 3)
        self.assertEqual(rows[("국회운영위원회", "천하람")]["leave"], 3)
        self.assertEqual(rows[("국회운영위원회", "김기웅")]["absent"], 1)
        self.assertEqual(rows[("법제사법위원회", "서영교")]["meetings"], 2)
        self.assertEqual(parsed["warnings"], [])

    def test_list_format_aggregates_and_skips_subcommittee(self):
        parsed = fetch_attendance._parse_committee_list(COMMITTEE_LIST_PAGES, "2026-09")
        rows = {r["member_name"]: r for r in parsed["members"]}
        self.assertEqual(rows["한병도"]["meetings"], 1)
        self.assertEqual(rows["한병도"]["attended"], 1)
        # 결석신고서가 붙은 결석은 absent_note로, 무단 결석과 구분한다
        self.assertEqual(rows["부승찬"]["absent_note"], 1)
        self.assertEqual(rows["부승찬"]["absent"], 0)
        # 전체회의 1건만 센다 (같은 날 소위회의는 제외)
        self.assertEqual(rows["김태규"]["meetings"], 1)
        self.assertEqual(rows["김태규"]["leave"], 1)
        self.assertEqual(rows["천하람"]["trip"], 1)
        self.assertEqual(rows["천준호"]["party"], "더불어민주당")
        self.assertTrue(any("소위회의" in w for w in parsed["warnings"]))

    def test_dispatcher_picks_list_format_when_block_empty(self):
        class FakePdf:
            pass

        original = fetch_attendance._parse_pdf_pages
        try:
            fetch_attendance._parse_pdf_pages = lambda data: COMMITTEE_LIST_PAGES  # noqa: ARG005
            parsed = fetch_attendance.parse_committee_pdf(b"", "2026-09")
        finally:
            fetch_attendance._parse_pdf_pages = original
        self.assertEqual(len(parsed["members"]), 5)


class MemberRecordTest(unittest.TestCase):
    def test_consistency_flag(self):
        ok = fetch_attendance._member_record("김윤", "", [3, 2, 1, 0, 0, 0], "제438회", "plenary")
        self.assertTrue(ok["consistent"])
        bad = fetch_attendance._member_record("김윤", "", [3, 3, 1, 0, 0, 0], "제438회", "plenary")
        self.assertFalse(bad["consistent"])
        self.assertIsNone(
            fetch_attendance._member_record("김윤", "", [None] * 6, "제438회", "plenary")
        )


if __name__ == "__main__":
    unittest.main()
