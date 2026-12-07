"""발언 원문 182일 보관·복구 테스트.

2026-12-07 실행의 과잉 삭제로 모든 발언 본문이 NULL이 된 뒤 추가한 동작을 검사한다.

- gzip 업로드 모드 판별(워크플로 파일 있음/없음/신호 없음)
- 보관 정책 분기(182일/30일)
- gzip 모드에서 크기가 hard limit을 넘어도 기간 안쪽 원문을 지우지 않음
- 원문 복구가 한 실행 상한만큼만 처리하고 멱등인지
- 이미 본문이 있는 행은 건드리지 않는지

실행: python -m unittest discover -s tests -v
"""
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import fetch_speeches  # noqa: E402
import speech_topics  # noqa: E402

ENV_KEYS = ("SPEECH_STORAGE_MODE", "SPEECH_BODY_KEEP_DAYS", "SKIP_SPEECH_DIET",
            "SPEECH_SKIP_BACKFILL")


def setUpModule():
    for key in ENV_KEYS:
        os.environ.pop(key, None)


class EnvIsolationTest(unittest.TestCase):
    def setUp(self):
        for key in ENV_KEYS:
            os.environ.pop(key, None)

    def tearDown(self):
        for key in ENV_KEYS:
            os.environ.pop(key, None)


# ─── 워크플로 HTML/DB 준비 ─────────────────────────────────

PLAIN_WORKFLOW = """\
      - name: Upload DB to R2
        run: |
          web/node_modules/.bin/wrangler r2 object put "$R2_BUCKET/bills_dlt.duckdb" --file bills_dlt.duckdb --remote
          web/node_modules/.bin/wrangler r2 object put "$R2_BUCKET/bills.db" --file bills.db --remote
"""

GZIP_WORKFLOW = """\
      - name: Download DB from R2 (if exists)
        run: |
          if web/node_modules/.bin/wrangler r2 object get "$R2_BUCKET/bills.db.gz" --file bills.db.gz --remote; then
            gunzip -f bills.db.gz
          fi
      - name: Upload DB to R2
        run: |
          gzip -9 -f -k bills.db
          web/node_modules/.bin/wrangler r2 object put "$R2_BUCKET/bills.db.gz" --file bills.db.gz --remote
"""


def workflow_file(text):
    path = os.path.join(tempfile.mkdtemp(), "daily-pipeline.yml")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)
    return path


def minutes_html(agenda="안건 제목", speeches=None, date_text="2026. 12. 01."):
    """`fetch_speeches.parse_minutes()`가 읽는 형식의 최소 회의록 HTML.

    speeches: [(발화자 이름, 발언 본문), ...] — 발언 번호는 1부터 붙는다.
    """
    speeches = speeches or [("홍길동", "발언 본문입니다. " * 5)]
    parts = [
        '<div class="tit"><h2><strong>제439회 (임시회) 제3차 본회의</strong>'
        f'<span class="date">{date_text}</span></h2></div>',
        f'<p class="tit_sm angun"><a id="item1" href="#item1">{agenda}</a></p>',
    ]
    for idx, (speaker, body) in enumerate(speeches, start=1):
        parts.append(
            f'<div id="spk_{idx}" class="item1 speaker spk_mem" '
            f'data-mem_id="M{idx:03d}" data-name="{speaker}" data-pos="의원">'
            '<div class="talk"><div class="txt">'
            f'<span class="spk_sub">{body}</span></div></div></div>'
        )
    return "\n".join(parts)


def make_db(meetings):
    """meetings: [(mnts_id, conf_dt, [(speech_no, hg_nm, body), ...]), ...]"""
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
    for mnts_id, conf_dt, rows in meetings:
        conn.execute(
            "INSERT INTO speech_meetings (mnts_id, conf_dt, n_speeches) VALUES (?, ?, ?)",
            (mnts_id, conf_dt, len(rows)))
        conn.executemany(
            "INSERT INTO speeches (mnts_id, speech_no, hg_nm, conf_dt, agenda_no, "
            "agenda_title, chars, body) VALUES (?, ?, ?, ?, 'item1', ?, ?, ?)",
            [(mnts_id, no, name, conf_dt, None if body is None else "안건 제목",
              len(body or ""), body) for no, name, body in rows])
    conn.commit()
    conn.close()
    return path


