"""예산·결산 내보내기 단위 테스트 (이슈 #81).

실행: python -m unittest discover -s tests -v
"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_json  # noqa: E402
import fetch_budget  # noqa: E402
import db as db_module  # noqa: E402


class NormalizeRowTest(unittest.TestCase):
    def test_web_row(self):
        row = {
            "ROW_NUM": 1, "age": "22", "billId": "PRC_D2R6", "billNo": "2221032",
            "billName": "2027년도 예산안(정부)", "billKind": "예산안",
            "procResultCd": "수정가결", "voteTcnt": 251, "yesTcnt": 181,
            "noTcnt": 34, "blankTcnt": 36, "proposeDt": "2026-09-03",
            "bdgSubmitDt": "2026-11-04", "bdgPresentDt": "2026-11-04",
            "bdgProcDt": None, "rgsPresentDt": "2026-12-02",
            "rgsProcDt": "2026-12-02", "linkUrl": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_D2R6",
        }
        item = fetch_budget.normalize_row(row, "portal")
        self.assertEqual(item["key"], "2221032")
        self.assertEqual(item["kind"], "본예산")
        self.assertEqual(item["fiscal_year"], 2027)
        self.assertEqual(item["proposer"], "정부")
        self.assertEqual(item["judge_submit_dt"], "2026-11-04")
        self.assertIsNone(item["judge_resolve_dt"])
        self.assertEqual(item["plenary_resolve_dt"], "2026-12-02")
        self.assertEqual(item["vote_yes"], 181)
        self.assertEqual(item["proc_result"], "수정가결")

    def test_api_row_with_eraco(self):
        row = {
            "ERACO": "제22대", "BILL_ID": "PRC_X", "BILL_NO": "2219079",
            "BILL_NM": "2025회계연도 결산", "PPSR_KIND": "정부",
            "BDG_CMIT_NM": "예산결산특별위원회", "PPSL_DT": "2026-05-29",
            "BDG_RSLN_DT": "20261202", "BDG_PROC_RSLT": "원안가결",
            "LINK_URL": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_X",
        }
        item = fetch_budget.normalize_row(row, "api")
        self.assertEqual(item["age"], "22")
        self.assertEqual(item["kind"], "결산")
        self.assertEqual(item["judge_resolve_dt"], "2026-12-02")
        self.assertEqual(item["proc_result"], "원안가결")
        self.assertEqual(item["committee"], "예산결산특별위원회")

    def test_api_row_other_era(self):
        row = {"ERACO": "제21대", "BILL_NO": "2122386", "BILL_NM": "2022회계연도 결산"}
        self.assertEqual(fetch_budget.normalize_row(row, "api")["age"], "21")

    def test_missing_name(self):
        self.assertIsNone(fetch_budget.normalize_row({"billNo": "1"}))


class KindTest(unittest.TestCase):
    def test_kinds(self):
        self.assertEqual(fetch_budget.classify_kind("2027년도 예산안(정부)"), "본예산")
        self.assertEqual(fetch_budget.classify_kind("2026년도 제1회 추가경정예산안(정부)"), "추경")
        self.assertEqual(fetch_budget.classify_kind("2027년도 기금운용계획안(정부)"), "기금")
        self.assertEqual(fetch_budget.classify_kind("2026년도 고용보험기금운용계획변경안(정부)"), "기금")
        self.assertEqual(fetch_budget.classify_kind("2025회계연도 결산(정부)"), "결산")
        self.assertEqual(fetch_budget.classify_kind("2027년도 임대형 민자사업(BTL) 한도액안(정부)"), "한도액")

    def test_fiscal_year(self):
        self.assertEqual(fetch_budget.fiscal_year("2027년도 예산안(정부)"), 2027)
        self.assertEqual(fetch_budget.fiscal_year("2025회계연도 결산(정부)"), 2025)
        self.assertIsNone(fetch_budget.fiscal_year("예산안"))


class DatesTest(unittest.TestCase):
    def test_forms(self):
        self.assertEqual(fetch_budget.normalize_date("2026.12.02"), "2026-12-02")
        self.assertEqual(fetch_budget.normalize_date("2026-12-02"), "2026-12-02")
        self.assertEqual(fetch_budget.normalize_date("20261202"), "2026-12-02")
        self.assertIsNone(fetch_budget.normalize_date(""))
        self.assertIsNone(fetch_budget.normalize_date(None))


class AttachVotesTest(unittest.TestCase):
    def test_matches_by_bill_no(self):
        items = [
            {"key": "2221032", "bill_no": "2221032", "vote_yes": 181, "vote_no": 34},
            {"key": "2221033", "bill_no": "2221033"},
        ]
        votes = [
            {"bill_id": "PRC_V", "bill_no": "2221032", "proc_dt": "2026-12-02",
             "yes_cnt": 181, "no_cnt": 34, "abstain_cnt": 36, "total_cnt": 251,
             "vote_date": "2026-12-02"},
        ]
        joined = fetch_budget.attach_votes(items, votes)
        self.assertEqual(joined[0]["vote_bill_id"], "PRC_V")
        self.assertEqual(joined[0]["vote_abstain"], 36)
        self.assertEqual(joined[0]["vote_total"], 251)
        self.assertNotIn("vote_bill_id", joined[1])

    def test_latest_vote_wins(self):
        votes = [
            {"bill_id": "OLD", "bill_no": "1", "proc_dt": "2024-01-01"},
            {"bill_id": "NEW", "bill_no": "1", "proc_dt": "2026-12-02"},
        ]
        self.assertEqual(fetch_budget.build_vote_map(votes)["1"]["bill_id"], "NEW")


class ExportBudgetTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.db_path = os.path.join(self.tmp, "bills.db")
        self.out_dir = os.path.join(self.tmp, "data")
        os.makedirs(self.out_dir, exist_ok=True)
        self._orig_base = export_json.BASE
        self._orig_data = export_json.DATA_DIR
        export_json.DATA_DIR = self.out_dir
        conn = sqlite3.connect(self.db_path)
        db_module.init_vote_tables(self.db_path)
        conn.execute(
            "INSERT INTO votes (bill_id, bill_no, bill_name, age, proc_result, proc_dt, vote_date,"
            " yes_cnt, no_cnt, abstain_cnt, absent_cnt, total_cnt) VALUES"
            " ('PRC_V', '2221032', '2027년도 예산안(정부)', '22', '수정가결', '2026-12-02',"
            "  '2026-12-02', 181, 34, 36, 0, 251)"
        )
        conn.executemany(
            "INSERT INTO member_votes (bill_id, mona_cd, hg_nm, poly_nm, result_vote, vote_date)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            [
                ("PRC_V", "M1", "가", "더불어민주당", "찬성", "2026-12-02"),
                ("PRC_V", "M2", "나", "더불어민주당", "기권", "2026-12-02"),
                ("PRC_V", "M3", "다", "국민의힘", "반대", "2026-12-02"),
            ],
        )
        conn.commit()
        conn.close()
        fetch_budget.init_budget_tables(self.db_path)
        fetch_budget.save_items(
            [{
                "key": "2221032", "bill_no": "2221032", "bill_id": "PRC_D2R6",
                "bill_name": "2027년도 예산안(정부)", "age": "22", "bill_kind": "예산안",
                "kind": "본예산", "fiscal_year": 2027, "proposer": "정부",
                "committee": "예산결산특별위원회", "propose_dt": "2026-09-03",
                "judge_submit_dt": "2026-11-04", "judge_present_dt": "2026-11-04",
                "plenary_present_dt": "2026-12-02", "plenary_resolve_dt": "2026-12-02",
                "proc_result": "수정가결", "vote_total": 251, "vote_yes": 181,
                "vote_no": 34, "vote_abstain": 36,
                "link_url": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_D2R6",
                "source": "portal",
            }],
            self.db_path,
        )

    def tearDown(self):
        export_json.BASE = self._orig_base
        export_json.DATA_DIR = self._orig_data

    def test_writes_payload(self):
        count = export_json.export_budget(db_path=self.db_path)
        self.assertEqual(count, 1)
        payload = json.load(open(os.path.join(self.out_dir, "budget.json"), encoding="utf-8"))
        self.assertEqual(payload["age"], 22)
        item = payload["items"][0]
        self.assertEqual(item["vote_bill_id"], "PRC_V")
        self.assertEqual(item["votes"], {"yes": 181, "no": 34, "abstain": 36, "total": 251})
        parties = {p["party"]: p for p in item["party_votes"]}
        self.assertEqual(parties["더불어민주당"]["yes"], 1)
        self.assertEqual(parties["더불어민주당"]["abstain"], 1)
        self.assertEqual(parties["국민의힘"]["no"], 1)
        self.assertEqual(payload["counts"]["total"], 1)

    def test_missing_db_keeps_file(self):
        out = os.path.join(self.out_dir, "budget.json")
        with open(out, "w", encoding="utf-8") as f:
            f.write('{"items": []}')
        count = export_json.export_budget(db_path=os.path.join(self.tmp, "nope.db"))
        self.assertEqual(count, 0)
        self.assertEqual(open(out, encoding="utf-8").read(), '{"items": []}')

    def test_missing_table_keeps_file(self):
        empty = os.path.join(self.tmp, "empty.db")
        sqlite3.connect(empty).close()
        self.assertEqual(export_json.export_budget(db_path=empty), 0)


if __name__ == "__main__":
    unittest.main()
