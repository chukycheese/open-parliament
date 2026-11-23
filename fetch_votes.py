"""
국회의원·본회의 표결 수집 클라이언트 (열린국회정보 Open API)

서비스 코드:
- nwvrqwxyaytdsfvhu : 국회의원 정보 (현역 의원 전체)
- nzmimeepazxkubdpn : 국회의원 발의법률안 (PROC_RESULT 필터로 가결 의안 조회)
- nojepdqqaweusdfbi : 국회의원 본회의 표결정보 (BILL_ID + AGE 필수)

표결 결과 구분(RESULT_VOTE_MOD): 찬성 / 반대 / 기권 / 불참
- 매 표결마다 현역 의원 전원이 행으로 반환되므로, '불참'은 API가 직접 제공합니다.
"""
import os
import time
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE_URL = "https://open.assembly.go.kr/portal/openapi"
MEMBERS_SERVICE = "nwvrqwxyaytdsfvhu"
BILLS_SERVICE = "nzmimeepazxkubdpn"
VOTES_SERVICE = "nojepdqqaweusdfbi"


def _get_rows(service: str, params: Dict[str, Any], api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key:
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")
    response = httpx.get(
        f"{BASE_URL}/{service}",
        params={"KEY": key, "Type": "json", **params},
        timeout=30.0,
    )
    response.raise_for_status()
    data = response.json()
    if service not in data:
        result = data.get("RESULT", {})
        raise RuntimeError(f"국회 API 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
    return data[service][1].get("row", [])


def get_members(page_size: int = 300, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """현역 국회의원 목록을 조회합니다. (22대 기준 299명)"""
    rows = _get_rows(MEMBERS_SERVICE, {"pIndex": 1, "pSize": page_size}, api_key)
    return [
        {
            "mona_cd": r["MONA_CD"],
            "hg_nm": r.get("HG_NM"),
            "poly_nm": r.get("POLY_NM"),
            "orig_nm": r.get("ORIG_NM"),
            "elect_gbn_nm": r.get("ELECT_GBN_NM"),
            "cmits": r.get("CMITS"),
            "reele_gbn_nm": r.get("REELE_GBN_NM"),
            "sex_gbn_nm": r.get("SEX_GBN_NM"),
            "units": r.get("UNITS"),
        }
        for r in rows
        if r.get("MONA_CD")
    ]


def get_recent_passed_bills(limit: int = 5, age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """본회의를 통과한 최근 의안을 처리일 역순으로 조회합니다."""
    found: List[Dict[str, Any]] = []
    for proc_result in ("원안가결", "수정가결"):
        rows = _get_rows(
            BILLS_SERVICE,
            {"pIndex": 1, "pSize": 100, "AGE": age, "PROC_RESULT": proc_result},
            api_key,
        )
        found += [r for r in rows if r.get("PROC_DT")]
        time.sleep(0.2)
    found.sort(key=lambda r: r["PROC_DT"], reverse=True)
    return [
        {
            "bill_id": r["BILL_ID"],
            "bill_no": r.get("BILL_NO"),
            "bill_name": r.get("BILL_NAME"),
            "age": str(age),
            "proc_result": r.get("PROC_RESULT"),
            "proc_dt": r.get("PROC_DT"),
            "detail_link": r.get("DETAIL_LINK"),
        }
        for r in found[:limit]
    ]


def get_bill_votes(bill_id: str, age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """의안 1건의 의원별 표결 명단을 조회합니다. (현역 의원 전원: 찬성/반대/기권/불참)"""
    rows = _get_rows(
        VOTES_SERVICE,
        {"pIndex": 1, "pSize": 400, "BILL_ID": bill_id, "AGE": str(age)},
        api_key,
    )
    return [
        {
            "bill_id": r["BILL_ID"],
            "mona_cd": r.get("MONA_CD"),
            "hg_nm": r.get("HG_NM"),
            "poly_nm": r.get("POLY_NM"),
            "result_vote": r.get("RESULT_VOTE_MOD"),
            "vote_date": r.get("VOTE_DATE"),
        }
        for r in rows
    ]


if __name__ == "__main__":
    from collections import Counter

    from db import init_vote_tables, save_members, save_vote

    init_vote_tables()

    members = get_members()
    save_members(members[:10])  # 스파이크: 의원 10명
    print(f"의원 {len(members)}명 조회 -> 10명 저장")

    bills = get_recent_passed_bills(limit=5)
    for bill in bills:
        votes = get_bill_votes(bill["bill_id"])
        save_vote(bill, votes)
        cnt = Counter(v["result_vote"] for v in votes)
        print(f"표결 저장: [{bill['proc_dt']}] {bill['bill_name'][:40]} {dict(cnt)}")
        time.sleep(0.2)