"""위원회 대안 법안 ↔ 대안반영폐기 법안 연결 수집 (이슈 #80)

국회 의안정보시스템의 두 화면을 쓴다.

1) 위원회안(대안) 목록 — `/bill/bi/bill/state/suggestBillPage.do`
   화면이 목록을 `/bill/bi/bill/state/searchBillStatePaging.do` 로 AJAX 조회한다.
   세션 쿠키와 `_csrf` 토큰이 필요해 먼저 목록 페이지를 받아 토큰을 딴 뒤
   `stateId=suggest&anbillDivCd=anbill` 로 페이지를 넘긴다.

2) 의안 상세의 「대안정보」 탭 — `POST /bill/bi/bill/detail/anBillInfo.do`
   파라미터는 `billId` 하나다(상세 페이지 폼의 hidden 값). 응답은 HTML 조각이고
   대안 법안 페이지에서는
   - `대안` 표: 그 대안 법안 자신 (임시번호 DD…, 의안명에 `(대안)`)
   - `대안반영폐기 의안(N)` 표: 이 대안에 반영되어 폐기된 원안들
   을 준다. 같은 표가 PC/모바일용으로 두 번 나오므로 첫 묶음만 읽는다.

원안 법안의 탭은 원안→대안 방향을 주지 않으므로(2026-12-07 실측: 원안 페이지의
`대안반영폐기 의안(1)` 에 자기 자신만 나온다) 대안 목록에서 출발해 원안 연결을
모은 뒤 뒤집어 `by_original` 색인을 만든다. 웹은 두 색인을 그대로 쓴다.
"""
import json
import os
import re
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from bs4 import BeautifulSoup
from dotenv import load_dotenv

load_dotenv()

BASE = "https://likms.assembly.go.kr"
SUBSTITUTE_LIST_PAGE = f"{BASE}/bill/bi/bill/state/suggestBillPage.do"
SUBSTITUTE_LIST_AJAX = f"{BASE}/bill/bi/bill/state/searchBillStatePaging.do"
AN_BILL_INFO = f"{BASE}/bill/bi/bill/detail/anBillInfo.do"
DETAIL_LINK = "https://likms.assembly.go.kr/bill/billDetail.do?billId={bill_id}&ageFrom=22&ageTo=22"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = str(BASE_DIR / "bills.db")
DUCKDB_PATH = str(BASE_DIR / "bills_dlt.duckdb")
DATA_PATH = str(BASE_DIR / "web" / "data" / "bill-alternatives.json")
PUBLIC_DATA_PATH = str(BASE_DIR / "web" / "public" / "data" / "bill-alternatives.json")

# 요청 사이 간격(초).
DEFAULT_DELAY = 0.35
RETRIES = 2

# 대안 이름에서 위원장 표기를 떼어 화면용 이름을 만든다.
_TRAILING_OWNER_RE = re.compile(r"\s*\((?:[^()]*위원장|[^()]*위원회)\)\s*$")
_COMMITTEE_FROM_NAME_RE = re.compile(r"\(([^()]+)위원장\)\s*$")


def _client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT, "Referer": SUBSTITUTE_LIST_PAGE},
        timeout=httpx.Timeout(connect=10.0, read=60.0, write=10.0, pool=10.0),
        follow_redirects=True,
    )


