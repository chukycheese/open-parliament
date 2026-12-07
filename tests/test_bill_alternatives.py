"""위원회 대안 ↔ 대안반영폐기 연결 수집·내보내기 단위 테스트 (이슈 #80)."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import export_json  # noqa: E402
import fetch_bill_alternatives as fba  # noqa: E402


def _row(bill_id, bill_no, name, proposed):
    return f"""
        <tr>
          <td>
            <input type="checkbox" class="anBill_data" name="anBillDwnList"
                   data-bill-id="{bill_id}" data-bill-no="{bill_no}"
                   data-bill-name="{name}" checked>
          </td>
          <td><i>의안번호</i><a href="javascript:;" data-bill-id="{bill_id}"><span>{bill_no}</span></a></td>
          <td>의안명 {name}</td>
          <td>제안일 {proposed}</td>
          <td>제안이유</td>
        </tr>
    """


FIXTURE = f"""
<div id="tab_anBillInfo_sect">
  <h4>대안</h4>
  <table class="align_center">
    <thead><tr><th>의안번호</th><th>의안명</th></tr></thead>
    <tbody class="anBill_body">
      {_row("PRC_ALT1", "DD21244", "부패방지 및 국민권익위원회의 설치와 운영에 관한 법률 일부개정법률안(대안)", "2026-12-03")}
    </tbody>
  </table>
  <h4>대안반영폐기 의안(2)</h4>
  <table class="align_center">
    <thead><tr><th>의안번호</th><th>의안명</th></tr></thead>
    <tbody class="anBill_body">
      {_row("PRC_ORIG1", "2220798", "부패방지 및 국민권익위원회의 설치와 운영에 관한 법률 일부개정법률안(조정훈의원 등 10인)", "2026-08-26")}
      {_row("PRC_ORIG2", "2214911", "부패방지 및 국민권익위원회의 설치와 운영에 관한 법률 일부개정법률안(이헌승의원 등 14인)", "2025-12-04")}
    </tbody>
  </table>
  <!-- 모바일 중복 표 -->
  <h4>대안</h4>
  <table class="align_center"><tbody class="anBill_body">
    {_row("PRC_ALT1", "DD21244", "부패방지 및 국민권익위원회의 설치와 운영에 관한 법률 일부개정법률안(대안)", "2026-12-03")}
  </tbody></table>
