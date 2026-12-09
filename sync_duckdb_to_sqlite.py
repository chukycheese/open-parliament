"""
DuckDB (bills_dlt.duckdb) bill_backlog -> SQLite (bills.db) bill_backlog 동기화
- 신규 법안은 status='pending'으로 추가
- 기존 건은 메타데이터만 갱신 (status/attempts/error 보존)
"""
import sqlite3
import duckdb
from pathlib import Path

BASE = Path(__file__).resolve().parent
DUCK_PATH = BASE / "bills_dlt.duckdb"
SQLITE_PATH = BASE / "bills.db"


def sync():
    con_duck = duckdb.connect(str(DUCK_PATH), read_only=True)
    rows = con_duck.execute("""
        SELECT bill_id, bill_no, bill_name, proposer, propose_date, committee,
               detail_link, proc_result, proc_dt, cmt_proc_result, cmt_proc_dt,
               committee_dt, law_proc_dt, law_proc_result
        FROM assembly.bill_backlog
    """).fetchall()
    con_duck.close()

    con_sql = sqlite3.connect(str(SQLITE_PATH), timeout=30)
    cur = con_sql.cursor()
    # ensure table exists
    cur.execute("""
        CREATE TABLE IF NOT EXISTS bill_backlog (
            bill_id TEXT PRIMARY KEY,
            bill_no TEXT,
            bill_name TEXT,
            proposer TEXT,
            propose_date TEXT,
            committee TEXT,
            detail_link TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            non_429_failures INTEGER NOT NULL DEFAULT 0,
            error TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    try:
        cur.execute("ALTER TABLE bill_backlog ADD COLUMN non_429_failures INTEGER NOT NULL DEFAULT 0")
    except sqlite3.OperationalError:
        pass
    upserted = 0
    for r in rows:
        bill_id, bill_no, bill_name, proposer, propose_date, committee, detail_link = r[:7]
        cur.execute("""
            INSERT INTO bill_backlog (bill_id, bill_no, bill_name, proposer, propose_date, committee, detail_link)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(bill_id) DO UPDATE SET
                bill_no = excluded.bill_no,
                bill_name = excluded.bill_name,
                proposer = excluded.proposer,
                propose_date = excluded.propose_date,
                committee = excluded.committee,
                detail_link = excluded.detail_link
        """, (bill_id, bill_no, bill_name, proposer, propose_date, committee, detail_link))
        upserted += 1
    con_sql.commit()
    cur.execute("SELECT COUNT(*) FROM bill_backlog")
    total = cur.fetchone()[0]
    con_sql.close()
    print(f"synced {upserted} rows from DuckDB; SQLite bill_backlog total: {total}")


if __name__ == "__main__":
    sync()
