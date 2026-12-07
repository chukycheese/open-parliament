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
DATA_PATH = str(BASE_DIR / "web" / "data" / "bill-alternatives.json")
PUBLIC_DATA_PATH = str(BASE_DIR / "web" / "public" / "data" / "bill-alternatives.json")

# 요청 사이 간격(초). 123건 기준 1분 안쪽이고, 사이트에 부담을 주지 않는다.
DEFAULT_DELAY = 0.35
RETRIES = 2

# 대안 이름에서 위원장 표기를 떼어 화면용 이름을 만든다.
_TRAILING_OWNER_RE = re.compile(r"\s*\((?:[^()]*위원장|[^()]*위원회)\)\s*$")


def _client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT, "Referer": SUBSTITUTE_LIST_PAGE},
        timeout=40.0,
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
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=0)
            f.write("\n")


def collect(
    db_path: str = DB_PATH,
    out_path: str = DATA_PATH,
    public_path: str = PUBLIC_DATA_PATH,
    delay: float = DEFAULT_DELAY,
    max_substitutes: int = 0,
) -> Dict[str, int]:
    """대안 목록을 받아 각 대안의 반영 원안을 모으고 저장한다 (멱등).

    max_substitutes>0 이면 앞에서부터 그 수만 조회한다(실측·장애 대비).
    한 건이 실패해도 나머지를 계속 모으고, 실패 건수는 따로 돌려준다.
    """
    substitutes: List[Dict[str, Any]] = []
    failed: List[str] = []
    with _client() as client:
        listed = fetch_substitute_list(client)
        if max_substitutes:
            listed = listed[:max_substitutes]
        for idx, row in enumerate(listed, start=1):
            try:
                tab = fetch_alternative_tab(client, row["bill_id"])
            except Exception as exc:  # noqa: BLE001 - 한 건 실패로 전체를 멈추지 않는다
                failed.append(row["bill_id"])
                print(f"  [{idx}/{len(listed)}] {row.get('bill_no')} 조회 실패: {exc}", flush=True)
                continue
            substitute = {**row}
            # 탭의 대안 표가 더 정확한 이름·임시번호를 준다(목록 이름에는 소관위 표기가 없음).
            if tab["substitutes"]:
                first = tab["substitutes"][0]
                substitute["bill_no"] = first.get("bill_no") or row.get("bill_no")
                substitute["bill_name"] = first.get("bill_name") or row.get("bill_name")
            substitute["reflected"] = tab["reflected"]
            substitutes.append(substitute)
            if idx % 20 == 0 or idx == len(listed):
                print(f"  [{idx}/{len(listed)}] 대안 수집 …", flush=True)
            time.sleep(delay)

    payload = build_payload(substitutes)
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
    parser.add_argument("--out", default=DATA_PATH)
    parser.add_argument("--public", default=PUBLIC_DATA_PATH)
    parser.add_argument("--delay", type=float, default=DEFAULT_DELAY)
    parser.add_argument("--max", type=int, default=0, help="앞에서부터 이 수만 조회(0=전체)")
    args = parser.parse_args()
    collect(
        db_path=args.db,
        out_path=args.out,
        public_path=args.public,
        delay=args.delay,
        max_substitutes=args.max,
    )
