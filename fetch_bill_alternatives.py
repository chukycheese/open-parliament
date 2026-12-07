#!/usr/bin/env python3
"""국회 의안정보시스템(likms.assembly.go.kr)에서 위원회 대안(대안) ↔ 대안반영폐기 법안 관계 수집.

출처:
- POST https://likms.assembly.go.kr/bill/bi/bill/detail/anBillInfo.do (billId=<PRC_...>)

실행:
  uv run python fetch_bill_alternatives.py
  uv run python fetch_bill_alternatives.py --json-only --from-index-url https://open-parliament.inkstone.workers.dev/data/bills-index.json --out web/data/bill-alternatives.json
"""
import argparse
import html as html_lib
import json
import os
import re
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

import httpx

BASE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB = os.path.join(BASE, "bills.db")
DEFAULT_DUCKDB = os.path.join(BASE, "bills_dlt.duckdb")
DEFAULT_OUT = os.path.join(BASE, "web", "data", "bill-alternatives.json")

AN_BILL_INFO_URL = "https://likms.assembly.go.kr/bill/bi/bill/detail/anBillInfo.do"
REQUEST_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; open-parliament-bot/1.0)",
    "Referer": "https://likms.assembly.go.kr/bill/bi/billDetailPage.do",
    "X-Requested-With": "XMLHttpRequest",
}

_TABLE_RE = re.compile(r"<table\b[\s\S]*?</table>", re.I)
_TBODY_RE = re.compile(r"<tbody\b[\s\S]*?</tbody>", re.I)
_TR_RE = re.compile(r"<tr\b[\s\S]*?</tr>", re.I)
_TD_RE = re.compile(r"<td\b[^>]*>([\s\S]*?)</td>", re.I)
_CAPTION_RE = re.compile(r"<caption\b[^>]*>([\s\S]*?)</caption>", re.I)
_ATTR_RE = re.compile(r'([\w-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')')
_TAG_RE = re.compile(r"<[^>]+>")
_LABEL_CELL_RE = re.compile(
    r"<i>\s*([^<]+?)\s*</i>[\s\S]*?<span>\s*([\s\S]*?)\s*</span>",
    re.I,
)
_TRAILING_PAREN_RE = re.compile(r"^(.*)\(([^()]+)\)\s*$")
_PROPOSER_RE = re.compile(
    r"^(?:.+의원(?:\s*등\s*\d+인)?|.+위원장(?:\s*\([^)]+\))?|정부|대통령|국회의장|.+위원회)$"
)


def _clean_text(raw: Optional[str]) -> str:
    if not raw:
        return ""
    unescaped = html_lib.unescape(re.sub(r"<[^>]+>", " ", raw))
    return re.sub(r"\s+", " ", unescaped).strip()


def split_bill_name_and_proposer(raw_name: Optional[str]) -> Tuple[str, str]:
    """의안명 말미의 제안자 괄호(예: '(보건복지위원장)', '(김교흥의원 등 10인)')만 분리하고 '(대안)'은 유지한다."""
    text = re.sub(r"\s+", " ", html_lib.unescape(raw_name or "")).strip()
    if not text:
        return "", ""
    match = _TRAILING_PAREN_RE.match(text)
    if not match:
        return text, ""
    head, tail = match.group(1).strip(), match.group(2).strip()
    if tail == "대안" or not _PROPOSER_RE.match(tail):
        return text, ""
    return head, tail


def _extract_input_attrs(row_html: str) -> Dict[str, str]:
    attrs: Dict[str, str] = {}
    for match in re.finditer(r"<input\b[^>]*class=[\"'][^\"']*anBill_data[^\"']*[\"'][^>]*>", row_html, re.I):
        tag = match.group(0)
        for attr_match in _ATTR_RE.finditer(tag):
            key = attr_match.group(1).lower()
            val = attr_match.group(2) if attr_match.group(2) is not None else (attr_match.group(3) or "")
            attrs[key] = html_lib.unescape(val).strip()
        if attrs:
            return attrs
    # Fallback: first anchor with data-bill-id
    for match in re.finditer(r"<a\b[^>]*data-bill-id=[^>]*>", row_html, re.I):
        tag = match.group(0)
        for attr_match in _ATTR_RE.finditer(tag):
            key = attr_match.group(1).lower()
            val = attr_match.group(2) if attr_match.group(2) is not None else (attr_match.group(3) or "")
            attrs[key] = html_lib.unescape(val).strip()
        if attrs:
            return attrs
    return attrs


