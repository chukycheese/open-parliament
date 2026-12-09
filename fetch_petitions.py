"""대한민국 국회 국민동의청원 수집 및 법안 근거 매칭 (이슈 #104 / CKCZ-142).

수집 경로 (2026-12-09 실측 검증):
1) 국회 국민동의청원 공식 REST API (`https://petitions.assembly.go.kr/api/petits`, `/api/status`)
   - `pttDivCd="PA"` 로 국민동의청원만 수집한다 (의원소개청원 `MI`·테스트 건 제외).
   - `AGRE_PROGRS` (성립 전 동의 진행 중)
   - `CMIT_FRWRD` / `PETIT_FORMATN` (성립 후 동의 진행 중 및 제22대 위원회 회부 청원)
   - `PETIT_END` + `resultCode="AGRE_END_DSUSE"` (최근 22대 동의기간 만료 종료 청원)
2) 열린국회정보 Open API (`open.assembly.go.kr/portal/openapi/*`, `ASSEMBLY_API_KEY` 사용)
   - `PTTJUDGE` (청원 심사정보, `ERACO="제22대"`, `PTT_KIND="국민동의"`)
   - `ncryefyuaflxnqbqo` (청원 처리현황, `AGE="22"`)
   성립·회부된 청원의 청원번호(`PTT_NO`/`BILL_NO`), 소관위원회 처리일(`JRCMIT_PROC_DT`),
   처리결과(`JRCMIT_PROC_RSLT` / `PROC_RESULT_CD`)를 보강한다.

※ `진행중 국민동의청원 현황`(`O0JYV9001256KD10538`)은 열린국회정보 포털에서 Sheet(`S-1`) 전용이며
  Open API(`A-2`)가 제공되지 않는다.

법안 연결 원칙:
- 유사도·추정 매칭을 금지한다.
- 청원 원문(`petitSj`, `petitObjet`, `petitCn`)에 명시된 `의안번호` 또는 정확한 `...법률안` 명칭이
  `web/data/bills.json`과 일치하는 경우에만 연결하고, 원문 근거 스니펫을 함께 저장한다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent
WEB_DATA_DIR = BASE_DIR / "web" / "data"
DEFAULT_OUTPUT_PATH = WEB_DATA_DIR / "petitions.json"
DEFAULT_BILLS_PATH = WEB_DATA_DIR / "bills.json"

PETITS_API_URL = "https://petitions.assembly.go.kr/api/petits"
PETITS_STATUS_API_URL = "https://petitions.assembly.go.kr/api/status"
OPEN_API_BASE = "https://open.assembly.go.kr/portal/openapi"
OPEN_API_PETITION_JUDGE = "PTTJUDGE"
OPEN_API_PETITION_PROCESSED = "ncryefyuaflxnqbqo"

AGREE_GOAL = 50000
ASSEMBLY_22_START = "2024-05-30"
KST = timezone(timedelta(hours=9))

_DATE_RE = re.compile(r"(\d{4})[.\-/](\d{2})[.\-/](\d{2})")
_WS_RE = re.compile(r"\s+")
# 의안번호 문맥(의안번호 ..., 의안 제...호, 제22xxxxx호 및 쉼표 나열)에서만 7자리 22xxxxx 추출
_BILL_NO_CLAUSE_RE = re.compile(
    r"(?:의안\s*번호\s*[:：]?\s*|의안\s*제\s*)([0-9제호,\s·및/]+)"
    r"|제\s*(22\d{5})\s*호"
)
_BILL_NO_TOKEN_RE = re.compile(r"(22\d{5})")
_QUOTED_LAW_RE = re.compile(r"「([^」]{2,80}?법률안)」")
_BARE_LAW_RE = re.compile(r"([가-힣A-Za-z0-9·]{2,60}(?:\s+[가-힣A-Za-z0-9·]{1,20}){0,6}법률안)")
_PROPOSER_LEAD_RE = re.compile(r"^([가-힣]{2,10})의원")

_DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; open-parliament/1.0; +https://open-parliament.inkstone.workers.dev)"
}


def today_kst() -> str:
    return datetime.now(KST).date().isoformat()


def normalize_date(value: Any) -> Optional[str]:
    """'2026-12-25 23:59:59.0', '2026.12.08', '20261208' -> 'YYYY-MM-DD'."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    match = _DATE_RE.search(text)
    if match:
        return f"{match.group(1)}-{match.group(2)}-{match.group(3)}"
    digits = re.sub(r"\D", "", text)
    if len(digits) >= 8:
        candidate = f"{digits[:4]}-{digits[4:6]}-{digits[6:8]}"
        try:
            datetime.strptime(candidate, "%Y-%m-%d")
            return candidate
        except ValueError:
            return None
    return None


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    return _WS_RE.sub(" ", str(value)).strip()


