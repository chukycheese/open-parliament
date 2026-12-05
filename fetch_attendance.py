"""본회의(xlsx)·상임위·특위(pdf) 출결 자료 수집·파싱 (이슈 #25)

열린국회정보 정보공개 목록에는 출결 자료가 API가 아니라 파일로만 올라온다.
- 본회의 출결: 회기별 .xlsx  (infId O4Q5B50011905O18367)
- 위원회 출결: 월별 .pdf      (infId OND4F9001191DA18437)

파일 목록은 /portal/data/file/searchFileData.do (infId·infSeq), 내려받기는
/portal/data/file/downloadFileData.do (infId·infSeq·fileSeq)로 이뤄진다.
(2026-12-05 실제 페이지 스크립트와 응답으로 확인)

파싱 결과는 의원별 합계만 저장한다. 회의별 표시를 그대로 옮기지 않는 이유는
PDF가 열 칸 위치 정보 없이 텍스트만 주기 때문이다. 합계(회의일수·출석·결석·
청가·출장·결석신고서)는 원본 표의 마지막 6개 숫자로 읽고, 합이 회의일수와
맞는지 검사해 어긋난 행은 따로 보고한다.

주의: 이 자료는 회기가 끝난 뒤 1~2개월 늦게 올라온다. 화면에는 항상 기준
회기·월과 공개일을 함께 적는다.
"""
import io
import os
import re
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx

BASE = Path(__file__).resolve().parent
DB_PATH = str(BASE / "bills.db")
CACHE_DIR = BASE / "attendance_files"

PLENARY_INF_ID = "O4Q5B50011905O18367"
COMMITTEE_INF_ID = "OND4F9001191DA18437"

LIST_URL = "https://open.assembly.go.kr/portal/data/file/searchFileData.do"
DOWNLOAD_URL = "https://open.assembly.go.kr/portal/data/file/downloadFileData.do"

STATUSES = ("출석", "결석", "청가", "청가서", "출장", "결석신고서")
TOTAL_HEADERS = ("회의일수", "출석", "결석", "청가", "출장", "결석신고서")

_MEMBER_CELL_RE = re.compile(r"^([가-힣]{2,5})\s*(?:\([^)]*\))?\s*(.*)$")
_SESSION_LABEL_RE = re.compile(r"(\d+)\s*회")
_MEETING_DATE_RE = re.compile(r"(\d{4})\D+(\d{1,2})\D+(\d{1,2})")
_DEGREE_RE = re.compile(r"^(\d+)\s*차")


# ─── 파일 목록·다운로드 ────────────────────────────────────


def list_files(inf_id: str, page_size: int = 300) -> List[Dict[str, Any]]:
    with httpx.Client(timeout=60.0, headers={"User-Agent": "Mozilla/5.0"},
                      follow_redirects=True) as client:
        response = client.post(
            LIST_URL,
            data={"infId": inf_id, "infSeq": "1", "pageIndex": 1, "pageSize": page_size},
        )
        response.raise_for_status()
        return response.json().get("data", [])


def download_file(inf_id: str, file_seq: int) -> bytes:
    with httpx.Client(timeout=180.0, headers={"User-Agent": "Mozilla/5.0"},
                      follow_redirects=True) as client:
        response = client.get(
            DOWNLOAD_URL,
            params={"infId": inf_id, "infSeq": "1", "fileSeq": file_seq},
        )
        response.raise_for_status()
        return response.content


def _normalize_period(file_name: str) -> Optional[str]:
    """'제438회국회(임시회) 본회의 출결현황' → '제438회', '2026년도 10월 ...' → '2026-10'."""
    session = _SESSION_LABEL_RE.search(file_name)
    if session:
        return f"제{int(session.group(1))}회"
    month = re.search(r"(\d{4})\s*년(?:도)?\s*(\d{1,2})\s*월", file_name)
    if month:
        return f"{int(month.group(1)):04d}-{int(month.group(2)):02d}"
    return None


# ─── 본회의 xlsx ──────────────────────────────────────────


def _to_int(value: Any) -> Optional[int]:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value).strip().replace(",", "")
    return int(text) if text.isdigit() else None


