"""표결 명단 잔여 파일 정리(이슈 #39) 단위 테스트."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import export_json  # noqa: E402


class PruneStaleVoteRostersTest(unittest.TestCase):
    def _make_dir(self, tmp, names):
        votes_dir = os.path.join(tmp, "votes")
        os.makedirs(votes_dir, exist_ok=True)
        for name in names:
            with open(os.path.join(votes_dir, name), "w", encoding="utf-8") as f:
                json.dump({"vote": {"bill_id": name.replace(".json", "")}}, f)
        return votes_dir

    def test_removes_files_not_in_current_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            votes_dir = self._make_dir(tmp, ["A.json", "B.json", "C.json"])
            removed = export_json.prune_stale_vote_rosters(votes_dir, ["B"])
            self.assertEqual(removed, 2)
            self.assertEqual(sorted(os.listdir(votes_dir)), ["B.json"])

    def test_keeps_current_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            votes_dir = self._make_dir(tmp, ["A.json", "B.json"])
            removed = export_json.prune_stale_vote_rosters(votes_dir, ["A", "B"])
            self.assertEqual(removed, 0)
            self.assertEqual(sorted(os.listdir(votes_dir)), ["A.json", "B.json"])

    def test_empty_vote_list_deletes_nothing(self):
        """수집 실패·빈 DB에서 전체 명단이 지워지면 안 된다."""
        with tempfile.TemporaryDirectory() as tmp:
            votes_dir = self._make_dir(tmp, ["A.json", "B.json"])
            removed = export_json.prune_stale_vote_rosters(votes_dir, [])
            self.assertEqual(removed, 0)
            self.assertEqual(sorted(os.listdir(votes_dir)), ["A.json", "B.json"])

    def test_none_ids_are_ignored(self):
        with tempfile.TemporaryDirectory() as tmp:
            votes_dir = self._make_dir(tmp, ["A.json"])
            removed = export_json.prune_stale_vote_rosters(votes_dir, [None, "", "A"])
            self.assertEqual(removed, 0)
            self.assertEqual(sorted(os.listdir(votes_dir)), ["A.json"])

    def test_ignores_non_json_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            votes_dir = self._make_dir(tmp, ["A.json", ".keep", "README.md"])
            removed = export_json.prune_stale_vote_rosters(votes_dir, ["A"])
            self.assertEqual(removed, 0)
            self.assertTrue(os.path.exists(os.path.join(votes_dir, "README.md")))

    def test_missing_directory_is_noop(self):
        with tempfile.TemporaryDirectory() as tmp:
            removed = export_json.prune_stale_vote_rosters(
                os.path.join(tmp, "nope"), ["A"]
            )
            self.assertEqual(removed, 0)


class SelectMemberProposalsTest(unittest.TestCase):
    def _row(
        self,
        bill_id,
        propose_dt,
        proc_result=None,
        proc_dt=None,
        one_line_summary="한 줄 요약",
        mona_cd="M001",
    ):
        return {
            "mona_cd": mona_cd,
            "bill_id": bill_id,
            "bill_name": f"법안 {bill_id}",
            "propose_dt": propose_dt,
            "proc_result": proc_result,
            "proc_dt": proc_dt,
            "detail_link": f"https://likms.assembly.go.kr/bill/billDetail.do?billId={bill_id}",
            "one_line_summary": one_line_summary,
        }

    def test_prioritizes_passed_then_alternative_and_caps_lists(self):
        rows = [
            self._row("P1", "2026-01-01", "대안반영폐기", "2026-06-01"),
            self._row("P2", "2026-02-01", "원안가결", "2026-03-01"),
            self._row("P3", "2026-02-15", "수정가결", "2026-05-01"),
            self._row("P4", "2026-03-01", "수정안반영폐기", "2026-07-01"),
            self._row("P5", "2026-04-01", "대안반영폐기", "2026-08-01"),
            self._row("P6", "2026-05-01", "대안반영폐기", "2026-09-01"),
            self._row("P7", "2026-10-01", None, None),
            self._row("P8", "2026-11-01", "철회", "2026-11-15"),
            self._row("P9", "2026-12-01", "폐기", "2026-12-05"),
        ]
        recent, key, outcomes = export_json.select_member_proposals(rows, recent_limit=8, key_limit=5)

        self.assertEqual(len(recent["M001"]), 8)
        self.assertEqual(recent["M001"][0]["bill_id"], "P9")
        self.assertEqual(recent["M001"][0]["one_line_summary"], "한 줄 요약")

        self.assertEqual(
            [item["bill_id"] for item in key["M001"]],
            ["P3", "P2", "P6", "P5", "P4"],
        )
        self.assertEqual(outcomes["M001"], {"passed": 2, "alternative": 4})

    def test_handles_whitespace_and_empty_summary(self):
        rows = [
            self._row("A1", "2026-05-01", "수정 가결", None, one_line_summary="  "),
        ]
        recent, key, outcomes = export_json.select_member_proposals(rows)
        self.assertEqual(key["M001"][0]["bill_id"], "A1")
        self.assertIsNone(recent["M001"][0]["one_line_summary"])
        self.assertEqual(outcomes["M001"], {"passed": 1, "alternative": 0})


class SatellitePartyNormalizationTest(unittest.TestCase):
    def test_normalize_party_maps_satellite_parties(self):
        import db

        self.assertEqual(db.normalize_party("국민의미래"), "국민의힘")
        self.assertEqual(db.normalize_party(" 더불어민주연합 "), "더불어민주당")
        self.assertEqual(db.normalize_party("국민의힘"), "국민의힘")
        self.assertEqual(db.normalize_party("더불어민주당"), "더불어민주당")
        self.assertEqual(db.normalize_party("조국혁신당"), "조국혁신당")
        self.assertEqual(db.normalize_party(""), "")
        self.assertIsNone(db.normalize_party(None))

    def test_parse_former_member_row_strips_raw_party_and_normalizes(self):
        import fetch_votes

        row_ppp = {
            "MONA_CD": "B7789327",
            "HG_NM": "인요한",
            "PROFILE_SJ": "제22대 국민의미래 비례대표",
            "PROFILE_UNIT_NM": "제22대",
            "FRTO_DATE": "2024.05.30 ~ 2026.01.09",
        }
        parsed_ppp = fetch_votes.parse_former_member_row(row_ppp)
        self.assertEqual(parsed_ppp["poly_nm"], "국민의힘")
        self.assertEqual(parsed_ppp["orig_nm"], "비례대표")
        self.assertEqual(parsed_ppp["status"], "이탈")

        row_dp = {
            "MONA_CD": "Q129715Y",
            "HG_NM": "강유정",
            "PROFILE_SJ": "제22대 더불어민주연합 비례대표",
            "PROFILE_UNIT_NM": "제22대",
            "FRTO_DATE": "2024.05.30 ~ 2025.06.04",
        }
        parsed_dp = fetch_votes.parse_former_member_row(row_dp)
        self.assertEqual(parsed_dp["poly_nm"], "더불어민주당")
        self.assertEqual(parsed_dp["orig_nm"], "비례대표")

        # 실제 22대 본회의 표결 정당이 있으면 이를 우선한다 (예: 진보당 등 소수정당 복귀 케이스)
        parsed_minor = fetch_votes.parse_former_member_row(
            row_dp, latest_vote_parties={"Q129715Y": "진보당"}
        )
        self.assertEqual(parsed_minor["poly_nm"], "진보당")
        self.assertEqual(parsed_minor["orig_nm"], "비례대표")


class ExportMetaTest(unittest.TestCase):
    def test_build_export_meta_reads_dates_and_backlog_counts(self):
        import db

        bills = [
            {
                "bill_id": "B1",
                "propose_date": "2026-12-01",
                "created_at": "2026-12-02 10:00:00",
            },
            {
                "bill_id": "B2",
                "propose_date": "2026-12-04",
                "created_at": "2026-12-08 15:03:02",
            },
        ]
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "bills.db")
            db.init_backlog_table(db_path)
            db.upsert_backlog(
                [
                    {"bill_id": "P1", "bill_name": "대기1"},
                    {"bill_id": "P2", "bill_name": "대기2"},
                    {"bill_id": "BLK1", "bill_name": "격리1"},
                    {"bill_id": "SUM1", "bill_name": "완료1"},
                ],
                db_path=db_path,
            )
            db.mark_backlog("SUM1", "summarized", db_path=db_path)
            for _ in range(3):
                db.mark_backlog("BLK1", "failed", "parse: 없음", db_path=db_path, is_rate_limit=False)

            meta = export_json.build_export_meta(
                bills,
                db_path=db_path,
                exported_at="2026-12-09T01:00:00Z",
            )

        self.assertEqual(
            meta,
            {
                "is_repo_snapshot": False,
                "exported_at": "2026-12-09T01:00:00Z",
                "latest_created_at": "2026-12-08 15:03:02",
                "latest_propose_date": "2026-12-04",
                "pending_count": 2,
                "blocked_count": 1,
                "total_backlog_count": 4,
            },
        )

    def test_build_export_meta_handles_missing_sqlite_db(self):
        bills = [{"bill_id": "B1", "propose_date": "2026-12-04", "created_at": "2026-12-08 01:00:00"}]
        meta = export_json.build_export_meta(
            bills,
            db_path="/nonexistent/bills.db",
            exported_at="2026-12-09T00:00:00Z",
        )
        self.assertFalse(meta["is_repo_snapshot"])
        self.assertEqual(meta["latest_propose_date"], "2026-12-04")
        self.assertIsNone(meta["pending_count"])
        self.assertIsNone(meta["blocked_count"])
        self.assertIsNone(meta["total_backlog_count"])

    def test_committed_repo_snapshot_export_meta_is_marked_snapshot(self):
        meta_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            "web",
            "data",
            "export-meta.json",
        )
        self.assertTrue(os.path.exists(meta_path))
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
        self.assertTrue(meta["is_repo_snapshot"])
        self.assertIn("exported_at", meta)
        self.assertIn("latest_created_at", meta)
        self.assertIn("latest_propose_date", meta)
        self.assertIn("pending_count", meta)
        self.assertIn("blocked_count", meta)
        self.assertIn("total_backlog_count", meta)


if __name__ == "__main__":
    unittest.main()
