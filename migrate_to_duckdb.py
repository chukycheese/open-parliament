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
    "issues_and_debates", "tags", "created_at",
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
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    rows = con_sql.execute(
        "SELECT " + ", ".join(ANALYZED_COLS) + " FROM analyzed_bills"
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
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