def clean_committee(value: Any) -> Optional[str]:
    text = clean_text(value)
    if not text or text in {"미확정", "-", "없음"}:
        return None
    return text


def to_int(value: Any, default: int = 0) -> int:
    if value is None:
        return default
    text = str(value).strip().replace(",", "")
    if not text:
        return default
    try:
        return max(0, int(float(text)))
    except ValueError:
        return default


def truncate_excerpt(text: str, max_chars: int = 1200) -> str:
    cleaned = clean_text(text)
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[: max_chars - 1].rstrip() + "…"


def make_snippet(text: str, start: int, end: int, radius: int = 28) -> str:
    s = max(0, start - radius)
    e = min(len(text), end + radius)
    snippet = clean_text(text[s:e])
    if s > 0:
        snippet = "…" + snippet
    if e < len(text):
        snippet = snippet + "…"
    return snippet


def build_bill_lookup(bills: Sequence[Dict[str, Any]]) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, List[Dict[str, Any]]]]:
    by_no: Dict[str, Dict[str, Any]] = {}
    by_name: Dict[str, List[Dict[str, Any]]] = {}
    for bill in bills:
        bill_id = str(bill.get("bill_id") or "").strip()
        bill_name = clean_text(bill.get("bill_name"))
        bill_no = str(bill.get("bill_no") or "").strip()
        if not bill_id or not bill_name:
            continue
        if bill_no and bill_no not in by_no:
            by_no[bill_no] = bill
        by_name.setdefault(bill_name, []).append(bill)
    return by_no, by_name


def _lead_proposer_name(proposer: Any) -> Optional[str]:
    text = clean_text(proposer)
    match = _PROPOSER_LEAD_RE.match(text)
    return match.group(1) if match else None


def find_linked_bills(
    source_text: str,
    by_no: Dict[str, Dict[str, Any]],
    by_name: Dict[str, List[Dict[str, Any]]],
) -> List[Dict[str, Any]]:
    """원문 근거 기반 법안 매칭 (추정·유사도 매칭 금지).

    1) 명시적 의안번호 (`의안번호 22xxxxx`, `제22xxxxx호`) 일치
    2) 정확한 법안명 (`...법률안`) 일치
       - 같은 법안명이 여러 건이면 발의자 성명까지 원문에 명시된 경우만 연결한다.
    """
    text = str(source_text or "")
    if not text.strip():
        return []

    linked: List[Dict[str, Any]] = []
    seen_bill_ids = set()
    linked_names = set()

    # 1. 명시적 의안번호 매칭
    for clause_match in _BILL_NO_CLAUSE_RE.finditer(text):
        if clause_match.group(2):
            tokens = [(clause_match.group(2), clause_match.start(2), clause_match.end(2))]
        else:
            clause_str = clause_match.group(1) or ""
            base_offset = clause_match.start(1)
            tokens = [
                (m.group(1), base_offset + m.start(1), base_offset + m.end(1))
                for m in _BILL_NO_TOKEN_RE.finditer(clause_str)
            ]
        for bno, s_pos, e_pos in tokens:
            bill = by_no.get(bno)
            if not bill:
                continue
            bid = bill["bill_id"]
            bname = clean_text(bill.get("bill_name"))
            if bid in seen_bill_ids:
                continue
            seen_bill_ids.add(bid)
            if bname:
                linked_names.add(bname)
            linked.append(
                {
                    "bill_id": bid,
                    "bill_no": bno,
                    "bill_name": bname,
                    "match_type": "bill_no",
                    "matched_text": f"의안번호 {bno}",
                    "evidence_snippet": make_snippet(text, s_pos, e_pos),
                }
            )

    # 2. 정확한 법률안 명칭 매칭 (이미 의안번호로 특정된 법안명 제외)
    candidates: List[Tuple[str, int, int]] = []
    for match in _QUOTED_LAW_RE.finditer(text):
        candidates.append((clean_text(match.group(1)), match.start(), match.end()))
    for match in _BARE_LAW_RE.finditer(text):
        candidates.append((clean_text(match.group(1)), match.start(), match.end()))

    compact_text = _WS_RE.sub("", text)
    for cand_name, s_pos, e_pos in candidates:
        if not cand_name or cand_name in linked_names:
            continue
        bills_for_name = by_name.get(cand_name)
        if not bills_for_name:
            continue
        if len(bills_for_name) == 1:
            chosen = bills_for_name
        else:
            # 동명 일반 법률안(예: 공직선거법 일부개정법률안)은 원문에 대표발의자 이름이 함께 있을 때만 특정
            chosen = [
                b
                for b in bills_for_name
                if (lead := _lead_proposer_name(b.get("proposer"))) and lead in compact_text
            ]
        if not chosen:
            continue
        for bill in chosen:
            bid = bill["bill_id"]
            if bid in seen_bill_ids:
                continue
            seen_bill_ids.add(bid)
            linked_names.add(cand_name)
            linked.append(
                {
                    "bill_id": bid,
                    "bill_no": str(bill.get("bill_no") or "").strip() or None,
                    "bill_name": clean_text(bill.get("bill_name")),
                    "match_type": "bill_name",
                    "matched_text": cand_name,
                    "evidence_snippet": make_snippet(text, s_pos, e_pos),
                }
            )

    return linked