def parse_plenary_xlsx(data: bytes) -> Dict[str, Any]:
    """본회의 출결 xlsx → 회기별 의원 합계.

    시트 구조(2026-12-05, 제438회 파일 확인):
        2행: '구분' | '438회(임시)'
        3행: 의원명 | 소속정당 | 1차(본회의) | 2차(본회의) | 회의일수 | 출석 | 결석 | 청가 | 출장 | 결석신고서 | (누적 반복)
        4행: 회의 날짜
        5행~: 의원별 상태와 합계
    """
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    members: Dict[str, Dict[str, Any]] = {}
    periods: List[str] = []
    meeting_dates: List[str] = []
    warnings: List[str] = []

    for sheet in workbook.worksheets:
        rows = [list(row) for row in sheet.iter_rows(values_only=True)]
        header_idx = None
        for i, row in enumerate(rows[:30]):
            if row and str(row[0] or "").strip() == "의원명":
                header_idx = i
                break
        if header_idx is None:
            continue

        header = [str(cell or "").strip() for cell in rows[header_idx]]
        period = None
        for row in rows[:header_idx]:
            for cell in row:
                if cell and _SESSION_LABEL_RE.search(str(cell)):
                    period = _normalize_period(str(cell))
                    break
            if period:
                break
        if not period:
            warnings.append(f"{sheet.title}: 회기 표기를 찾지 못함")
            continue
        periods.append(period)

        meeting_cols = [j for j, name in enumerate(header) if _DEGREE_RE.match(name)]
        # 회의 열 다음 첫 '회의일수'가 이번 회기 합계 블록이다 (뒤에 누적 블록이 한 번 더 온다)
        totals_start = None
        for j in range((max(meeting_cols) + 1) if meeting_cols else 2, len(header)):
            if header[j] == "회의일수":
                totals_start = j
                break
        if totals_start is None:
            warnings.append(f"{sheet.title}: 합계 열을 찾지 못함")
            continue
        totals_cols = list(range(totals_start, totals_start + len(TOTAL_HEADERS)))

        # 회의 날짜 행 (헤더 바로 다음)
        date_row = rows[header_idx + 1] if header_idx + 1 < len(rows) else []
        for j in meeting_cols:
            cell = str(date_row[j] or "") if j < len(date_row) else ""
            match = _MEETING_DATE_RE.search(cell)
            if match:
                meeting_dates.append(
                    f"{int(match.group(1)):04d}-{int(match.group(2)):02d}-{int(match.group(3)):02d}"
                )

        for row in rows[header_idx + 1:]:
            name_cell = str(row[0] or "").strip() if row else ""
            match = _MEMBER_CELL_RE.match(name_cell)
            if not match:
                continue
            name = match.group(1)
            if name in ("의원명", "총계", "합계"):
                continue
            party = str(row[1] or "").strip() if len(row) > 1 else ""
            totals = [_to_int(row[j]) if j < len(row) else None for j in totals_cols]
            if totals[0] is None:  # 회의일수 없음 = 표 바깥 행
                continue
            record = _member_record(name, party, totals, period=period, kind="plenary")
            if record:
                members[name] = record

    workbook.close()
    return {
        "members": list(members.values()),
        "periods": periods,
        "meeting_dates": meeting_dates,
        "warnings": warnings,
    }


def _member_record(name: str, party: str, totals: List[Optional[int]],
                   period: str, kind: str, scope: str = "") -> Optional[Dict[str, Any]]:
    meetings, attended, absent, leave, trip, absent_note = (totals + [None] * 6)[:6]
    if meetings is None:
        return None
    record = {
        "member_name": name,
        "party": party or "",
        "period": period,
        "kind": kind,
        "scope": scope,
        "meetings": meetings,
        "attended": attended or 0,
        "absent": absent or 0,
        "leave": leave or 0,
        "trip": trip or 0,
        "absent_note": absent_note or 0,
    }
    counted = record["attended"] + record["absent"] + record["leave"] + record["trip"] + record["absent_note"]
    record["consistent"] = counted == meetings
    return record


# ─── 위원회 pdf ───────────────────────────────────────────


def _parse_pdf_pages(data: bytes) -> List[str]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    return [(page.extract_text() or "") for page in reader.pages]


def _parse_committee_blocks(pages: List[str], period: str) -> Dict[str, Any]:
    """한 페이지 = 한 위원회인 형태(2024-06~2026-08월 자료).

    가운데 줄은 '한병도(韓秉道) 출석 출석 출석 3 3 0 0 0 0'이고,
    마지막 6개 숫자가 회의일수·출석·결석·청가·출장·결석신고서다.
    """
    members: Dict[Tuple[str, str], Dict[str, Any]] = {}
    committees: List[str] = []
    warnings: List[str] = []

    for page_no, text in enumerate(pages, 1):
        lines = [line.strip() for line in text.split("\n") if line.strip()]
        if not lines:
            continue
        committee = None
        for i, line in enumerate(lines):
            if line.startswith("의원명") and i > 0:
                committee = lines[i - 1]
                break
        if not committee:
            warnings.append(f"{page_no}쪽: 위원회 이름을 찾지 못함")
            continue
        committees.append(committee)

        for line in lines:
            match = _MEMBER_CELL_RE.match(line)
            if not match:
                continue
            name = match.group(1)
            rest = match.group(2)
            if not rest or name in ("의원명", "회의일수"):
                continue
            tokens = rest.split()
            numbers: List[int] = []
            while tokens and re.fullmatch(r"\d+", tokens[-1]) and len(numbers) < 6:
                numbers.insert(0, int(tokens.pop()))
            statuses = [t for t in tokens if t in STATUSES]
            if len(numbers) < 6 or not statuses:
                continue
            record = _member_record(name, "", numbers, period=period, kind="committee",
                                    scope=committee)
            if record:
                if not record["consistent"]:
                    warnings.append(
                        f"{committee} {name}: 합계 불일치 "
                        f"({record['attended']}+{record['absent']}+{record['leave']}"
                        f"+{record['trip']}+{record['absent_note']} != {record['meetings']})"
                    )
                members[(committee, name)] = record

    return {"members": list(members.values()), "committees": committees, "warnings": warnings}


