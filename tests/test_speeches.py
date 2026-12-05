"""회의록 발언 수집·정규화·집계 단위 테스트 (이슈 #43)

실제 응답 구조(2026-12-06 확인)를 그대로 축약한 HTML 조각으로 검사한다.
실행: python -m unittest discover -s tests -v
"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import export_speeches  # noqa: E402
import fetch_speeches  # noqa: E402


LIST_PAGE = """
<ul class="tree_list">
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" class="tit ord_num" id="minutes57823" class="tit" title=""
       data-id="57823" data-sess="439">
      <strong><span class="temp">[임시]</span> 제14차 (2026. 12. 02.)</strong></a>
    <a href="/assembly/viewer/minutes/download/hwp.do?id=57823" title="hwp">hwp</a>
  </div></div></li>
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" data-id="56212" data-th="22" data-class="1" data-sess="432"
       class="tit ord_num" title="국회본회의 제2차 (2026. 01. 29.) (보존부록)">
      <strong>제2차 (2026. 01. 29.) (보존부록)</strong></a>
  </div></div></li>
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" data-id="57594" data-th="22" data-class="5" data-sess=""
       class="tit ord_num" title="국회사무처|국회도서관 (2026. 10. 30.)">
      <strong><span class="temp">[임시]</span> 국회사무처|국회도서관|... (2026. 10. 30.)
      <a href="#pop_appendix" class="btn_appendix" title="부록">(부록)</a></strong></a>
  </div></div></li>
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" data-id="57851" data-th="22" data-class="2" data-sess="439"
       class="tit ord_num" title="국회운영위원회 제7차 (2026. 11. 26.)">
      <strong><span class="tit_std we">위</span> 제7차 (2026. 11. 26.)</strong></a>
  </div></div></li>
</ul>
"""

SESSION_PAGE = """
<ul class="tree_list">
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" class="tit sess" data-id="" data-sess="439" data-th="22"
       data-class="1" data-chk1="" data-chk2="" data-chk3="" data-chk4="" data-year=>
      <strong>제439회 ( 2026. 09. 01. ~ 2026. 12. 09.) (정기회)</strong></a>
  </div></div><ul class="con depth2" id="order439"></ul></li>
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" class="tit sess" data-id="" data-sess="438" data-th="22"
       data-class="1" data-chk1="" data-chk2="" data-chk3="" data-chk4="" data-year=>
      <strong>제438회 ( 2026. 08. 02. ~ 2026. 08. 31.)</strong></a>
  </div></div><ul class="con depth2" id="order438"></ul></li>
</ul>
"""

COMMITTEE_PAGE = """
<ul class="tree_list">
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" class="tit cmit" id="cmit_AA" data-sess="" data-th="22"
       data-class="2" data-cmit="AA" data-chk1="all"><strong> 국회운영위원회 </strong></a>
  </div></div></li>
  <li><div class="tit_wrap"><div class="txt">
    <a href="javascript:void(0);" class="tit cmit" id="cmit_AB" data-sess="" data-th="22"
       data-class="2" data-cmit="AB" data-chk1="all"><strong> 법제사법위원회 </strong></a>
  </div></div></li>
</ul>
"""


def minutes_page(title="제22대국회 제439회 (정기회) 제14차 국회본회의",
                 conf_date="(2026.12.02.)") -> str:
    return f"""
<html><body>
<div class="tit"><h2><strong>{title}</strong><span class="date">{conf_date}</span></h2></div>
<div class="minutes_body">
<p class="tit_sm taR">(15시39분 개의)</p><br/>
<div id="spk_2" class="item0 speaker spk_mem" data-mem_id="6696" data-name="조정식" data-pos="의장">
  <div class="in_chk"><input type="checkbox" id="spk_cnt_chk_2"><label for="spk_cnt_chk_2">의장 조정식 선택</label></div>
  <div class="man"><span class="txt"><span class="position">의장</span><strong class="name">조정식</strong>
  <span class="area">(서울 동작구을)</span></span></div>
  <div class="talk"><div class="txt"><span class="spk_sub" id="spk_sub2-1">&nbsp;의석을 정돈해 주시기 바랍니다.</span><br/>
  <span class="spk_sub" id="spk_sub2-2">&nbsp;성원이 되었으므로 제14차 본회의를 개의하겠습니다.</span><br/></div></div>
