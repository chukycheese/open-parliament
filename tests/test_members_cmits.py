"""의원 소속 위원회(cmits) 정규화·수집·내보내기 회귀 테스트 (이슈 #108)."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import db  # noqa: E402
import export_json  # noqa: E402
import fetch_votes  # noqa: E402


class NormalizeCmitsTest(unittest.TestCase):
    def test_empty_and_whitespace_become_none(self):
        self.assertIsNone(db.normalize_cmits(None))
        self.assertIsNone(db.normalize_cmits(""))
        self.assertIsNone(db.normalize_cmits("   "))
        self.assertIsNone(db.normalize_cmits(" , , "))

    def test_preserves_and_cleans_real_committees(self):
        self.assertEqual(db.normalize_cmits("법제사법위원회"), "법제사법위원회")
        self.assertEqual(
            db.normalize_cmits(" 국회운영위원회 ,  법제사법위원회 "),
            "국회운영위원회, 법제사법위원회",
        )


class FetchMembersCmitsTest(unittest.TestCase):
    def test_parse_former_member_row_leaves_cmits_empty(self):
        row = {
            "MONA_CD": "Q129715Y",
            "HG_NM": "강유정",
            "PROFILE_SJ": "제22대 더불어민주연합 비례대표",
            "PROFILE_UNIT_NM": "제22대",
            "FRTO_DATE": "2024.05.30 ~ 2025.06.04",
        }
        parsed = fetch_votes.parse_former_member_row(row)
        self.assertIn("cmits", parsed)
        self.assertIsNone(parsed["cmits"])
        self.assertEqual(parsed["status"], "이탈")

    def test_get_members_keeps_active_cmits_and_normalizes_blank(self):
        fake_rows = [
            {
                "MONA_CD": "M_ACTIVE",
                "HG_NM": "김현역",
                "POLY_NM": "더불어민주당",
                "ORIG_NM": "서울 종로구",
                "ELECT_GBN_NM": "지역구",
                "CMITS": " 국회운영위원회 ,  법제사법위원회 ",
                "REELE_GBN_NM": "재선",
                "SEX_GBN_NM": "여",
                "UNITS": "제22대",
            },
            {
                "MONA_CD": "M_EMPTY",
                "HG_NM": "박공백",
                "POLY_NM": "무소속",
                "ORIG_NM": "경기 용인시갑",
                "ELECT_GBN_NM": "지역구",
                "CMITS": "   ",
                "REELE_GBN_NM": "초선",
                "SEX_GBN_NM": "남",
                "UNITS": "제22대",
            },
        ]
        with patch.object(fetch_votes, "_get_rows", return_value=fake_rows), patch.object(
            fetch_votes, "get_member_extras", return_value={}
        ):
            members = fetch_votes.get_members(api_key="dummy")

        self.assertEqual(members[0]["cmits"], "국회운영위원회, 법제사법위원회")
        self.assertIsNone(members[1]["cmits"])


class SaveAndExportMembersCmitsTest(unittest.TestCase):
    def test_departed_member_replaces_prior_cmits_with_null(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "bills.db")
            db.init_vote_tables(db_path=db_path)

            db.save_members(
                [
                    {
                        "mona_cd": "M1",
                        "hg_nm": "이재직",
                        "poly_nm": "더불어민주당",
                        "orig_nm": "경기 용인시갑",
                        "cmits": "법제사법위원회",
                    }
                ],
                db_path=db_path,
                status="재직",
            )
            # 재직 중이던 의원이 이탈하면 cmits가 NULL로 덮어써져야 한다.
            former = fetch_votes.parse_former_member_row(
                {
                    "MONA_CD": "M1",
                    "HG_NM": "이재직",
                    "PROFILE_SJ": "제22대 더불어민주당 경기 용인시갑",
                    "PROFILE_UNIT_NM": "제22대",
                    "FRTO_DATE": "2024.05.30 ~ 2026.04.30",
                }
            )
            db.save_members([former], db_path=db_path, status="이탈")

            conn = sqlite3.connect(db_path)
            row = conn.execute(
                "SELECT cmits, status FROM members WHERE mona_cd = 'M1'"
            ).fetchone()
            conn.close()
            self.assertEqual(row, (None, "이탈"))

    def test_export_members_and_votes_normalizes_cmits(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "bills.db")
            data_dir = os.path.join(tmp, "web", "data")
            public_data_dir = os.path.join(tmp, "web", "public", "data")
            os.makedirs(data_dir, exist_ok=True)
            os.makedirs(public_data_dir, exist_ok=True)

            db.init_db(db_path=db_path)
            db.init_vote_tables(db_path=db_path)
            db.save_members(
                [
                    {
                        "mona_cd": "A1",
                        "hg_nm": "강재직",
                        "poly_nm": "더불어민주당",
                        "orig_nm": "서울 강남구갑",
                        "cmits": " 정무위원회 ",
                        "status": "재직",
                    },
                    {
                        "mona_cd": "D1",
                        "hg_nm": "김이탈",
                        "poly_nm": "국민의힘",
                        "orig_nm": "비례대표",
                        "cmits": "",
                        "status": "이탈",
                        "active_period": "2024.05.30 ~ 2026.01.09",
                    },
                ],
                db_path=db_path,
            )
            db.save_vote(
                {
                    "bill_id": "B1",
                    "bill_no": "2200001",
                    "bill_name": "테스트법안",
                    "age": "22",
                    "proc_result": "원안가결",
                    "proc_dt": "2026-01-10",
                },
                [
                    {
                        "mona_cd": "A1",
                        "hg_nm": "강재직",
                        "poly_nm": "더불어민주당",
                        "result_vote": "찬성",
                        "vote_date": "2026-01-10",
                    }
                ],
                db_path=db_path,
            )

            with patch.object(export_json, "BASE", tmp), patch.object(
                export_json, "DATA_DIR", data_dir
            ), patch.object(export_json, "PUBLIC_DATA_DIR", public_data_dir):
                export_json.export_members_and_votes()

            with open(os.path.join(data_dir, "members.json"), encoding="utf-8") as f:
                exported = {m["mona_cd"]: m for m in json.load(f)}
            self.assertEqual(exported["A1"]["cmits"], "정무위원회")
            self.assertIsNone(exported["D1"]["cmits"])

            with open(os.path.join(data_dir, "members", "D1.json"), encoding="utf-8") as f:
                detail = json.load(f)
            self.assertIsNone(detail["member"]["cmits"])


if __name__ == "__main__":
    unittest.main()