_LIST_ROW_RE = re.compile(
    r"^(\d+)\s+(\d{4}-\d{2}-\d{2})\s+(\S+)\s+(\S+)\s+(\d+)\s+(\S+)\s+"
    r"([가-힣]{2,5})\s*(?:\([^)]*\))?\s*(.*)$"
)


def _parse_committee_list(pages: List[str], period: str) -> Dict[str, Any]:
    """한 줄 = 의원 1명 × 회의 1건인 형태(2026-09월 이후 자료).

    형식: 번호 회의날짜 위원회 회의구분 회의 정당 의원명 [청가서/결석신고서] 출결현황
    전체회의만 센다 — 이전 달 자료(위원회별 합계표)가 전체회의 기준이기 때문이다.
    """
    members: Dict[Tuple[str, str], Dict[str, Any]] = {}
    committees: List[str] = []
    warnings: List[str] = []
    skipped_types: Dict[str, int] = {}

    for text in pages:
        for line in text.split("\n"):
            line = line.strip()
            if not line or line.startswith("번호"):
                continue
            match = _LIST_ROW_RE.match(line)
            if not match:
                continue
            _, _date, committee, meeting_type, _session, party, name, rest = match.groups()
            if meeting_type != "전체회의":
                skipped_types[meeting_type] = skipped_types.get(meeting_type, 0) + 1
                continue
            tokens = rest.split()
            status = next((t for t in reversed(tokens) if t in STATUSES), None)
            if status is None:
                warnings.append(f"{committee} {name}: 출결 상태를 읽지 못함 ({rest})")
                continue
            has_note = any("결석신고서" in t for t in tokens)
            record = members.get((committee, name))
            if record is None:
                record = {
                    "member_name": name, "party": party, "period": period,
                    "kind": "committee", "scope": committee,
                    "meetings": 0, "attended": 0, "absent": 0,
                    "leave": 0, "trip": 0, "absent_note": 0, "consistent": True,
                }
                members[(committee, name)] = record
                if committee not in committees:
                    committees.append(committee)
            record["meetings"] += 1
            if status == "출석":
                record["attended"] += 1
            elif status in ("청가", "청가서"):
                record["leave"] += 1
            elif status == "출장":
                record["trip"] += 1
            elif status == "결석":
                if has_note:
                    record["absent_note"] += 1
                else:
                    record["absent"] += 1

    if skipped_types:
        warnings.append(f"전체회의 외 회의 제외: {skipped_types}")
    return {"members": list(members.values()), "committees": committees, "warnings": warnings}


def parse_committee_pdf(data: bytes, period: str) -> Dict[str, Any]:
    """위원회 출결 pdf → 위원회별 의원 합계 (두 가지 원본 서식을 모두 처리)."""
    pages = _parse_pdf_pages(data)
    result = _parse_committee_blocks(pages, period)
    if result["members"]:
        return result
    return _parse_committee_list(pages, period)


# ─── 저장 ─────────────────────────────────────────────────


