"""국회입법예고·상임위·의원실 연락처 수집 및 내보내기 단위 테스트 (이슈 #105)."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import db  # noqa: E402
import export_json  # noqa: E402
import fetch_legislative_notices as fln  # noqa: E402


SAMPLE_ONGOING_LIST_HTML = """
<html><body>
<div class="pagination">
  <a href="javascript:fnSearch(1)">1</a>
  <a href="javascript:fnSearch(4)">4</a>
</div>
<table><tbody>
  <tr>
    <td>2223643</td>
    <td class="align_left td_block">
      <a href="/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_2D6C6F6A79AD489DA3D890DCD9953C">
        독점규제 및 공정거래에 관한 법률 일부개정법률안 (이강일의원 등 13인)
      </a>
    </td>
    <td>의원</td>
    <td class="board_text">정무위원회</td>
  </tr>
</tbody></table>
</body></html>
"""

SAMPLE_VIEW_HTML = """
<table>
  <thead><tr><th>의안번호</th><th>입법예고기간</th></tr></thead>
  <tbody><tr><td>2223643</td><td>2026-12-09~2026-12-18</td></tr></tbody>
</table>
"""

SAMPLE_PAL_CONTACTS_HTML = """
<html><body>
<table class="privacy">
  <caption>위원회 안내</caption>
  <tbody>
    <tr><td>정무위원회</td><td>02-6788-5116</td></tr>
    <tr><td>기획재정위원회</td><td>02-6788-5144</td></tr>
    <tr><td>환경노동위원회</td><td>02-6788-5544</td></tr>
    <tr><td>여성가족위원회</td><td>02-6788-5646</td></tr>
  </tbody>
</table>
</body></html>
"""

SAMPLE_COMMITTEE_PORTAL_HTML = """
<html><body>
<ul>
  <li><a href="https://policy.na.go.kr">정무위원회</a></li>
  <li><a href="https://finance.na.go.kr">재정경제기획위원회</a></li>
  <li><a href="https://environment.na.go.kr">기후에너지환경노동위원회</a></li>
  <li><a href="https://women.na.go.kr">성평등가족위원회</a></li>
  <li><a href="https://budget.na.go.kr">예산결산특별위원회</a></li>
