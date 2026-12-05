"""국회의원 주최 세미나·토론회 일정 수집 (이슈: 의원 주최 국회 행사).

원천
- 열린국회정보 Open API `nfcoioopazrwmjrgs` (국회도서관 제공, 「국회의원 세미나 일정」)
  필드: TITLE(제목) / SDATE(날짜) / STIME(시작시간) / NAME(주최 원문) / LOCATION(장소)
        / LINK(상세 링크) / DESCRIPTION
  키는 `ASSEMBLY_API_KEY`(CI 시크릿)로만 주입된다. `KEY=sample`은 이 오퍼레이션에서
  `ERROR-290`으로 거부된다(2026-12 확인).
- 보조: 국회도서관 정책자료 사이트의 같은 원천 목록(엑셀 내려받기)은 키 없이 받을 수
  있어, API 키가 없거나 API가 최근 구간을 돌려주지 못할 때만 쓴다. 수집 결과에는
  `source`를 남겨 어느 경로로 들어온 행인지 구분한다.

원칙
- 수집 실패가 파이프라인 전체를 죽이지 않는다 (`dlt_collect.py`에서 경고 후 계속).
- DB(bills.db)에는 최근 `--months`(기본 24개월) 행만 남긴다. 화면 내보내기는 그보다
  짧은 구간(12개월)만 쓴다.
- 페이지네이션은 응답의 `list_total_count`와 실제 페이지 크기를 보고 멈춘다.
  API가 오래된 순으로만 응답해 최근 자료를 못 받으면 보조 경로로 넘어간다.

사용:
    python fetch_seminars.py                 # auto (키 있으면 API, 없으면 목록)
    python fetch_seminars.py --source html   # 목록(엑셀)만
    python fetch_seminars.py --months 24
"""

from __future__ import annotations

import argparse
import hashlib
import html as html_lib
import os
import re
import sqlite3
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List, Optional, Tuple

import httpx

try:  # 파이프라인 밖(테스트)에서도 동작하도록 선택적으로 읽는다.
    from dotenv import load_dotenv

    load_dotenv()
except Exception:  # pragma: no cover - dotenv는 선택
    pass

BASE = Path(__file__).resolve().parent
DB_PATH = str(BASE / "bills.db")

API_BASE = "https://open.assembly.go.kr/portal/openapi"
API_SERVICE = "nfcoioopazrwmjrgs"
PUBLIC_LIST_URL = "https://ampos.nanet.go.kr/ExcelDownSeminar.do"
SOURCE_API = "openapi"
SOURCE_LIST = "nanet-list"

DEFAULT_MONTHS = 24
API_PAGE_SIZE = 1000
API_MAX_PAGES = 80
FUTURE_DAYS = 120  # 앞으로의 일정을 이만큼 함께 받는다

_WHEN_RE = re.compile(
    r"(\d{4}-\d{2}-\d{2})\s*(?:\([^)]*\))?\s*([0-2]?\d:[0-5]\d)?\s*(?:~\s*([0-2]?\d:[0-5]\d))?"
)


# ────────────────────────────── 정규화·식별 ──────────────────────────────


