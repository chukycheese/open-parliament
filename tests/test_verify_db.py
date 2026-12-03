"""verify_db.py 의 빈 DB 가드 테스트 (이슈 #7).

실행: python -m unittest discover -s tests -v
"""
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import duckdb  # noqa: E402

import verify_db  # noqa: E402


class VerifyDbTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.duck = base / "bills_dlt.duckdb"
        self.sqlite = base / "bills.db"

    def tearDown(self):
        self.tmp.cleanup()

    def _make_duck(self, rows):
        con = duckdb.connect(str(self.duck))
        con.execute("CREATE TABLE analyzed_bills (bill_id TEXT, bill_name TEXT)")
        for i in range(rows):
            con.execute("INSERT INTO analyzed_bills VALUES (?, ?)", [f"B{i}", "법안"])
        con.close()

    def _make_sqlite(self, backlog_rows, analyzed_rows=0):
        con = sqlite3.connect(str(self.sqlite))
        con.execute("CREATE TABLE bill_backlog (bill_id TEXT PRIMARY KEY)")
        con.execute("CREATE TABLE analyzed_bills (bill_id TEXT PRIMARY KEY)")
        for i in range(backlog_rows):
            con.execute("INSERT INTO bill_backlog VALUES (?)", [f"B{i}"])
        for i in range(analyzed_rows):
            con.execute("INSERT INTO analyzed_bills VALUES (?)", [f"A{i}"])
        con.commit()
        con.close()

    def test_healthy_dbs_pass(self):
        self._make_duck(916)
        self._make_sqlite(20299)
        self.assertEqual(verify_db.check(self.duck, self.sqlite), [])

    def test_missing_files(self):
        problems = verify_db.check(self.duck, self.sqlite)
        self.assertEqual(len(problems), 2)

    def test_empty_duck_is_blocked(self):
        self._make_duck(0)
        self._make_sqlite(10)
        problems = verify_db.check(self.duck, self.sqlite)
        self.assertTrue(any("analyzed_bills" in p for p in problems))

    def test_empty_sqlite_is_blocked(self):
        self._make_duck(5)
        self._make_sqlite(0, 0)
        problems = verify_db.check(self.duck, self.sqlite)
        self.assertTrue(any("bills.db" in p for p in problems))

    def test_corrupt_duck_is_blocked(self):
        self.duck.write_bytes(b"not a duckdb file")
        self._make_sqlite(10)
        problems = verify_db.check(self.duck, self.sqlite)
        self.assertTrue(any("열기 실패" in p for p in problems))


if __name__ == "__main__":
    unittest.main()
