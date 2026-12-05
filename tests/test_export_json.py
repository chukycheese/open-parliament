"""표결 명단 잔여 파일 정리(이슈 #39) 단위 테스트."""
import json
import os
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


if __name__ == "__main__":
    unittest.main()
