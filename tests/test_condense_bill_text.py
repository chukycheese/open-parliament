"""장문 법안 원문 압축(condense_bill_text) 및 재요약(reanalyze) 단위 테스트."""
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import httpx
import openai

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import backfill  # noqa: E402
import db  # noqa: E402
import db_duckdb  # noqa: E402
import duckdb  # noqa: E402
import fetch_bills  # noqa: E402
import migrate_to_duckdb  # noqa: E402
import summarize_bill  # noqa: E402


class CondenseBillTextTest(unittest.TestCase):
    def test_short_text_is_untouched(self):
        short = "제안이유\n간단한 개정안 본문입니다.\n제1조(목적) 목적 조항."
        self.assertEqual(fetch_bills.condense_bill_text(short, max_chars=500), short)

    def test_long_bill_preserves_buried_labor_env_land_and_governance_articles(self):
        intro = (
            "지방주도성장을 위한 초광역권전략산업특구 특별법안\n"
            "수도권 집중 해소와 전략산업 투자 유치를 위해 종합적인 지원 체계를 마련하려는 것임.\n"
            + ("총론 설명 문장입니다. " * 25)
        )
        articles = []
        for idx in list(range(1, 55)) + [88, 132, 134]:
            if idx == 5:
                articles.append(
                    "제5조(규제특례의 한계) 특례는 근로기준법 및 환경영향평가법의 기본 기준을 "
                    "배제하거나 완화할 수 없다."
                )
            elif idx == 9:
                articles.append(
                    "제9조(상생협의회 설치) 관할 시·도지사는 노동자·주민이 참여하는 상생협의회를 두고 "
                    "개발이익의 지역 환원을 협의하여야 한다."
                )
            elif idx == 23:
                articles.append(
                    "제23조(「환경영향평가법」 등의 적용 특례) 전략환경영향평가 및 환경영향평가 협의 기간을 "
                    "30일 이내로 단축한다."
                )
            elif idx == 88:
                articles.append(
                    "제88조(「농지법」에 관한 특례) 특구기업은 농업진흥구역에서도 농지법 제23조에도 불구하고 "
                    "농지를 임대하거나 사용할 수 있다."
                )
            elif idx == 132:
                articles.append(
                    "제132조(연구개발 업무 등 종사자의 근로시간에 대한 특례) 근로소득 상위 3% R&D 인력에 대하여 "
                    "근로기준법 제50조부터 제56조까지에도 불구하고 서면합의로 근로시간과 휴일을 달리 정할 수 있다."
                )
            elif idx == 134:
                articles.append(
                    "제134조(기간제 근로자 제도에 관한 특례) 기간제법 제4조에도 불구하고 서면합의로 사용기간을 "
                    "최대 4년까지 연장할 수 있다."
                )
            else:
                articles.append(
                    f"제{idx}조(특구 행정지원 특례 {idx}) "
                    + ("산업단지 절차 및 보고 규정에 관한 일반 조문 내용이다. " * 6)
                )

        full_text = intro + "\n\n" + "\n\n".join(articles)
        condensed = fetch_bills.condense_bill_text(full_text, max_chars=4500)

        self.assertLessEqual(len(condensed), 4500)
        self.assertIn("[제안이유 및 도입부]", condensed)
        self.assertIn("[핵심·쟁점 조문 발췌]", condensed)
        self.assertIn("제132조(연구개발 업무 등 종사자의 근로시간에 대한 특례)", condensed)
        self.assertIn("제134조(기간제 근로자 제도에 관한 특례)", condensed)
        self.assertIn("제23조(「환경영향평가법」 등의 적용 특례)", condensed)
        self.assertIn("제88조(「농지법」에 관한 특례)", condensed)
        self.assertIn("제9조(상생협의회 설치)", condensed)

    def test_non_statutory_long_text_keeps_head_and_tail(self):
        long_plain = ("머리말 앞부분 내용입니다. " * 120) + "UNIQUE_TAIL_MARKER " + ("끝부분. " * 20)
        condensed = fetch_bills.condense_bill_text(long_plain, max_chars=1000)
        self.assertLessEqual(len(condensed), 1000)
        self.assertIn("머리말 앞부분", condensed)
        self.assertIn("UNIQUE_TAIL_MARKER", condensed)