</ul>
</body></html>
"""


class ParsePalHtmlTest(unittest.TestCase):
    def test_parse_ongoing_list_extracts_bill_id_no_committee_and_pages(self):
        items, max_page = fln.parse_pal_ongoing_list_html(SAMPLE_ONGOING_LIST_HTML)
        self.assertEqual(max_page, 4)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["bill_id"], "PRC_2D6C6F6A79AD489DA3D890DCD9953C")
        self.assertEqual(items[0]["bill_no"], "2223643")
        self.assertEqual(items[0]["committee"], "정무위원회")
        self.assertEqual(items[0]["status"], "ongoing")
        self.assertIn("lgsltPaId=PRC_2D6C6F6A79AD489DA3D890DCD9953C", items[0]["link_url"])

    def test_parse_view_period_extracts_start_and_end_dates(self):
        start_dt, end_dt = fln.parse_pal_view_period_html(SAMPLE_VIEW_HTML)
        self.assertEqual(start_dt, "2026-12-09")
        self.assertEqual(end_dt, "2026-12-18")


class MergeNoticesTest(unittest.TestCase):
    def test_merges_closed_ongoing_and_web_live_without_fabricating_start_date(self):
        closed_api = [
            {
                "BILL_ID": "PRC_CLOSED_1",
                "BILL_NO": "2223001",
                "CURR_COMMITTEE": "법제사법위원회",
                "NOTI_ED_DT": "2026-12-01",
                "LINK_URL": "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaDone/view.do?lgsltPaId=PRC_CLOSED_1",
            },
            {
                "BILL_ID": "PRC_TRANSITION",
                "BILL_NO": "2223002",
                "CURR_COMMITTEE": "정무위원회",
                "NOTI_ED_DT": "2026-12-05",
            },
        ]
        ongoing_api = [
            {
                "BILL_ID": "PRC_ONGOING_API",
                "BILL_NO": "2223500",
                "CURR_COMMITTEE": "교육위원회",
                "NOTI_ED_DT": "2026-12-20",
                "LINK_URL": "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_ONGOING_API",
            }
        ]
        ongoing_web = [
            {
                "bill_id": "PRC_WEB_ONLY",
                "bill_no": "2223643",
                "committee": "정무위원회",
                "link_url": "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_WEB_ONLY",
            }
        ]
        periods = {
            "PRC_ONGOING_API": ("2026-12-10", "2026-12-20"),
            "PRC_WEB_ONLY": ("2026-12-09", "2026-12-18"),
        }
        prev = {
            "PRC_TRANSITION": {"start_date": "2026-11-26", "end_date": "2026-12-05"},
        }

        payload = fln.merge_legislative_notices(
            closed_api_rows=closed_api,
            ongoing_api_rows=ongoing_api,
            ongoing_web_rows=ongoing_web,
            ongoing_periods=periods,
            previous_by_bill_id=prev,
            as_of="2026-12-09",
        )

        self.assertEqual(payload["as_of"], "2026-12-09")
        self.assertEqual(payload["counts"], {"total": 4, "ongoing": 2, "closed": 2})

        by_id = payload["by_bill_id"]
        # 종료 건인데 이전 시작일이 없으면 null 유지 (추정 금지)
        self.assertIsNone(by_id["PRC_CLOSED_1"]["start_date"])
        self.assertEqual(by_id["PRC_CLOSED_1"]["end_date"], "2026-12-01")
        self.assertEqual(by_id["PRC_CLOSED_1"]["status"], "closed")

        # 이전에 기록된 시작일은 종료 후에도 보존
        self.assertEqual(by_id["PRC_TRANSITION"]["start_date"], "2026-11-26")

        # 실시간 웹 목록만 있는 건도 누락 없이 포함
        self.assertEqual(by_id["PRC_WEB_ONLY"]["start_date"], "2026-12-09")
        self.assertEqual(by_id["PRC_WEB_ONLY"]["end_date"], "2026-12-18")
        self.assertEqual(payload["by_bill_no"]["2223643"], "PRC_WEB_ONLY")


class CommitteeAndMemberContactsTest(unittest.TestCase):
    def test_committee_contacts_maps_renamed_committees_without_inventing_missing_phones(self):
        phones = fln.parse_pal_committee_contacts_html(SAMPLE_PAL_CONTACTS_HTML)
        homepages = fln.parse_committee_homepages_html(SAMPLE_COMMITTEE_PORTAL_HTML)
        payload = fln.build_committee_contacts_payload(
            phones=phones, homepages=homepages, as_of="2026-12-09"
        )

        c = payload["committees"]
        self.assertEqual(c["정무위원회"]["phone"], "02-6788-5116")
        self.assertEqual(c["정무위원회"]["homepage"], "https://policy.na.go.kr")

        # 개편 위원회 매핑 + 원래 표기 보존
        self.assertEqual(c["재정경제기획위원회"]["phone"], "02-6788-5144")
        self.assertEqual(c["재정경제기획위원회"]["phone_source_name"], "기획재정위원회")
        self.assertEqual(c["재정경제기획위원회"]["homepage"], "https://finance.na.go.kr")

        # 대표번호가 없는 특별위원회는 phone을 생성하지 않음
        self.assertIsNone(c["예산결산특별위원회"]["phone"])
        self.assertEqual(c["예산결산특별위원회"]["homepage"], "https://budget.na.go.kr")
        self.assertNotIn("기후위기 특별위원회", c)

    def test_member_contacts_keeps_only_verified_fields(self):
        rows = [
            {
                "MONA_CD": "M001",
                "HG_NM": "홍길동",
                "POLY_NM": "더불어민주당",
                "TEL_NO": "02-784-1234",
                "E_MAIL": " ",
                "HOMEPAGE": "https://example.com",
                "ASSEM_ADDR": "의원회관 101호",
            },
            {
                "MONA_CD": "M002",
                "HG_NM": "이탈의원",
                "TEL_NO": "",
                "E_MAIL": None,
                "HOMEPAGE": "",
                "ASSEM_ADDR": "",
            },
        ]
        payload = fln.build_member_contacts_payload(rows, as_of="2026-12-09")
        self.assertEqual(payload["count"], 1)
        self.assertIn("M001", payload["members"])
        self.assertNotIn("M002", payload["members"])
        self.assertIsNone(payload["members"]["M001"]["email"])
        self.assertEqual(payload["members"]["M001"]["tel"], "02-784-1234")


class DbAndExportContactsTest(unittest.TestCase):
    def test_db_save_members_and_export_member_contacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "bills.db")
            db.init_vote_tables(db_path)
            db.save_members(
                [
                    {
                        "mona_cd": "M100",
                        "hg_nm": "강경숙",
                        "poly_nm": "조국혁신당",
                        "tel_no": "02-784-5601",
                        "e_mail": "test@example.kr",
                        "homepage": None,
                        "assem_addr": "의원회관 515호",
                    },
                    {
                        "mona_cd": "M200",
                        "hg_nm": "이탈자",
                        "poly_nm": "무소속",
                        "status": "이탈",
                    },
                ],
                db_path=db_path,
            )
            conn = sqlite3.connect(db_path)
            row = conn.execute(
                "SELECT tel_no, e_mail, assem_addr FROM members WHERE mona_cd='M100'"
            ).fetchone()
            conn.close()
            self.assertEqual(row, ("02-784-5601", "test@example.kr", "의원회관 515호"))

            # export_json.export_member_contacts 테스트
            orig_base = export_json.BASE
            orig_data = export_json.DATA_DIR
            try:
                export_json.BASE = tmp
                export_json.DATA_DIR = os.path.join(tmp, "web", "data")
                export_json.export_member_contacts()
                out_file = os.path.join(export_json.DATA_DIR, "member-contacts.json")
                self.assertTrue(os.path.exists(out_file))
                with open(out_file, encoding="utf-8") as f:
                    exported = json.load(f)
                self.assertEqual(exported["count"], 1)
                self.assertIn("M100", exported["members"])
                self.assertNotIn("M200", exported["members"])
            finally:
                export_json.BASE = orig_base
                export_json.DATA_DIR = orig_data


if __name__ == "__main__":
    unittest.main()