def fetch_petits_pages(
    client: httpx.Client,
    params: Dict[str, Any],
    max_pages: int = 10,
    page_size: int = 100,
    stop_before_date: Optional[str] = None,
    delay: float = 0.2,
) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for page in range(1, max_pages + 1):
        resp = client.get(
            PETITS_API_URL,
            params={
                "pageIndex": page,
                "recordCountPerPage": page_size,
                "pttDivCd": "PA",
                **params,
            },
        )
        resp.raise_for_status()
        chunk = resp.json()
        if not isinstance(chunk, list) or not chunk:
            break
        rows.extend(chunk)
        if len(chunk) < page_size:
            break
        if stop_before_date:
            last_end = normalize_date(chunk[-1].get("petitEndDt") or chunk[-1].get("petitRegistDt"))
            if last_end and last_end < stop_before_date:
                break
        if delay > 0:
            time.sleep(delay)
    return rows


def fetch_status_rows(
    client: httpx.Client,
    max_pages: int = 6,
    page_size: int = 100,
    delay: float = 0.2,
) -> Dict[str, Dict[str, Any]]:
    by_bill_id: Dict[str, Dict[str, Any]] = {}
    for page in range(1, max_pages + 1):
        resp = client.get(
            PETITS_STATUS_API_URL,
            params={"pageIndex": page, "recordCountPerPage": page_size},
        )
        resp.raise_for_status()
        chunk = resp.json()
        if not isinstance(chunk, list) or not chunk:
            break
        for row in chunk:
            if row.get("approverDivCd") != "P":
                continue
            bid = str(row.get("billId") or "").strip()
            if bid:
                by_bill_id[bid] = row
        if len(chunk) < page_size:
            break
        if delay > 0:
            time.sleep(delay)
    return by_bill_id