def _extract_labeled_fields(row_html: str) -> Dict[str, str]:
    fields: Dict[str, str] = {}
    for td_match in _TD_RE.finditer(row_html):
        cell_html = td_match.group(1)
        label_match = _LABEL_CELL_RE.search(cell_html)
        if label_match:
            label = _clean_text(label_match.group(1))
            val = _clean_text(label_match.group(2))
            if label and val:
                fields[label] = val
    return fields


def _parse_bill_row(row_html: str) -> Optional[Dict[str, str]]:
    attrs = _extract_input_attrs(row_html)
    fields = _extract_labeled_fields(row_html)
    bill_id = attrs.get("data-bill-id") or attrs.get("value") or ""
    if not bill_id.startswith("PRC_"):
        return None
    bill_no = attrs.get("data-bill-no") or fields.get("의안번호") or ""
    raw_name = attrs.get("data-bill-name") or fields.get("의안명") or ""
    bill_name, proposer = split_bill_name_and_proposer(raw_name)
    return {
        "bill_id": bill_id,
        "bill_no": bill_no,
        "bill_name": bill_name,
        "proposer": proposer,
        "propose_dt": fields.get("제안일", ""),
        "proc_dt": fields.get("처리일", ""),
        "proc_result": fields.get("처리결과", ""),
    }


def _find_table_rows(table_html: str) -> List[Dict[str, str]]:
    tbody_match = _TBODY_RE.search(table_html)
    scope = tbody_match.group(0) if tbody_match else table_html
    rows: List[Dict[str, str]] = []
    seen_ids = set()
    for tr_match in _TR_RE.finditer(scope):
        parsed = _parse_bill_row(tr_match.group(0))
        if not parsed or parsed["bill_id"] in seen_ids:
            continue
        seen_ids.add(parsed["bill_id"])
        rows.append(parsed)
    return rows


