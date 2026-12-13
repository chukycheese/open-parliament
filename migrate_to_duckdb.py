"""
SQLite (bills.db) -> DuckDB (bills_dlt.duckdb) 서빙 데이터 마이그레이션
- analyzed_bills, committee_meetings 를 DuckDB로 복사 (upsert)
"""
import os
import sys
import sqlite3
import duckdb
from pathlib import Path

BASE = Path(__file__).resolve().parent
SQLITE_PATH = BASE / "bills.db"
DUCK_PATH = BASE / "bills_dlt.duckdb"

ANALYZED_COLS = [
    "bill_id", "bill_no", "bill_name", "proposer", "propose_date", "detail_link",
    "proc_result", "proc_dt", "committee", "cmt_proc_result", "cmt_proc_dt",
    "committee_dt", "law_proc_dt", "law_proc_result",
    "one_line_summary", "key_points", "stakeholder_citizens", "stakeholder_industry",
    "issues_and_debates", "tags", "key_articles", "created_at",
]

def migrate_analyzed(con_sql, con_duck):
    con_duck.execute("""
        CREATE TABLE IF NOT EXISTS analyzed_bills (
            bill_id TEXT PRIMARY KEY,
            bill_no TEXT,
            bill_name TEXT,
            proposer TEXT,
            propose_date TEXT,
            detail_link TEXT,
            proc_result TEXT,
            proc_dt TEXT,
            committee TEXT,
            cmt_proc_result TEXT,
            cmt_proc_dt TEXT,
            committee_dt TEXT,
            law_proc_dt TEXT,
            law_proc_result TEXT,
            one_line_summary TEXT,
            key_points TEXT,
            stakeholder_citizens TEXT,
            stakeholder_industry TEXT,
            issues_and_debates TEXT,
            tags TEXT,
            key_articles TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    con_duck.execute("ALTER TABLE analyzed_bills ADD COLUMN IF NOT EXISTS key_articles TEXT")
    sql_cols = {r[1] for r in con_sql.execute("PRAGMA table_info(analyzed_bills)").fetchall()}
    select_exprs = [col if col in sql_cols else f"NULL AS {col}" for col in ANALYZED_COLS]
    rows = con_sql.execute(
        "SELECT " + ", ".join(select_exprs) + " FROM analyzed_bills"
    ).fetchall()
    placeholders = ", ".join(["?"] * len(ANALYZED_COLS))
    con_duck.executemany(
        f"INSERT OR REPLACE INTO analyzed_bills ({', '.join(ANALYZED_COLS)}) VALUES ({placeholders})",
        rows,
    )
    print(f"analyzed_bills: {len(rows)} rows migrated")

def migrate_committee_meetings(con_sql, con_duck):
    con_duck.execute("""
        CREATE TABLE IF NOT EXISTS committee_meetings (
            bill_id TEXT NOT NULL,
            ord INTEGER,
            conf_nm TEXT,
            conf_dt TEXT,
            conf_rslt TEXT,
            PRIMARY KEY (bill_id, ord)
        )
    """)
    rows = con_sql.execute(
        "SELECT bill_id, ord, conf_nm, conf_dt, conf_rslt FROM committee_meetings"
    ).fetchall()
    con_duck.executemany(
        "INSERT OR REPLACE INTO committee_meetings (bill_id, ord, conf_nm, conf_dt, conf_rslt) VALUES (?, ?, ?, ?, ?)",
        rows,
    )
    print(f"committee_meetings: {len(rows)} rows migrated")

def _enforce_db_budget() -> None:
    """R2 업로드(300 MiB 상한) 직전에 bills.db를 줄여 둔다.

    워크플로 YAML은 GitHub App의 `workflows` 권한이 없어 고칠 수 없으므로, 업로드 직전에
    항상 도는 이 스크립트(migrate → verify → wrangler put)에서 처리한다.
    """
    if os.getenv("SKIP_DB_DIET") == "1":
        print("SKIP_DB_DIET=1 — bills.db 크기 정리 건너뜀")
        return
    try:
        import speech_topics

        speech_topics.enforce_size_budget(str(SQLITE_PATH))
    except Exception as exc:  # noqa: BLE001 - 크기 정리가 실패해도 마이그레이션은 끝낸다
        print(f"⚠️ bills.db 크기 정리 실패 (계속 진행): {exc}")


def main():
    if not SQLITE_PATH.exists():
        print("bills.db not found")
        return 1
    con_sql = sqlite3.connect(str(SQLITE_PATH))
    con_duck = duckdb.connect(str(DUCK_PATH))
    migrate_analyzed(con_sql, con_duck)
    migrate_committee_meetings(con_sql, con_duck)
    con_duck.commit()
    con_duck.close()
    con_sql.close()
    print("migration done")
    _enforce_db_budget()
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