def _clean(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = html_lib.unescape(str(value)).replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text or None


def parse_when(text: str) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """'2026-12-04 (금)  07:30 ~ 09:00' → ('2026-12-04', '07:30', '09:00')."""
    match = _WHEN_RE.search(str(text or ""))
    if not match:
        return None, None, None
    sdate, stime, etime = match.group(1), match.group(2), match.group(3)
    return sdate, _hhmm(stime), _hhmm(etime)


def _hhmm(value: Optional[str]) -> Optional[str]:
    """'09:30' / '09:00~16:00' / '9:30 ~ 12:00' → '09:30' (첫 시각)."""
    if value is None:
        return None
    match = re.search(r"(\d{1,2}):(\d{2})", str(value))
    if not match:
        return None
    hour, minute = int(match.group(1)), match.group(2)
    if hour > 23:
        return None
    return f"{hour:02d}:{minute}"


def split_time_range(value: Optional[str]) -> Tuple[Optional[str], Optional[str]]:
    """'09:00~16:00' → ('09:00', '16:00'). 한 시각만 있으면 끝은 None."""
    if value is None:
        return None, None
    times = re.findall(r"(\d{1,2}):(\d{2})", str(value))
    if not times:
        return None, None
    start = _hhmm(":".join(times[0]))
    end = _hhmm(":".join(times[1])) if len(times) > 1 else None
    return start, end


def event_id(sdate: str, stime: Optional[str], title: str) -> str:
    """같은 날 같은 시간 같은 제목이면 같은 행사로 본다 (중복 행 제거)."""
    raw = f"{sdate}|{stime or ''}|{re.sub(r'\\s+', '', title or '')}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def normalize_row(row: Dict[str, Any], source: str) -> Optional[Dict[str, Any]]:
    """API/목록에서 온 행 하나를 DB 스키마로 정규화한다."""
    title = _clean(row.get("title"))
    sdate = _clean(row.get("sdate"))
    if not title or not sdate:
        return None
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", sdate):
        return None
    # Open API의 STIME은 "09:00~16:00"처럼 범위로도 온다 (실측 2026-12-06).
    stime, range_end = split_time_range(_clean(row.get("stime")))
    etime = _hhmm(_clean(row.get("etime"))) or range_end
    return {
        "event_id": event_id(sdate, stime, title),
        "sdate": sdate,
        "stime": stime,
        "etime": etime,
        "title": title,
        "location": _clean(row.get("location")),
        "host_raw": _clean(row.get("host")) or "",
        "link": _clean(row.get("link")),
        "description": _clean(row.get("description")),
        "source": source,
    }


def dedupe_rows(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """event_id 기준 중복 제거(먼저 온 행 유지)."""
    seen = set()
    kept = []
    for row in rows:
        eid = row.get("event_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        kept.append(row)
    return kept


def cutoff_date(months: int, today: Optional[date] = None) -> str:
    today = today or date.today()
    year = today.year
    month = today.month - months
    while month <= 0:
        month += 12
        year -= 1
    return f"{year:04d}-{month:02d}-{today.day:02d}"


# ────────────────────────────── API 수집 ──────────────────────────────


def _extract_api_block(payload: Dict[str, Any]) -> Tuple[Optional[int], List[Dict[str, Any]]]:
    block = payload.get(API_SERVICE)
    if not block or not isinstance(block, list):
        result = payload.get("RESULT") or {}
        code = result.get("CODE")
        if code in ("INFO-200", "DATA-000"):
            return 0, []
        raise RuntimeError(f"국회 API 오류 [{code}]: {result.get('MESSAGE')}")
    head: Dict[str, Any] = {}
    rows: List[Dict[str, Any]] = []
    for part in block:
        if "head" in part and part["head"]:
            head = part["head"][0]
        if "row" in part:
            chunk = part["row"]
            rows = chunk if isinstance(chunk, list) else [chunk] if chunk else []
    total = head.get("list_total_count")
    return (int(total) if total is not None else None), rows


def iter_api_rows(
    api_key: str,
    page_size: int = API_PAGE_SIZE,
    max_pages: int = API_MAX_PAGES,
    sleep: float = 0.2,
) -> Iterator[Dict[str, Any]]:
    """Open API를 페이지네이션으로 순회한다."""
    if not api_key:
        raise ValueError("ASSEMBLY_API_KEY가 없습니다.")
    page = 1
    total: Optional[int] = None
    effective = page_size
    while page <= max_pages:
        response = httpx.get(
            f"{API_BASE}/{API_SERVICE}",
            params={"KEY": api_key, "Type": "json", "pIndex": page, "pSize": page_size},
            timeout=60.0,
        )
        response.raise_for_status()
        total, rows = _extract_api_block(response.json())
        if not rows:
            break
        if page == 1:
            effective = len(rows)
        for row in rows:
            yield {
                "title": row.get("TITLE"),
                "sdate": row.get("SDATE"),
                "stime": row.get("STIME"),
                "location": row.get("LOCATION"),
                "host": row.get("NAME"),
                "link": row.get("LINK"),
                "description": row.get("DESCRIPTION"),
            }
        if total is not None and effective > 0 and page * effective >= total:
            break
        page += 1
        time.sleep(sleep)


# ────────────────────────────── 목록(보조) 수집 ──────────────────────────────


def _table_rows(document: str) -> List[List[str]]:
    """엑셀저장 응답(HTML 표)에서 셀 텍스트를 뽑는다."""
    try:
        from bs4 import BeautifulSoup
    except Exception as exc:  # pragma: no cover - bs4는 의존성에 있다
        raise RuntimeError(f"보조 수집에 beautifulsoup4가 필요합니다: {exc}")

    soup = BeautifulSoup(document, "html.parser")
    tables = soup.find_all("table")
    if len(tables) < 2:
        return []
    rows: List[List[str]] = []
    for tr in tables[-1].find_all("tr"):
        cells = [td.get_text(" ", strip=True) for td in tr.find_all("td")]
        if len(cells) >= 5:
            rows.append(cells)
    return rows


def fetch_public_rows(months: int = DEFAULT_MONTHS, timeout: float = 120.0) -> List[Dict[str, Any]]:
    """국회도서관 목록을 기간으로 내려받아 행 목록으로 바꾼다 (키 불필요).

    세미나 일정은 앞으로의 일정도 함께 등록되므로 종료일을 오늘 + FUTURE_DAYS로
    잡는다. 오늘까지만 받으면 '이번 주 예정' 구간이 비어 버린다.
    """
    end = date.today() + timedelta(days=FUTURE_DAYS)
    start = datetime.strptime(cutoff_date(months, date.today()), "%Y-%m-%d").date()
    response = httpx.post(
        PUBLIC_LIST_URL,
        data={
            "searchGubun": "search",
            "curPage": "1",
            "curMonth": "",
            "fileNo": "",
            "searchType": "",
            "queryText": "",
            "fromDate": start.isoformat(),
            "endDate": end.isoformat(),
            "sort": "desc",
        },
        timeout=timeout,
        follow_redirects=True,
    )
    response.raise_for_status()
    rows: List[Dict[str, Any]] = []
    for cells in _table_rows(response.text):
        sdate, stime, etime = parse_when(cells[1])
        if not sdate:
            continue
        rows.append(
            {
                "sdate": sdate,
                "stime": stime,
                "etime": etime,
                "title": cells[2],
                "location": cells[3],
                "host": cells[4],
                "link": None,
                "description": None,
            }
        )
    return rows


# ────────────────────────────── DB ──────────────────────────────


def init_tables(db_path: str = DB_PATH) -> None:
    conn = sqlite3.connect(db_path, timeout=30)
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS seminars (
                event_id TEXT PRIMARY KEY,
                sdate TEXT NOT NULL,
                stime TEXT,
                etime TEXT,
                title TEXT NOT NULL,
                location TEXT,
                host_raw TEXT,
                link TEXT,
                description TEXT,
                source TEXT,
                fetched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_seminars_sdate ON seminars(sdate)")
        conn.commit()
    finally:
        conn.close()


def upsert_rows(rows: Iterable[Dict[str, Any]], db_path: str = DB_PATH) -> int:
    conn = sqlite3.connect(db_path, timeout=60)
    count = 0
    try:
        for row in rows:
            conn.execute(
                """
                INSERT INTO seminars (event_id, sdate, stime, etime, title, location,
                                      host_raw, link, description, source, fetched_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(event_id) DO UPDATE SET
                    sdate = excluded.sdate,
                    stime = excluded.stime,
                    etime = excluded.etime,
                    title = excluded.title,
                    location = excluded.location,
                    host_raw = excluded.host_raw,
                    link = COALESCE(excluded.link, seminars.link),
                    description = COALESCE(excluded.description, seminars.description),
                    source = excluded.source,
                    fetched_at = CURRENT_TIMESTAMP
                """,
                (
                    row["event_id"],
                    row["sdate"],
                    row.get("stime"),
                    row.get("etime"),
                    row["title"],
                    row.get("location"),
                    row.get("host_raw"),
                    row.get("link"),
                    row.get("description"),
                    row.get("source"),
                ),
            )
            count += 1
        conn.commit()
    finally:
        conn.close()
    return count


def db_stats(db_path: str = DB_PATH) -> Dict[str, Any]:
    if not os.path.exists(db_path):
        return {"total": 0, "min_date": None, "max_date": None}
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute(
            "SELECT COUNT(*), MIN(sdate), MAX(sdate) FROM seminars"
        ).fetchone()
    finally:
        conn.close()
    return {"total": row[0] or 0, "min_date": row[1], "max_date": row[2]}


# ────────────────────────────── 수집 오케스트레이션 ──────────────────────────────


def _is_recent_enough(rows: List[Dict[str, Any]], months: int) -> bool:
    """API가 최근 구간을 실제로 돌려줬는지 (오래된 순만 주는 경우 걸러 낸다)."""
    if not rows:
        return False
    latest = max(row["sdate"] for row in rows)
    limit = (date.today() - timedelta(days=120)).isoformat()
    return latest >= limit


def collect(
    db_path: str = DB_PATH,
    months: int = DEFAULT_MONTHS,
    source: str = "auto",
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    """세미나 일정을 수집해 bills.db에 저장한다. 실패 시 예외를 그대로 올린다."""
    api_key = api_key if api_key is not None else os.getenv("ASSEMBLY_API_KEY")
    if api_key in ("", "your_assembly_api_key_here"):
        api_key = None
    cutoff = cutoff_date(months)

    raw: List[Dict[str, Any]] = []
    used_source = None
    api_error = None

    if source in ("auto", "api") and api_key:
        try:
            fetched = [
                row for row in iter_api_rows(api_key)
                if row.get("sdate") and str(row["sdate"]) >= cutoff
            ]
            if source == "api" or _is_recent_enough(fetched, months):
                raw = fetched
                used_source = SOURCE_API
            else:
                api_error = "API가 최근 구간을 돌려주지 않았습니다."
        except Exception as exc:  # noqa: BLE001 - 보조 경로로 넘어간다
            api_error = str(exc)
            if source == "api":
                raise
    elif source == "api":
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않아 API 수집을 할 수 없습니다.")

    if used_source is None:
        if source == "api":
            raise RuntimeError(api_error or "API 수집 실패")
        if api_error:
            print(f"⚠️ 세미나 API 수집 실패 ({api_error}) — 국회도서관 목록으로 대체합니다.")
        raw = [
            row for row in fetch_public_rows(months=months)
            if row.get("sdate") and str(row["sdate"]) >= cutoff
        ]
        used_source = SOURCE_LIST

    rows = dedupe_rows(
        row for row in (normalize_row(item, used_source) for item in raw) if row
    )
    init_tables(db_path)
    saved = upsert_rows(rows, db_path)
    stats = db_stats(db_path)
    result = {
        "source": used_source,
        "fetched": len(raw),
        "saved": saved,
        "window_from": cutoff,
        **stats,
    }
    print(
        f"세미나 수집: source={used_source} fetched={len(raw)} saved={saved} "
        f"db_total={stats['total']} ({stats['min_date']}~{stats['max_date']})"
    )
    return result


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="국회의원 주최 세미나·토론회 일정 수집")
    parser.add_argument("--months", type=int, default=DEFAULT_MONTHS)
    parser.add_argument("--source", choices=("auto", "api", "html"), default="auto")
    parser.add_argument("--db", default=DB_PATH)
    args = parser.parse_args(argv)
    try:
        collect(db_path=args.db, months=args.months, source=args.source)
    except Exception as exc:  # noqa: BLE001 - CLI는 종료코드로 알린다
        print(f"세미나 수집 실패: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