def parse_an_bill_info_html(html_text: str, requested_alt_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """anBillInfo.do 응답 HTML에서 대안 의안 메타데이터와 대안반영폐기 목록을 파싱한다."""
    if not html_text or "지원하지 않는 입력값" in html_text:
        return None

    tables = _TABLE_RE.findall(html_text)
    if not tables:
        return None

    alt_table = None
    merged_table = None
    for tbl in tables:
        cap_match = _CAPTION_RE.search(tbl)
        caption = _clean_text(cap_match.group(1)) if cap_match else ""
        if "대안반영폐기" in caption and merged_table is None:
            merged_table = tbl
        elif "대안 의안" in caption and alt_table is None:
            alt_table = tbl

    if alt_table is None and len(tables) >= 1:
        alt_table = tables[0]
    if merged_table is None and len(tables) >= 2:
        merged_table = tables[1]

    alt_rows = _find_table_rows(alt_table) if alt_table else []
    merged_rows = _find_table_rows(merged_table) if merged_table else []
    if not alt_rows:
        return None

    alt_info = None
    if requested_alt_id:
        for row in alt_rows:
            if row["bill_id"] == requested_alt_id:
                alt_info = row
                break
    if alt_info is None:
        alt_info = alt_rows[0]

    merged_bills = [
        {
            "bill_id": row["bill_id"],
            "bill_no": row["bill_no"],
            "bill_name": row["bill_name"],
            "proposer": row["proposer"],
            "propose_dt": row["propose_dt"],
        }
        for row in merged_rows
        if row["bill_id"] != alt_info["bill_id"]
    ]
    return {
        "bill_id": alt_info["bill_id"],
        "bill_no": alt_info["bill_no"],
        "bill_name": alt_info["bill_name"],
        "proposer": alt_info["proposer"],
        "propose_dt": alt_info["propose_dt"],
        "proc_dt": alt_info["proc_dt"],
        "proc_result": alt_info["proc_result"],
        "merged_bills": merged_bills,
    }


def init_alternative_tables(db_path: str = DEFAULT_DB) -> None:
    conn = sqlite3.connect(db_path)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS bill_alternatives (
            alt_bill_id TEXT NOT NULL,
            merged_bill_id TEXT NOT NULL,
            alt_bill_no TEXT,
            alt_bill_name TEXT,
            alt_proposer TEXT,
            alt_propose_dt TEXT,
            alt_proc_dt TEXT,
            alt_proc_result TEXT,
            merged_bill_no TEXT,
            merged_bill_name TEXT,
            merged_proposer TEXT,
            merged_propose_dt TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (alt_bill_id, merged_bill_id)
        )
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_bill_alternatives_merged
        ON bill_alternatives (merged_bill_id)
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS bill_alternatives_checked (
            alt_bill_id TEXT PRIMARY KEY,
            merged_count INTEGER NOT NULL DEFAULT 0,
            checked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    conn.close()


def save_alternatives_to_db(records: Iterable[Dict[str, Any]], db_path: str = DEFAULT_DB) -> None:
    init_alternative_tables(db_path)
    conn = sqlite3.connect(db_path)
    for rec in records:
        alt_id = rec["bill_id"]
        merged = rec.get("merged_bills") or []
        conn.execute("DELETE FROM bill_alternatives WHERE alt_bill_id = ?", (alt_id,))
        for m in merged:
            conn.execute(
                """
                INSERT INTO bill_alternatives (
                    alt_bill_id, merged_bill_id,
                    alt_bill_no, alt_bill_name, alt_proposer,
                    alt_propose_dt, alt_proc_dt, alt_proc_result,
                    merged_bill_no, merged_bill_name, merged_proposer, merged_propose_dt,
                    updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                """,
                (
                    alt_id,
                    m["bill_id"],
                    rec.get("bill_no", ""),
                    rec.get("bill_name", ""),
                    rec.get("proposer", ""),
                    rec.get("propose_dt", ""),
                    rec.get("proc_dt", ""),
                    rec.get("proc_result", ""),
                    m.get("bill_no", ""),
                    m.get("bill_name", ""),
                    m.get("proposer", ""),
                    m.get("propose_dt", ""),
                ),
            )
        conn.execute(
            """
            INSERT INTO bill_alternatives_checked (alt_bill_id, merged_count, checked_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(alt_bill_id) DO UPDATE SET
                merged_count = excluded.merged_count,
                checked_at = CURRENT_TIMESTAMP
            """,
            (alt_id, len(merged)),
        )
    conn.commit()
    conn.close()


def load_alternatives_from_db(db_path: str = DEFAULT_DB) -> List[Dict[str, Any]]:
    if not os.path.exists(db_path):
        return []
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                """
                SELECT alt_bill_id, merged_bill_id,
                       alt_bill_no, alt_bill_name, alt_proposer,
                       alt_propose_dt, alt_proc_dt, alt_proc_result,
                       merged_bill_no, merged_bill_name, merged_proposer, merged_propose_dt
                FROM bill_alternatives
                ORDER BY alt_propose_dt DESC, alt_bill_id, merged_propose_dt DESC, merged_bill_id
                """
            )
        ]
    except sqlite3.OperationalError:
        conn.close()
        return []
    conn.close()

    by_alt: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        alt_id = r["alt_bill_id"]
        entry = by_alt.get(alt_id)
        if entry is None:
            entry = {
                "bill_id": alt_id,
                "bill_no": r.get("alt_bill_no") or "",
                "bill_name": r.get("alt_bill_name") or "",
                "proposer": r.get("alt_proposer") or "",
                "propose_dt": r.get("alt_propose_dt") or "",
                "proc_dt": r.get("alt_proc_dt") or "",
                "proc_result": r.get("alt_proc_result") or "",
                "merged_bills": [],
            }
            by_alt[alt_id] = entry
        entry["merged_bills"].append(
            {
                "bill_id": r["merged_bill_id"],
                "bill_no": r.get("merged_bill_no") or "",
                "bill_name": r.get("merged_bill_name") or "",
                "proposer": r.get("merged_proposer") or "",
                "propose_dt": r.get("merged_propose_dt") or "",
            }
        )
    return list(by_alt.values())