def read_rows(path, mnts_id):
    conn = sqlite3.connect(path)
    try:
        return conn.execute(
            "SELECT speech_no, hg_nm, body, agenda_title FROM speeches "
            "WHERE mnts_id = ? ORDER BY speech_no", (mnts_id,)).fetchall()
    finally:
        conn.close()


class GzipDetectionTest(EnvIsolationTest):
    def test_detects_gzip_upload(self):
        gzip_mode, reason = speech_topics.detect_gzip_upload(workflow_file(GZIP_WORKFLOW))
        self.assertTrue(gzip_mode)
        self.assertIn("gzip", reason)

    def test_plain_upload_is_not_gzip(self):
        gzip_mode, reason = speech_topics.detect_gzip_upload(workflow_file(PLAIN_WORKFLOW))
        self.assertFalse(gzip_mode)
        self.assertIn("gzip", reason)

    def test_missing_workflow_falls_back_to_plain(self):
        gzip_mode, reason = speech_topics.detect_gzip_upload(
            os.path.join(tempfile.mkdtemp(), "없는파일.yml"))
        self.assertFalse(gzip_mode)
        self.assertIn("읽지 못함", reason)

    def test_compression_step_alone_counts_as_gzip(self):
        text = "      - name: pack\n        run: gzip -9 -f -k bills.db\n"
        gzip_mode, _reason = speech_topics.detect_gzip_upload(workflow_file(text))
        self.assertTrue(gzip_mode)

    def test_download_only_warning_is_not_gzip(self):
        """다운로드 fallback(gunzip)만 있고 업로드가 평문이면 gzip 모드가 아니다."""
        text = PLAIN_WORKFLOW + (
            '          web/node_modules/.bin/wrangler r2 object get "$R2_BUCKET/bills.db.gz" '
            '--file bills.db.gz --remote || true\n')
        gzip_mode, _reason = speech_topics.detect_gzip_upload(workflow_file(text))
        self.assertFalse(gzip_mode)

    def test_env_forces_mode(self):
        os.environ["SPEECH_STORAGE_MODE"] = "gzip"
        self.assertTrue(speech_topics.detect_gzip_upload(workflow_file(PLAIN_WORKFLOW))[0])
        os.environ["SPEECH_STORAGE_MODE"] = "plain"
        self.assertFalse(speech_topics.detect_gzip_upload(workflow_file(GZIP_WORKFLOW))[0])


class RetentionPolicyTest(EnvIsolationTest):
    def test_gzip_keeps_182_days_and_plain_30(self):
        policy = speech_topics.retention_policy(gzip_mode=True)
        self.assertEqual(policy["keep_days"], 182)
        self.assertFalse(policy["allow_force_prune"])
        policy = speech_topics.retention_policy(gzip_mode=False)
        self.assertEqual(policy["keep_days"], 30)
        self.assertTrue(policy["allow_force_prune"])

    def test_constants_are_the_policy(self):
        self.assertEqual(speech_topics.KEEP_DAYS_GZIP, 182)
        self.assertEqual(speech_topics.KEEP_DAYS_PLAIN, 30)
        self.assertEqual(speech_topics.HARD_LIMIT_BYTES,
                         speech_topics.TARGET_BYTES + 15 * 1024 * 1024)

    def test_env_overrides_days(self):
        os.environ["SPEECH_BODY_KEEP_DAYS"] = "45"
        self.assertEqual(speech_topics.retention_policy(gzip_mode=True)["keep_days"], 45)

    def test_policy_reads_workflow_when_mode_not_given(self):
        policy = speech_topics.retention_policy(workflow_path=workflow_file(GZIP_WORKFLOW))
        self.assertEqual(policy["keep_days"], 182)
        policy = speech_topics.retention_policy(workflow_path=workflow_file(PLAIN_WORKFLOW))
        self.assertEqual(policy["keep_days"], 30)

    def test_describe_policy_is_one_line(self):
        line = speech_topics.describe_policy(speech_topics.retention_policy(gzip_mode=True))
        self.assertEqual(len(line.splitlines()), 1)
        self.assertIn("182일", line)
        self.assertIn("gzip", line)


