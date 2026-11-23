"""
로컬 SQLite 기반 법안 데이터베이스 모듈
요약된 법안 데이터를 저장하고 캐싱하여 빠르게 조회합니다.
"""
import sqlite3
import json
from typing import List, Dict, Any, Optional

DB_PATH = "bills.db"

def init_db(db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS analyzed_bills (
            bill_id TEXT PRIMARY KEY,
            bill_no TEXT,
            bill_name TEXT,
            proposer TEXT,
            propose_date TEXT,
            detail_link TEXT,
            one_line_summary TEXT,
            key_points TEXT,       -- JSON list
            stakeholder_citizens TEXT,
            stakeholder_industry TEXT,
            issues_and_debates TEXT,
            tags TEXT,             -- JSON list
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    conn.close()

def save_bill(bill_meta: Dict[str, Any], summary_data: Dict[str, Any], db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("""
        INSERT OR REPLACE INTO analyzed_bills (
            bill_id, bill_no, bill_name, proposer, propose_date, detail_link,
            one_line_summary, key_points, stakeholder_citizens, stakeholder_industry,
            issues_and_debates, tags
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        bill_meta["bill_id"],
        bill_meta.get("bill_no", ""),
        bill_meta["bill_name"],
        bill_meta.get("proposer", ""),
        bill_meta.get("propose_date", ""),
        bill_meta.get("detail_link", ""),
        summary_data.get("one_line_summary", ""),
        json.dumps(summary_data.get("key_points", []), ensure_ascii=False),
        summary_data.get("stakeholder_impact", {}).get("citizens", ""),
        summary_data.get("stakeholder_impact", {}).get("industry", ""),
        summary_data.get("issues_and_debates", ""),
        json.dumps(summary_data.get("tags", []), ensure_ascii=False)
    ))
    conn.commit()
    conn.close()

def get_all_bills(db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    cur.execute("SELECT * FROM analyzed_bills ORDER BY propose_date DESC, created_at DESC")
    rows = cur.fetchall()
    results = []
    for r in rows:
        results.append({
            "bill_id": r["bill_id"],
            "bill_no": r["bill_no"],
            "bill_name": r["bill_name"],
            "proposer": r["proposer"],
            "propose_date": r["propose_date"],
            "detail_link": r["detail_link"],
            "one_line_summary": r["one_line_summary"],
            "key_points": json.loads(r["key_points"]) if r["key_points"] else [],
            "stakeholder_citizens": r["stakeholder_citizens"],
            "stakeholder_industry": r["stakeholder_industry"],
            "issues_and_debates": r["issues_and_debates"],
            "tags": json.loads(r["tags"]) if r["tags"] else [],
            "created_at": r["created_at"],
        })
    conn.close()
    return results

def is_bill_analyzed(bill_id: str, db_path: str = DB_PATH) -> bool:
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("SELECT 1 FROM analyzed_bills WHERE bill_id = ?", (bill_id,))
    exists = cur.fetchone() is not None
    conn.close()
    return exists