class ReanalyzeBackfillTest(unittest.TestCase):
    def test_reanalyze_overwrites_summary_preserving_existing_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = str(Path(tmp) / "bills.db")
            db.init_db(db_path)
            db.init_backlog_table(db_path)

            existing_meta = {
                "bill_id": "PRC_LONG_TEST",
                "bill_no": "2299999",
                "bill_name": "초광역특구 테스트 특별법안",
                "proposer": "홍길동의원 등 10인",
                "propose_date": "2026-10-20",
                "detail_link": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_LONG_TEST",
                "proc_result": "계류",
                "proc_dt": None,
                "committee": "산업통상자원중소벤처기업위원회",
                "cmt_proc_result": None,
                "cmt_proc_dt": None,
                "committee_dt": "2026-10-21",
                "law_proc_dt": None,
                "law_proc_result": None,
            }
            old_summary = {
                "one_line_summary": "기존 단순 절단 요약.",
                "key_points": ["기존1", "기존2", "기존3"],
                "stakeholder_impact": {"citizens": "기존 시민 영향.", "industry": "기존 산업 영향."},
                "issues_and_debates": "기존 쟁점.",
                "tags": ["#특구", "#테스트", "#기존"],
            }
            db.save_bill(existing_meta, old_summary, db_path=db_path)
            db.upsert_backlog([existing_meta], db_path=db_path)
            db.mark_backlog("PRC_LONG_TEST", "summarized", None, db_path=db_path)

            new_summary = SimpleNamespace(
                model_dump=lambda: {
                    "bill_name": existing_meta["bill_name"],
                    "one_line_summary": "노동·환경 특례를 포함한 초광역특구 지정 특별법안.",
                    "key_points": ["근로시간 특례", "기간제 4년 연장", "환경영향평가 단축"],
                    "stakeholder_impact": {"citizens": "지역 균형성장 도모함.", "industry": "투자 규제 완화 적용함."},
                    "issues_and_debates": "주 52시간제 예외 및 기간제 연장 등 노동권 쟁점이 있음.",
                    "tags": ["#초광역특구", "#근로시간특례", "#환경특례"],
                }
            )
            extracted = fetch_bills.ExtractResult(
                text="[핵심·쟁점 조문 발췌]\n제132조(연구개발 업무 등 종사자의 근로시간에 대한 특례) 근로시간과 휴일을 서면합의로 달리 정할 수 있다.",
                source="hwp",
            )

            with mock.patch("backfill.get_nim_client", return_value=object()), \
                 mock.patch("backfill.extract_bill_text", return_value=extracted), \
                 mock.patch("backfill.summarize_bill", return_value=new_summary):
                rc = backfill.reanalyze(["2299999"], workers=1, db_path=db_path)

            self.assertEqual(rc, 0)
            rows = db.get_all_bills(db_path=db_path)
            self.assertEqual(len(rows), 1)
            row = rows[0]
            self.assertEqual(row["one_line_summary"], "노동·환경 특례를 포함한 초광역특구 지정 특별법안.")
            self.assertEqual(row["key_points"], ["근로시간 특례", "기간제 4년 연장", "환경영향평가 단축"])
            self.assertEqual(row["committee"], "산업통상자원중소벤처기업위원회")
            self.assertEqual(row["proposer"], "홍길동의원 등 10인")
            self.assertEqual(row["committee_dt"], "2026-10-21")


