"""회기 파싱·종류 추론 단위 테스트 (이슈 #23).

실행: python -m unittest discover -s tests -v
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_sessions  # noqa: E402


class ParseSessionNoTest(unittest.TestCase):
    def test_forms(self):
        self.assertEqual(fetch_sessions.parse_session_no("제439회"), 439)
        self.assertEqual(fetch_sessions.parse_session_no("제439회국회(정기회)"), 439)
        self.assertEqual(fetch_sessions.parse_session_no("제439회국회(정기회) 폐회중"), 439)
        self.assertEqual(fetch_sessions.parse_session_no("제 418 회"), 418)

    def test_missing(self):
        self.assertIsNone(fetch_sessions.parse_session_no(None))
        self.assertIsNone(fetch_sessions.parse_session_no(""))
        self.assertIsNone(fetch_sessions.parse_session_no("임시회"))


class SessionKindLabelTest(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(fetch_sessions.session_kind_from_label("제439회국회(정기회)"), "정기회")
        self.assertEqual(fetch_sessions.session_kind_from_label("제438회국회(임시회) 폐회중"), "임시회")

    def test_none(self):
        self.assertIsNone(fetch_sessions.session_kind_from_label("제439회"))
        self.assertIsNone(fetch_sessions.session_kind_from_label(None))


class DatesTest(unittest.TestCase):
    def test_dot_dates(self):
        self.assertEqual(fetch_sessions.normalize_dot_date("2026.09.01"), "2026-09-01")
        self.assertEqual(fetch_sessions.normalize_dot_date("2026-09-01"), "2026-09-01")

    def test_bad(self):
        self.assertIsNone(fetch_sessions.normalize_dot_date("2026.13.01"))
        self.assertIsNone(fetch_sessions.normalize_dot_date(""))

    def test_rule(self):
        self.assertEqual(fetch_sessions.infer_kind_by_rule("2026-09-01"), "정기회")
        self.assertIsNone(fetch_sessions.infer_kind_by_rule("2026-08-02"))
        self.assertIsNone(fetch_sessions.infer_kind_by_rule(None))


class KindMapTest(unittest.TestCase):
    def test_schedule_wins_then_rule(self):
        sessions = [
            {"sess_no": 439, "bg_dt": "2026-09-01"},
            {"sess_no": 438, "bg_dt": "2026-08-02"},
            {"sess_no": 437, "bg_dt": "2026-07-06"},
        ]
        labels = ["제439회국회(임시회) 폐회중", None, None]  # 439는 일정 표기가 임시회
        kinds = fetch_sessions.build_kind_map(sessions, labels)
        self.assertEqual(kinds[439], {"kind": "임시회", "kind_source": "schedule"})
        # 438은 표기가 없고 9월 1일이 아니므로 미상
        self.assertEqual(kinds[438], {"kind": None, "kind_source": None})
        self.assertEqual(kinds[437], {"kind": None, "kind_source": None})

    def test_rule_fallback_for_september_first(self):
        sessions = [{"sess_no": 440, "bg_dt": "2027-09-01"}]
        kinds = fetch_sessions.build_kind_map(sessions, [])
        self.assertEqual(kinds[440], {"kind": "정기회", "kind_source": "rule"})


if __name__ == "__main__":
    unittest.main()