def init_attendance_tables(db_path: str = DB_PATH) -> None:
    conn = sqlite3.connect(db_path, timeout=30)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS attendance_files (
            file_id TEXT PRIMARY KEY,
            kind TEXT,
            title TEXT,
            ext TEXT,
            published_at TEXT,
            period TEXT,
            member_rows INTEGER,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS attendance_records (
            file_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            period TEXT,
            scope TEXT,
            member_name TEXT NOT NULL,
            party TEXT,
            meetings INTEGER,
            attended INTEGER,
            absent INTEGER,
            leave INTEGER,
            trip INTEGER,
            absent_note INTEGER,
            PRIMARY KEY (file_id, scope, member_name)
        )
    """)
    cur.execute("CREATE INDEX IF NOT EXISTS idx_attendance_name ON attendance_records(member_name)")
    conn.commit()
    conn.close()


def save_file(db_path: str, file_id: str, kind: str, title: str, ext: str,
              published_at: str, period: str, records: List[Dict[str, Any]]) -> None:
    conn = sqlite3.connect(db_path, timeout=60)
    cur = conn.cursor()
    cur.execute("""
        INSERT OR REPLACE INTO attendance_files
            (file_id, kind, title, ext, published_at, period, member_rows, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, (file_id, kind, title, ext, published_at, period, len(records)))
    cur.execute("DELETE FROM attendance_records WHERE file_id = ?", (file_id,))
    cur.executemany("""
        INSERT OR REPLACE INTO attendance_records
            (file_id, kind, period, scope, member_name, party,
             meetings, attended, absent, leave, trip, absent_note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, [
        (file_id, r["kind"], r["period"], r["scope"], r["member_name"], r.get("party", ""),
         r["meetings"], r["attended"], r["absent"], r["leave"], r["trip"], r["absent_note"])
        for r in records
    ])
    conn.commit()
    conn.close()


def parsed_file_ids(db_path: str = DB_PATH) -> set:
    if not os.path.exists(db_path):
        return set()
    conn = sqlite3.connect(db_path)
    try:
        return {r[0] for r in conn.execute("SELECT file_id FROM attendance_files")}
    except sqlite3.Error:
        return set()
    finally:
        conn.close()


def _select_files(files: List[Dict[str, Any]], kind: str) -> List[Dict[str, Any]]:
    picked = []
    for item in files:
        title = item.get("viewFileNm") or ""
        ext = (item.get("fileExt") or "").lower()
        period = _normalize_period(title)
        if not period:
            continue
        if kind == "plenary":
            # 22대는 xlsx. 21대 이전 pdf는 제외한다.
            if ext != "xlsx":
                continue
            number = _SESSION_LABEL_RE.search(title)
            if number and int(number.group(1)) < 415:  # 제22대 개원(2024-05-30) 이후 회기
                continue
        else:
            if ext != "pdf":
                continue
            if not re.match(r"^\d{4}-\d{2}$", period):
                continue
            if period < "2024-06":  # 제22대 개원 이후
                continue
        item = {**item, "period": period}
        picked.append(item)
    picked.sort(key=lambda f: f["period"])
    return picked


def collect(db_path: str = DB_PATH, max_files: int = 0) -> Dict[str, int]:
    """출결 파일을 받아 파싱하고 의원별 합계를 저장한다 (멱등·증분)."""
    init_attendance_tables(db_path)
    done = parsed_file_ids(db_path)
    stats = {"plenary_files": 0, "committee_files": 0, "records": 0, "warnings": 0, "skipped": 0}

    for kind, inf_id in (("plenary", PLENARY_INF_ID), ("committee", COMMITTEE_INF_ID)):
        try:
            files = _select_files(list_files(inf_id), kind)
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️ {kind} 파일 목록 조회 실패: {exc}")
            continue
        todo = [f for f in files if f"{inf_id}:{f['fileSeq']}" not in done]
        stats["skipped"] += len(files) - len(todo)
        if max_files:
            todo = todo[-max_files:]  # 최신 파일부터
        print(f"{kind}: 대상 {len(files)}개 · 새로 받을 {len(todo)}개", flush=True)

        for item in todo:
            file_id = f"{inf_id}:{item['fileSeq']}"
            title = item.get("viewFileNm") or ""
            period = item["period"]
            try:
                data = download_file(inf_id, item["fileSeq"])
                if kind == "plenary":
                    parsed = parse_plenary_xlsx(data)
                else:
                    parsed = parse_committee_pdf(data, period)
            except Exception as exc:  # noqa: BLE001
                print(f"⚠️ {title} 처리 실패: {exc}", flush=True)
                stats["warnings"] += 1
                continue

            records = parsed["members"]
            if not records:
                print(f"⚠️ {title}: 의원 행을 찾지 못했습니다", flush=True)
                stats["warnings"] += 1
                continue
            save_file(db_path, file_id, kind, title, item.get("fileExt", ""),
                      item.get("ftCrDttm") or "", period, records)
            stats["records"] += len(records)
            stats[f"{kind}_files"] += 1
            stats["warnings"] += len(parsed.get("warnings") or [])
            print(f"  {period} {title[:40]} — {len(records)}명", flush=True)
            time.sleep(0.3)

    print(
        "출결 수집 — 본회의 {plenary_files}개 파일 · 위원회 {committee_files}개 파일 · "
        "의원 행 {records}건 · 경고 {warnings}건 · 기존 건너뜀 {skipped}건".format(**stats),
        flush=True,
    )
    return stats


if __name__ == "__main__":
    collect()
