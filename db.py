"""
로컬 SQLite 기반 법안 데이터베이스 모듈
요약된 법안 데이터를 저장하고 캐싱하여 빠르게 조회합니다.
"""
import sqlite3
import json
from typing import List, Dict, Any, Optional

DB_PATH = "bills.db"

SATELLITE_PARTY_MAP = {
    "국민의미래": "국민의힘",
    "더불어민주연합": "더불어민주당",
}


def normalize_party(party: Optional[str]) -> Optional[str]:
    """비례 위성정당 표기를 합당 이후 본정당 이름으로 정규화한다."""
    if party is None:
        return None
    cleaned = party.strip()
    if not cleaned:
        return ""
    return SATELLITE_PARTY_MAP.get(cleaned, cleaned)


def normalize_cmits(cmits: Optional[str]) -> Optional[str]:
    """소속 위원회 문자열을 정규화한다. 빈 값·공백은 None으로 둔다(추정·기본값 금지)."""
    if cmits is None:
        return None
    cleaned = ", ".join(part.strip() for part in str(cmits).split(",") if part.strip())
    return cleaned or None


def get_latest_vote_parties(db_path: str = DB_PATH) -> Dict[str, str]:
    """member_votes에서 의원별 가장 최근 본회의 표결 소속 정당을 조회한다."""
    conn = sqlite3.connect(db_path)
    try:
        rows = conn.execute(
            "SELECT mona_cd, poly_nm FROM member_votes "
            "WHERE mona_cd IS NOT NULL AND poly_nm IS NOT NULL AND poly_nm != '' "
            "ORDER BY vote_date DESC, bill_id DESC"
        ).fetchall()
    except sqlite3.OperationalError:
        conn.close()
        return {}
    conn.close()
    parties: Dict[str, str] = {}
    for mona_cd, poly_nm in rows:
        if mona_cd not in parties:
            parties[mona_cd] = normalize_party(poly_nm) or poly_nm
    return parties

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
            proc_result TEXT,
            proc_dt TEXT,
            committee TEXT,
            cmt_proc_result TEXT,
            cmt_proc_dt TEXT,
            committee_dt TEXT,
            law_proc_dt TEXT,
            law_proc_result TEXT,
            one_line_summary TEXT,
            key_points TEXT,       -- JSON list
            stakeholder_citizens TEXT,
            stakeholder_industry TEXT,
            issues_and_debates TEXT,
            tags TEXT,             -- JSON list
            key_articles TEXT,     -- JSON list of anchor excerpts
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # 기존 DB 마이그레이션 (CKCZ-66 상태 필드, CKCZ-69 법사위 처리결과, #144 조문 앵커)
    for col in ("proc_result", "proc_dt", "committee", "cmt_proc_result",
                "cmt_proc_dt", "committee_dt", "law_proc_dt", "law_proc_result",
                "key_articles"):
        try:
            cur.execute(f"ALTER TABLE analyzed_bills ADD COLUMN {col} TEXT")
        except sqlite3.OperationalError:
            pass
    conn.commit()
    conn.close()

