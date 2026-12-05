import json
import unittest

from fetch_seminars import (
    cutoff_date,
    dedupe_rows,
    event_id,
    normalize_row,
    parse_when,
)
from seminar_hosts import (
    build_name_index,
    extract_names,
    looks_like_member_name,
    match_members,
    normalize_host_token,
)


class ParseWhenTest(unittest.TestCase):
    def test_range_with_weekday(self):
        self.assertEqual(
            parse_when("2026-12-04 (금)  07:30 ~ 09:00"), ("2026-12-04", "07:30", "09:00")
        )

    def test_start_only(self):
        self.assertEqual(parse_when("2026-12-04 (금)  10:00"), ("2026-12-04", "10:00", None))

    def test_garbage(self):
        self.assertEqual(parse_when("일정 미정"), (None, None, None))


class NormalizeRowTest(unittest.TestCase):
    def test_api_row(self):
        row = normalize_row(
            {
                "title": "  AI 데이터센터 투자 토론회 ",
                "sdate": "2026-12-04",
                "stime": "9:30",
                "etime": "12:00",
                "location": "의원회관 제2소회의실",
                "host": "김태규 의원실",
                "link": "https://ampos.nanet.go.kr/x",
            },
            "openapi",
        )
        self.assertEqual(row["event_id"], event_id("2026-12-04", "09:30", "AI 데이터센터 투자 토론회"))
        self.assertEqual(row["stime"], "09:30")
        self.assertEqual(row["etime"], "12:00")
        self.assertEqual(row["host_raw"], "김태규 의원실")
        self.assertEqual(row["source"], "openapi")

    def test_missing_title_or_date_is_dropped(self):
        self.assertIsNone(normalize_row({"title": "", "sdate": "2026-12-04"}, "openapi"))
        self.assertIsNone(normalize_row({"title": "토론회", "sdate": "12/04"}, "openapi"))

    def test_stime_range_from_api(self):
        # Open API는 STIME을 "09:00~16:00" 범위로 준다 (CI 실측 2026-12-06 오류).
        row = normalize_row(
            {"title": "통합재택간호", "sdate": "2026-12-07", "stime": "09:00~16:00"},
            "openapi",
        )
        self.assertEqual(row["stime"], "09:00")
        self.assertEqual(row["etime"], "16:00")

    def test_stime_unparsable(self):
        row = normalize_row({"title": "행사", "sdate": "2026-12-07", "stime": "미정"}, "openapi")
        self.assertIsNone(row["stime"])

    def test_same_day_time_title_gets_same_id(self):
        a = normalize_row({"title": "세미나", "sdate": "2026-12-04", "stime": "10:00", "host": "A 의원실"}, "openapi")
        b = normalize_row({"title": "세미나 ", "sdate": "2026-12-04", "stime": "10:00", "host": "B 의원실"}, "api")
        self.assertEqual(a["event_id"], b["event_id"])


class DedupeTest(unittest.TestCase):
    def test_keeps_first_row(self):
        rows = [
            {"event_id": "a", "title": "1"},
            {"event_id": "a", "title": "2"},
            {"event_id": "b", "title": "3"},
        ]
        kept = dedupe_rows(rows)
        self.assertEqual([row["event_id"] for row in kept], ["a", "b"])
        self.assertEqual(kept[0]["title"], "1")


class CutoffTest(unittest.TestCase):
    def test_months_back_across_year(self):
        from datetime import date

        self.assertEqual(cutoff_date(24, date(2026, 12, 6)), "2024-12-06")
        self.assertEqual(cutoff_date(12, date(2026, 1, 31)), "2025-01-31")


class ExtractNamesTest(unittest.TestCase):
    def test_single(self):
        self.assertEqual(extract_names("남인순 의원실"), ["남인순"])

    def test_joint_hosts(self):
        self.assertEqual(
            extract_names("백선희·이수진·서미화·김윤·강경숙 의원실"),
            ["백선희", "이수진", "서미화", "김윤", "강경숙"],
        )

    def test_mixed_orgs(self):
        names = extract_names(
            "김준혁·고민정 의원실, 국무총리소속 사회대개혁위원회"
        )
        self.assertEqual(names, ["김준혁", "고민정", "국무총리소속 사회대개혁위원회"])

    def test_suffix_without_space_and_등(self):
        self.assertEqual(extract_names("민병덕·박주민·김윤 의원등"), ["민병덕", "박주민", "김윤"])

    def test_bracket_removed(self):
        self.assertEqual(normalize_host_token("(사)한국정신분석심리상담학회"), "한국정신분석심리상담학회")

    def test_empty(self):
        self.assertEqual(extract_names(None), [])

    def test_name_shape(self):
        self.assertTrue(looks_like_member_name("김윤"))
        # 4자 단체명(참여연대 등)도 형태상 통과할 수 있다 — 이 함수는 로그용 느슨한 규칙이다.
        self.assertFalse(looks_like_member_name("한국국제보건의료재단"))
        self.assertFalse(looks_like_member_name("국회 정책위원회"))


class MatchMembersTest(unittest.TestCase):
    def setUp(self):
        self.index = build_name_index(
            [
                {"mona_cd": "A1", "hg_nm": "김윤"},
                {"mona_cd": "B1", "hg_nm": "박지원"},
                {"mona_cd": "B2", "hg_nm": "박지원"},
                {"mona_cd": "C1", "hg_nm": "송재봉"},
            ]
        )

    def test_unique_match(self):
        result = match_members("송재봉·김윤 의원실, 참여연대", self.index)
        self.assertEqual(result["matched"], ["C1", "A1"])
        self.assertEqual(result["ambiguous"], [])
        self.assertIn("참여연대", result["unmatched"])

    def test_duplicate_name_is_not_matched(self):
        result = match_members("박지원·김윤 의원실", self.index)
        self.assertEqual(result["matched"], ["A1"])
        self.assertEqual(result["ambiguous"], ["박지원"])

    def test_no_member(self):
        result = match_members("한국국제보건의료재단", self.index)
        self.assertEqual(result["matched"], [])


class JsonShapeTest(unittest.TestCase):
    """수집 행이 JSON 직렬화 가능한 기본형인지 확인한다 (export가 그대로 dump한다)."""

    def test_row_is_json_serializable(self):
        row = normalize_row(
            {"title": "토론회", "sdate": "2026-12-04", "host": "김윤 의원실"},
            "openapi",
        )
        json.dumps(row, ensure_ascii=False)


if __name__ == "__main__":
    unittest.main()