class ModelFallbackTest(unittest.TestCase):
    def setUp(self):
        summarize_bill._UNAVAILABLE_MODELS.clear()

    def tearDown(self):
        summarize_bill._UNAVAILABLE_MODELS.clear()

    def test_degraded_400_falls_back_caches_and_skips_dead_model_while_429_still_raises(self):
        req = httpx.Request("POST", "https://example.com/v1/chat/completions")
        resp_400 = httpx.Response(400, request=req)
        degraded_err = openai.BadRequestError(
            "Error code: 400 - DEGRADED function cannot be invoked",
            response=resp_400,
            body={"status": 400, "detail": "DEGRADED function cannot be invoked"},
        )
        valid_parsed = summarize_bill.BillSummary(
            bill_name="테스트 특구법",
            one_line_summary="초광역특구 지정과 근로시간 특례를 담은 특별법안임.",
            key_points=["특구 지정 근거를 마련함.", "근로시간 특례를 포함함.", "세제 지원을 부여함."],
            stakeholder_impact=summarize_bill.StakeholderImpact(
                citizens="지역 일자리 변화와 노동 기준 논의가 예상됨.",
                industry="규제 특례와 세제 지원 혜택을 받음.",
            ),
            issues_and_debates="근로기준법 예외 조항을 두고 찬반 쟁점이 있음.",
            tags=["#특구법", "#근로특례", "#균형발전"],
        )
        completion = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(parsed=valid_parsed))],
            usage=None,
        )
        called_models = []

        def fake_parse(_client, **kwargs):
            called_models.append(kwargs["model"])
            if kwargs["model"] == "nvidia/nemotron-3.5-bolt-e4b":
                raise degraded_err
            return completion

        with mock.patch("summarize_bill._parse_with_retry", side_effect=fake_parse):
            res = summarize_bill.summarize_bill(
                "테스트 특구법",
                "원문 텍스트",
                client=mock.MagicMock(),
                model="nvidia/nemotron-3.5-bolt-e4b",
            )
            self.assertEqual(res.one_line_summary, valid_parsed.one_line_summary)
            self.assertEqual(called_models, ["nvidia/nemotron-3.5-bolt-e4b", summarize_bill.DEFAULT_MODEL])

            # 두 번째 호출에서는 캐시된 DEGRADED 모델을 건너뛰고 바로 DEFAULT_MODEL을 호출한다
            called_models.clear()
            res2 = summarize_bill.summarize_bill(
                "테스트 특구법",
                "원문 텍스트",
                client=mock.MagicMock(),
                model="nvidia/nemotron-3.5-bolt-e4b",
            )
            self.assertEqual(res2.one_line_summary, valid_parsed.one_line_summary)
            self.assertEqual(called_models, [summarize_bill.DEFAULT_MODEL])

        resp_429 = httpx.Response(429, request=req)
        rate_err = openai.RateLimitError("429", response=resp_429, body=None)
        with mock.patch("summarize_bill._parse_with_retry", side_effect=rate_err) as m_429:
            with self.assertRaises(openai.RateLimitError):
                summarize_bill.summarize_bill(
                    "테스트 특구법",
                    "원문 텍스트",
                    client=mock.MagicMock(),
                    model="nvidia/nemotron-3.5-bolt-e4b",
                )
        self.assertEqual(m_429.call_count, 1)

    def test_lint_violation_passes_corrective_feedback_and_lowers_temp_on_retry(self):
        too_long_parsed = summarize_bill.BillSummary(
            bill_name="테스트 특구법",
            one_line_summary="초광역특구 지정과 근로시간 특례를 담은 특별법안임.",
            key_points=[
                "특구 지정 근거를 마련함.",
                "환경영향평가 특례를 포함함.",
                "글자 수 상한 백 자를 의도적으로 초과하여 린트 재시도를 유도하는 세 번째 핵심 내용 테스트 문장으로 불필요한 반복 설명을 길게 이어서 작성한 예시 문장입니다. " * 2,
            ],
            stakeholder_impact=summarize_bill.StakeholderImpact(
                citizens="지역 일자리 변화와 노동 기준 논의가 예상됨.",
                industry="규제 특례와 세제 지원 혜택을 받음.",
            ),
            issues_and_debates="근로기준법 예외 조항을 두고 찬반 쟁점이 있음.",
            tags=["#특구법", "#근로특례", "#균형발전"],
        )
        concise_parsed = summarize_bill.BillSummary(
            bill_name="테스트 특구법",
            one_line_summary="초광역특구 지정과 근로시간 특례를 담은 특별법안임.",
            key_points=[
                "특구 지정 근거를 마련함.",
                "환경영향평가 특례를 포함함.",
                "R&D 근로시간 및 기간제 4년 연장 특례를 규정함.",
            ],
            stakeholder_impact=summarize_bill.StakeholderImpact(
                citizens="지역 일자리 변화와 노동 기준 논의가 예상됨.",
                industry="규제 특례와 세제 지원 혜택을 받음.",
            ),
            issues_and_debates="근로기준법 예외 조항을 두고 찬반 쟁점이 있음.",
            tags=["#특구법", "#근로특례", "#균형발전"],
        )

        seen_calls = []

        def fake_parse(_client, **kwargs):
            seen_calls.append(kwargs)
            parsed = too_long_parsed if len(seen_calls) == 1 else concise_parsed
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(parsed=parsed))],
                usage=None,
            )

        with mock.patch("summarize_bill._parse_with_retry", side_effect=fake_parse):
            res = summarize_bill.summarize_bill(
                "테스트 특구법",
                "원문 텍스트",
                client=mock.MagicMock(),
                model=summarize_bill.DEFAULT_MODEL,
            )

        self.assertEqual(len(seen_calls), 2)
        self.assertEqual(seen_calls[0]["temperature"], 0.2)
        self.assertEqual(seen_calls[1]["temperature"], 0.15)
        self.assertEqual(len(seen_calls[1]["messages"]), 4)
        self.assertIn("key_points[3]", seen_calls[1]["messages"][-1]["content"])
        self.assertEqual(res.key_points[2], "R&D 근로시간 및 기간제 4년 연장 특례를 규정함.")