</div>
"""


class ParseAlternativeTabTest(unittest.TestCase):
    def test_reads_both_tables_once(self):
        parsed = fba.parse_alternative_tab(FIXTURE)
        self.assertEqual([r["bill_id"] for r in parsed["substitutes"]], ["PRC_ALT1"])
        self.assertEqual(
            [r["bill_id"] for r in parsed["reflected"]], ["PRC_ORIG1", "PRC_ORIG2"]
        )

    def test_reads_propose_date_and_names(self):
        parsed = fba.parse_alternative_tab(FIXTURE)
        self.assertEqual(parsed["substitutes"][0]["bill_no"], "DD21244")
        self.assertEqual(parsed["reflected"][0]["propose_date"], "2026-08-26")
        self.assertIn("조정훈의원", parsed["reflected"][0]["bill_name"])

    def test_empty_fragment_is_safe(self):
        parsed = fba.parse_alternative_tab("<div>대안 정보 없음</div>")
        self.assertEqual(parsed, {"substitutes": [], "reflected": []})


class BuildPayloadTest(unittest.TestCase):
    def setUp(self):
        self.payload = fba.build_payload(
            [
                {
                    "bill_id": "PRC_ALT1",
                    "bill_no": "DD21244",
                    "bill_name": "부패방지 및 국민권익위원회의 설치와 운영에 관한 법률 일부개정법률안(대안)(정무위원장)",
                    "committee": "정무위원회",
                    "decision_date": "2026-12-03",
                    "reflected": fba.parse_alternative_tab(FIXTURE)["reflected"],
                }
            ],
            generated_at="2026-12-07T00:00:00Z",
        )

    def test_two_way_index(self):
        sub = self.payload["substitutes"]["PRC_ALT1"]
        self.assertEqual(len(sub["reflected"]), 2)
        original = self.payload["by_original"]["PRC_ORIG1"]
        self.assertEqual(original["alt_bill_id"], "PRC_ALT1")
        self.assertEqual(original["alt_bill_no"], "DD21244")
        self.assertEqual(original["decision_date"], "2026-12-03")

    def test_display_name_drops_committee_owner(self):
        sub = self.payload["substitutes"]["PRC_ALT1"]
        self.assertTrue(sub["display_name"].endswith("(대안)"))
        self.assertNotIn("정무위원장", sub["display_name"])

    def test_counts(self):
        self.assertEqual(self.payload["counts"], {"substitutes": 1, "reflected": 2})


class SaveTest(unittest.TestCase):
    def test_writes_json_without_db(self):
        payload = fba.build_payload([], generated_at="2026-12-07T00:00:00Z")
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "data", "bill-alternatives.json")
            public = os.path.join(tmp, "public", "bill-alternatives.json")
            fba.save(payload, db_path=os.path.join(tmp, "absent.db"), out_path=out, public_path=public)
            self.assertTrue(os.path.exists(out))
            self.assertTrue(os.path.exists(public))
            with open(out, encoding="utf-8") as f:
                self.assertEqual(json.load(f)["counts"]["substitutes"], 0)

    def test_writes_sqlite_tables_when_db_exists(self):
        payload = fba.build_payload(
            [
                {
                    "bill_id": "PRC_ALT1",
                    "bill_no": "DD21244",
                    "bill_name": "부패방지법(대안)(정무위원장)",
                    "committee": "정무위원회",
                    "decision_date": "2026-12-03",
                    "reflected": [
                        {"bill_id": "PRC_ORIG1", "bill_no": "2220798",
                         "bill_name": "부패방지법", "propose_date": "2026-08-26"}
                    ],
                }
            ]
        )
        with tempfile.TemporaryDirectory() as tmp:
            db = os.path.join(tmp, "bills.db")
            sqlite3.connect(db).close()
            fba.save(
                payload,
                db_path=db,
                out_path=os.path.join(tmp, "a.json"),
                public_path=os.path.join(tmp, "b.json"),
            )
            conn = sqlite3.connect(db)
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM bill_alternatives").fetchone()[0], 1
            )
            self.assertEqual(
                conn.execute("SELECT COUNT(*) FROM bill_alternative_links").fetchone()[0], 1
            )
            conn.close()


class AlternativeOverlayTest(unittest.TestCase):
    """처리결과가 빈 원안을 연결 색인으로 보강하는 부분."""

    def test_fill_only_empty_results(self):
        bills = [
            {"bill_id": "A", "proc_result": None, "proc_dt": None},
            {"bill_id": "B", "proc_result": "원안가결", "proc_dt": "2026-01-01"},
            {"bill_id": "C", "proc_result": None, "proc_dt": "2026-02-02"},
        ]
        filled = export_json._fill_alternative_results(
            bills, {"A": {"decision_date": "2026-12-03"}}
        )
        self.assertEqual(filled, 1)
        self.assertEqual(bills[0]["proc_result"], "대안반영폐기")
        self.assertEqual(bills[0]["proc_dt"], "2026-12-03")
        self.assertEqual(bills[1]["proc_result"], "원안가결")
        self.assertIsNone(bills[2]["proc_result"])

    def test_originals_read_from_committed_json_when_db_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = os.path.join(tmp, "web", "data")
            os.makedirs(data_dir)
            with open(os.path.join(data_dir, "bill-alternatives.json"), "w", encoding="utf-8") as f:
                json.dump(
                    {"by_original": {"PRC_ORIG1": {"decision_date": "2026-12-03"}}}, f
                )
            old = (export_json.BASE, export_json.DATA_DIR)
            export_json.BASE = tmp
            export_json.DATA_DIR = data_dir
            try:
                originals = export_json._alternative_originals()
                self.assertEqual(originals["PRC_ORIG1"]["decision_date"], "2026-12-03")
            finally:
                export_json.BASE, export_json.DATA_DIR = old


class ExportBillAlternativesTest(unittest.TestCase):
    def test_exports_from_sqlite(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = os.path.join(tmp, "bills.db")
            conn = sqlite3.connect(db)
            conn.executescript(
                """
                CREATE TABLE bill_alternatives (
                    bill_id TEXT PRIMARY KEY, bill_no TEXT, bill_name TEXT,
                    committee TEXT, decision_date TEXT
                );
                CREATE TABLE bill_alternative_links (
                    alt_bill_id TEXT, bill_id TEXT, bill_no TEXT,
                    bill_name TEXT, propose_date TEXT,
                    PRIMARY KEY (alt_bill_id, bill_id)
                );
                INSERT INTO bill_alternatives VALUES
                    ('PRC_ALT1', 'DD21244', '부패방지법(대안)(정무위원장)', '정무위원회', '2026-12-03');
                INSERT INTO bill_alternative_links VALUES
                    ('PRC_ALT1', 'PRC_ORIG1', '2220798', '부패방지법', '2026-08-26');
                """
            )
            conn.commit()
            conn.close()

            old = (export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR)
            export_json.BASE = tmp
            export_json.DATA_DIR = os.path.join(tmp, "web", "data")
            export_json.PUBLIC_DATA_DIR = os.path.join(tmp, "web", "public", "data")
            try:
                export_json.export_bill_alternatives()
                path = os.path.join(tmp, "web", "data", "bill-alternatives.json")
                with open(path, encoding="utf-8") as f:
                    payload = json.load(f)
                self.assertEqual(payload["counts"], {"substitutes": 1, "reflected": 1})
                self.assertEqual(
                    payload["by_original"]["PRC_ORIG1"]["alt_display_name"],
                    "부패방지법(대안)",
                )
                self.assertTrue(
                    os.path.exists(os.path.join(tmp, "web", "public", "data", "bill-alternatives.json"))
                )
            finally:
                export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR = old

    def test_keeps_existing_file_without_table(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = os.path.join(tmp, "web", "data")
            os.makedirs(data_dir)
            path = os.path.join(data_dir, "bill-alternatives.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"counts": {"substitutes": 9, "reflected": 9}}, f)
            sqlite3.connect(os.path.join(tmp, "bills.db")).close()

            old = (export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR)
            export_json.BASE = tmp
            export_json.DATA_DIR = data_dir
            export_json.PUBLIC_DATA_DIR = os.path.join(tmp, "web", "public", "data")
            try:
                export_json.export_bill_alternatives()
                with open(path, encoding="utf-8") as f:
                    self.assertEqual(json.load(f)["counts"]["substitutes"], 9)
            finally:
                export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR = old

    def test_merges_existing_json_with_sqlite(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = os.path.join(tmp, "web", "data")
            os.makedirs(data_dir)
            baseline = fba.build_payload(
                [
                    {
                        "bill_id": "PRC_HIST",
                        "bill_no": "2220100",
                        "bill_name": "과거법(대안)(복지위원장)",
                        "committee": "보건복지위원회",
                        "decision_date": "2025-11-01",
                        "reflected": [
                            {
                                "bill_id": "PRC_ORIG_HIST",
                                "bill_no": "2210001",
                                "bill_name": "과거원안",
                                "propose_date": "2025-05-01",
                            }
                        ],
                    }
                ]
            )
            path = os.path.join(data_dir, "bill-alternatives.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(baseline, f)

            db = os.path.join(tmp, "bills.db")
            conn = sqlite3.connect(db)
            conn.executescript(
                """
                CREATE TABLE bill_alternatives (
                    bill_id TEXT PRIMARY KEY, bill_no TEXT, bill_name TEXT,
                    committee TEXT, decision_date TEXT
                );
                CREATE TABLE bill_alternative_links (
                    alt_bill_id TEXT, bill_id TEXT, bill_no TEXT,
                    bill_name TEXT, propose_date TEXT,
                    PRIMARY KEY (alt_bill_id, bill_id)
                );
                INSERT INTO bill_alternatives VALUES
                    ('PRC_ALT1', 'DD21244', '부패방지법(대안)(정무위원장)', '정무위원회', '2026-12-03');
                INSERT INTO bill_alternative_links VALUES
                    ('PRC_ALT1', 'PRC_ORIG1', '2220798', '부패방지법', '2026-08-26');
                """
            )
            conn.commit()
            conn.close()

            old = (export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR)
            export_json.BASE = tmp
            export_json.DATA_DIR = data_dir
            export_json.PUBLIC_DATA_DIR = os.path.join(tmp, "web", "public", "data")
            try:
                originals = export_json._alternative_originals()
                self.assertIn("PRC_ORIG_HIST", originals)
                self.assertIn("PRC_ORIG1", originals)

                export_json.export_bill_alternatives()
                with open(path, encoding="utf-8") as f:
                    payload = json.load(f)
                self.assertEqual(payload["counts"], {"substitutes": 2, "reflected": 2})
                self.assertIn("PRC_HIST", payload["substitutes"])
                self.assertIn("PRC_ALT1", payload["substitutes"])
            finally:
                export_json.BASE, export_json.DATA_DIR, export_json.PUBLIC_DATA_DIR = old


class IncrementalDbCollectTest(unittest.TestCase):
    """DB의 의결 (대안) 법안 탐색 및 기존 JSON 누적 보존."""

    def test_find_db_substitute_candidates_reads_sqlite(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = os.path.join(tmp, "bills.db")
            conn = sqlite3.connect(db)
            conn.executescript(
                """
                CREATE TABLE analyzed_bills (
                    bill_id TEXT PRIMARY KEY,
                    bill_no TEXT,
                    bill_name TEXT,
                    committee TEXT,
                    proc_dt TEXT
                );
                INSERT INTO analyzed_bills VALUES
                    ('PRC_ALT_DB1', '2221620', '국민연금법 일부개정법률안(대안)(보건복지위원장)', '', '2026-10-01'),
                    ('PRC_NORMAL', '2221621', '일반법률안', '법제사법위원회', '2026-10-02');
                """
            )
            conn.commit()
            conn.close()

            found = fba.find_db_substitute_candidates(
                db_path=db,
                duckdb_path=os.path.join(tmp, "absent.duckdb"),
            )
            self.assertEqual(len(found), 1)
            self.assertEqual(found[0]["bill_id"], "PRC_ALT_DB1")
            self.assertEqual(found[0]["committee"], "보건복지위원회")
            self.assertEqual(found[0]["decision_date"], "2026-10-01")

    def test_collect_preserves_existing_json_and_skips_cached_unless_refresh(self):
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "web", "data", "bill-alternatives.json")
            public = os.path.join(tmp, "web", "public", "data", "bill-alternatives.json")
            os.makedirs(os.path.dirname(out), exist_ok=True)
            seed = fba.build_payload(
                [
                    {
                        "bill_id": "PRC_HIST1",
                        "bill_no": "2220100",
                        "bill_name": "과거법(대안)(정무위원장)",
                        "committee": "정무위원회",
                        "decision_date": "2025-11-01",
                        "reflected": [
                            {
                                "bill_id": "PRC_ORIG_H1",
                                "bill_no": "2210001",
                                "bill_name": "과거법(홍길동의원 등 10인)",
                                "propose_date": "2025-05-01",
                            }
                        ],
                    }
                ]
            )
            with open(out, "w", encoding="utf-8") as f:
                json.dump(seed, f)

            listed_candidates = [
                {
                    "bill_id": "PRC_HIST1",
                    "bill_no": "2220100",
                    "bill_name": "과거법(대안)(정무위원장)",
                    "committee": "정무위원회",
                    "decision_date": "2025-11-01",
                },
                {
                    "bill_id": "PRC_NEW1",
                    "bill_no": "DD21999",
                    "bill_name": "신규법(대안)(복지위원장)",
                    "committee": "보건복지위원회",
                    "decision_date": "2026-12-07",
                },
            ]
            fetched_calls = []

            def fake_fetch_tab(_client, bill_id):
                fetched_calls.append(bill_id)
                return {
                    "substitutes": [{"bill_id": bill_id, "bill_no": "DD21999", "bill_name": "신규법(대안)(복지위원장)"}],
                    "reflected": [{"bill_id": "PRC_ORIG_N1", "bill_no": "2221900", "bill_name": "신규원안", "propose_date": "2026-11-01"}],
                }

            with patch.object(fba, "fetch_substitute_list", return_value=listed_candidates), \
                 patch.object(fba, "find_db_substitute_candidates", return_value=[]), \
                 patch.object(fba, "fetch_alternative_tab", side_effect=fake_fetch_tab):
                summary = fba.collect(
                    db_path=os.path.join(tmp, "absent.db"),
                    duckdb_path=os.path.join(tmp, "absent.duckdb"),
                    out_path=out,
                    public_path=public,
                    delay=0,
                )
                self.assertEqual(fetched_calls, ["PRC_NEW1"])
                self.assertEqual(summary["substitutes"], 2)
                self.assertEqual(summary["reflected"], 2)

                fetched_calls.clear()
                summary_refresh = fba.collect(
                    db_path=os.path.join(tmp, "absent.db"),
                    duckdb_path=os.path.join(tmp, "absent.duckdb"),
                    out_path=out,
                    public_path=public,
                    delay=0,
                    refresh=True,
                )
                self.assertEqual(fetched_calls, ["PRC_HIST1", "PRC_NEW1"])
                self.assertEqual(summary_refresh["substitutes"], 2)


if __name__ == "__main__":
    unittest.main()
