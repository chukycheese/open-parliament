"""회기(정기회·임시회)와 본회의·상임위 전체회의 일정 수집 (이슈 #23)

열린국회정보 Open API
- BILLSESSPROD          회기정보         ERACO / SESS / SESS_BG_DT / SESS_ED_DT
- nekcaiymatialqlxr     본회의 일정      MEETINGSESSION / CHA / MEETTING_DATE / TITLE
- nttmdfdcaakvibdar     위원회별 전체회의 일정  MEETING_DATE / COMMITTEE_NAME / DEGREE / SESS

필드 이름은 2026-12-05 실제 응답으로 확인했다. 회기 종류(정기회/임시회)는
회기정보 API에 없어서 일정 응답의 회기 표기("제439회국회(정기회)")에서 가져오고,
표기가 없는 회기는 국회법 제5조(매년 9월 1일 정기회)에 따라 9월 1일 시작만
정기회로 표시하되 `kind_source="rule"`로 구분해 둔다. 어느 쪽도 아니면 비운다.
"""
import os
import re
import sqlite3
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE_URL = "https://open.assembly.go.kr/portal/openapi"
SESSIONS_SERVICE = "BILLSESSPROD"
PLENARY_SCHEDULE_SERVICE = "nekcaiymatialqlxr"
COMMITTEE_SCHEDULE_SERVICE = "nttmdfdcaakvibdar"
UNIT_CD_22 = "100022"

DB_PATH = str(Path(__file__).resolve().parent / "bills.db")

_SESSION_NO_RE = re.compile(r"제\s*(\d+)\s*회")
_SESSION_KIND_RE = re.compile(r"\((정기회|임시회)\)")