class GzipRetentionKeepsBodiesTest(EnvIsolationTest):
    def test_bodies_within_182_days_survive_hard_limit(self):
        """gzip 모드에서는 크기가 hard limit을 넘어도 기간 안쪽 원문을 지우지 않는다."""
        recent = (date.today() - timedelta(days=60)).isoformat()
        rows = [("M1", i, "A1", "의원", "당", "위원", "위", None, recent, "1", "안건", 200,
                 "최근 발언 " * 200) for i in range(1, 20)]
        path = os.path.join(tempfile.mkdtemp(), "bills.db")
        conn = sqlite3.connect(path)
        conn.execute("""CREATE TABLE speeches (
            mnts_id TEXT NOT NULL, speech_no INTEGER NOT NULL, mona_cd TEXT, hg_nm TEXT,
            poly_nm TEXT, position TEXT, committee TEXT, subcommittee TEXT, conf_dt TEXT,
            agenda_no TEXT, agenda_title TEXT, chars INTEGER, body TEXT,
            PRIMARY KEY (mnts_id, speech_no))""")
        conn.executemany("INSERT INTO speeches VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
        conn.commit()
        conn.close()

        result = speech_topics.enforce_size_budget(
            path, target_bytes=1024, hard_limit_bytes=2048, gzip_mode=True,
            classifier=lambda rows_: {}, log=lambda *_: None)
        self.assertTrue(result["ok"])
        self.assertTrue(result["gzip"])
        conn = sqlite3.connect(path)
        try:
            kept = conn.execute(
                "SELECT COUNT(*) FROM speeches WHERE body IS NOT NULL").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(kept, 19)
        self.assertFalse(any("forced_pruned_bodies" in step for step in result["steps"]))

    def test_plain_mode_still_prunes_within_30_days_only(self):
        old = (date.today() - timedelta(days=90)).isoformat()
        new = (date.today() - timedelta(days=1)).isoformat()
        path = make_db([("M1", old, [(1, "홍길동", "오래된 본문 " * 20)]),
                        ("M2", new, [(1, "홍길동", "최근 본문 " * 20)])])
        conn = sqlite3.connect(path)
        conn.execute(speech_topics.TOPIC_TABLE_SQL)
        conn.executemany("INSERT INTO speech_topics (mnts_id, speech_no, topics) VALUES (?, 1, ?)",
                         [("M1", '["labor"]'), ("M2", '["labor"]')])
        conn.commit()
        conn.close()
        result = speech_topics.enforce_size_budget(
            path, target_bytes=1024, hard_limit_bytes=1024 * 1024, gzip_mode=False,
            classifier=lambda rows_: {}, log=lambda *_: None)
        self.assertFalse(result["gzip"])
        self.assertIsNone(read_rows(path, "M1")[0][2])
        self.assertIsNotNone(read_rows(path, "M2")[0][2])


class BackfillTest(EnvIsolationTest):
    def _meetings(self, count=3, body=None):
        today = date.today()
        meetings = []
        for i in range(1, count + 1):
            conf_dt = (today - timedelta(days=i)).isoformat()
            meetings.append((f"M{i}", conf_dt,
                             [(1, "홍길동", body), (2, "홍길동", body)]))
        return meetings

    def test_skipped_when_not_gzip(self):
        path = make_db(self._meetings(1))
        called = []

        def loader(mid):
            called.append(mid)
            return minutes_html()

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=False, fetch_page=loader, log=lambda *_: None)
        self.assertTrue(summary["skipped"])
        self.assertEqual(called, [])
        self.assertIsNone(read_rows(path, "M1")[0][2])

    def test_fills_bodies_and_is_idempotent(self):
        path = make_db(self._meetings(1))
        calls = []

        def loader(mid):
            calls.append(mid)
            return minutes_html(speeches=[("홍길동", "산업재해 예방 대책이 필요합니다. " * 3),
                                          ("홍길동", "보충 발언입니다. " * 3)])

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=loader, log=lambda *_: None)
        self.assertEqual(summary["restored_meetings"], 1)
        self.assertEqual(summary["restored_speeches"], 2)
        self.assertEqual(summary["remaining_after"], 0)
        rows = read_rows(path, "M1")
        self.assertIn("산업재해", rows[0][2])
        self.assertEqual(rows[0][3], "안건 제목")   # agenda_title도 함께 채운다
        self.assertIn("보충 발언", rows[1][2])

        # 두 번째 호출은 할 일이 없어 회의록을 다시 받지 않는다(멱등).
        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=loader, log=lambda *_: None)
        self.assertEqual(summary["attempted"], 0)
        self.assertEqual(summary["remaining_before"], 0)
        self.assertEqual(len(calls), 1)

    def test_respects_max_meetings_and_reports_remaining(self):
        path = make_db(self._meetings(3))

        def loader(_mid):
            return minutes_html(speeches=[("홍길동", "복구 본문입니다. " * 3)] * 2)

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, max_meetings=2, fetch_page=loader,
            log=lambda *_: None)
        self.assertEqual(summary["attempted"], 2)
        self.assertEqual(summary["restored_meetings"], 2)
        self.assertEqual(summary["remaining_after"], 1)

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, max_meetings=2, fetch_page=loader,
            log=lambda *_: None)
        self.assertEqual(summary["restored_meetings"], 1)
        self.assertEqual(summary["remaining_after"], 0)

    def test_does_not_touch_rows_that_already_have_body(self):
        today = date.today().isoformat()
        path = make_db([("M1", today, [(1, "홍길동", "원래 저장된 본문 " * 3),
                                       (2, "홍길동", None)])])

        def loader(_mid):
            return minutes_html(speeches=[("홍길동", "새로 받은 본문 하나 " * 3),
                                          ("홍길동", "새로 받은 본문 둘 " * 3)])

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=loader, log=lambda *_: None)
        self.assertEqual(summary["restored_speeches"], 1)
        rows = read_rows(path, "M1")
        self.assertEqual(rows[0][2], "원래 저장된 본문 " * 3)   # 그대로
        self.assertIn("새로 받은 본문 둘", rows[1][2])            # 빈 행만 채움

    def test_skips_when_speaker_name_differs(self):
        today = date.today().isoformat()
        path = make_db([("M1", today, [(1, "다른이름", None)])])

        def loader(_mid):
            return minutes_html(speeches=[("홍길동", "본문 " * 10)])

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=loader, log=lambda *_: None)
        self.assertEqual(summary["restored_speeches"], 0)
        self.assertEqual(summary["name_mismatch"], 1)
        self.assertEqual(len(summary["failed"]), 1)
        self.assertIsNone(read_rows(path, "M1")[0][2])

    def test_empty_parsed_body_marks_row_done(self):
        """본문이 정말 비어 있는 발언은 ''로 적어 두 번 다시 복구 대상이 되지 않는다."""
        today = date.today().isoformat()
        path = make_db([("M1", today, [(1, "홍길동", None)])])
        page = ('<div class="tit"><h2><strong>제439회 제1차 본회의</strong>'
                '<span class="date">2026. 12. 01.</span></h2></div>'
                '<div id="spk_1" class="item0 speaker spk_mem" data-name="홍길동" '
                'data-pos="의원"></div>')
        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=lambda _mid: page, log=lambda *_: None)
        self.assertEqual(summary["remaining_after"], 0)
        self.assertEqual(read_rows(path, "M1")[0][2], "")

    def test_ignores_meetings_outside_window(self):
        old = (date.today() - timedelta(days=400)).isoformat()
        path = make_db([("OLD", old, [(1, "홍길동", None)])])
        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=lambda _mid: minutes_html(),
            log=lambda *_: None)
        self.assertEqual(summary["remaining_before"], 0)
        self.assertEqual(summary["attempted"], 0)

    def test_failed_fetch_does_not_stop_others(self):
        path = make_db(self._meetings(2))

        def loader(mid):
            if mid == "M1":
                raise RuntimeError("site down")
            return minutes_html(speeches=[("홍길동", "복구 본문 " * 5)] * 2)

        summary = fetch_speeches.backfill_speech_bodies(
            db_path=path, gzip_mode=True, fetch_page=loader, log=lambda *_: None)
        self.assertEqual(len(summary["failed"]), 1)
        self.assertEqual(summary["restored_meetings"], 1)
        self.assertEqual(summary["remaining_after"], 1)


if __name__ == "__main__":
    unittest.main()
