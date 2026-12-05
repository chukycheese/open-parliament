"""발의 주체 구분·본회의 표결 대상 수집의 순수 로직 단위 테스트 (이슈 #22).

실행: python -m unittest discover -s tests -v

응답 필드 이름은 2026-12-05 열린국회정보 실제 응답에서 확인한 것을 그대로 쓴다.
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import duckdb  # noqa: E402

import export_json  # noqa: E402
import fetch_bills  # noqa: E402
import fetch_votes  # noqa: E402


# TVBPMBILL11 실제 응답 1행 (위원장 대안, 원안가결)
CATALOG_ROW = {
    "BILL_ID": "PRC_5B83297D2E854B25B3BF27CC4F510B",
    "BILL_NO": "2223419",
    "AGE": "22",
    "BILL_NAME": "조세특례제한법 일부개정법률안(대안)",
    "PROPOSER": "재정경제기획위원장",
    "PROPOSER_KIND": "위원장",
    "PROPOSE_DT": "2026-12-01",
    "CURR_COMMITTEE_ID": "9700590",
    "CURR_COMMITTEE": "재정경제기획위원회",
    "COMMITTEE_DT": "",
    "COMMITTEE_PROC_DT": "",
    "LINK_URL": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_5B83297D2E854B25B3BF27CC4F510B",
    "RST_PROPOSER": "",
    "LAW_PROC_RESULT_CD": "",
    "LAW_PROC_DT": "",
    "LAW_PRESENT_DT": "",
    "LAW_SUBMIT_DT": "2026-11-30",
    "CMT_PROC_RESULT_CD": "대안가결",
    "CMT_PROC_DT": "2026-11-30",
    "CMT_PRESENT_DT": "2026-11-30",
    "PROC_DT": "2026-12-02",
    "RST_MONA_CD": "",
    "PROC_RESULT_CD": "원안가결",
    "PASS_GUBUN": "처리의안",
}

# ncocpgfiaoituanbr 실제 응답 1행 (정부 제출안 표결)
VOTED_ROW = {
    "BILL_ID": "PRC_FFDA3972DF69451E81E61F80F7F9EA",
    "PROC_DT": "2026-12-02",
    "BILL_NO": "2223513",
    "BILL_NAME": "2025회계연도 결산 관련 감사원에 대한 감사요구안(예산결산특별위원장)",
    "CURR_COMMITTEE": "예산결산특별위원회",
    "CURR_COMMITTEE_ID": "9700049",
    "PROC_RESULT_CD": "원안가결",
    "BILL_KIND_CD": "결의안",
    "AGE": "22",
    "MEMBER_TCNT": 299,
    "VOTE_TCNT": 253,
    "YES_TCNT": 249,
    "NO_TCNT": 0,
    "BLANK_TCNT": 4,
    "LINK_URL": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_FFDA3972DF69451E81E61F80F7F9EA",
}


class NormalizeProposerKindTest(unittest.TestCase):
    def test_three_kinds(self):
        self.assertEqual(fetch_bills.normalize_proposer_kind("의원"), "의원")
        self.assertEqual(fetch_bills.normalize_proposer_kind("정부"), "정부")
        self.assertEqual(fetch_bills.normalize_proposer_kind("위원장"), "위원장")

    def test_whitespace_and_partial(self):
        self.assertEqual(fetch_bills.normalize_proposer_kind(" 정부 "), "정부")
        self.assertEqual(fetch_bills.normalize_proposer_kind("위원장(대안)"), "위원장")

    def test_unknown_stays_unknown(self):
        # 모르는 값은 추정하지 않는다
        self.assertIsNone(fetch_bills.normalize_proposer_kind("대통령"))
        self.assertIsNone(fetch_bills.normalize_proposer_kind(""))
        self.assertIsNone(fetch_bills.normalize_proposer_kind(None))


class MapCatalogRowTest(unittest.TestCase):
    def test_committee_alternative(self):
        row = fetch_bills.map_catalog_row(CATALOG_ROW)
        self.assertEqual(row["bill_id"], "PRC_5B83297D2E854B25B3BF27CC4F510B")
        self.assertEqual(row["bill_name"], "조세특례제한법 일부개정법률안(대안)")
        self.assertEqual(row["proposer"], "재정경제기획위원장")
        self.assertEqual(row["proposer_kind"], "위원장")
        self.assertEqual(row["committee"], "재정경제기획위원회")
        self.assertEqual(row["proc_result"], "원안가결")
        self.assertEqual(row["proc_dt"], "2026-12-02")
        self.assertEqual(row["detail_link"], CATALOG_ROW["LINK_URL"])
        self.assertEqual(row["pass_gubun"], "처리의안")

    def test_empty_fields_are_none_not_guessed(self):
        row = fetch_bills.map_catalog_row(CATALOG_ROW)
        # 빈 문자열은 None으로 정규화한다 (값 없음과 구분)
        self.assertIsNone(row["rst_proposer"])
        self.assertIsNone(row["rst_mona_cd"])
        self.assertIsNone(row["law_proc_dt"])
        self.assertEqual(row["cmt_proc_result"], "대안가결")

    def test_missing_kind_is_none(self):
        row = fetch_bills.map_catalog_row({"BILL_ID": "X", "PROPOSER_KIND": None})
        self.assertIsNone(row["proposer_kind"])


class MapVotedBillTest(unittest.TestCase):
    def test_maps_summary_vote_row(self):
        bill = fetch_votes.map_voted_bill_row(VOTED_ROW)
        self.assertEqual(bill["bill_id"], VOTED_ROW["BILL_ID"])
        self.assertEqual(bill["proc_result"], "원안가결")
        self.assertEqual(bill["proc_dt"], "2026-12-02")
        self.assertEqual(bill["age"], "22")
        self.assertEqual(bill["vote_total"], 253)

    def test_missing_bill_id_returns_none(self):
        self.assertIsNone(fetch_votes.map_voted_bill_row({"BILL_NO": "1"}))


class RegistryMetaTest(unittest.TestCase):
    """DuckDB bill_backlog에서 발의 주체를 읽어 오는지 (이슈 #22 회귀 방지).

    2026-12-05 라이브에서 proposer_kind가 모두 미상으로 나왔다. PRAGMA table_info
    행의 두 번째 열이 열 이름인데 첫 열(cid)을 읽고 있어 수집본을 통째로 건너뛰었다.
    """

    def test_reads_proposer_kind_from_duckdb(self):
        tmp = tempfile.mkdtemp()
        duck_path = os.path.join(tmp, "bills_dlt.duckdb")
        con = duckdb.connect(duck_path)
        con.execute("CREATE SCHEMA assembly")
        con.execute(
            "CREATE TABLE assembly.bill_backlog (bill_id TEXT, proc_result TEXT, proposer_kind TEXT)"
        )
        con.execute("INSERT INTO assembly.bill_backlog VALUES ('A', '원안가결', '위원장')")
        con.close()

        original = export_json.BASE
        try:
            export_json.BASE = tmp
            meta = export_json._load_registry_meta()
        finally:
            export_json.BASE = original

        self.assertEqual(meta["A"]["proposer_kind"], "위원장")
        self.assertEqual(meta["A"]["proc_result"], "원안가결")


if __name__ == "__main__":
    unittest.main()