def build_alternatives_payload(
    records: Iterable[Dict[str, Any]],
    updated_at: Optional[str] = None,
) -> Dict[str, Any]:
    alternatives: Dict[str, Dict[str, Any]] = {}
    merged_to_alt: Dict[str, str] = {}
    for rec in sorted(
        records,
        key=lambda item: (item.get("propose_dt") or "", item.get("bill_id") or ""),
        reverse=True,
    ):
        alt_id = rec.get("bill_id") or ""
        if not alt_id:
            continue
        merged_list = sorted(
            rec.get("merged_bills") or [],
            key=lambda m: (m.get("propose_dt") or "", m.get("bill_no") or "", m.get("bill_id") or ""),
            reverse=True,
        )
        if not merged_list:
            continue
        alternatives[alt_id] = {
            "bill_id": alt_id,
            "bill_no": rec.get("bill_no") or "",
            "bill_name": rec.get("bill_name") or "",
            "proposer": rec.get("proposer") or "",
            "propose_dt": rec.get("propose_dt") or "",
            "proc_dt": rec.get("proc_dt") or "",
            "proc_result": rec.get("proc_result") or "",
            "merged_bills": merged_list,
        }
        for m in merged_list:
            mid = m.get("bill_id") or ""
            if mid and mid not in merged_to_alt:
                merged_to_alt[mid] = alt_id

    return {
        "updated_at": updated_at or datetime.now(timezone.utc).isoformat(),
        "alt_count": len(alternatives),
        "merged_count": len(merged_to_alt),
        "alternatives": alternatives,
        "merged_to_alt": merged_to_alt,
    }


_REQUEST_TIMEOUT = httpx.Timeout(connect=10.0, read=60.0, write=10.0, pool=10.0)
_thread_local = threading.local()
_thread_clients: List[httpx.Client] = []
_thread_clients_lock = threading.Lock()


def _get_thread_client() -> httpx.Client:
    client = getattr(_thread_local, "client", None)
    if client is None:
        client = httpx.Client(timeout=_REQUEST_TIMEOUT)
        _thread_local.client = client
        with _thread_clients_lock:
            _thread_clients.append(client)
    return client


def _close_thread_clients() -> None:
    with _thread_clients_lock:
        clients = list(_thread_clients)
        _thread_clients.clear()
    for client in clients:
        try:
            client.close()
        except Exception:
            pass
    if hasattr(_thread_local, "client"):
        delattr(_thread_local, "client")


def _extract_alt_ids_from_index_payload(payload: Any) -> List[str]:
    ids: List[str] = []
    if isinstance(payload, list):
        for row in payload:
            if isinstance(row, dict) and "(대안)" in (row.get("bill_name") or ""):
                bid = row.get("bill_id")
                if bid:
                    ids.append(bid)
    elif isinstance(payload, dict) and isinstance(payload.get("rows"), list):
        fields = payload.get("fields") or []
        id_idx = fields.index("bill_id") if "bill_id" in fields else 0
        name_idx = fields.index("bill_name") if "bill_name" in fields else 2
        for row in payload["rows"]:
            if not isinstance(row, list) or len(row) <= max(id_idx, name_idx):
                continue
            bid = row[id_idx]
            bname = row[name_idx] or ""
            if bid and "(대안)" in str(bname):
                ids.append(str(bid))
    return ids