def _get_rows(service: str, params: Dict[str, Any], page_size: int = 100) -> List[Dict[str, Any]]:
    key = os.getenv("ASSEMBLY_API_KEY")
    if not key or key == "your_assembly_api_key_here":
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")
    rows: List[Dict[str, Any]] = []
    page = 1
    while True:
        response = httpx.get(
            f"{BASE_URL}/{service}",
            params={"KEY": key, "Type": "json", "pIndex": page, "pSize": page_size, **params},
            timeout=60.0,
        )
        response.raise_for_status()
        data = response.json()
        if service not in data:
            result = data.get("RESULT", {})
            if result.get("CODE") == "INFO-200":
                break
            raise RuntimeError(f"국회 API 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
        chunk = data[service][1].get("row", [])
        rows.extend(chunk)
        if len(chunk) < page_size:
            break
        page += 1
        time.sleep(0.2)
    return rows


def parse_session_no(text: Optional[str]) -> Optional[int]:
    """'제439회' / '제439회국회(정기회)' / '제439회국회(정기회) 폐회중' → 439"""
    if not text:
        return None
    match = _SESSION_NO_RE.search(str(text))
    return int(match.group(1)) if match else None


def session_kind_from_label(text: Optional[str]) -> Optional[str]:
    """회기 표기에서 정기회/임시회를 읽는다. 표기가 없으면 None."""
    if not text:
        return None
    match = _SESSION_KIND_RE.search(str(text))
    return match.group(1) if match else None


def normalize_dot_date(value: Optional[str]) -> Optional[str]:
    """'2026.09.01' → '2026-09-01' (API 회기정보 표기)."""
    if not value:
        return None
    text = str(value).strip().replace(".", "-")
    try:
        return datetime.strptime(text, "%Y-%m-%d").date().isoformat()
    except ValueError:
        return None


def infer_kind_by_rule(bg_dt: Optional[str]) -> Optional[str]:
    """표기가 없을 때의 보조 규칙: 9월 1일 시작 회기만 정기회로 본다."""
    if not bg_dt:
        return None
    return "정기회" if bg_dt[5:] == "09-01" else None


def collect_sessions(age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    rows = _get_rows(SESSIONS_SERVICE, {})
    eraco = f"제{age}대"
    sessions = []
    for row in rows:
        if str(row.get("ERACO") or "").strip() != eraco:
            continue
        sess_no = parse_session_no(row.get("SESS"))
        if sess_no is None:
            continue
        sessions.append({
            "sess_no": sess_no,
            "eraco": eraco,
            "label": str(row.get("SESS")).strip(),
            "bg_dt": normalize_dot_date(row.get("SESS_BG_DT")),
            "ed_dt": normalize_dot_date(row.get("SESS_ED_DT")),
        })
    sessions.sort(key=lambda s: s["sess_no"])
    return sessions


def collect_plenary_meetings(unit_cd: str = UNIT_CD_22) -> List[Dict[str, Any]]:
    rows = _get_rows(PLENARY_SCHEDULE_SERVICE, {"UNIT_CD": unit_cd})
    meetings = []
    for row in rows:
        session_label = row.get("MEETINGSESSION")
        sess_no = parse_session_no(session_label)
        if sess_no is None:
            continue
        meetings.append({
            "sess_no": sess_no,
            "session_label": session_label,
            "cha": str(row.get("CHA") or ""),
            "meeting_date": row.get("MEETTING_DATE"),  # API 철자 그대로
            "meeting_time": row.get("MEETTING_TIME"),
            "title": row.get("TITLE"),
            "link_url": row.get("LINK_URL"),
        })
    meetings.sort(key=lambda m: (m["meeting_date"] or "", m["sess_no"], m["cha"]))
    return meetings


def collect_committee_meetings(unit_cd: str = UNIT_CD_22) -> List[Dict[str, Any]]:
    """위원회별 '전체회의' 일정 (소위·공청회 제외)."""
    rows = _get_rows(COMMITTEE_SCHEDULE_SERVICE, {"UNIT_CD": unit_cd})
    meetings = []
    for row in rows:
        sess_no = parse_session_no(row.get("SESS"))
        if sess_no is None:
            continue
        meetings.append({
            "sess_no": sess_no,
            "session_label": row.get("SESS"),
            "meeting_date": row.get("MEETING_DATE"),
            "meeting_time": row.get("MEETING_TIME"),
            "committee": row.get("COMMITTEE_NAME"),
            "degree": str(row.get("DEGREE") or ""),
            "title": row.get("TITLE"),
            "link_url": row.get("LINK_URL2"),
        })
    meetings.sort(key=lambda m: (m["meeting_date"] or "", m["committee"] or ""))
    return meetings


def build_kind_map(sessions: List[Dict[str, Any]],
                   labels: List[Optional[str]]) -> Dict[int, Dict[str, Optional[str]]]:
    """회기번호 → {kind, kind_source}. 일정 표기 우선, 없으면 9월 1일 규칙."""
    observed: Dict[int, str] = {}
    for label in labels:
        sess_no = parse_session_no(label)
        kind = session_kind_from_label(label)
        if sess_no is not None and kind:
            observed.setdefault(sess_no, kind)

    kinds: Dict[int, Dict[str, Optional[str]]] = {}
    for session in sessions:
        no = session["sess_no"]
        if no in observed:
            kinds[no] = {"kind": observed[no], "kind_source": "schedule"}
        else:
            kind = infer_kind_by_rule(session.get("bg_dt"))
            kinds[no] = {"kind": kind, "kind_source": "rule" if kind else None}
    return kinds


def init_session_tables(db_path: str = DB_PATH) -> None:
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS sessions (
            sess_no INTEGER PRIMARY KEY,
            eraco TEXT,
            label TEXT,
            kind TEXT,
            kind_source TEXT,
            bg_dt TEXT,
            ed_dt TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS plenary_meetings (
            sess_no INTEGER NOT NULL,
            cha TEXT,
            meeting_date TEXT,
            meeting_time TEXT,
            title TEXT,
            link_url TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (sess_no, cha, meeting_date)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS committee_schedule (
            sess_no INTEGER NOT NULL,
            meeting_date TEXT,
            meeting_time TEXT,
            committee TEXT,
            degree TEXT,
            title TEXT,
            link_url TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (sess_no, meeting_date, committee, degree)
        )
    """)
    conn.commit()
    conn.close()


def save(sessions: List[Dict[str, Any]], plenary: List[Dict[str, Any]],
         committee: List[Dict[str, Any]], db_path: str = DB_PATH) -> Dict[str, int]:
    init_session_tables(db_path)
    kinds = build_kind_map(
        sessions,
        [m.get("session_label") for m in plenary] + [m.get("session_label") for m in committee],
    )
    conn = sqlite3.connect(db_path, timeout=60)
    cur = conn.cursor()
    cur.executemany("""
        INSERT OR REPLACE INTO sessions (sess_no, eraco, label, kind, kind_source, bg_dt, ed_dt, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, [
        (
            s["sess_no"], s.get("eraco"), s.get("label"),
            kinds.get(s["sess_no"], {}).get("kind"),
            kinds.get(s["sess_no"], {}).get("kind_source"),
            s.get("bg_dt"), s.get("ed_dt"),
        )
        for s in sessions
    ])
    cur.executemany("""
        INSERT OR REPLACE INTO plenary_meetings
            (sess_no, cha, meeting_date, meeting_time, title, link_url, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, [
        (m["sess_no"], m.get("cha"), m.get("meeting_date"), m.get("meeting_time"),
         m.get("title"), m.get("link_url"))
        for m in plenary
    ])
    cur.executemany("""
        INSERT OR REPLACE INTO committee_schedule
            (sess_no, meeting_date, meeting_time, committee, degree, title, link_url, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, [
        (m["sess_no"], m.get("meeting_date"), m.get("meeting_time"), m.get("committee"),
         m.get("degree"), m.get("title"), m.get("link_url"))
        for m in committee
    ])
    conn.commit()
    conn.close()
    return {"sessions": len(sessions), "plenary": len(plenary), "committee": len(committee)}


def collect(db_path: str = DB_PATH) -> Dict[str, int]:
    """회기·일정을 수집해 bills.db에 저장한다 (멱등)."""
    sessions = collect_sessions()
    plenary = collect_plenary_meetings()
    committee = collect_committee_meetings()
    counts = save(sessions, plenary, committee, db_path=db_path)
    kinds = {s["sess_no"]: s for s in sessions}
    latest = max((s["sess_no"] for s in sessions), default=None)
    print(
        f"회기 수집 — 회기 {counts['sessions']}개(최근 {latest}회) · "
        f"본회의 일정 {counts['plenary']}건 · 상임위 전체회의 {counts['committee']}건 "
        f"(회기 범위 {min(kinds) if kinds else '-'}~{latest})",
        flush=True,
    )
    return counts


if __name__ == "__main__":
    collect()