def fetch_open_api_rows(
    client: httpx.Client,
    service: str,
    api_key: str,
    params: Dict[str, Any],
    max_pages: int = 10,
    page_size: int = 100,
    delay: float = 0.2,
) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for page in range(1, max_pages + 1):
        resp = client.get(
            f"{OPEN_API_BASE}/{service}",
            params={
                "KEY": api_key,
                "Type": "json",
                "pIndex": page,
                "pSize": page_size,
                **params,
            },
        )
        resp.raise_for_status()
        data = resp.json()
        if service not in data:
            result = data.get("RESULT", {})
            if result.get("CODE") == "INFO-200":
                break
            raise RuntimeError(f"Open API {service} 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
        chunk = data[service][1].get("row", [])
        if not chunk:
            break
        rows.extend(chunk)
        if len(chunk) < page_size:
            break
        if delay > 0:
            time.sleep(delay)
    return rows


def _is_22nd_row(row: Dict[str, Any]) -> bool:
    age = str(row.get("ageCd") or "").strip()
    if age:
        return age == "22"
    reg = normalize_date(row.get("petitRegistDt"))
    end = normalize_date(row.get("petitEndDt") or row.get("agreEndDe"))
    if reg and reg >= ASSEMBLY_22_START:
        return True
    if end and end >= ASSEMBLY_22_START:
        return True
    return False


def _build_petition_url(petit_id: str, status_code: str, is_ongoing: bool) -> str:
    if is_ongoing:
        return f"https://petitions.assembly.go.kr/proceed/onGoingAll/{petit_id}"
    if status_code == "CMIT_FRWRD":
        return f"https://petitions.assembly.go.kr/proceed/cmtReferred/{petit_id}"
    return f"https://petitions.assembly.go.kr/proceed/closed/{petit_id}"


def normalize_petition(
    row: Dict[str, Any],
    *,
    as_of_date: str,
    status_by_bill_id: Optional[Dict[str, Dict[str, Any]]] = None,
    judge_by_bill_id: Optional[Dict[str, Dict[str, Any]]] = None,
    processed_by_bill_id: Optional[Dict[str, Dict[str, Any]]] = None,
    bills_by_no: Optional[Dict[str, Dict[str, Any]]] = None,
    bills_by_name: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> Optional[Dict[str, Any]]:
    if row.get("pttDivCd") and row.get("pttDivCd") != "PA":
        return None
    petit_id = str(row.get("petitId") or "").strip()
    title = clean_text(row.get("petitSj"))
    if not petit_id or not title:
        return None

    status_code = str(row.get("sttusCode") or "").strip()
    agree_count = to_int(row.get("agreCo"), 0)
    agree_begin_date = normalize_date(row.get("agreBeginDe"))
    agree_end_date = normalize_date(row.get("agreEndDe"))
    ended_date = normalize_date(row.get("petitEndDt"))
    registered_date = normalize_date(row.get("petitRegistDt"))
    referred_date = normalize_date(
        row.get("committeeDt") or row.get("cmitFrwrdDt") or row.get("petitRceptDt")
    )

    bill_id = str(row.get("billId") or "").strip() or None
    st_row = (status_by_bill_id or {}).get(bill_id or "")
    jg_row = (judge_by_bill_id or {}).get(bill_id or "")
    pr_row = (processed_by_bill_id or {}).get(bill_id or "")

    bill_no = (
        str((st_row or {}).get("billNo") or (pr_row or {}).get("BILL_NO") or (jg_row or {}).get("PTT_NO") or "").strip()
        or None
    )

    committee = (
        clean_committee(row.get("jrsdCmitNm"))
        or clean_committee((st_row or {}).get("currCommittee"))
        or clean_committee((jg_row or {}).get("JRCMIT_NM"))
        or clean_committee((pr_row or {}).get("CURR_COMMITTEE"))
    )
    if not referred_date:
        referred_date = normalize_date(
            (st_row or {}).get("committeeDt") or (jg_row or {}).get("JRCMIT_CMMT_DT")
        )

    # 진행 중 판정: 동의진행중이거나 성립 후 동의 기간(proceedAt=Y)이 아직 남은 청원
    proceed_flag = str(row.get("proceedAt") or "").strip().upper() == "Y"
    if status_code == "PETIT_END":
        is_ongoing = False
    elif proceed_flag:
        is_ongoing = not agree_end_date or agree_end_date >= as_of_date
    elif status_code == "AGRE_PROGRS":
        is_ongoing = not agree_end_date or agree_end_date >= as_of_date
    else:
        is_ongoing = False

    stage = "성립 후" if (status_code in {"CMIT_FRWRD", "PETIT_FORMATN"} or agree_count >= AGREE_GOAL) else "성립 전"

    raw_result = (
        clean_text((pr_row or {}).get("PROC_RESULT_CD"))
        or clean_text((jg_row or {}).get("JRCMIT_PROC_RSLT"))
        or clean_text((st_row or {}).get("procResultCd"))
        or clean_text(row.get("resultCodeNm"))
        or None
    )
    result_date = (
        normalize_date((jg_row or {}).get("JRCMIT_PROC_DT"))
        or normalize_date((st_row or {}).get("procDt"))
        or (ended_date if (raw_result and raw_result not in {"위원회심사", "위원회접수"}) else None)
    )
    step_label = (
        clean_text(row.get("jdgmnStepCodeNm"))
        or clean_text((st_row or {}).get("procStageCd"))
        or clean_text(row.get("sttusCodeNm"))
        or None
    )

    likms_url = (
        clean_text((pr_row or {}).get("LINK_URL") or (jg_row or {}).get("LINK_URL"))
        or (f"https://likms.assembly.go.kr/bill/billDetail.do?billId={bill_id}" if bill_id else None)
    )

    full_source_text = "\n".join(
        part
        for part in (
            str(row.get("petitSj") or ""),
            str(row.get("petitObjet") or ""),
            str(row.get("petitCn") or ""),
        )
        if part
    )
    linked_bills = (
        find_linked_bills(full_source_text, bills_by_no or {}, bills_by_name or {})
        if (bills_by_no is not None and bills_by_name is not None)
        else []
    )

    return {
        "petit_id": petit_id,
        "title": title,
        "summary": clean_text(row.get("petitObjet")) or None,
        "body_excerpt": truncate_excerpt(row.get("petitCn") or "", 1200) or None,
        "realm": clean_text(row.get("petitRealmNm")) or None,
        "petitioner": clean_text(row.get("petrNm")) or None,
        "agree_count": agree_count,
        "agree_goal": AGREE_GOAL,
        "agree_begin_date": agree_begin_date,
        "agree_end_date": agree_end_date,
        "ended_date": ended_date,
        "registered_date": registered_date,
        "referred_date": referred_date,
        "committee": committee,
        "stage": stage,
        "is_ongoing": is_ongoing,
        "step_label": step_label,
        "result_label": raw_result,
        "result_date": result_date,
        "bill_id": bill_id,
        "bill_no": bill_no,
        "petition_url": _build_petition_url(petit_id, status_code, is_ongoing),
        "likms_url": likms_url,
        "linked_bills": linked_bills,
    }


def build_payload(
    petitions: List[Dict[str, Any]],
    *,
    as_of_date: str,
    generated_at: Optional[str] = None,
) -> Dict[str, Any]:
    ongoing = [p for p in petitions if p.get("is_ongoing")]
    ended = [p for p in petitions if not p.get("is_ongoing")]
    ongoing.sort(key=lambda p: (p.get("agree_end_date") or "9999-12-31", -int(p.get("agree_count") or 0)))
    ended.sort(
        key=lambda p: (
            p.get("result_date") or p.get("ended_date") or p.get("referred_date") or p.get("agree_end_date") or "",
            p.get("title") or "",
        ),
        reverse=True,
    )
    ordered = ongoing + ended
    return {
        "generated_at": generated_at or datetime.now(timezone.utc).isoformat(),
        "as_of_date": as_of_date,
        "source": "국회 국민동의청원 (petitions.assembly.go.kr) · 열린국회정보 Open API",
        "agree_goal": AGREE_GOAL,
        "counts": {
            "total": len(ordered),
            "ongoing": len(ongoing),
            "ended": len(ended),
            "before_established": sum(1 for p in ongoing if p.get("stage") == "성립 전"),
            "after_established": sum(1 for p in ongoing if p.get("stage") == "성립 후"),
            "referred": sum(1 for p in ordered if p.get("committee")),
            "linked_bills": sum(len(p.get("linked_bills") or []) for p in ordered),
        },
        "petitions": ordered,
    }


def collect_petitions(
    bills_path: Path = DEFAULT_BILLS_PATH,
    *,
    ended_pages: int = 3,
    api_key: Optional[str] = None,
    client: Optional[httpx.Client] = None,
) -> Dict[str, Any]:
    as_of = today_kst()
    bills: List[Dict[str, Any]] = []
    if bills_path.exists():
        try:
            loaded = json.loads(bills_path.read_text(encoding="utf-8"))
            if isinstance(loaded, list):
                bills = loaded
        except (OSError, json.JSONDecodeError):
            bills = []
    bills_by_no, bills_by_name = build_bill_lookup(bills)

    owns_client = client is None
    if client is None:
        client = httpx.Client(timeout=25.0, headers=_DEFAULT_HEADERS)

    try:
        ongoing_rows = fetch_petits_pages(client, {"sttusCode": "AGRE_PROGRS"}, max_pages=10)
        formatn_rows = fetch_petits_pages(client, {"sttusCode": "PETIT_FORMATN"}, max_pages=3)
        referred_rows = fetch_petits_pages(client, {"sttusCode": "CMIT_FRWRD"}, max_pages=12)
        ended_rows = fetch_petits_pages(
            client,
            {"sttusCode": "PETIT_END", "resultCode": "AGRE_END_DSUSE", "sort": "PETIT_END_DT DESC"},
            max_pages=ended_pages,
            stop_before_date=ASSEMBLY_22_START,
        )

        # 우선순위: CMIT_FRWRD > PETIT_FORMATN > AGRE_PROGRS > PETIT_END
        merged_raw: Dict[str, Dict[str, Any]] = {}
        for r in ended_rows:
            if _is_22nd_row(r) and r.get("petitId"):
                merged_raw[r["petitId"]] = r
        for r in ongoing_rows:
            if r.get("petitId"):
                merged_raw[r["petitId"]] = r
        for r in formatn_rows:
            if _is_22nd_row(r) and r.get("petitId"):
                merged_raw[r["petitId"]] = r
        for r in referred_rows:
            if _is_22nd_row(r) and r.get("petitId"):
                merged_raw[r["petitId"]] = r

        status_by_bill_id: Dict[str, Dict[str, Any]] = {}
        try:
            status_by_bill_id = fetch_status_rows(client, max_pages=6)
        except Exception as exc:
            print(f"[petitions] /api/status 보강 건너뜀: {exc}")

        judge_by_bill_id: Dict[str, Dict[str, Any]] = {}
        processed_by_bill_id: Dict[str, Dict[str, Any]] = {}
        key = api_key if api_key is not None else os.getenv("ASSEMBLY_API_KEY", "")
        if key and key != "your_assembly_api_key_here":
            try:
                for row in fetch_open_api_rows(client, OPEN_API_PETITION_JUDGE, key, {"ERACO": "제22대"}, max_pages=10):
                    if row.get("PTT_KIND") == "국민동의" and row.get("PTT_ID"):
                        judge_by_bill_id[str(row["PTT_ID"]).strip()] = row
                for row in fetch_open_api_rows(client, OPEN_API_PETITION_PROCESSED, key, {"AGE": "22"}, max_pages=5):
                    if row.get("BILL_ID"):
                        processed_by_bill_id[str(row["BILL_ID"]).strip()] = row
            except Exception as exc:
                print(f"[petitions] Open API 보강 건너뜀: {exc}")

        normalized: List[Dict[str, Any]] = []
        for raw in merged_raw.values():
            item = normalize_petition(
                raw,
                as_of_date=as_of,
                status_by_bill_id=status_by_bill_id,
                judge_by_bill_id=judge_by_bill_id,
                processed_by_bill_id=processed_by_bill_id,
                bills_by_no=bills_by_no,
                bills_by_name=bills_by_name,
            )
            if item is not None:
                normalized.append(item)

        return build_payload(normalized, as_of_date=as_of)
    finally:
        if owns_client:
            client.close()


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="국회 국민동의청원 수집 및 JSON 내보내기")
    parser.add_argument("--out", default=str(DEFAULT_OUTPUT_PATH), help="출력 JSON 경로")
    parser.add_argument("--bills", default=str(DEFAULT_BILLS_PATH), help="법안 매칭용 bills.json 경로")
    parser.add_argument("--ended-pages", type=int, default=3, help="만료 폐기 청원 수집 페이지 수 (페이지당 100건)")
    args = parser.parse_args(argv)

    payload = collect_petitions(
        bills_path=Path(args.bills),
        ended_pages=args.ended_pages,
    )
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    counts = payload["counts"]
    print(
        f"[petitions] wrote {out_path} — total={counts['total']} "
        f"(ongoing={counts['ongoing']}, ended={counts['ended']}, linked_bills={counts['linked_bills']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
