import json
import os
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import export_json
from fetch_bill_alternatives import (
    _extract_alt_ids_from_index_payload,
    _merge_records,
    _write_json,
    build_alternatives_payload,
    load_alternatives_from_db,
    load_alternatives_from_json,
    parse_an_bill_info_html,
    save_alternatives_to_db,
    split_bill_name_and_proposer,
)

SAMPLE_AN_BILL_HTML = """
<table class="align_center">
  <caption>대안 의안 목록으로 의안번호, 의안명, 제안일, 처리일, 처리결과 정보를 제공합니다.</caption>
  <tbody class="anBill_body">
    <tr>
      <td rowspan="3">
        <input type="checkbox" name="billDwnList" class="anBill_data"
               value="PRC_ALT_001"
               data-bill-alternative="Y"
               data-bill-id="PRC_ALT_001"
               data-bill-no="2221620"
               data-bill-name="국민연금법 일부개정법률안(대안)(보건복지위원장)" checked>
      </td>
      <td rowspan="3"><i>의안번호</i><span>2221620</span></td>
      <td rowspan="3"><i>의안명</i><span>국민연금법 일부개정법률안(대안)(보건복지위원장)</span></td>
      <td><i>제안일</i><span>2026-09-29</span></td>
      <td><i>처리일</i><span>2026-10-01</span></td>
      <td><i>처리결과</i><span>원안가결</span></td>
    </tr>
    <tr><td colspan="3">부속 서류 행 1</td></tr>
    <tr><td colspan="3">부속 서류 행 2</td></tr>
  </tbody>
</table>
<table class="align_center">
  <caption>대안반영폐기 의안 목록으로 의안번호, 의안명, 제안일 정보를 제공합니다.</caption>
  <tbody class="anBill_body">
    <tr>
      <td>
        <input type="checkbox" class="anBill_data" name="anBillDwnList"
               data-bill-id="PRC_MERGED_001" data-bill-no="2221250"
               data-bill-name="국민연금법 일부개정법률안(김교흥의원 등 10인)"
               value="PRC_MERGED_001" checked>
      </td>
      <td><i>의안번호</i><span>2221250</span></td>
      <td><i>의안명</i><span>국민연금법 일부개정법률안(김교흥의원 등 10인)</span></td>
      <td><i>제안일</i><span>2026-09-09</span></td>
    </tr>
    <tr>
      <td>
        <input type="checkbox" class="anBill_data" name="anBillDwnList"
               data-bill-id="PRC_MERGED_002" data-bill-no="2221100"
               data-bill-name="국민연금법 일부개정법률안(정부)"
               value="PRC_MERGED_002" checked>
      </td>
      <td><i>의안번호</i><span>2221100</span></td>
      <td><i>의안명</i><span>국민연금법 일부개정법률안(정부)</span></td>
      <td><i>제안일</i><span>2026-08-20</span></td>
    </tr>
  </tbody>
</table>
"""


