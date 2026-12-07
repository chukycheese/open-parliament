"""
예산·결산(예결산) 수집 클라이언트 — 이슈 #81

22대 국회의 예산안·기금운용계획안·추가경정예산안·결산 안건을 모아
`bills.db`의 `budget_items` 테이블에 적재한다. 웹 `/budget` 탭은
`export_json.export_budget()`이 이 테이블에서 만든 `web/data/budget.json`을 읽는다.

수집 경로 두 가지
1) 의정활동 통합현황(웹) — `searchPrcItmPrcBdg.do`
   본회의에서 처리된 예산안·결산 목록을 인증키 없이 돌려준다. 예결위 회부·상정·의결일,
   본회의 상정·의결일, 찬성·반대·기권 수, 의안 원문 링크가 모두 들어 있다.
   `TYPE` 인자(예산안/결산)별로 페이지를 넘겨 전체를 받는다. 이 경로를 기본으로 쓴다.
2) 열린국회정보 Open API (ASSEMBLY_API_KEY가 있을 때 보강)
   - `nzgjnvnraowulzqwl` 본회의 처리안건_예산안 (AGE 필수)
   - `nkalemivaqmoibxro` 본회의 처리안건_결산 (AGE 필수)
   - `BUDGETJUDGE` 예결산 심사정보 (ERACO, BILL_ID)
   세 서비스 모두 2026-12-07 현재 `KEY=sample`을 거부(ERROR-290)하므로 키 없이 호출할 수
   없다. 따라서 API 결과는 웹 경로로 받은 행에 **덮어쓰지 않고 빈 칸만 채우는** 보강용으로
   쓴다(예: 예결위 의결일이 웹 목록에서 비어 있는 2027년도 예산안).
   ※ 서비스 코드는 2026-10-29 실측 목록(assembly.datapopcorn.ai, 샘플 키로 전 API 조회)과
     열린국회정보 Open API 상세 페이지로 확인했다. 흔히 알려진 `nbslryaradshbpbpm`(기타),
     `nwbpacrgavhjryiph`(법률안)는 예산안·결산이 아니다.

표결 연결
- 예산안·결산은 `bills`(의원 발의법률안 카탈로그)에 없지만, 본회의 표결 원기록
  (`ncocpgfiaoituanbr`, fetch_votes.py)에는 의안번호와 함께 들어온다. 의안번호(bill_no)를
  열쇠로 `votes`/`member_votes`와 이어 `/votes/{bill_id}/` 상세로 보낼 수 있게 한다.
  (`build_vote_map`, `attach_votes`)
"""
from __future__ import annotations

import os
import re
import sqlite3
import sys
import time
from typing import Any, Dict, Iterable, List, Optional

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

AGE = 22
ERACO = "제22대"

API_BASE = "https://open.assembly.go.kr/portal/openapi"
API_BUDGET_JUDGE = "BUDGETJUDGE"            # 예결산 심사정보 (ERACO, BILL_ID)
API_PLENARY_BUDGET = "nzgjnvnraowulzqwl"    # 본회의 처리안건_예산안 (AGE)
API_PLENARY_SETTLEMENT = "nkalemivaqmoibxro"  # 본회의 처리안건_결산 (AGE)

PORTAL_BASE = "https://open.assembly.go.kr/portal/bpm/prc"
PORTAL_PAGE = f"{PORTAL_BASE}/prcMstPage.do"
PORTAL_BUDGET = f"{PORTAL_BASE}/searchPrcItmPrcBdg.do"
PORTAL_UA = "Mozilla/5.0 (compatible; open-parliament/1.0; +https://open-parliament.inkstone.workers.dev)"

# 구분(웹 필터) — 의안명으로 판별한다.
KIND_BUDGET = "본예산"
KIND_SUPPLEMENTARY = "추경"
KIND_FUND = "기금"
KIND_SETTLEMENT = "결산"
KIND_CEILING = "한도액"
KINDS = (KIND_BUDGET, KIND_SUPPLEMENTARY, KIND_FUND, KIND_SETTLEMENT, KIND_CEILING)


def _pick(row: Dict[str, Any], *names: str) -> Any:
    """Open API(대문자)·웹 JSON(camelCase) 응답에서 같은 뜻의 필드를 찾아 돌려준다."""
    for name in names:
        if name in row and row[name] not in ("", None):
            return row[name]
    lowered = {str(k).lower(): v for k, v in row.items()}
    for name in names:
        value = lowered.get(name.lower())
        if value not in ("", None):
            return value
    return None


