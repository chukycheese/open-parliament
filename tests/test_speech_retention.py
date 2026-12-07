"""발언 원문 보관 정책·bills.db 크기 관리 테스트.

`bills.db`가 R2 업로드 상한(300 MiB)을 넘어 파이프라인이 실패한 뒤(2026-12-07)
추가한 동작을 검사한다. 핵심은 **집계에 쓰는 컬럼은 그대로 두고 본문만 지우는 것**,
그리고 본문을 지우기 전에 발언 주제를 `speech_topics`에 저장해 두는 것이다.

실행: python -m unittest discover -s tests -v
"""
import json
import os
import re
import sqlite3
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_speeches  # noqa: E402
import speech_topics  # noqa: E402

BASE = Path(__file__).resolve().parent.parent


def make_db(rows=None, with_topics=None):
    """speeches · speech_meetings · (선택) speech_topics를 가진 임시 bills.db."""
    path = os.path.join(tempfile.mkdtemp(), "bills.db")
    conn = sqlite3.connect(path)
    conn.execute("""CREATE TABLE speech_meetings (
        mnts_id TEXT, title TEXT, sess_no INTEGER, sess_kind TEXT, class_label TEXT,
        committee TEXT, subcommittee TEXT, conf_dt TEXT, n_speeches INTEGER, chars INTEGER,
        n_members INTEGER, source_url TEXT, collected_at TEXT)""")
    conn.execute("""CREATE TABLE speeches (
        mnts_id TEXT NOT NULL, speech_no INTEGER NOT NULL, mona_cd TEXT, hg_nm TEXT,
        poly_nm TEXT, position TEXT, committee TEXT, subcommittee TEXT, conf_dt TEXT,
        agenda_no TEXT, agenda_title TEXT, chars INTEGER, body TEXT,
        PRIMARY KEY (mnts_id, speech_no))""")
    conn.execute("""CREATE TABLE members (mona_cd TEXT, hg_nm TEXT, poly_nm TEXT)""")
    conn.execute("INSERT INTO speech_meetings VALUES ('M1','회의',1,'','','위',NULL,"
                 "'2026-12-01',2,300,2,'http://x','2026-12-02')")
    default = [
        ("M1", 1, "A1", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
         120, "산업재해 예방 대책이 필요합니다. " * 4),
        ("M1", 2, "A2", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
         10, "예, 위원님."),
    ]
    conn.executemany("INSERT INTO speeches VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows or default)
    if with_topics is not None:
        conn.execute(speech_topics.TOPIC_TABLE_SQL)
        conn.executemany(
            "INSERT INTO speech_topics (mnts_id, speech_no, topics) VALUES (?, ?, ?)",
            with_topics)
    conn.commit()
    conn.close()
    return path


class ConstantMatchTest(unittest.TestCase):
    def test_min_chars_matches_web_classifier(self):
        """Python 상수와 웹 분류기 기준(SPEECH_TAG_MIN_CHARS)이 같아야 한다."""
        text = (BASE / "web" / "lib" / "speechTopics.mjs").read_text(encoding="utf-8")
        match = re.search(r"SPEECH_TAG_MIN_CHARS\s*=\s*(\d+)", text)
        self.assertIsNotNone(match)
        self.assertEqual(int(match.group(1)), speech_topics.TOPIC_MIN_CHARS)


class ClassifyPendingTest(unittest.TestCase):
    def test_stores_topics_and_skips_stored(self):
        db = make_db()
        conn = sqlite3.connect(db)
        speech_topics.init_topic_table(conn)
        calls = []

        def fake_classifier(rows):
            calls.append(len(rows))
            return {f"{m}-{n}": ["labor"] for m, n, _chars, _body in rows}

        stored = speech_topics.classify_pending(conn, classifier=fake_classifier, log=lambda *_: None)
        self.assertEqual(stored, 1)  # 50자 미만(10자)은 분류 대상이 아니다
        self.assertEqual(calls, [1])
        self.assertEqual(speech_topics.pending_speeches(conn), [])
        topics = conn.execute("SELECT topics FROM speech_topics").fetchone()[0]
        self.assertEqual(json.loads(topics), ["labor"])
        # 두 번째 호출은 저장된 것이 없어 아무 것도 하지 않는다
        self.assertEqual(speech_topics.classify_pending(conn, classifier=fake_classifier,
                                                        log=lambda *_: None), 0)
        conn.close()

    def test_body_is_not_removed_by_classification(self):
        db = make_db()
        conn = sqlite3.connect(db)
        speech_topics.classify_pending(conn, classifier=lambda rows: {f"{m}-{n}": [] for m, n, _, _ in rows},
                                       log=lambda *_: None)
        body = conn.execute("SELECT body FROM speeches WHERE speech_no = 1").fetchone()[0]
        self.assertIn("산업재해", body)
        conn.close()


class PruneBodiesTest(unittest.TestCase):
    def _rows(self, old_body="산업재해 예방 대책이 필요합니다. " * 4, new_body="기후위기 대응이 필요합니다. " * 4):
        old = (date.today() - timedelta(days=90)).isoformat()
        new = (date.today() - timedelta(days=1)).isoformat()
        return [
            ("M1", 1, "A1", "의원", "당", "위원", "위", None, old, "1", "안건", 120, old_body),
            ("M1", 2, "A2", "의원", "당", "위원", "위", None, new, "1", "안건", 60, new_body),
        ]

    def test_prunes_old_bodies_only_and_keeps_aggregate_columns(self):
        db = make_db(rows=self._rows(), with_topics=[("M1", 1, '["labor"]'), ("M1", 2, '["environment"]')])
        conn = sqlite3.connect(db)
        pruned = speech_topics.prune_speech_bodies(conn, keep_days=30)
        self.assertEqual(pruned, 1)
        row = conn.execute(
            "SELECT mona_cd, committee, conf_dt, agenda_title, chars, body FROM speeches "
            "WHERE speech_no = 1").fetchone()
        self.assertEqual(row[0], "A1")
        self.assertEqual(row[1], "위")
        self.assertEqual(row[4], 120)   # 글자 수 보존
        self.assertIsNone(row[3])       # 기간 지난 발언의 안건명은 지운다(화면은 최근 20개 회의만)
        self.assertIsNone(row[5])       # 본문만 지운다
        kept = conn.execute("SELECT body, agenda_title FROM speeches WHERE speech_no = 2").fetchone()
        self.assertIn("기후위기", kept[0])  # 기간 안쪽은 남긴다
        self.assertEqual(kept[1], "안건")
        # 주제도 그대로
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM speech_topics").fetchone()[0], 2)
        conn.close()

    def test_skips_rows_without_stored_topics(self):
        db = make_db(rows=self._rows())  # speech_topics 없음
        conn = sqlite3.connect(db)
        self.assertEqual(speech_topics.prune_speech_bodies(conn, keep_days=30), 0)
        conn.close()

    def test_short_speeches_need_no_topics(self):
        old = (date.today() - timedelta(days=90)).isoformat()
        rows = [("M1", 1, "A1", "의원", "당", "위원", "위", None, old, "1", "안건", 8, "예, 위원님.")]
        db = make_db(rows=rows, with_topics=[])
        conn = sqlite3.connect(db)
        self.assertEqual(speech_topics.prune_speech_bodies(conn, keep_days=30), 1)
        conn.close()

    def test_forcing_prune_without_topics(self):
        db = make_db(rows=self._rows())
        conn = sqlite3.connect(db)
        pruned = speech_topics.prune_speech_bodies(conn, keep_days=30, require_topics=False)
        self.assertEqual(pruned, 1)
        conn.close()


class ExportUsesStoredTopicsTest(unittest.TestCase):
    def test_export_row_carries_stored_topics_and_no_body(self):
        old = (date.today() - timedelta(days=90)).isoformat()
        rows = [("M1", 1, "A1", "의원", "당", "위원", "위", None, old, "1", "안건",
                 120, "산업재해 예방 대책이 필요합니다. " * 4)]
        db = make_db(rows=rows, with_topics=[("M1", 1, '["labor"]')])
        conn = sqlite3.connect(db)
        conn.execute("UPDATE speeches SET body = NULL")  # 본문을 지운 상태를 재현
        conn.commit()

        captured = {}

        def fake_run(cmd, **kwargs):
            src, out = cmd[-2], cmd[-1]
            with open(src, encoding="utf-8") as handle:
                captured["rows"] = [json.loads(line) for line in handle if line.strip()]
            with open(out, "w", encoding="utf-8") as handle:
                json.dump({"coverage": {}, "members": {}}, handle)
            return type("P", (), {"returncode": 0, "stdout": "", "stderr": ""})()

        original = export_speeches.subprocess.run
        export_speeches.subprocess.run = fake_run
        try:
            export_speeches.aggregate_topics_with_node(conn)
        finally:
            export_speeches.subprocess.run = original
            conn.close()
        self.assertEqual(len(captured["rows"]), 1)
        self.assertEqual(captured["rows"][0]["topics"], ["labor"])
        self.assertEqual(captured["rows"][0]["body"], "")


class SizeBudgetTest(unittest.TestCase):
    def test_size_report_lists_tables(self):
        db = make_db(rows=[("M1", i, "A1", "의원", "당", "위원", "위", None,
                            "2026-12-01", "1", "안건", 400, "산업재해 " * 130) for i in range(1, 40)])
        conn = sqlite3.connect(db)
        report = speech_topics.size_report(conn, db)
        conn.close()
        self.assertGreater(report["file_bytes"], 0)
        self.assertGreater(report["page_size"], 0)
        names = [name for name, _size in report["tables"]]
        self.assertIn("speeches", names)
        self.assertGreater(dict(report["tables"])["speeches"], 0)
        self.assertIn("File", speech_topics.format_size_report(report).replace("파일", "File"))

    def test_enforce_size_budget_prunes_and_vacuums(self):
        rows = [("M1", i, "A1", "의원", "당", "위원", "위", None,
                 (date.today() - timedelta(days=60)).isoformat(), "1", "안건", 2000,
                 "탈퇴 " * 3000) for i in range(1, 60)]
        db = make_db(rows=rows, with_topics=[("M1", i, '["labor"]') for i in range(1, 60)])
        before = os.path.getsize(db)
        result = speech_topics.enforce_size_budget(
            db, target_bytes=160 * 1024, hard_limit_bytes=200 * 1024, gzip_mode=False,
            classifier=lambda rows_: {}, log=lambda *_: None)
        after = os.path.getsize(db)
        self.assertLess(after, before)
        self.assertTrue(result["ok"], f"{after} > hard limit")
        conn = sqlite3.connect(db)
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM speeches WHERE body IS NOT NULL")
                         .fetchone()[0], 0)
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM speech_topics").fetchone()[0], 59)
        self.assertEqual(conn.execute("SELECT SUM(chars) FROM speeches").fetchone()[0], 2000 * 59)
        conn.close()

    def test_keeps_recent_bodies_when_within_hard_limit(self):
        """목표를 넘어도 hard limit 안이면 본문 전체 삭제(기간 무시)를 하지 않는다."""
        rows = [("M1", i, "A1", "의원", "당", "위원", "위", None,
                 (date.today() - timedelta(days=1)).isoformat(), "1", "안건", 200,
                 "최근 발언 " * 200) for i in range(1, 20)]
        db = make_db(rows=rows, with_topics=[("M1", i, '["labor"]') for i in range(1, 20)])
        size = os.path.getsize(db)
        result = speech_topics.enforce_size_budget(
            db, target_bytes=size - 1, hard_limit_bytes=size * 2, gzip_mode=False,
            keep_days=30, classifier=lambda rows_: {}, log=lambda *_: None)
        self.assertTrue(result["ok"])
        conn = sqlite3.connect(db)
        # 기간(30일) 안쪽 발언은 본문이 남아 있어야 한다
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM speeches WHERE body IS NOT NULL")
                         .fetchone()[0], 19)
        conn.close()
        self.assertFalse(any("forced_pruned_bodies" in step for step in result["steps"]))

    def test_enforce_reports_failure_when_target_unreachable(self):
        db = make_db()
        result = speech_topics.enforce_size_budget(db, target_bytes=1, hard_limit_bytes=1,
                                                   gzip_mode=False,
                                                   classifier=lambda rows_: {}, log=lambda *_: None)
        self.assertFalse(result["ok"])
        self.assertIn("after_bytes", result)

    def test_maintain_after_collect_respects_skip_env(self):
        db = make_db()
        os.environ["SKIP_SPEECH_DIET"] = "1"
        try:
            self.assertTrue(speech_topics.maintain_after_collect(db, log=lambda *_: None)["skipped"])
        finally:
            del os.environ["SKIP_SPEECH_DIET"]


if __name__ == "__main__":
    unittest.main()