class KeyArticlesExtractAndPersistTest(unittest.TestCase):
    def test_extract_key_articles_parses_ids_domains_and_dedups(self):
        sample = "\n\n".join([
            "제안이유\n초광역특구를 신설하려는 것임.",
            "제23조(「환경영향평가법」 등의 적용 특례) 전략환경영향평가 협의를 30일 이내로 단축한다.",
            "제88조(「농지법」에 관한 특례) 농업진흥구역에서도 농지를 임대할 수 있다.",
            "제132조(연구개발 업무 등 종사자의 근로시간에 대한 특례) 근로기준법에도 불구하고 서면합의로 근로시간을 달리 정할 수 있다.",
            "제132조의2(선택적 근로시간제 보완) 선택적 근로시간제 정산기간을 6개월 이내로 운영한다.",
            "제132조(중복 테스트) 두 번째 제132조는 중복 ID이므로 건너뛰어야 한다.",
            "제134조(기간제 근로자 제도에 관한 특례) 기간제 사용기간을 최대 4년까지 연장할 수 있다.",
        ])
        extracted = fetch_bills.extract_key_articles(sample, max_articles=12, max_body_chars=120)
        ids = [item["id"] for item in extracted]
        self.assertIn("art-23", ids)
        self.assertIn("art-88", ids)
        self.assertIn("art-132", ids)
        self.assertIn("art-132-2", ids)
        self.assertIn("art-134", ids)
        self.assertEqual(len(ids), len(set(ids)))

        by_id = {item["id"]: item for item in extracted}
        self.assertEqual(by_id["art-132"]["label"], "제132조")
        self.assertEqual(by_id["art-132"]["title"], "연구개발 업무 등 종사자의 근로시간에 대한 특례")
        self.assertEqual(by_id["art-132"]["domain"], "노동·고용")
        self.assertNotIn("제132조(연구개발", by_id["art-132"]["text"])
        self.assertLessEqual(len(by_id["art-132"]["text"]), 120)

    def test_sqlite_to_duckdb_roundtrip_and_legacy_duckdb_compat(self):
        with tempfile.TemporaryDirectory() as tmp:
            sqlite_path = str(Path(tmp) / "bills.db")
            duck_path = str(Path(tmp) / "bills_dlt.duckdb")

            db.init_db(sqlite_path)
            articles = [
                {
                    "id": "art-132",
                    "label": "제132조",
                    "title": "근로시간 특례",
                    "domain": "노동·고용",
                    "text": "근로기준법에도 불구하고 서면합의로 정한다.",
                }
            ]
            meta = {
                "bill_id": "PRC_ART_TEST",
                "bill_no": "2299001",
                "bill_name": "조문 앵커 테스트 특별법안",
                "proposer": "홍길동의원 등 10인",
                "propose_date": "2026-10-20",
                "detail_link": "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_ART_TEST",
            }
            summary = {
                "one_line_summary": "테스트 요약.",
                "key_points": ["포인트1", "포인트2", "포인트3"],
                "stakeholder_impact": {"citizens": "시민 영향.", "industry": "산업 영향."},
                "issues_and_debates": "노동 쟁점.",
                "tags": ["#특례"],
                "key_articles": articles,
            }
            db.save_bill(meta, summary, db_path=sqlite_path)
            sql_rows = db.get_all_bills(db_path=sqlite_path)
            self.assertEqual(sql_rows[0]["key_articles"], articles)

            con_sql = sqlite3.connect(sqlite_path)
            con_duck = duckdb.connect(duck_path)
            migrate_to_duckdb.migrate_analyzed(con_sql, con_duck)
            con_duck.commit()
            con_duck.close()
            con_sql.close()

            duck_rows = db_duckdb.get_all_bills(db_path=duck_path)
            self.assertEqual(duck_rows[0]["key_articles"], articles)

            # 레거시 DuckDB(key_articles 컬럼 없음)에서도 오류 없이 읽히는지 검증
            legacy_duck = str(Path(tmp) / "legacy.duckdb")
            con_leg = duckdb.connect(legacy_duck)
            con_leg.execute("""
                CREATE TABLE analyzed_bills (
                    bill_id TEXT PRIMARY KEY, bill_no TEXT, bill_name TEXT, proposer TEXT,
                    propose_date TEXT, detail_link TEXT, proc_result TEXT, proc_dt TEXT,
                    committee TEXT, cmt_proc_result TEXT, cmt_proc_dt TEXT, committee_dt TEXT,
                    law_proc_dt TEXT, law_proc_result TEXT, one_line_summary TEXT,
                    key_points TEXT, stakeholder_citizens TEXT, stakeholder_industry TEXT,
                    issues_and_debates TEXT, tags TEXT, created_at TIMESTAMP
                )
            """)
            con_leg.execute(
                "INSERT INTO analyzed_bills VALUES ('LEG1','1','구법안','홍','2026-01-01','http://x',"
                "NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'요약','[\"1\"]','시민','산업','쟁점','[]',NULL)"
            )
            con_leg.close()
            legacy_rows = db_duckdb.get_all_bills(db_path=legacy_duck)
            self.assertEqual(len(legacy_rows), 1)
            self.assertNotIn("key_articles", legacy_rows[0])

    def test_backfill_articles_populates_only_missing_rows_without_llm(self):
        with tempfile.TemporaryDirectory() as tmp:
            sqlite_path = str(Path(tmp) / "bills.db")
            db.init_db(sqlite_path)

            base_summary = {
                "one_line_summary": "테스트 요약.",
                "key_points": ["포인트1", "포인트2", "포인트3"],
                "stakeholder_impact": {"citizens": "시민.", "industry": "산업."},
                "issues_and_debates": "쟁점.",
                "tags": ["#테스트"],
            }
            for bid, bno, dt, extra in (
                ("PRC_WITH_ART", "2201", "2026-12-10", {}),
                ("PRC_NO_ART", "2202", "2026-12-09", {}),
                ("PRC_UNAVAIL", "2203", "2026-12-08", {}),
                ("PRC_TRANSIENT", "2204", "2026-12-07", {}),
                (
                    "PRC_ALREADY",
                    "2205",
                    "2026-12-11",
                    {
                        "key_articles": [
                            {
                                "id": "art-1",
                                "label": "제1조",
                                "title": "목적",
                                "domain": "기타",
                                "text": "목적.",
                            }
                        ]
                    },
                ),
            ):
                s = dict(base_summary)
                s.update(extra)
                db.save_bill(
                    {
                        "bill_id": bid,
                        "bill_no": bno,
                        "bill_name": f"법안 {bno}",
                        "proposer": "홍길동의원",
                        "propose_date": dt,
                    },
                    s,
                    db_path=sqlite_path,
                )

            missing = db.get_bills_missing_key_articles(limit=10, db_path=sqlite_path)
            self.assertEqual(
                [r["bill_id"] for r in missing],
                ["PRC_WITH_ART", "PRC_NO_ART", "PRC_UNAVAIL", "PRC_TRANSIENT"],
            )

            art_row = [
                {
                    "id": "art-132",
                    "label": "제132조",
                    "title": "근로특례",
                    "domain": "노동·고용",
                    "text": "특례 조문.",
                }
            ]
            fake_results = {
                "PRC_WITH_ART": fetch_bills.ExtractResult(
                    text="법률안 본문과 근로기준법 특례 조문이 충분히 긴 테스트 원문 텍스트입니다. " * 2,
                    key_articles=art_row,
                ),
                "PRC_NO_ART": fetch_bills.ExtractResult(
                    text="제안이유만 있고 조문 구분이 없는 충분히 긴 테스트 원문 텍스트입니다. " * 2,
                    key_articles=[],
                ),
                "PRC_UNAVAIL": fetch_bills.ExtractResult(error="원문 없음 (철회)"),
                "PRC_TRANSIENT": fetch_bills.ExtractResult(error="다운로드 실패: timed out"),
            }

            with mock.patch.object(
                backfill,
                "extract_bill_text",
                side_effect=lambda bid: fake_results[bid],
            ), mock.patch.object(backfill, "get_nim_client") as nim_mock:
                rc = backfill.backfill_articles(limit=10, workers=1, db_path=sqlite_path)

            self.assertEqual(rc, 0)
            nim_mock.assert_not_called()

            by_id = {b["bill_id"]: b for b in db.get_all_bills(db_path=sqlite_path)}
            self.assertEqual(by_id["PRC_WITH_ART"]["key_articles"], art_row)
            self.assertEqual(by_id["PRC_NO_ART"]["key_articles"], [])
            self.assertEqual(by_id["PRC_UNAVAIL"]["key_articles"], [])

            # 두 번째 실행 대상에는 일시 실패 건(PRC_TRANSIENT)만 남는다.
            remaining = db.get_bills_missing_key_articles(limit=10, db_path=sqlite_path)
            self.assertEqual([r["bill_id"] for r in remaining], ["PRC_TRANSIENT"])


if __name__ == "__main__":
    unittest.main()