</div>
<div class="line_solid">&nbsp;</div><br/>
<p class="tit_sm angun pl10"><a id="item1" href="https://likms.assembly.go.kr/bill/billDetail.do?billId=X" onclick="return false;" title="새창열림" class="tit">1. 2027년도 예산안(정부 제출)(의안번호 2221032)</a><a class="btn_move move" data-target="#head_item1" title="이동">상정된 안건</a></p>
<p class="tit_sm taR">(15시40분)</p><br/>
<div id="spk_4" class="item1 speaker spk_mem" data-mem_id="6695" data-name="박형수" data-pos="의원">
  <div class="man"><span class="txt"><span class="position">의원</span><strong class="name">박형수</strong>
  <span class="area">(경북 영주시영양군봉화군울진군)</span></span></div>
  <div class="talk"><div class="txt"><span class="spk_sub" id="spk_sub4-1">&nbsp;존경하는 의장님, 예산안에 대해 말씀드리겠습니다.</span><br/>
  <span class="spk_sub" id="spk_sub4-2">&nbsp;삭감된 예산을 되돌려야 합니다.</span><br/></div></div>
</div>
<div id="spk_5" class="item1 speaker spk_mem" data-mem_id="" data-name="이용철" data-pos="법무부장관">
  <div class="man"><span class="txt"><span class="position">법무부장관</span><strong class="name">이용철</strong></span></div>
  <div class="talk"><div class="txt"><span class="spk_sub" id="spk_sub5-1">&nbsp;장관으로서 답변드립니다.</span><br/></div></div>
</div>
<p class="tit_sm angun pl10"><a id="item2" href="#" class="tit">2. 국회법 일부개정법률안(대안)</a></p>
<div id="spk_6" class="item2 speaker spk_mem" data-mem_id="6695" data-name="박형수" data-pos="의원">
  <div class="talk"><div class="txt"><span class="spk_sub" id="spk_sub6-1">&nbsp;두 번째 안건 발언입니다.</span><br/></div></div>