def find_alternative_target_ids(
    db_path: str = DEFAULT_DB,
    duckdb_path: str = DEFAULT_DUCKDB,
    from_index_url: Optional[str] = None,
) -> List[str]:
    ordered: List[str] = []
    seen = set()

    def _add(bid: Optional[str]) -> None:
        if bid and bid not in seen:
            seen.add(bid)
            ordered.append(bid)

    if duckdb_path and os.path.exists(duckdb_path):
        try:
            import duckdb

            dconn = duckdb.connect(duckdb_path, read_only=True)
            try:
                for sql in (
                    "SELECT bill_id FROM assembly.bill_backlog WHERE bill_name LIKE '%(대안)%'",
                    "SELECT bill_id FROM main.analyzed_bills WHERE bill_name LIKE '%(대안)%'",
                ):
                    try:
                        for (bid,) in dconn.execute(sql).fetchall():
                            _add(bid)
                    except Exception:
                        pass
            finally:
                dconn.close()
        except Exception as exc:
            print(f"[warn] DuckDB 조회 건너뜀 ({exc})", file=sys.stderr)

    if db_path and os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            for (bid,) in conn.execute(
                "SELECT bill_id FROM analyzed_bills WHERE bill_name LIKE '%(대안)%'"
            ).fetchall():
                _add(bid)
            conn.close()
        except Exception as exc:
            print(f"[warn] SQLite analyzed_bills 조회 건너뜀 ({exc})", file=sys.stderr)

    if from_index_url:
        resp = httpx.get(from_index_url, timeout=30.0)
        resp.raise_for_status()
        for bid in _extract_alt_ids_from_index_payload(resp.json()):
            _add(bid)

    return ordered


def _load_checked_ids(db_path: str) -> set[str]:
    if not db_path or not os.path.exists(db_path):
        return set()
    conn = sqlite3.connect(db_path)
    try:
        rows = conn.execute("SELECT alt_bill_id FROM bill_alternatives_checked").fetchall()
        return {r[0] for r in rows}
    except sqlite3.OperationalError:
        return set()
    finally:
        conn.close()


def load_alternatives_from_json(json_path: str = DEFAULT_OUT) -> List[Dict[str, Any]]:
    if not json_path or not os.path.exists(json_path):
        return []
    try:
        with open(json_path, encoding="utf-8") as f:
            payload = json.load(f)
    except (OSError, json.JSONDecodeError):
        return []
    alternatives = payload.get("alternatives") if isinstance(payload, dict) else None
    if not isinstance(alternatives, dict):
        return []
    return [entry for entry in alternatives.values() if isinstance(entry, dict) and entry.get("bill_id")]