class BillAlternativesTests(unittest.TestCase):
    def test_split_bill_name_and_proposer(self):
        self.assertEqual(
            split_bill_name_and_proposer("국민연금법 일부개정법률안(대안)(보건복지위원장)"),
            ("국민연금법 일부개정법률안(대안)", "보건복지위원장"),
        )
        self.assertEqual(
            split_bill_name_and_proposer("국민연금법 일부개정법률안(김교흥의원 등 10인)"),
            ("국민연금법 일부개정법률안", "김교흥의원 등 10인"),
        )
        self.assertEqual(
            split_bill_name_and_proposer("소득세법 일부개정법률안(정부)"),
            ("소득세법 일부개정법률안", "정부"),
        )
        self.assertEqual(
            split_bill_name_and_proposer("국민연금법 일부개정법률안(대안)"),
            ("국민연금법 일부개정법률안(대안)", ""),
        )

    def test_parse_an_bill_info_html(self):
        parsed = parse_an_bill_info_html(SAMPLE_AN_BILL_HTML, requested_alt_id="PRC_ALT_001")
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["bill_id"], "PRC_ALT_001")
        self.assertEqual(parsed["bill_no"], "2221620")
        self.assertEqual(parsed["bill_name"], "국민연금법 일부개정법률안(대안)")
        self.assertEqual(parsed["proposer"], "보건복지위원장")
        self.assertEqual(parsed["propose_dt"], "2026-09-29")
        self.assertEqual(parsed["proc_dt"], "2026-10-01")
        self.assertEqual(parsed["proc_result"], "원안가결")
        self.assertEqual(len(parsed["merged_bills"]), 2)
        self.assertEqual(parsed["merged_bills"][0]["proposer"], "김교흥의원 등 10인")
        self.assertEqual(parsed["merged_bills"][1]["proposer"], "정부")

        self.assertIsNone(parse_an_bill_info_html("<div>지원하지 않는 입력값입니다.</div>"))

    def test_sqlite_roundtrip_and_export_preservation(self):
        parsed = parse_an_bill_info_html(SAMPLE_AN_BILL_HTML)
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "bills.db")
            data_dir = os.path.join(tmpdir, "web", "data")
            os.makedirs(data_dir, exist_ok=True)
            out_path = os.path.join(data_dir, "bill-alternatives.json")

            # 테이블 없을 때 기존 커밋 JSON을 덮어쓰지 않아야 한다
            with open(out_path, "w", encoding="utf-8") as f:
                json.dump({"sentinel": True}, f)
            sqlite3.connect(db_path).close()

            with patch.object(export_json, "BASE", tmpdir), patch.object(export_json, "DATA_DIR", data_dir):
                export_json.export_bill_alternatives()
                with open(out_path, encoding="utf-8") as f:
                    self.assertEqual(json.load(f), {"sentinel": True})

                save_alternatives_to_db([parsed], db_path=db_path)
                loaded = load_alternatives_from_db(db_path=db_path)
                self.assertEqual(len(loaded), 1)
                self.assertEqual(len(loaded[0]["merged_bills"]), 2)

                export_json.export_bill_alternatives()
                with open(out_path, encoding="utf-8") as f:
                    exported = json.load(f)
                self.assertEqual(exported["alt_count"], 1)
                self.assertEqual(exported["merged_count"], 2)
                self.assertEqual(exported["merged_to_alt"]["PRC_MERGED_001"], "PRC_ALT_001")
                self.assertEqual(exported["merged_to_alt"]["PRC_MERGED_002"], "PRC_ALT_001")

    def test_extract_alt_ids_from_v1_and_v2_index(self):
        v1 = [
            {"bill_id": "PRC_1", "bill_name": "테스트법(대안)"},
            {"bill_id": "PRC_2", "bill_name": "일반법안"},
        ]
        v2 = {
            "v": 2,
            "fields": ["bill_id", "bill_no", "bill_name"],
            "rows": [
                ["PRC_3", "2220001", "또다른법(대안)"],
                ["PRC_4", "2220002", "일반법안2"],
            ],
        }
        self.assertEqual(_extract_alt_ids_from_index_payload(v1), ["PRC_1"])
        self.assertEqual(_extract_alt_ids_from_index_payload(v2), ["PRC_3"])

    def test_build_alternatives_payload_skips_empty_merged(self):
        payload = build_alternatives_payload(
            [{"bill_id": "PRC_EMPTY", "bill_name": "빈대안", "merged_bills": []}],
            updated_at="2026-12-06T00:00:00Z",
        )
        self.assertEqual(payload["alt_count"], 0)
        self.assertEqual(payload["merged_count"], 0)

    def test_load_alternatives_from_json_and_merge_resume(self):
        parsed = parse_an_bill_info_html(SAMPLE_AN_BILL_HTML)
        with tempfile.TemporaryDirectory() as tmpdir:
            json_path = os.path.join(tmpdir, "web", "data", "bill-alternatives.json")
            self.assertEqual(load_alternatives_from_json(json_path), [])

            _write_json(json_path, build_alternatives_payload([parsed]))
            self.assertFalse(os.path.exists(f"{json_path}.tmp"))

            reloaded = load_alternatives_from_json(json_path)
            self.assertEqual(len(reloaded), 1)
            self.assertEqual(reloaded[0]["bill_id"], "PRC_ALT_001")

            extra = {
                "bill_id": "PRC_ALT_002",
                "bill_no": "2221999",
                "bill_name": "추가법안(대안)",
                "proposer": "법제사법위원장",
                "propose_dt": "2026-10-05",
                "proc_dt": "",
                "proc_result": "",
                "merged_bills": [
                    {
                        "bill_id": "PRC_MERGED_003",
                        "bill_no": "2221500",
                        "bill_name": "추가법안",
                        "proposer": "홍길동의원 등 10인",
                        "propose_dt": "2026-09-01",
                    }
                ],
            }
            merged = _merge_records(reloaded, [extra])
            payload = build_alternatives_payload(merged)
            self.assertEqual(payload["alt_count"], 2)
            self.assertEqual(payload["merged_count"], 3)


if __name__ == "__main__":
    unittest.main()
