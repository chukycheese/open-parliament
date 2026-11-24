"""
22대 전체 의안 발의자 매핑 수집 (열린국회정보 Open API)

- nzmimeepazxkubdpn : 국회의원 발의법률안 목록. 한 행에 발의 정보가 모두 있어
  공동발의자 팝업(likms)을 스크래핑할 필요가 없다:
  * RST_MONA_CD / RST_PROPOSER   : 대표발의자
  * PUBL_MONA_CD / PUBL_PROPOSER : 공동발의자 목록 (쉼표 구분)
- 목록 전체(약 18,000건)를 bills.db의 assembly_bills + bill_proposers에 저장.

실행: uv run python fetch_proposers.py
멱등 — 재실행해도 무해하다.
"""
import sys
import time
from typing import Any, Dict, List

from fetch_votes import BILLS_SERVICE, _get_rows
from db import init_vote_tables, save_assembly_bills, save_bill_proposers


def _split(value: str | None) -> List[str]:
    return [p.strip() for p in (value or "").split(",") if p.strip()]


def collect_proposers() -> None:
    page = 1
    total_bills = 0
    total_rows = 0
    while True:
        rows = _get_rows(BILLS_SERVICE, {"pIndex": page, "pSize": 100, "AGE": 22})
        if not rows:
            break

        registry: List[Dict[str, Any]] = []
        mappings: List[Dict[str, str]] = []
        for r in rows:
            registry.append({
                "bill_id": r.get("BILL_ID"),
                "bill_name": r.get("BILL_NAME"),
                "bill_no": r.get("BILL_NO"),
                "age": r.get("AGE"),
                "propose_dt": r.get("PROPOSE_DT"),
                "proc_result": r.get("PROC_RESULT"),
                "proc_dt": r.get("PROC_DT"),
                "committee": r.get("COMMITTEE"),
                "detail_link": r.get("DETAIL_LINK"),
            })
            rst_code = (r.get("RST_MONA_CD") or "").strip()
            if rst_code:
                mappings.append({
                    "bill_id": r.get("BILL_ID"),
                    "mona_cd": rst_code,
                    "hg_nm": (r.get("RST_PROPOSER") or "").strip(),
                    "role": "대표발의",
                })
            codes = _split(r.get("PUBL_MONA_CD"))
            names = _split(r.get("PUBL_PROPOSER"))
            for i, code in enumerate(codes):
                mappings.append({
                    "bill_id": r.get("BILL_ID"),
                    "mona_cd": code,
                    "hg_nm": names[i] if i < len(names) else "",
                    "role": "공동발의",
                })

        save_assembly_bills(registry)
        save_bill_proposers(mappings)
        total_bills += len(registry)
        total_rows += len(mappings)
        print(f"page {page}: 누적 의안 {total_bills}, 발의자 행 {total_rows}", flush=True)
        if len(rows) < 100:
            break
        page += 1
        time.sleep(0.3)  # API 예의상 대기

    print(f"완료: 의안 {total_bills}건, 발의자 매핑 {total_rows}행", flush=True)


if __name__ == "__main__":
    init_vote_tables()
    collect_proposers()