def save_bill(bill_meta: Dict[str, Any], summary_data: Dict[str, Any], db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    raw_articles = summary_data.get("key_articles")
    if raw_articles is None:
        raw_articles = bill_meta.get("key_articles")
    articles_json = (
        json.dumps(raw_articles, ensure_ascii=False)
        if isinstance(raw_articles, list)
        else None
    )
    cur.execute("""
        INSERT OR REPLACE INTO analyzed_bills (
            bill_id, bill_no, bill_name, proposer, propose_date, detail_link,
            proc_result, proc_dt, committee, cmt_proc_result, cmt_proc_dt,
            committee_dt, law_proc_dt, law_proc_result,
            one_line_summary, key_points, stakeholder_citizens, stakeholder_industry,
            issues_and_debates, tags, key_articles
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        bill_meta["bill_id"],
        bill_meta.get("bill_no", ""),
        bill_meta["bill_name"],
        bill_meta.get("proposer", ""),
        bill_meta.get("propose_date", ""),
        bill_meta.get("detail_link", ""),
        bill_meta.get("proc_result"),
        bill_meta.get("proc_dt"),
        bill_meta.get("committee"),
        bill_meta.get("cmt_proc_result"),
        bill_meta.get("cmt_proc_dt"),
        bill_meta.get("committee_dt"),
        bill_meta.get("law_proc_dt"),
        bill_meta.get("law_proc_result"),
        summary_data.get("one_line_summary", ""),
        json.dumps(summary_data.get("key_points", []), ensure_ascii=False),
        summary_data.get("stakeholder_impact", {}).get("citizens", ""),
        summary_data.get("stakeholder_impact", {}).get("industry", ""),
        summary_data.get("issues_and_debates", ""),
        json.dumps(summary_data.get("tags", []), ensure_ascii=False),
        articles_json,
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
        keys = set(r.keys())
        raw_articles = r["key_articles"] if "key_articles" in keys else None
        results.append({
            "bill_id": r["bill_id"],
            "bill_no": r["bill_no"],
            "bill_name": r["bill_name"],
            "proposer": r["proposer"],
            "propose_date": r["propose_date"],
            "detail_link": r["detail_link"],
            "proc_result": r["proc_result"],
            "proc_dt": r["proc_dt"],
            "committee": r["committee"],
            "cmt_proc_result": r["cmt_proc_result"],
            "cmt_proc_dt": r["cmt_proc_dt"],
            "committee_dt": r["committee_dt"],
            "law_proc_dt": r["law_proc_dt"],
            "law_proc_result": r["law_proc_result"] if "law_proc_result" in keys else None,
            "one_line_summary": r["one_line_summary"],
            "key_points": json.loads(r["key_points"]) if r["key_points"] else [],
            "stakeholder_citizens": r["stakeholder_citizens"],
            "stakeholder_industry": r["stakeholder_industry"],
            "issues_and_debates": r["issues_and_debates"],
            "tags": json.loads(r["tags"]) if r["tags"] else [],
            "key_articles": json.loads(raw_articles) if raw_articles else [],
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


def get_bills_missing_key_articles(
    limit: int = 50, db_path: str = DB_PATH
) -> List[Dict[str, Any]]:
    """key_articles가 아직 비어 있는(NULL) 기존 요약 법안을 최신 발의일 순으로 조회한다."""
    conn = sqlite3.connect(db_path, timeout=30)
    conn.row_factory = sqlite3.Row
    sql = (
        "SELECT bill_id, bill_no, bill_name, propose_date "
        "FROM analyzed_bills WHERE key_articles IS NULL "
        "ORDER BY propose_date DESC, bill_id DESC"
    )
    if limit and limit > 0:
        rows = conn.execute(f"{sql} LIMIT ?", (int(limit),)).fetchall()
    else:
        rows = conn.execute(sql).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def update_bill_key_articles(
    bill_id: str, key_articles: List[Dict[str, Any]], db_path: str = DB_PATH
) -> None:
    """특정 법안의 핵심 조문 발췌 목록(key_articles)만 갱신한다."""
    conn = sqlite3.connect(db_path, timeout=30)
    conn.execute(
        "UPDATE analyzed_bills SET key_articles = ? WHERE bill_id = ?",
        (json.dumps(list(key_articles or []), ensure_ascii=False), bill_id),
    )
    conn.commit()
    conn.close()


def get_bill_metadata(bill_ref: str, db_path: str = DB_PATH) -> Optional[Dict[str, Any]]:
    """의안번호(bill_no) 또는 bill_id로 기존 메타데이터를 조회한다(재요약용)."""
    ref = (bill_ref or "").strip()
    if not ref:
        return None
    conn = sqlite3.connect(db_path, timeout=30)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    meta: Optional[Dict[str, Any]] = None
    for table, date_col in (("analyzed_bills", "propose_date"), ("bill_backlog", "propose_date")):
        try:
            row = cur.execute(
                f"SELECT * FROM {table} WHERE bill_id = ? OR bill_no = ? LIMIT 1",
                (ref, ref),
            ).fetchone()
        except sqlite3.OperationalError:
            row = None
        if row:
            r = dict(row)
            meta = {
                "bill_id": r["bill_id"],
                "bill_no": r.get("bill_no") or "",
                "bill_name": r.get("bill_name") or "",
                "proposer": r.get("proposer") or "",
                "propose_date": r.get(date_col) or "",
                "detail_link": r.get("detail_link") or "",
                "proc_result": r.get("proc_result"),
                "proc_dt": r.get("proc_dt"),
                "committee": r.get("committee"),
                "cmt_proc_result": r.get("cmt_proc_result"),
                "cmt_proc_dt": r.get("cmt_proc_dt"),
                "committee_dt": r.get("committee_dt"),
                "law_proc_dt": r.get("law_proc_dt"),
                "law_proc_result": r.get("law_proc_result"),
                "key_articles": json.loads(r["key_articles"]) if r.get("key_articles") else [],
            }
            break
    if meta is None:
        try:
            row = cur.execute(
                "SELECT * FROM assembly_bills WHERE bill_id = ? OR bill_no = ? LIMIT 1",
                (ref, ref),
            ).fetchone()
        except sqlite3.OperationalError:
            row = None
        if row:
            r = dict(row)
            meta = {
                "bill_id": r["bill_id"],
                "bill_no": r.get("bill_no") or "",
                "bill_name": r.get("bill_name") or "",
                "proposer": "",
                "propose_date": r.get("propose_dt") or "",
                "detail_link": r.get("detail_link") or "",
                "proc_result": r.get("proc_result"),
                "proc_dt": r.get("proc_dt"),
                "committee": r.get("committee"),
            }
    conn.close()
    return meta


# ──────────────────────────────────────────────────────────────
# 의원·표결 스키마 (CKCZ-53)
# - members      : 현역 의원 (MONA_CD 기준)
# - votes        : 본회의 표결이 있었던 의안 + 집계
# - member_votes : 의원별 표결 기록 (찬성/반대/기권/불참 — API가 불참을 직접 구분)
# ──────────────────────────────────────────────────────────────

def init_vote_tables(db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS members (
            mona_cd TEXT PRIMARY KEY,
            hg_nm TEXT,
            poly_nm TEXT,
            orig_nm TEXT,
            elect_gbn_nm TEXT,
            cmits TEXT,
            reele_gbn_nm TEXT,
            sex_gbn_nm TEXT,
            units TEXT,
            photo_url TEXT,
            profile_url TEXT,
            status TEXT DEFAULT '재직',
            active_period TEXT,
            tel_no TEXT,
            e_mail TEXT,
            homepage TEXT,
            assem_addr TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # 기존 DB 마이그레이션
    for col in (
        "photo_url",
        "profile_url",
        "status",
        "active_period",
        "tel_no",
        "e_mail",
        "homepage",
        "assem_addr",
    ):
        try:
            cur.execute(f"ALTER TABLE members ADD COLUMN {col} TEXT")
        except sqlite3.OperationalError:
            pass  # 이미 존재
    cur.execute("""
        CREATE TABLE IF NOT EXISTS votes (
            bill_id TEXT PRIMARY KEY,
            bill_no TEXT,
            bill_name TEXT,
            age TEXT,
            proc_result TEXT,
            proc_dt TEXT,
            vote_date TEXT,
            yes_cnt INTEGER,
            no_cnt INTEGER,
            abstain_cnt INTEGER,
            absent_cnt INTEGER,
            total_cnt INTEGER,
            detail_link TEXT,
            alt_bill_id TEXT,      -- 본회의 표결 원기록의 의안ID (원안과 표결 시스템 ID가 다른 경우, CKCZ-67)
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # 기존 DB 마이그레이션 (CKCZ-67 대안 의안ID 연결)
    try:
        cur.execute("ALTER TABLE votes ADD COLUMN alt_bill_id TEXT")
    except sqlite3.OperationalError:
        pass  # 이미 존재
    cur.execute("""
        CREATE TABLE IF NOT EXISTS member_votes (
            bill_id TEXT NOT NULL,
            mona_cd TEXT NOT NULL,
            hg_nm TEXT,
            poly_nm TEXT,
            result_vote TEXT,
            vote_date TEXT,
            PRIMARY KEY (bill_id, mona_cd)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS member_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mona_cd TEXT NOT NULL,
            field TEXT NOT NULL,       -- 변경된 필드 (cmits, poly_nm, orig_nm 등)
            old_value TEXT,
            new_value TEXT,
            detected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS assembly_bills (
            bill_id TEXT PRIMARY KEY,
            bill_name TEXT,
            bill_no TEXT,
            age TEXT,
            propose_dt TEXT,
            proc_result TEXT,
            proc_dt TEXT,
            committee TEXT,
            detail_link TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # 기존 DB 마이그레이션 (CKCZ-67 처리일)
    for col in ("proc_dt", "committee"):
        try:
            cur.execute(f"ALTER TABLE assembly_bills ADD COLUMN {col} TEXT")
        except sqlite3.OperationalError:
            pass  # 이미 존재
    cur.execute("""
        CREATE TABLE IF NOT EXISTS bill_proposers (
            bill_id TEXT NOT NULL,
            mona_cd TEXT NOT NULL,
            hg_nm TEXT,
            role TEXT NOT NULL,        -- 대표발의 / 공동발의
            PRIMARY KEY (bill_id, mona_cd, role)
        )
    """)
    # 위원회 심사 회의 기록 (CKCZ-69 타임라인)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS committee_meetings (
            bill_id TEXT NOT NULL,
            ord INTEGER,               -- API 원기록 순번 (같은 회의의 진행 순서 보존)
            conf_nm TEXT,              -- 회의명 (예: 제439회 국회(정기회) 제7차 소위회의)
            conf_dt TEXT,              -- 회의일
            conf_rslt TEXT,            -- 회의 결과 (상정 / 제안설명 / 의결 등)
            PRIMARY KEY (bill_id, ord)
        )
    """)
    # 마이그레이션: PK에 ord가 없던 구판은 삭제 후 재수집
    cols = [r[1] for r in cur.execute("PRAGMA table_info(committee_meetings)").fetchall()]
    if cols and "ord" not in cols:
        cur.execute("DROP TABLE committee_meetings")
        cur.execute("""
            CREATE TABLE committee_meetings (
                bill_id TEXT NOT NULL,
                ord INTEGER,
                conf_nm TEXT,
                conf_dt TEXT,
                conf_rslt TEXT,
                PRIMARY KEY (bill_id, ord)
            )
        """)
    conn.commit()
    conn.close()


def save_committee_meetings(bill_id: str, meetings: List[Dict[str, Any]], db_path: str = DB_PATH):
    """법안 1건의 위원회 심사 회의 기록을 저장한다. 기존 기록은 전체 교체 (멱등).

    meetings는 API 원기록 순서를 유지한 채 전달되어 ord로 보존된다.
    """
    conn = sqlite3.connect(db_path, timeout=60.0)
    cur = conn.cursor()
    cur.execute("DELETE FROM committee_meetings WHERE bill_id = ?", (bill_id,))
    cur.executemany(
        "INSERT OR REPLACE INTO committee_meetings (bill_id, ord, conf_nm, conf_dt, conf_rslt) "
        "VALUES (?, ?, ?, ?, ?)",
        [
            (bill_id, i, m.get("conf_nm", ""), m.get("conf_dt", ""), m.get("conf_rslt", ""))
            for i, m in enumerate(meetings)
        ],
    )
    conn.commit()
    conn.close()


def get_committee_meetings(bill_id: str, db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    """법안의 위원회 심사 회의 기록을 API 원기록 순서대로 돌려준다."""
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT conf_nm, conf_dt, conf_rslt FROM committee_meetings "
        "WHERE bill_id = ? ORDER BY ord",
        (bill_id,),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def save_assembly_bills(bills: List[Dict[str, Any]], db_path: str = DB_PATH) -> int:
    """22대 전체 의안 레지스트리를 저장한다 (멱등)."""
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executemany("""
        INSERT OR REPLACE INTO assembly_bills (
            bill_id, bill_name, bill_no, age, propose_dt, proc_result, proc_dt,
            committee, detail_link, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, [
        (b["bill_id"], b.get("bill_name"), b.get("bill_no"), b.get("age"),
         b.get("propose_dt"), b.get("proc_result"), b.get("proc_dt"),
         b.get("committee"), b.get("detail_link"))
        for b in bills if b.get("bill_id")
    ])
    conn.commit()
    conn.close()
    return len(bills)


def save_bill_proposers(rows: List[Dict[str, Any]], db_path: str = DB_PATH) -> int:
    """의안별 발의자 매핑을 저장한다. rows: {bill_id, mona_cd, hg_nm, role} (멱등)."""
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.executemany("""
        INSERT OR REPLACE INTO bill_proposers (bill_id, mona_cd, hg_nm, role)
        VALUES (?, ?, ?, ?)
    """, [
        (r["bill_id"], r["mona_cd"], r.get("hg_nm"), r["role"])
        for r in rows if r.get("bill_id") and r.get("mona_cd") and r.get("role")
    ])
    conn.commit()
    conn.close()
    return len(rows)


def save_members(members: List[Dict[str, Any]], db_path: str = DB_PATH, status: str = "재직"):
    """의원을 저장하되, 위원회·정당 등 변동은 member_history에 이력으로 남긴다."""
    tracked = ("poly_nm", "orig_nm", "cmits", "reele_gbn_nm", "units")
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    changes = []
    for m in members:
        cur.execute(
            f"SELECT {', '.join(tracked)} FROM members WHERE mona_cd = ?",
            (m["mona_cd"],),
        )
        prev = cur.fetchone()
        if prev:
            for field, old in zip(tracked, prev):
                new = normalize_cmits(m.get(field)) if field == "cmits" else m.get(field)
                if new is not None and old != new:
                    changes.append((m["mona_cd"], field, old, new))
    if changes:
        cur.executemany(
            "INSERT INTO member_history (mona_cd, field, old_value, new_value) VALUES (?, ?, ?, ?)",
            changes,
        )
    cur.executemany("""
        INSERT OR REPLACE INTO members (
            mona_cd, hg_nm, poly_nm, orig_nm, elect_gbn_nm,
            cmits, reele_gbn_nm, sex_gbn_nm, units, photo_url, profile_url,
            status, active_period, tel_no, e_mail, homepage, assem_addr, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, [
        (m["mona_cd"], m.get("hg_nm"), m.get("poly_nm"), m.get("orig_nm"),
         m.get("elect_gbn_nm"), normalize_cmits(m.get("cmits")), m.get("reele_gbn_nm"),
         m.get("sex_gbn_nm"), m.get("units"), m.get("photo_url"), m.get("profile_url"),
         m.get("status", status), m.get("active_period"),
         m.get("tel_no"), m.get("e_mail"), m.get("homepage"), m.get("assem_addr"))
        for m in members
    ])
    conn.commit()
    conn.close()


def get_collected_vote_ids(db_path: str = DB_PATH) -> set:
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("SELECT bill_id FROM votes")
    ids = {r[0] for r in cur.fetchall()}
    conn.close()
    return ids


def save_vote(bill: Dict[str, Any], member_votes: List[Dict[str, Any]], db_path: str = DB_PATH):
    from collections import Counter
    cnt = Counter(v.get("result_vote") for v in member_votes)
    vote_date = member_votes[0].get("vote_date") if member_votes else None
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("""
        INSERT OR REPLACE INTO votes (
            bill_id, bill_no, bill_name, age, proc_result, proc_dt, vote_date,
            yes_cnt, no_cnt, abstain_cnt, absent_cnt, total_cnt, detail_link,
            alt_bill_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, (
        bill["bill_id"], bill.get("bill_no"), bill.get("bill_name"), bill.get("age"),
        bill.get("proc_result"), bill.get("proc_dt"), vote_date,
        cnt.get("찬성", 0), cnt.get("반대", 0), cnt.get("기권", 0), cnt.get("불참", 0),
        len(member_votes), bill.get("detail_link"), bill.get("alt_bill_id"),
    ))
    cur.executemany("""
        INSERT OR REPLACE INTO member_votes (
            bill_id, mona_cd, hg_nm, poly_nm, result_vote, vote_date
        ) VALUES (?, ?, ?, ?, ?, ?)
    """, [
        # 명단 API가 대안 의안ID로 반환하는 경우에도 votes 행 키(레지스트리 의안ID)로 정규화해
        # votes ↔ member_votes 조인이 유지되도록 한다 (CKCZ-67)
        (bill["bill_id"], v.get("mona_cd"), v.get("hg_nm"), v.get("poly_nm"),
         v.get("result_vote"), v.get("vote_date"))
        for v in member_votes
        if v.get("mona_cd")
    ])
    conn.commit()
    conn.close()


# ──────────────────────────────────────────────────────────────
# 22대 전체 백필 큐 (CKCZ-77)
# - bill_backlog : 수집한 전체 법안 메타데이터 + 요약 진행 상태
#   pending → summarized | failed | blocked
# - analyzed_bills 는 요약 완료본만 보관한다(기존 스키마 유지).
# ──────────────────────────────────────────────────────────────

BLOCK_FAILURE_THRESHOLD = 3


def _ensure_backlog_columns(cur: sqlite3.Cursor) -> None:
    """기존 bills.db의 bill_backlog 테이블에 누락된 컬럼을 안전하게 추가한다."""
    for col, col_def in (("non_429_failures", "INTEGER NOT NULL DEFAULT 0"),):
        try:
            cur.execute(f"ALTER TABLE bill_backlog ADD COLUMN {col} {col_def}")
        except sqlite3.OperationalError:
            pass


def init_backlog_table(db_path: str = DB_PATH):
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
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
    _ensure_backlog_columns(cur)
    cur.execute("CREATE INDEX IF NOT EXISTS idx_bill_backlog_status ON bill_backlog(status)")
    conn.commit()
    conn.close()


def upsert_backlog(bills: List[Dict[str, Any]], db_path: str = DB_PATH) -> int:
    """목록 메타데이터를 저장한다. 기존 진행 상태(status/attempts)는 건드리지 않는다."""
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    cur.executemany("""
        INSERT INTO bill_backlog (
            bill_id, bill_no, bill_name, proposer, propose_date, committee, detail_link
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(bill_id) DO UPDATE SET
            bill_no = excluded.bill_no,
            bill_name = excluded.bill_name,
            proposer = excluded.proposer,
            propose_date = excluded.propose_date,
            committee = excluded.committee,
            detail_link = excluded.detail_link
    """, [
        (b["bill_id"], b.get("bill_no"), b.get("bill_name"), b.get("proposer"),
         b.get("propose_date"), b.get("committee"), b.get("detail_link"))
        for b in bills if b.get("bill_id")
    ])
    conn.commit()
    conn.close()
    return len(bills)


def sync_analyzed_backlog(db_path: str = DB_PATH) -> int:
    """이미 analyzed_bills에 있는 건은 backlog 상태를 summarized로 맞춘다."""
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    _ensure_backlog_columns(cur)
    cur.execute("""
        UPDATE bill_backlog
        SET status = 'summarized', non_429_failures = 0, error = NULL,
            updated_at = CURRENT_TIMESTAMP
        WHERE status != 'summarized'
          AND bill_id IN (SELECT bill_id FROM analyzed_bills)
    """)
    changed = cur.rowcount
    conn.commit()
    conn.close()
    return changed


def backlog_stats(db_path: str = DB_PATH) -> Dict[str, int]:
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    cur.execute("SELECT status, COUNT(*) FROM bill_backlog GROUP BY status")
    stats = {status: count for status, count in cur.fetchall()}
    cur.execute("SELECT COUNT(*) FROM bill_backlog")
    stats["total"] = cur.fetchone()[0]
    conn.close()
    return stats


def get_backlog_batch(status: str = "pending", limit: int = 100,
                      db_path: str = DB_PATH) -> List[Dict[str, Any]]:
    conn = sqlite3.connect(db_path, timeout=30)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if status == "pending":
        try:
            cur.execute("""
                SELECT * FROM bill_backlog
                WHERE status = ?
                ORDER BY COALESCE(non_429_failures, 0) ASC, propose_date DESC, bill_no DESC
                LIMIT ?
            """, (status, limit))
        except sqlite3.OperationalError:
            cur.execute("""
                SELECT * FROM bill_backlog
                WHERE status = ?
                ORDER BY propose_date DESC, bill_no DESC
                LIMIT ?
            """, (status, limit))
    else:
        cur.execute("""
            SELECT * FROM bill_backlog
            WHERE status = ?
            ORDER BY propose_date DESC, bill_no DESC
            LIMIT ?
        """, (status, limit))
    rows = [dict(r) for r in cur.fetchall()]
    conn.close()
    return rows


def mark_backlog(
    bill_id: str,
    status: str,
    error: Optional[str] = None,
    db_path: str = DB_PATH,
    is_rate_limit: bool = False,
    block_threshold: int = BLOCK_FAILURE_THRESHOLD,
) -> str:
    """백로그 항목의 진행 상태를 기록하고 최종 status를 반환한다."""
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    _ensure_backlog_columns(cur)

    if status == "summarized":
        next_status = "summarized"
        cur.execute("""
            UPDATE bill_backlog
            SET status = 'summarized', attempts = attempts + 1,
                non_429_failures = 0, error = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE bill_id = ?
        """, (bill_id,))
    elif status == "failed":
        if is_rate_limit:
            next_status = "failed"
            cur.execute("""
                UPDATE bill_backlog
                SET status = 'failed', attempts = attempts + 1,
                    error = ?, updated_at = CURRENT_TIMESTAMP
                WHERE bill_id = ?
            """, (error, bill_id))
        else:
            row = cur.execute(
                "SELECT COALESCE(non_429_failures, 0) FROM bill_backlog WHERE bill_id = ?",
                (bill_id,),
            ).fetchone()
            failures = (row[0] if row else 0) + 1
            next_status = "blocked" if failures >= block_threshold else "failed"
            cur.execute("""
                UPDATE bill_backlog
                SET status = ?, attempts = attempts + 1,
                    non_429_failures = ?, error = ?, updated_at = CURRENT_TIMESTAMP
                WHERE bill_id = ?
            """, (next_status, failures, error, bill_id))
    else:
        next_status = status
        cur.execute("""
            UPDATE bill_backlog
            SET status = ?, attempts = attempts + 1, error = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE bill_id = ?
        """, (status, error, bill_id))

    conn.commit()
    conn.close()
    return next_status


def reset_failed_backlog(db_path: str = DB_PATH, include_blocked: bool = False) -> int:
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    _ensure_backlog_columns(cur)
    if include_blocked:
        cur.execute("""
            UPDATE bill_backlog
            SET status = 'pending', non_429_failures = 0, error = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE status IN ('failed', 'blocked')
        """)
    else:
        cur.execute("""
            UPDATE bill_backlog
            SET status = 'pending', error = NULL, updated_at = CURRENT_TIMESTAMP
            WHERE status = 'failed'
        """)
    changed = cur.rowcount
    conn.commit()
    conn.close()
    return changed