</div>
</div></body></html>
"""


class ListParsingTest(unittest.TestCase):
    def test_entries_skip_appendix(self):
        entries = fetch_speeches.parse_meeting_entries(LIST_PAGE)
        ids = {e["mnts_id"] for e in entries}
        self.assertEqual(ids, {"57823", "57851", "57594"})  # 56212은 보존부록이라 제외
        plenary = next(e for e in entries if e["mnts_id"] == "57823")
        self.assertEqual(plenary["conf_dt"], "2026-12-02")
        self.assertEqual(plenary["degree"], 14)
        committee = next(e for e in entries if e["mnts_id"] == "57851")
        self.assertEqual(committee["title"], "국회운영위원회 제7차 (2026. 11. 26.)")

    def test_appendix_link_inside_title_is_not_excluded(self):
        """국감 항목은 제목 안에 (부록) 링크가 붙는다 — 회의 자체는 살린다."""
        entries = fetch_speeches.parse_meeting_entries(LIST_PAGE)
        inspection = next(e for e in entries if e["mnts_id"] == "57594")
        self.assertEqual(inspection["conf_dt"], "2026-10-30")
        self.assertNotIn("부록", inspection["title"])

    def test_degree_and_arrow_prefix_removed(self):
        page = ('<a href="x" data-id="56071" class="tit ord_num" title="">'
                '<strong>--> [임시] 제3차 (2025. 12. 30.)</strong></a>')
        entry = fetch_speeches.parse_meeting_entries(page)[0]
        self.assertEqual(entry["degree"], 3)
        self.assertFalse(entry["label"].startswith("-->"))

    def test_session_tree(self):
        sessions = fetch_speeches.parse_session_tree(SESSION_PAGE)
        self.assertEqual([s["sess_no"] for s in sessions], [438, 439])
        latest = sessions[-1]
        self.assertEqual(latest["bg_dt"], "2026-09-01")
        self.assertEqual(latest["ed_dt"], "2026-12-09")
        self.assertEqual(latest["kind"], "정기회")
        self.assertIsNone(sessions[0]["kind"])

    def test_committee_tree(self):
        committees = fetch_speeches.parse_committee_tree(COMMITTEE_PAGE)
        self.assertEqual(committees, [{"code": "AA", "name": "국회운영위원회"},
                                      {"code": "AB", "name": "법제사법위원회"}])


class MinutesMetaTest(unittest.TestCase):
    def test_plenary(self):
        meta = fetch_speeches.parse_minutes_meta(minutes_page())
        self.assertEqual(meta["sess_no"], 439)
        self.assertEqual(meta["sess_kind"], "정기회")
        self.assertEqual(meta["degree"], 14)
        self.assertEqual(meta["committee"], "국회본회의")
        self.assertIsNone(meta["subcommittee"])
        self.assertEqual(meta["conf_dt"], "2026-12-02")
        self.assertEqual(meta["title"], "제22대국회 제439회 (정기회) 제14차 국회본회의")

    def test_committee(self):
        meta = fetch_speeches.parse_minutes_meta(
            minutes_page("제22대국회 제439회 (정기회) 제7차 국회운영위원회", "(2026.11.26.)"))
        self.assertEqual(meta["committee"], "국회운영위원회")
        self.assertEqual(meta["degree"], 7)

    def test_subcommittee(self):
        meta = fetch_speeches.parse_minutes_meta(
            minutes_page("제22대국회 제429회 (정기회) 제3차 법제사법위원회(법안심사제1소위원회)",
                         "(2025.09.19.)"))
        self.assertEqual(meta["committee"], "법제사법위원회")
        self.assertEqual(meta["subcommittee"], "법안심사제1소위원회")
        self.assertEqual(meta["conf_dt"], "2025-09-19")


class ParseMinutesTest(unittest.TestCase):
    def setUp(self):
        self.parsed = fetch_speeches.parse_minutes(minutes_page())

    def test_speech_count(self):
        self.assertEqual(len(self.parsed["speeches"]), 4)

    def test_speaker_and_position(self):
        first = self.parsed["speeches"][0]
        self.assertEqual(first["speaker"], "조정식")
        self.assertEqual(first["position"], "의장")

    def test_agenda_linked(self):
        self.assertEqual(self.parsed["agendas"]["item1"], "1. 2027년도 예산안(정부 제출)(의안번호 2221032)")
        second = self.parsed["speeches"][1]
        self.assertEqual(second["item_no"], "item1")
        self.assertIn("2027년도 예산안", second["agenda_title"])

    def test_body_has_no_next_agenda_or_time_marker(self):
        """발언 본문에 다음 안건 제목·시각 표시가 섞이면 안 된다."""
        second = self.parsed["speeches"][1]
        self.assertNotIn("2. 국회법", second["body"])
        self.assertNotIn("15시40분", second["body"])
        self.assertTrue(second["body"].startswith("존경하는 의장님"))
        self.assertTrue(second["body"].endswith("되돌려야 합니다."))
        self.assertEqual(second["chars"], len(second["body"]))

    def test_unmatched_speaker_kept(self):
        minister = self.parsed["speeches"][2]
        self.assertEqual(minister["speaker"], "이용철")
        self.assertEqual(minister["position"], "법무부장관")
        self.assertIn("장관으로서", minister["body"])


class MemberMatchTest(unittest.TestCase):
    def _db(self, rows):
        conn = sqlite3.connect(":memory:")
        conn.execute("CREATE TABLE members (mona_cd TEXT, hg_nm TEXT, poly_nm TEXT)")
        conn.executemany("INSERT INTO members VALUES (?, ?, ?)", rows)
        return conn

    def test_unique_names_only(self):
        conn = self._db([("A1", "박형수", "국민의힘"), ("A2", "김상욱", "더불어민주당"),
                         ("A3", "박지원", "더불어민주당"), ("A4", "박지원", "국민의힘")])
        mapping = fetch_speeches.unique_member_map(conn)
        self.assertEqual(mapping["박형수"]["mona_cd"], "A1")
        self.assertNotIn("박지원", mapping)  # 동명이인은 매칭하지 않는다

    def test_missing_table(self):
        conn = sqlite3.connect(":memory:")
        self.assertEqual(fetch_speeches.unique_member_map(conn), {})


class WindowTest(unittest.TestCase):
    def test_days(self):
        self.assertEqual(fetch_speeches._window_start(14, date(2026, 12, 6)), "2026-11-22")
        self.assertEqual(fetch_speeches._window_start(182, date(2026, 12, 6)), "2026-06-07")
        self.assertEqual(fetch_speeches._window_start(30, date(2026, 3, 1)), "2026-01-30")

    def test_year_crossing(self):
        self.assertEqual(fetch_speeches._window_start(90, date(2025, 2, 15)), "2024-11-17")


class SaveAndStatsTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.db = os.path.join(self.dir, "bills.db")
        conn = sqlite3.connect(self.db)
        conn.execute("CREATE TABLE members (mona_cd TEXT, hg_nm TEXT, poly_nm TEXT)")
        conn.executemany("INSERT INTO members VALUES (?, ?, ?)",
                         [("A1", "조정식", "더불어민주당"), ("A2", "박형수", "국민의힘")])
        conn.commit()
        conn.close()
        fetch_speeches.init_speech_tables(self.db)
        parsed = fetch_speeches.parse_minutes(minutes_page())
        meeting = {"mnts_id": "57823", "sess_no": 439, "sess_kind": "정기회",
                   "class_label": "본회의"}
        conn = sqlite3.connect(self.db)
        self.members = fetch_speeches.unique_member_map(conn)
        self.stat = fetch_speeches.save_meeting(conn, meeting, parsed, self.members)
        conn.commit()
        self.conn = conn

    def tearDown(self):
        self.conn.close()

    def test_save_counts(self):
        self.assertEqual(self.stat["speeches"], 4)
        self.assertEqual(self.stat["matched"], 3)  # 장관 발언은 매칭 안 됨
        row = self.conn.execute(
            "SELECT n_speeches, chars, n_members FROM speech_meetings WHERE mnts_id='57823'"
        ).fetchone()
        self.assertEqual(row[0], 4)
        self.assertEqual(row[2], 3)  # 발언자 3명(조정식·박형수·이용철)

    def test_collected_ids(self):
        self.assertEqual(fetch_speeches.collected_ids(self.db), {"57823"})

    def test_build_stats(self):
        stats = export_speeches.build_stats(self.conn)
        self.assertEqual(stats["coverage"]["meetings"], 1)
        self.assertEqual(stats["coverage"]["speeches"], 4)
        self.assertEqual(stats["coverage"]["member_speeches"], 3)
        self.assertEqual(stats["coverage"]["unmatched_speeches"], 1)
        self.assertEqual(stats["period"], {"from": "2026-12-02", "to": "2026-12-02"})
        self.assertEqual(stats["members"]["A2"]["n"], 2)  # 박형수 발언 2건
        self.assertEqual(stats["members"]["A2"]["meetings"], 1)
        self.assertEqual(stats["members"]["A2"]["committees"], {"국회본회의": 2})
        self.assertNotIn("이용철", stats["members"])

    def test_member_detail(self):
        detail = export_speeches.build_member_detail(self.conn, "A2")
        self.assertEqual(detail["totals"]["n"], 2)
        self.assertEqual(len(detail["recent"]), 1)
        meeting = detail["recent"][0]
        self.assertEqual(meeting["title"], "제22대국회 제439회 (정기회) 제14차 국회본회의")
        self.assertTrue(meeting["url"].endswith("id=57823&type=view"))
        self.assertTrue(meeting["agendas"])  # 안건 제목은 '요약' 수준으로만
        self.assertNotIn("존경하는", json.dumps(detail, ensure_ascii=False))

    def test_export_files(self):
        data_dir = os.path.join(self.dir, "web", "data")
        public_dir = os.path.join(self.dir, "web", "public", "data")
        result = export_speeches.export_speeches(self.db, data_dir, public_dir)
        self.assertFalse(result["skipped"])
        with open(os.path.join(data_dir, "speech-stats.json"), encoding="utf-8") as handle:
            stats = json.load(handle)
        self.assertEqual(stats["coverage"]["meetings"], 1)
        self.assertIn("note", stats)
        self.assertTrue(os.path.exists(os.path.join(public_dir, "speeches", "A2.json")))
        # 원문은 배포 산출물에 없다
        for name in os.listdir(os.path.join(public_dir, "speeches")):
            with open(os.path.join(public_dir, "speeches", name), encoding="utf-8") as handle:
                self.assertNotIn("존경하는", handle.read())

    def test_export_empty_db_is_skipped(self):
        empty = os.path.join(self.dir, "empty.db")
        fetch_speeches.init_speech_tables(empty)
        result = export_speeches.export_speeches(empty, os.path.join(self.dir, "d"),
                                                os.path.join(self.dir, "p"))
        self.assertTrue(result["skipped"])


class TopicAxisTest(unittest.TestCase):
    """발언 주제 축 (#43 3축) — export 산출물과 실패 격리."""

    def _db(self):
        path = os.path.join(tempfile.mkdtemp(), "bills.db")
        conn = sqlite3.connect(path)
        conn.execute("""CREATE TABLE speech_meetings (
            mnts_id TEXT, title TEXT, sess_no INTEGER, sess_kind TEXT, class_label TEXT,
            committee TEXT, subcommittee TEXT, conf_dt TEXT, n_speeches INTEGER, chars INTEGER,
            n_members INTEGER, source_url TEXT, collected_at TEXT)""")
        conn.execute("""CREATE TABLE speeches (
            mnts_id TEXT, speech_no INTEGER, mona_cd TEXT, hg_nm TEXT, poly_nm TEXT,
            position TEXT, committee TEXT, subcommittee TEXT, conf_dt TEXT,
            agenda_no TEXT, agenda_title TEXT, chars INTEGER, body TEXT)""")
        conn.execute("""CREATE TABLE members (mona_cd TEXT, hg_nm TEXT, poly_nm TEXT)""")
        conn.execute("INSERT INTO speech_meetings VALUES ('M1','회의',1,'','','위',NULL,"
                     "'2026-12-01',4,300,2,'http://x','2026-12-02')")
        rows = [
            ("M1", 1, "A1", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
             120, "산업재해 예방과 노동자 안전 대책을 마련해야 합니다. " * 3),
            ("M1", 2, "A1", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
             80, "가나다라마바사아자차카타파하" * 5),
            ("M1", 3, "A2", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
             10, "예, 위원님."),
            ("M1", 4, "A2", "의원", "당", "위원", "위", None, "2026-12-01", "1", "안건",
             60, "기후위기와 탄소중립 대응을 위한 정부의 역할을 강조합니다."),
        ]
        conn.executemany("INSERT INTO speeches VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
        conn.commit()
        conn.close()
        return path

    def _stub(self, _conn):
        return {
            "min_chars": 50,
            "coverage": {"total": 3, "short": 0, "short_chars": 0, "tagged": 2,
                         "tagged_chars": 260, "other": 1, "other_chars": 80, "speakers": 2},
            "members": {
                "A1": {"total": 2, "short": 0, "short_chars": 0, "tagged": 1,
                       "tagged_chars": 120, "other": 1, "other_chars": 80,
                       "by_topic": {"labor": {"n": 1, "chars": 120}}},
                "A2": {"total": 1, "short": 0, "short_chars": 0, "tagged": 1,
                       "tagged_chars": 60, "other": 0, "other_chars": 0,
                       "by_topic": {"environment": {"n": 1, "chars": 60}}},
            },
        }

    def test_topic_axis_exported_with_short_counts(self):
        db = self._db()
        data_dir = os.path.join(tempfile.mkdtemp(), "data")
        public_dir = os.path.join(tempfile.mkdtemp(), "pub")
        result = export_speeches.export_speeches(db, data_dir, public_dir,
                                                topic_aggregator=self._stub)
        self.assertFalse(result["skipped"])
        with open(os.path.join(data_dir, "speech-stats.json"), encoding="utf-8") as handle:
            stats = json.load(handle)
        # 50자 미만 1건은 진행·단문으로 따로 센다
        self.assertEqual(stats["topic_coverage"]["short"], 1)
        self.assertEqual(stats["topic_coverage"]["total"], 4)
        self.assertEqual(stats["topic_coverage"]["min_chars"], 50)
        self.assertEqual(stats["members"]["A2"]["topics"]["short"], 1)
        self.assertEqual(stats["members"]["A2"]["topics"]["tagged"], 1)
        self.assertEqual(stats["members"]["A1"]["topics"]["by_topic"]["labor"]["chars"], 120)
        self.assertEqual(stats["topic_source"], "web/lib/topicTags.mjs")
        self.assertIn("50자 미만", stats["note"])

    def test_topic_failure_does_not_block_export(self):
        db = self._db()
        data_dir = os.path.join(tempfile.mkdtemp(), "data")
        public_dir = os.path.join(tempfile.mkdtemp(), "pub")

        def boom(_conn):
            raise RuntimeError("node 없음")

        result = export_speeches.export_speeches(db, data_dir, public_dir, topic_aggregator=boom)
        self.assertFalse(result["skipped"])
        with open(os.path.join(data_dir, "speech-stats.json"), encoding="utf-8") as handle:
            stats = json.load(handle)
        self.assertNotIn("topic_coverage", stats)
        self.assertEqual(stats["coverage"]["meetings"], 1)

    def test_topic_axis_can_be_disabled(self):
        db = self._db()
        data_dir = os.path.join(tempfile.mkdtemp(), "data")
        public_dir = os.path.join(tempfile.mkdtemp(), "pub")
        export_speeches.export_speeches(db, data_dir, public_dir, topic_aggregator=False)
        with open(os.path.join(data_dir, "speech-stats.json"), encoding="utf-8") as handle:
            stats = json.load(handle)
        self.assertNotIn("topic_coverage", stats)

    def test_node_input_has_only_long_speeches_and_no_body_in_output(self):
        db = self._db()
        conn = sqlite3.connect(db)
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
            axis = export_speeches.aggregate_topics_with_node(conn)
        finally:
            export_speeches.subprocess.run = original
            conn.close()
        self.assertEqual([row["mona_cd"] for row in captured["rows"]], ["A1", "A1", "A2"])
        self.assertTrue(all(row["chars"] >= 50 for row in captured["rows"]))
        self.assertNotIn("body", json.dumps(axis, ensure_ascii=False))


class PipelineHookTest(unittest.TestCase):
    """dlt_collect의 호출부: 실패해도 예외를 밖으로 내보내지 않는다(이슈 #43)."""

    def test_failure_is_swallowed(self):
        import dlt_collect

        original = fetch_speeches.collect

        def boom(*args, **kwargs):
            raise RuntimeError("site down")

        fetch_speeches.collect = boom
        try:
            dlt_collect.collect_speeches()  # 예외가 나오면 테스트 실패
        finally:
            fetch_speeches.collect = original

    def test_skip_env(self):
        import dlt_collect
        import os

        os.environ["SKIP_SPEECH_COLLECT"] = "1"
        original = fetch_speeches.collect
        called = []
        fetch_speeches.collect = lambda *a, **k: called.append(1)
        try:
            dlt_collect.collect_speeches()
        finally:
            fetch_speeches.collect = original
            del os.environ["SKIP_SPEECH_COLLECT"]
        self.assertEqual(called, [])


if __name__ == "__main__":
    unittest.main()