def normalize_date(value: Any) -> Optional[str]:
    """'2026.12.02' · '2026/12/02' · '20261202' · '2026-12-02' → '2026-12-02'."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    digits = re.sub(r"\D", "", text)
    if len(digits) == 8:
        return f"{digits[:4]}-{digits[4:6]}-{digits[6:]}"
    return None


def to_int(value: Any) -> Optional[int]:
    if value is None:
        return None
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    try:
        return int(float(text))
    except ValueError:
        return None


def fiscal_year(bill_name: str) -> Optional[int]:
    """의안명 앞의 회계연도(2027년도 등)를 뽑는다. 없으면 None."""
    match = re.search(r"(\d{4})\s*(?:년도|회계연도)", bill_name or "")
    return int(match.group(1)) if match else None


def classify_kind(bill_name: str, bill_kind: str = "") -> str:
    """의안명으로 구분을 나눈다 — 본예산 / 추경 / 기금 / 결산 / 한도액."""
    name = bill_name or ""
    if "결산" in name or (bill_kind or "") == "결산":
        return KIND_SETTLEMENT
    if "추가경정" in name:
        return KIND_SUPPLEMENTARY
    if "기금운용" in name:
        return KIND_FUND
    if "한도액" in name:
        return KIND_CEILING
    return KIND_BUDGET


def proposer_from_name(bill_name: str) -> str:
    """'2027년도 예산안(정부)' → '정부'."""
    match = re.search(r"\(([^()]+)\)\s*$", bill_name or "")
    return match.group(1).strip() if match else ""


def era_to_age(value: Any) -> Optional[str]:
    """'제22대' → '22'. 대수가 없으면 None."""
    if value is None:
        return None
    match = re.search(r"(\d{1,2})", str(value))
    return match.group(1) if match else None


def normalize_row(row: Dict[str, Any], source: str = "portal") -> Optional[Dict[str, Any]]:
    """Open API 행과 웹 목록 행을 같은 모양으로 바꾼다.

    웹 목록은 예결위 심사 단계와 본회의 단계를 한 행에, BUDGETJUDGE는 심사 단계만
    담는다. 두 쪽을 같은 스키마로 옮겨 의안번호로 합친다.
    """
    bill_name = _pick(row, "BILL_NAME", "BILL_NM", "billName") or ""
    bill_no = _pick(row, "BILL_NO", "billNo")
    bill_id = _pick(row, "BILL_ID", "billId")
    if not bill_name or not (bill_no or bill_id):
        return None
    bill_kind = _pick(row, "BILL_KIND", "billKind") or ""
    if not bill_kind:
        bill_kind = "결산" if "결산" in bill_name else "예산안"
    key = str(bill_no or bill_id)
    return {
        "key": key,
        "bill_no": str(bill_no) if bill_no else None,
        "bill_id": str(bill_id) if bill_id else None,
        "bill_name": bill_name,
        "age": _pick(row, "AGE", "age") or era_to_age(_pick(row, "ERACO")) or str(AGE),
        "bill_kind": bill_kind,
        "kind": classify_kind(bill_name, bill_kind),
        "fiscal_year": fiscal_year(bill_name),
        "proposer": proposer_from_name(bill_name),
        "committee": _pick(row, "BDG_CMIT_NM", "COMMITTEE_NM", "committeeNm") or "예산결산특별위원회",
        "propose_dt": normalize_date(_pick(row, "PROPOSE_DT", "PPSL_DT", "proposeDt")),
        "judge_submit_dt": normalize_date(_pick(row, "BDG_CMMT_DT", "bdgSubmitDt")),
        "judge_present_dt": normalize_date(_pick(row, "BDG_PRSNT_DT", "bdgPresentDt")),
        "judge_resolve_dt": normalize_date(_pick(row, "BDG_RSLN_DT", "bdgProcDt")),
        "plenary_present_dt": normalize_date(_pick(row, "RGS_PRESENT_DT", "rgsPresentDt")),
        "plenary_resolve_dt": normalize_date(_pick(row, "RGS_PROC_DT", "rgsProcDt")),
        "proc_result": _pick(row, "PROC_RESULT_CD", "BDG_PROC_RSLT", "procResultCd"),
        "vote_total": to_int(_pick(row, "VOTE_TCNT", "voteTcnt")),
        "vote_yes": to_int(_pick(row, "YES_TCNT", "yesTcnt")),
        "vote_no": to_int(_pick(row, "NO_TCNT", "noTcnt")),
        "vote_abstain": to_int(_pick(row, "BLANK_TCNT", "blankTcnt")),
        "link_url": _pick(row, "LINK_URL", "HWP_URL", "linkUrl"),
        "source": source,
    }


# ─────────────────────────── 의정활동 통합현황(웹) ───────────────────────────


def fetch_portal_items(client: Optional[httpx.Client] = None, page_delay: float = 0.4) -> List[Dict[str, Any]]:
    """본회의에서 처리된 예산안·결산 목록을 인증키 없이 받는다.

    `searchPrcItmPrcBdg.do`는 본회의 처리안건 화면(의정활동 통합현황)이 쓰는 조회
    주소로, billKind(예산안/결산)마다 전체 연도의 처리 결과를 페이지로 돌려준다.
    22대가 아닌 행(제21대 등)도 섞여 오므로 age로 걸러 쓴다.
    """
    own = client is None
    client = client or httpx.Client(
        headers={"User-Agent": PORTAL_UA, "Referer": PORTAL_PAGE, "X-Requested-With": "XMLHttpRequest"},
        timeout=40.0,
    )
    rows: List[Dict[str, Any]] = []
    try:
        client.get(PORTAL_PAGE)  # 세션 쿠키 확보
        for bill_kind in ("예산안", "결산"):
            page = 1
            pages = 1
            while page <= pages:
                response = client.post(
                    PORTAL_BUDGET,
                    data={
                        "page": str(page),
                        "rows": "100",
                        "currentDate": "10",
                        "gubunId": "PB",
                        "gubun": "BDG",
                        "excelNm": "",
                        "billKind": bill_kind,
                        "procResultCd": "",
                        "frRgsProcDt": "",
                        "toRgsProcDt": "",
                        "billName": "",
                    },
                )
                response.raise_for_status()
                payload = response.json()
                rows.extend(payload.get("data") or [])
                pages = int(payload.get("pages") or 1)
                page += 1
                if page <= pages:
                    time.sleep(page_delay)
    finally:
        if own:
            client.close()
    return rows


# ─────────────────────────── 열린국회정보 Open API ───────────────────────────


def _api_rows(service: str, params: Dict[str, Any], api_key: str) -> List[Dict[str, Any]]:
    response = httpx.get(
        f"{API_BASE}/{service}",
        params={"KEY": api_key, "Type": "json", **params},
        timeout=30.0,
    )
    response.raise_for_status()
    payload = response.json()
    if service not in payload:
        result = payload.get("RESULT", {})
        if result.get("CODE") in ("INFO-200", "DATA-000"):  # 데이터 없음
            return []
        raise RuntimeError(f"국회 API 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
    return payload[service][1].get("row", [])


def fetch_api_items(api_key: Optional[str] = None, page_size: int = 100) -> List[Dict[str, Any]]:
    """본회의 처리안건_예산안·결산과 예결산 심사정보를 Open API로 받는다.

    키가 없거나 호출이 거부되면 빈 목록을 돌려준다(웹 경로 수집은 계속된다).
    """
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key:
        return []
    rows: List[Dict[str, Any]] = []
    for service in (API_PLENARY_BUDGET, API_PLENARY_SETTLEMENT):
        page = 1
        while True:
            batch = _api_rows(service, {"pIndex": page, "pSize": page_size, "AGE": AGE}, key)
            rows.extend(batch)
            if len(batch) < page_size:
                break
            page += 1
            time.sleep(0.2)
    # 예결산 심사정보 — 예결위 회부·상정·의결일 (ERACO로 대수 필터)
    page = 1
    while True:
        batch = _api_rows(API_BUDGET_JUDGE, {"pIndex": page, "pSize": page_size, "ERACO": ERACO}, key)
        rows.extend(batch)
        if len(batch) < page_size:
            break
        page += 1
        time.sleep(0.2)
    return rows


# ─────────────────────────── 표결 연결 ───────────────────────────


def build_vote_map(vote_rows: Iterable[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """표결 목록을 의안번호 → 표결 행으로 색인한다.

    의안번호가 같은 표결이 여러 번(수정안 등) 있으면 처리일이 늦은 쪽을 남긴다.
    """
    found: Dict[str, Dict[str, Any]] = {}
    for row in vote_rows:
        bill_no = str(row.get("bill_no") or "").strip()
        if not bill_no:
            continue
        prev = found.get(bill_no)
        if prev is None or str(row.get("proc_dt") or "") >= str(prev.get("proc_dt") or ""):
            found[bill_no] = row
    return found


def attach_votes(items: Iterable[Dict[str, Any]], vote_rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """예산·결산 항목에 표결 상세(/votes/{bill_id}/) 링크와 집계를 붙인다.

    본회의 표결 원기록(의안별 표결현황)의 의안ID·찬반 수가 있으면 그 값을 쓰고,
    없으면 웹 목록이 준 찬반 수를 그대로 둔다.
    """
    vote_by_no = build_vote_map(vote_rows)
    joined: List[Dict[str, Any]] = []
    for item in items:
        row = dict(item)
        vote = vote_by_no.get(str(item.get("bill_no") or ""))
        if vote:
            row["vote_bill_id"] = vote.get("bill_id")
            row["vote_date"] = vote.get("vote_date")
            for src, dst in (
                ("yes_cnt", "vote_yes"),
                ("no_cnt", "vote_no"),
                ("abstain_cnt", "vote_abstain"),
                ("total_cnt", "vote_total"),
            ):
                if vote.get(src) is not None:
                    row[dst] = vote.get(src)
        joined.append(row)
    return joined


# ─────────────────────────── 저장 ───────────────────────────

COLUMNS = (
    "key", "bill_no", "bill_id", "bill_name", "age", "bill_kind", "kind", "fiscal_year",
    "proposer", "committee", "propose_dt", "judge_submit_dt", "judge_present_dt",
    "judge_resolve_dt", "plenary_present_dt", "plenary_resolve_dt", "proc_result",
    "vote_total", "vote_yes", "vote_no", "vote_abstain", "link_url", "source",
)


def init_budget_tables(db_path: Optional[str] = None) -> None:
    from db import DB_PATH

    conn = sqlite3.connect(db_path or DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS budget_items (
            key TEXT PRIMARY KEY,
            bill_no TEXT,
            bill_id TEXT,
            bill_name TEXT,
            age TEXT,
            bill_kind TEXT,
            kind TEXT,
            fiscal_year INTEGER,
            proposer TEXT,
            committee TEXT,
            propose_dt TEXT,
            judge_submit_dt TEXT,
            judge_present_dt TEXT,
            judge_resolve_dt TEXT,
            plenary_present_dt TEXT,
            plenary_resolve_dt TEXT,
            proc_result TEXT,
            vote_total INTEGER,
            vote_yes INTEGER,
            vote_no INTEGER,
            vote_abstain INTEGER,
            link_url TEXT,
            source TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.commit()
    conn.close()


def save_items(items: Iterable[Dict[str, Any]], db_path: Optional[str] = None) -> int:
    """항목을 키(의안번호)로 합쳐 저장한다. 이미 있는 값은 지우지 않고 빈 칸만 채운다."""
    from db import DB_PATH

    path = db_path or DB_PATH
    init_budget_tables(path)
    conn = sqlite3.connect(path)
    try:
        existing = {
            row[0]: dict(zip([c[1] for c in conn.execute("PRAGMA table_info(budget_items)")], row))
            for row in conn.execute("SELECT * FROM budget_items")
        }
    except sqlite3.OperationalError:
        existing = {}

    merged: Dict[str, Dict[str, Any]] = {}
    for item in items:
        key = str(item.get("key") or item.get("bill_no") or item.get("bill_id") or "").strip()
        if not key:
            continue
        target = dict(merged.get(key) or existing.get(key) or {})
        for column in COLUMNS:
            value = item.get(column)
            if value in (None, ""):
                continue
            if column == "source" or target.get(column) in (None, ""):
                target[column] = value
        target["key"] = key
        merged[key] = target

    placeholders = ", ".join("?" for _ in COLUMNS)
    assignments = ", ".join(f"{c}=excluded.{c}" for c in COLUMNS if c != "key")
    conn.executemany(
        f"INSERT INTO budget_items ({', '.join(COLUMNS)}) VALUES ({placeholders}) "
        f"ON CONFLICT(key) DO UPDATE SET {assignments}, updated_at=CURRENT_TIMESTAMP",
        [tuple(row.get(c) for c in COLUMNS) for row in merged.values()],
    )
    conn.commit()
    conn.close()
    return len(merged)


def collect(db_path: Optional[str] = None) -> Dict[str, int]:
    """웹 목록(기본) → Open API(키가 있을 때 보강) → 저장."""
    try:
        portal_rows = fetch_portal_items()
    except Exception as exc:  # noqa: BLE001 - 웹 목록 실패가 파이프라인 전체를 멈추지 않는다
        print(f"⚠️ 예산·결산 웹 목록 수집 실패: {exc}", flush=True)
        portal_rows = []

    items = [r for r in (normalize_row(row, "portal") for row in portal_rows) if r]
    items_22 = [r for r in items if str(r.get("age")) == str(AGE)]
    print(f"예산·결산 웹 목록 {len(items)}건 (22대 {len(items_22)}건)", flush=True)

    api_items: List[Dict[str, Any]] = []
    if os.getenv("ASSEMBLY_API_KEY"):
        try:
            api_items = [
                r for r in (normalize_row(row, "api") for row in fetch_api_items())
                if r and str(r.get("age")) == str(AGE)
            ]
            print(f"예산·결산 Open API {len(api_items)}건 (보강용)", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️ 예산·결산 Open API 보강 실패 (웹 목록으로 계속): {exc}", flush=True)
    else:
        print("ASSEMBLY_API_KEY 없음 — 웹 목록으로만 수집", flush=True)

    saved = save_items(items_22 + api_items, db_path)
    print(f"budget_items 저장 {saved}건", flush=True)
    return {"portal": len(items_22), "api": len(api_items), "saved": saved}


def main() -> int:
    summary = collect()
    return 0 if summary["saved"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