def _clean(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    value = " ".join(str(text).split()).strip()
    return value or None


def _date(text: Optional[str]) -> Optional[str]:
    value = _clean(text)
    if value and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return value
    return None


def _row_from_cell(cell) -> Optional[Dict[str, Any]]:
    """표의 한 행에서 의안번호·의안명·제안일을 읽는다.

    각 행의 첫 체크박스는 data-bill-id / data-bill-no / data-bill-name 을 갖고
    있고, 제안일은 `제안일 2026-08-26` 처럼 라벨과 함께 들어 있다.
    """
    checkbox = cell.find("input", attrs={"data-bill-id": True})
    if not checkbox:
        return None
    bill_id = _clean(checkbox.get("data-bill-id"))
    if not bill_id:
        return None
    cells = [td.get_text(" ", strip=True) for td in cell.find_all("td")]
    propose_date = None
    bill_name = _clean(checkbox.get("data-bill-name"))
    for text in cells:
        match = re.match(r"제안일\s*(\d{4}-\d{2}-\d{2})", text)
        if match:
            propose_date = match.group(1)
        name_match = re.match(r"의안명\s*(.+)$", text)
        if name_match and not bill_name:
            bill_name = _clean(name_match.group(1))
    return {
        "bill_id": bill_id,
        "bill_no": _clean(checkbox.get("data-bill-no")),
        "bill_name": bill_name,
        "propose_date": propose_date,
    }


def parse_alternative_tab(html: str) -> Dict[str, List[Dict[str, Any]]]:
    """anBillInfo.do 응답에서 대안/대안반영폐기 두 표를 읽는다.

    반환: {"substitutes": [...], "reflected": [...]} — 각 행은
    bill_id/bill_no/bill_name/propose_date. PC·모바일 중복 표는 첫 표만 쓴다.
    """
    soup = BeautifulSoup(html, "lxml")
    substitutes: List[Dict[str, Any]] = []
    reflected: List[Dict[str, Any]] = []
    seen_sub, seen_ref = set(), set()

    for heading in soup.find_all("h4"):
        label = heading.get_text(" ", strip=True)
        if label == "대안":
            target, seen = substitutes, seen_sub
        elif label.startswith("대안반영폐기"):
            target, seen = reflected, seen_ref
        else:
            continue
        table = heading.find_next("table")
        if not table:
            continue
        for tr in table.find_all("tr"):
            row = _row_from_cell(tr)
            if not row or row["bill_id"] in seen:
                continue
            seen.add(row["bill_id"])
            target.append(row)
    return {"substitutes": substitutes, "reflected": reflected}


def _get_with_retry(client: httpx.Client, method: str, url: str, **kwargs):
    last: Optional[Exception] = None
    for attempt in range(RETRIES + 1):
        try:
            response = client.request(method, url, **kwargs)
            response.raise_for_status()
            return response
        except Exception as exc:  # noqa: BLE001 - 재시도 후 마지막 오류만 올린다
            last = exc
            time.sleep(1.0 + attempt)
    raise RuntimeError(f"요청 실패: {url} ({last})")


def _row_from_list_tr(tr) -> Optional[Dict[str, Any]]:
    link = tr.find("a", attrs={"data-bill-id": True, "onclick": re.compile("goDetailPage")})
    if not link:
        return None
    bill_id = _clean(link.get("data-bill-id"))
    if not bill_id:
        return None
    cells = tr.find_all("td")
    committee = _clean(cells[2].get("title") or cells[2].get_text(" ", strip=True)) if len(cells) > 2 else None
    decision_date = _date(cells[3].get("title") or cells[3].get_text(" ", strip=True)) if len(cells) > 3 else None
    return {
        "bill_id": bill_id,
        "bill_no": _clean(link.get("data-bill-no")),
        "bill_name": _clean(link.get("title")) or _clean(link.get_text(" ", strip=True)),
        "committee": committee,
        "decision_date": decision_date,
    }


def fetch_substitute_list(client: httpx.Client) -> List[Dict[str, Any]]:
    """위원회안(대안) 목록 전체를 읽는다 (22대 기준 3페이지·123건, 2026-12-07)."""
    page_response = _get_with_retry(client, "GET", SUBSTITUTE_LIST_PAGE)
    csrf_match = re.search(r'name="_csrf"\s+value="([^"]+)"', page_response.text)
    if not csrf_match:
        raise RuntimeError("위원회안 목록 페이지에서 _csrf 토큰을 찾지 못했습니다.")
    csrf = csrf_match.group(1)

    rows: List[Dict[str, Any]] = []
    seen = set()
    page = 1
    total = None
    while True:
        response = _get_with_retry(
            client,
            "POST",
            SUBSTITUTE_LIST_AJAX,
            data={
                "page": page,
                "stateId": "suggest",
                "anbillDivCd": "anbill",
                "_csrf": csrf,
            },
            headers={"X-Requested-With": "XMLHttpRequest", "Referer": SUBSTITUTE_LIST_PAGE},
        )
        html = response.text
        count_match = re.search(r'id="pager_count_text"\s+value="(\d+)"', html)
        if count_match:
            total = int(count_match.group(1))
        soup = BeautifulSoup(html, "lxml")
        page_rows = [r for r in (_row_from_list_tr(tr) for tr in soup.find_all("tr")) if r]
        new_rows = [r for r in page_rows if r["bill_id"] not in seen]
        for row in new_rows:
            seen.add(row["bill_id"])
            rows.append(row)
        if not new_rows or (total is not None and len(rows) >= total):
            break
        page += 1
        time.sleep(DEFAULT_DELAY)
    return rows


def fetch_alternative_tab(client: httpx.Client, bill_id: str) -> Dict[str, List[Dict[str, Any]]]:
    """대안 법안 1건의 「대안정보」 탭을 읽는다."""
    response = _get_with_retry(client, "POST", AN_BILL_INFO, data={"billId": bill_id})
    return parse_alternative_tab(response.text)


def _display_name(row: Dict[str, Any]) -> Optional[str]:
    """(대안)(정무위원장) 같은 괄호 표기를 뺀 표시용 이름."""
    name = row.get("bill_name")
    if not name:
        return None
    return _TRAILING_OWNER_RE.sub("", name).strip() or name


def build_payload(
    substitutes: List[Dict[str, Any]],
    generated_at: Optional[str] = None,
) -> Dict[str, Any]:
    """수집 결과를 웹이 바로 쓰는 두 색인(대안→원안, 원안→대안)으로 만든다."""
    by_substitute: Dict[str, Any] = {}
    by_original: Dict[str, Any] = {}
    for sub in substitutes:
        alt_id = sub["bill_id"]
        reflected = sub.get("reflected") or []
        by_substitute[alt_id] = {
            "bill_id": alt_id,
            "bill_no": sub.get("bill_no"),
            "bill_name": sub.get("bill_name"),
            "display_name": _display_name(sub),
            "committee": sub.get("committee"),
            "decision_date": sub.get("decision_date"),
            "detail_link": DETAIL_LINK.format(bill_id=alt_id),
            "reflected": [
                {
                    "bill_id": row["bill_id"],
                    "bill_no": row.get("bill_no"),
                    "bill_name": row.get("bill_name"),
                    "propose_date": row.get("propose_date"),
                }
                for row in reflected
            ],
        }
        for row in reflected:
            by_original[row["bill_id"]] = {
                "alt_bill_id": alt_id,
                "alt_bill_no": sub.get("bill_no"),
                "alt_bill_name": sub.get("bill_name"),
                "alt_display_name": _display_name(sub),
                "committee": sub.get("committee"),
                "decision_date": sub.get("decision_date"),
                "detail_link": DETAIL_LINK.format(bill_id=alt_id),
            }
    return {
        "generated_at": generated_at
        or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": AN_BILL_INFO,
        "counts": {"substitutes": len(by_substitute), "reflected": len(by_original)},
        "substitutes": by_substitute,
        "by_original": by_original,
    }


def save(payload: Dict[str, Any], db_path: str = DB_PATH,
         out_path: str = DATA_PATH, public_path: str = PUBLIC_DATA_PATH) -> None:
    """SQLite(있으면)와 JSON 두 곳에 저장한다. JSON은 항상 쓴다."""
    if os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            cur = conn.cursor()
            cur.execute("""
                CREATE TABLE IF NOT EXISTS bill_alternatives (
                    bill_id TEXT PRIMARY KEY,
                    bill_no TEXT,
                    bill_name TEXT,
                    committee TEXT,
                    decision_date TEXT,
                    fetched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            """)
            cur.execute("""
                CREATE TABLE IF NOT EXISTS bill_alternative_links (
                    alt_bill_id TEXT NOT NULL,
                    bill_id TEXT NOT NULL,
                    bill_no TEXT,
                    bill_name TEXT,
                    propose_date TEXT,
                    PRIMARY KEY (alt_bill_id, bill_id)
                )
            """)
            cur.executemany(
                "INSERT OR REPLACE INTO bill_alternatives "
                "(bill_id, bill_no, bill_name, committee, decision_date) VALUES (?, ?, ?, ?, ?)",
                [
                    (s["bill_id"], s.get("bill_no"), s.get("bill_name"),
                     s.get("committee"), s.get("decision_date"))
                    for s in payload["substitutes"].values()
                ],
            )
            links = [
                (alt_id, row["bill_id"], row.get("bill_no"), row.get("bill_name"), row.get("propose_date"))
                for alt_id, sub in payload["substitutes"].items()
                for row in sub["reflected"]
            ]
            cur.executemany(
                "INSERT OR REPLACE INTO bill_alternative_links "
                "(alt_bill_id, bill_id, bill_no, bill_name, propose_date) VALUES (?, ?, ?, ?, ?)",
                links,
            )
            conn.commit()
            conn.close()
        except sqlite3.Error as exc:
            print(f"SQLite 저장 건너뜀: {exc}")
    for path in (out_path, public_path):
        if not path:
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")


def _derive_committee(bill_name: Optional[str]) -> Optional[str]:
    if not bill_name:
        return None
    m = _COMMITTEE_FROM_NAME_RE.search(bill_name)
    if not m:
        return None
    stem = m.group(1).strip()
    return stem if stem.endswith("위원회") else f"{stem}위원회"


def find_db_substitute_candidates(
    db_path: str = DB_PATH,
    duckdb_path: str = DUCKDB_PATH,
) -> List[Dict[str, Any]]:
    """bills.db / bills_dlt.duckdb 에서 의결·번호 부여된 '(대안)' 법안 후보를 찾는다."""
    by_id: Dict[str, Dict[str, Any]] = {}

    def _add_rows(rows) -> None:
        for bill_id, bill_no, bill_name, committee, proc_dt in rows:
            bid = _clean(bill_id)
            if not bid or bid in by_id:
                continue
            cleaned_name = _clean(bill_name)
            by_id[bid] = {
                "bill_id": bid,
                "bill_no": _clean(bill_no),
                "bill_name": cleaned_name,
                "committee": _clean(committee) or _derive_committee(cleaned_name),
                "decision_date": _date(proc_dt),
            }

    if db_path and os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            try:
                rows = conn.execute(
                    "SELECT bill_id, bill_no, bill_name, committee, proc_dt "
                    "FROM analyzed_bills WHERE bill_name LIKE '%(대안)%'"
                ).fetchall()
                _add_rows(rows)
            finally:
                conn.close()
        except sqlite3.Error:
            pass

    if duckdb_path and os.path.exists(duckdb_path):
        try:
            import duckdb

            dconn = duckdb.connect(duckdb_path, read_only=True)
            try:
                for sql in (
                    "SELECT bill_id, bill_no, bill_name, committee, proc_dt FROM assembly.bill_backlog WHERE bill_name LIKE '%(대안)%'",
                    "SELECT bill_id, bill_no, bill_name, committee, proc_dt FROM main.analyzed_bills WHERE bill_name LIKE '%(대안)%'",
                ):
                    try:
                        _add_rows(dconn.execute(sql).fetchall())
                    except Exception:
                        pass
            finally:
                dconn.close()
        except Exception:
            pass

    return list(by_id.values())


def load_existing_substitutes(
    db_path: str = DB_PATH,
    out_path: str = DATA_PATH,
) -> Dict[str, Dict[str, Any]]:
    """기존 JSON(커밋 기준선)과 SQLite(있으면)에서 이미 수집된 대안 연결을 불러온다."""
    existing: Dict[str, Dict[str, Any]] = {}

    if out_path and os.path.exists(out_path):
        try:
            with open(out_path, encoding="utf-8") as f:
                payload = json.load(f)
            subs = payload.get("substitutes") if isinstance(payload, dict) else None
            if isinstance(subs, dict):
                for alt_id, entry in subs.items():
                    if not isinstance(entry, dict):
                        continue
                    bid = _clean(entry.get("bill_id") or alt_id)
                    if not bid:
                        continue
                    existing[bid] = {
                        "bill_id": bid,
                        "bill_no": _clean(entry.get("bill_no")),
                        "bill_name": _clean(entry.get("bill_name")),
                        "committee": _clean(entry.get("committee")),
                        "decision_date": _date(entry.get("decision_date")),
                        "reflected": list(entry.get("reflected") or []),
                    }
        except (OSError, ValueError):
            pass

    if db_path and os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            try:
                alt_rows = conn.execute(
                    "SELECT bill_id, bill_no, bill_name, committee, decision_date "
                    "FROM bill_alternatives"
                ).fetchall()
                links_by_alt: Dict[str, List[Dict[str, Any]]] = {}
                for alt_id, bill_id, bill_no, bill_name, propose_date in conn.execute(
                    "SELECT alt_bill_id, bill_id, bill_no, bill_name, propose_date "
                    "FROM bill_alternative_links ORDER BY alt_bill_id, bill_id"
                ).fetchall():
                    links_by_alt.setdefault(alt_id, []).append(
                        {
                            "bill_id": bill_id,
                            "bill_no": bill_no,
                            "bill_name": bill_name,
                            "propose_date": propose_date,
                        }
                    )
                for bill_id, bill_no, bill_name, committee, decision_date in alt_rows:
                    existing[bill_id] = {
                        "bill_id": bill_id,
                        "bill_no": bill_no,
                        "bill_name": bill_name,
                        "committee": committee,
                        "decision_date": decision_date,
                        "reflected": links_by_alt.get(bill_id, []),
                    }
            finally:
                conn.close()
        except sqlite3.Error:
            pass

    return existing


def _merge_candidate_metadata(
    target: Dict[str, Any],
    candidate: Dict[str, Any],
) -> Dict[str, Any]:
    merged = {**target}
    for key in ("bill_no", "bill_name", "committee", "decision_date"):
        if candidate.get(key) and not merged.get(key):
            merged[key] = candidate[key]
    if not merged.get("committee"):
        merged["committee"] = _derive_committee(merged.get("bill_name"))
    return merged


def collect(
    db_path: str = DB_PATH,
    out_path: str = DATA_PATH,
    public_path: str = PUBLIC_DATA_PATH,
    delay: float = DEFAULT_DELAY,
    max_substitutes: int = 0,
    duckdb_path: str = DUCKDB_PATH,
    refresh: bool = False,
) -> Dict[str, int]:
    """미처리 DD 대안 목록 + DB '(대안)' 후보를 모아 반영 원안을 저장한다 (누적/멱등).

    기존 JSON/SQLite에 reflected가 이미 있는 대안은 refresh=True가 아니면 재조회하지 않고
    메타데이터만 보강해 과거 의결 대안이 매일 덮어쓰기로 유실되지 않게 한다.
    """
    existing = {} if refresh else load_existing_substitutes(db_path=db_path, out_path=out_path)
    failed: List[str] = []

    with _client() as client:
        listed = fetch_substitute_list(client)
        db_candidates = find_db_substitute_candidates(db_path=db_path, duckdb_path=duckdb_path)

        candidates_by_id: Dict[str, Dict[str, Any]] = {}
        for row in listed:
            candidates_by_id[row["bill_id"]] = {**row}
        for row in db_candidates:
            bid = row["bill_id"]
            if bid in candidates_by_id:
                candidates_by_id[bid] = _merge_candidate_metadata(candidates_by_id[bid], row)
            else:
                candidates_by_id[bid] = {**row}

        to_fetch: List[Dict[str, Any]] = []
        for bid, cand in candidates_by_id.items():
            prev = existing.get(bid)
            if prev and prev.get("reflected"):
                merged_entry = _merge_candidate_metadata(prev, cand)
                merged_entry["reflected"] = list(prev["reflected"])
                existing[bid] = merged_entry
            else:
                to_fetch.append(cand)

        if max_substitutes:
            to_fetch = to_fetch[:max_substitutes]

        for idx, row in enumerate(to_fetch, start=1):
            try:
                tab = fetch_alternative_tab(client, row["bill_id"])
            except Exception as exc:  # noqa: BLE001 - 한 건 실패로 전체를 멈추지 않는다
                failed.append(row["bill_id"])
                print(f"  [{idx}/{len(to_fetch)}] {row.get('bill_no')} 조회 실패: {exc}", flush=True)
                continue
            substitute = {**row}
            # 탭의 대안 표가 더 정확한 이름·임시번호를 준다(목록 이름에는 소관위 표기가 없음).
            if tab["substitutes"]:
                first = tab["substitutes"][0]
                substitute["bill_no"] = first.get("bill_no") or row.get("bill_no")
                substitute["bill_name"] = first.get("bill_name") or row.get("bill_name")
            if not substitute.get("committee"):
                substitute["committee"] = _derive_committee(substitute.get("bill_name"))
            substitute["reflected"] = tab["reflected"]
            existing[row["bill_id"]] = substitute
            if idx % 20 == 0 or idx == len(to_fetch):
                print(f"  [{idx}/{len(to_fetch)}] 대안 수집 …", flush=True)
            time.sleep(delay)

    payload = build_payload(list(existing.values()))
    save(payload, db_path=db_path, out_path=out_path, public_path=public_path)
    counts = payload["counts"]
    print(
        f"대안 연결 수집 — 대안 {counts['substitutes']}건 · 반영 원안 {counts['reflected']}건 "
        f"· 실패 {len(failed)}건",
        flush=True,
    )
    return {
        "substitutes": counts["substitutes"],
        "reflected": counts["reflected"],
        "failed": len(failed),
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="위원회 대안 ↔ 대안반영폐기 연결 수집")
    parser.add_argument("--db", default=DB_PATH)
    parser.add_argument("--duckdb", default=DUCKDB_PATH)
    parser.add_argument("--out", default=DATA_PATH)
    parser.add_argument("--public", default=PUBLIC_DATA_PATH)
    parser.add_argument("--delay", type=float, default=DEFAULT_DELAY)
    parser.add_argument("--max", type=int, default=0, help="미수집 대상 중 이 수만 조회(0=전체)")
    parser.add_argument("--refresh", action="store_true", help="기존 연결도 무시하고 처음부터 재수집")
    args = parser.parse_args()
    collect(
        db_path=args.db,
        out_path=args.out,
        public_path=args.public,
        delay=args.delay,
        max_substitutes=args.max,
        duckdb_path=args.duckdb,
        refresh=args.refresh,
    )