def _merge_records(
    existing: Iterable[Dict[str, Any]],
    incoming: Iterable[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    by_id: Dict[str, Dict[str, Any]] = {}
    for rec in existing:
        bid = rec.get("bill_id")
        if bid:
            by_id[bid] = rec
    for rec in incoming:
        bid = rec.get("bill_id")
        if bid:
            by_id[bid] = rec
    return list(by_id.values())


def fetch_single_alternative(
    alt_bill_id: str,
    client: Optional[httpx.Client] = None,
    retries: int = 2,
) -> Optional[Dict[str, Any]]:
    for attempt in range(retries + 1):
        active_client = client or _get_thread_client()
        try:
            resp = active_client.post(
                AN_BILL_INFO_URL,
                data={"billId": alt_bill_id},
                headers=REQUEST_HEADERS,
                timeout=_REQUEST_TIMEOUT,
            )
            if resp.status_code == 200:
                return parse_an_bill_info_html(resp.text, requested_alt_id=alt_bill_id)
        except httpx.HTTPError:
            if attempt >= retries:
                return None
        if attempt < retries:
            time.sleep(1.0 * (attempt + 1))
    return None


def fetch_many_alternatives(
    target_ids: List[str],
    workers: int = 8,
    on_checkpoint=None,
    checkpoint_every: int = 50,
) -> Tuple[List[Dict[str, Any]], int]:
    results: List[Dict[str, Any]] = []
    failed = 0
    if not target_ids:
        return results, failed

    try:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {
                pool.submit(fetch_single_alternative, bid): bid
                for bid in target_ids
            }
            done_count = 0
            total = len(futures)
            for fut in as_completed(futures):
                done_count += 1
                try:
                    parsed = fut.result()
                    if parsed is not None:
                        results.append(parsed)
                    else:
                        failed += 1
                except Exception:
                    failed += 1
                if done_count % 25 == 0 or done_count == total:
                    print(
                        f"  progress: {done_count}/{total} (parsed={len(results)}, failed={failed})",
                        flush=True,
                    )
                if on_checkpoint and checkpoint_every > 0 and done_count % checkpoint_every == 0:
                    on_checkpoint(list(results))
    finally:
        _close_thread_clients()
    return results, failed


def _write_json(out_path: str, payload: Dict[str, Any]) -> None:
    abs_out = os.path.abspath(out_path)
    os.makedirs(os.path.dirname(abs_out), exist_ok=True)
    tmp_path = f"{abs_out}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp_path, abs_out)


def main() -> int:
    parser = argparse.ArgumentParser(description="위원회 대안 ↔ 대안반영폐기 법안 관계 수집")
    parser.add_argument("--db", default=DEFAULT_DB, help="SQLite DB 경로")
    parser.add_argument("--duckdb", default=DEFAULT_DUCKDB, help="DuckDB 경로")
    parser.add_argument("--out", default=DEFAULT_OUT, help="출력 JSON 경로")
    parser.add_argument(
        "--from-index-url",
        default=None,
        help="bills-index.json URL에서 추가 대안 ID를 탐색 (선택)",
    )
    parser.add_argument(
        "--json-only",
        action="store_true",
        help="SQLite DB를 수정하지 않고 JSON만 생성 (--from-index-url 병용 시 원격 수집 결과를 바로 JSON으로 저장)",
    )
    parser.add_argument("--workers", type=int, default=8, help="동시 요청 스레드 수")
    parser.add_argument("--refresh", action="store_true", help="이미 확인한 대안 법안도 다시 수집")
    parser.add_argument("--limit", type=int, default=0, help="상위 N건만 수집 (테스트용)")
    args = parser.parse_args()

    if args.json_only and not args.from_index_url:
        records = load_alternatives_from_db(args.db)
        payload = build_alternatives_payload(records)
        _write_json(args.out, payload)
        print(
            f"[json-only] wrote {args.out}: alt_count={payload['alt_count']}, "
            f"merged_count={payload['merged_count']}"
        )
        return 0

    targets = find_alternative_target_ids(
        db_path=args.db,
        duckdb_path=args.duckdb,
        from_index_url=args.from_index_url,
    )
    print(f"discovered {len(targets)} (대안) candidate bills", flush=True)

    existing_records: List[Dict[str, Any]] = []
    checkpoint_cb = None

    if args.json_only:
        if not args.refresh and os.path.exists(args.out):
            existing_records = load_alternatives_from_json(args.out)
            existing_ids = {r["bill_id"] for r in existing_records if r.get("bill_id")}
            to_fetch = [bid for bid in targets if bid not in existing_ids]
            print(
                f"resuming json-only: {len(existing_ids)} existing; fetching {len(to_fetch)} remaining",
                flush=True,
            )
        else:
            to_fetch = targets

        def _json_checkpoint(partial: List[Dict[str, Any]]) -> None:
            merged = _merge_records(existing_records, partial)
            _write_json(args.out, build_alternatives_payload(merged))

        checkpoint_cb = _json_checkpoint
    else:
        init_alternative_tables(args.db)
        checked = _load_checked_ids(args.db)
        if not args.refresh and not checked and os.path.exists(args.out):
            seeded = load_alternatives_from_json(args.out)
            if seeded:
                save_alternatives_to_db(seeded, db_path=args.db)
                checked = _load_checked_ids(args.db)
                print(f"seeded {len(checked)} baseline records from {args.out}", flush=True)

        if not args.refresh:
            to_fetch = [bid for bid in targets if bid not in checked]
            print(
                f"skipping {len(checked)} already checked; fetching {len(to_fetch)} new/pending",
                flush=True,
            )
        else:
            to_fetch = targets

    if args.limit and args.limit > 0:
        to_fetch = to_fetch[: args.limit]

    fetched, failed = fetch_many_alternatives(
        to_fetch,
        workers=max(1, args.workers),
        on_checkpoint=checkpoint_cb,
    )
    print(f"fetched={len(fetched)}, failed_or_empty={failed}", flush=True)

    if args.json_only:
        records = _merge_records(existing_records, fetched)
    else:
        if fetched:
            save_alternatives_to_db(fetched, db_path=args.db)
        records = load_alternatives_from_db(args.db)

    payload = build_alternatives_payload(records)
    _write_json(args.out, payload)
    print(
        f"wrote {args.out}: alt_count={payload['alt_count']}, "
        f"merged_count={payload['merged_count']}",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
