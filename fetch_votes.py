"""
국회의원·본회의 표결 수집 클라이언트 (열린국회정보 Open API)

서비스 코드:
- nwvrqwxyaytdsfvhu : 국회의원 정보 (현역 의원 전체)
- nzmimeepazxkubdpn : 국회의원 발의법률안 (PROC_RESULT 필터로 가결 의안 조회)
- nojepdqqaweusdfbi : 국회의원 본회의 표결정보 (BILL_ID + AGE 필수)
- ncocpgfiaoituanbr : 의안별 표결현황 (본회의 표결 원기록, 의안번호 검색 가능)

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
VOTE_BILLS_SERVICE = "ncocpgfiaoituanbr"  # 의안별 표결현황 (본회의 표결 원기록)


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
        if result.get("CODE") == "INFO-200":  # 데이터 없음
            return []
        raise RuntimeError(f"국회 API 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
    return data[service][1].get("row", [])


def get_member_extras() -> Dict[str, Dict[str, str]]:
    """국회 의원검색 포털에서 의원 사진·프로필 URL을 가져온다. (Open API에 없는 정보)"""
    try:
        response = httpx.post(
            "https://open.assembly.go.kr/portal/assm/search/searchAssmMemberSch.do",
            data={"page": 1, "rows": 400},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=30.0,
        )
        response.raise_for_status()
        return {
            r["monaCd"]: {
                "photo_url": r.get("deptImgUrl") or "",
                "profile_url": r.get("linkUrl") or "",
            }
            for r in response.json().get("data", [])
            if r.get("monaCd")
        }
    except Exception as exc:
        print(f"⚠️ 의원 사진 정보 조회 실패 (사진 없이 진행): {exc}")
        return {}


def get_members(page_size: int = 300, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """현역 국회의원 목록을 조회합니다. (22대 기준 299명, 사진·프로필 링크 포함)"""
    rows = _get_rows(MEMBERS_SERVICE, {"pIndex": 1, "pSize": page_size}, api_key)
    extras = get_member_extras()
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
            "photo_url": extras.get(r["MONA_CD"], {}).get("photo_url", ""),
            "profile_url": extras.get(r["MONA_CD"], {}).get("profile_url", ""),
        }
        for r in rows
        if r.get("MONA_CD")
    ]


FORMER_SERVICE = "nfzegpkvaclgtscxt"  # 역대 국회의원 의원이력 (재직자 미포함)
DEPARTED_INFO_API = "npffdutiapkzbfyvr"  # 역대 국회의원 인적사항 (ENG_NM 포함)
UNIT_CD_22 = "100022"  # 제22대 경력대수코드


def get_former_members(api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """22대에서 이탈한 의원(사퇴·제명·상실·승계 후보 등)의 이력을 조회합니다.

    '역대 국회의원 의원이력' API는 재직자를 제외하고 반환하므로, 현역 목록과 합치면
    22대에서 한 번이라도 의원이었던 사람 전원이 됩니다.
    """
    rows_all: List[Dict[str, Any]] = []
    page = 1
    while True:
        rows = _get_rows(
            FORMER_SERVICE,
            {"pIndex": page, "pSize": 100, "PROFILE_UNIT_CD": UNIT_CD_22},
            api_key,
        )
        rows_all += rows
        if len(rows) < 100:
            break
        page += 1

    PARTY_KEYWORDS = (
        "더불어민주당", "더불어민주연합", "국민의힘", "국민의미래", "조국혁신당",
        "개혁신당", "진보당", "기본소득당", "사회민주당", "무소속",
    )


_FORMER_PARTY_KEYWORDS = (
    "더불어민주당", "더불어민주연합", "국민의힘", "국민의미래", "조국혁신당",
    "개혁신당", "진보당", "기본소득당", "사회민주당", "무소속",
)


def parse_former_member_row(
    row: Dict[str, Any],
    latest_vote_parties: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """역대 국회의원 의원이력 1행을 의원 스키마로 변환한다.

    PROFILE_SJ("제22대 더불어민주연합 비례대표")에서 원문 정당 문자열을 먼저
    제거해 지역구(`orig_nm`)를 추출한 뒤, 실제 22대 표결 이력 정당이나
    본정당 정규화(`국민의미래`→`국민의힘`, `더불어민주연합`→`더불어민주당`)를 적용한다.
    """
    from db import normalize_party

    sj = row.get("PROFILE_SJ") or ""
    raw_party = next((p for p in _FORMER_PARTY_KEYWORDS if p in sj), "무소속")
    region = sj.replace("제22대", "").replace(raw_party, "").strip() or "비례대표"
    mona_cd = row["MONA_CD"]
    resolved_party = (latest_vote_parties or {}).get(mona_cd) or normalize_party(raw_party)
    return {
        "mona_cd": mona_cd,
        "hg_nm": row.get("HG_NM"),
        "poly_nm": resolved_party,
        "orig_nm": region,
        "elect_gbn_nm": "비례대표" if "비례대표" in sj else "지역구",
        "units": row.get("PROFILE_UNIT_NM") or "제22대",
        "status": "이탈",
        "active_period": row.get("FRTO_DATE"),
    }


def get_former_members_from_rows(
    rows_all: List[Dict[str, Any]],
    latest_vote_parties: Optional[Dict[str, str]] = None,
) -> List[Dict[str, Any]]:
    return [parse_former_member_row(r, latest_vote_parties=latest_vote_parties) for r in rows_all]


def get_former_members(
    api_key: Optional[str] = None,
    latest_vote_parties: Optional[Dict[str, str]] = None,
) -> List[Dict[str, Any]]:
    """22대에서 이탈한 의원(사퇴·제명·상실·승계 후보 등)의 이력을 조회합니다.

    '역대 국회의원 의원이력' API는 재직자를 제외하고 반환하므로, 현역 목록과 합치면
    22대에서 한 번이라도 의원이었던 사람 전원이 됩니다.
    """
    rows_all: List[Dict[str, Any]] = []
    page = 1
    while True:
        rows = _get_rows(
            FORMER_SERVICE,
            {"pIndex": page, "pSize": 100, "PROFILE_UNIT_CD": UNIT_CD_22},
            api_key,
        )
        rows_all += rows
        if len(rows) < 100:
            break
        page += 1

    return get_former_members_from_rows(rows_all, latest_vote_parties=latest_vote_parties)


def get_departed_photo_extras(api_key: Optional[str] = None) -> Dict[str, Dict[str, str]]:
    """이탈 의원의 공식 사진·프로필 URL을 확보한다 (CKCZ-71).

    포털 의원검색(searchAssmMemberSch.do)은 현역만 제공하므로:
    1. 역대 인적사항 API(DEPARTED_INFO_API)의 ENG_NM으로 국회 홈 프로필
       경로(www.assembly.go.kr/members/22nd/{ENG_NM})를 만든다.
    2. 이탈 의원 사진은 MONA_CD 기반 고정 경로
       (/static/portal/img/openassm/{MONA_CD}.jpg)로 제공되므로,
       실제 이미지로 응답하는 경우에만 photo_url을 채운다.
    """
    extras: Dict[str, Dict[str, str]] = {}
    eng_nms: Dict[str, str] = {}
    page = 1
    while True:
        rows = _get_rows(
            DEPARTED_INFO_API,
            {"pIndex": page, "pSize": 100, "UNIT_CD": UNIT_CD_22},
            api_key,
        )
        eng_nms.update({r["MONA_CD"]: (r.get("ENG_NM") or "") for r in rows if r.get("MONA_CD")})
        if len(rows) < 100:
            break
        page += 1

    with httpx.Client(timeout=30.0, headers={"User-Agent": "Mozilla/5.0"}, follow_redirects=True) as client:
        for mona_cd, eng_nm in eng_nms.items():
            item: Dict[str, str] = {}
            if eng_nm:
                item["profile_url"] = f"https://www.assembly.go.kr/members/22nd/{eng_nm.replace(' ', '')}"
            photo_url = f"https://www.assembly.go.kr/static/portal/img/openassm/{mona_cd}.jpg"
            try:
                response = client.get(photo_url)
                if response.status_code == 200 and response.headers.get("content-type", "").startswith("image"):
                    item["photo_url"] = photo_url
            except Exception as exc:
                print(f"⚠️ 이탈 의원 사진 확인 실패 ({mona_cd}): {exc}")
            if item:
                extras[mona_cd] = item
    return extras


def get_recent_passed_bills(limit: int = 5, age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """본회의를 통과한 최근 의안을 처리일 역순으로 조회합니다."""
    found = get_all_passed_bills(age=age, api_key=api_key)
    return found[:limit]


def get_all_passed_bills(age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """가결 의안 전체를 페이지네이션으로 수집해 처리일 역순으로 반환합니다."""
    found: List[Dict[str, Any]] = []
    for proc_result in ("원안가결", "수정가결"):
        page = 1
        while True:
            rows = _get_rows(
                BILLS_SERVICE,
                {"pIndex": page, "pSize": 100, "AGE": age, "PROC_RESULT": proc_result},
                api_key,
            )
            found += [r for r in rows if r.get("PROC_DT")]
            if len(rows) < 100:
                break
            page += 1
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
        for r in found
    ]


def map_voted_bill_row(row: Dict[str, Any], age: int = 22) -> Optional[Dict[str, Any]]:
    """의안별 표결현황 응답 1행 → 표결 대상 법안 스키마."""
    bill_id = row.get("BILL_ID")
    if not bill_id:
        return None
    return {
        "bill_id": bill_id,
        "bill_no": row.get("BILL_NO"),
        "bill_name": row.get("BILL_NAME"),
        "age": str(row.get("AGE") or age),
        "proc_result": row.get("PROC_RESULT_CD"),
        "proc_dt": row.get("PROC_DT"),
        "detail_link": row.get("LINK_URL"),
        "bill_kind": row.get("BILL_KIND_CD"),
        "member_total": row.get("MEMBER_TCNT"),
        "vote_total": row.get("VOTE_TCNT"),
    }


def get_voted_bills(age: int = 22, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """본회의 표결이 있었던 의안 전체를 의안별 표결현황 API에서 수집한다 (이슈 #22).

    기존에는 의원 발의법안 API(nzmimeepazxkubdpn)의 가결 목록을 표결 대상으로
    썼기 때문에 정부 제출안·위원장 대안·부결안의 표결이 빠졌다. 표결 원기록
    (ncocpgfiaoituanbr)은 발의 주체와 처리 결과를 가리지 않고 본회의에서
    표결된 의안을 모두 준다.
    """
    found: Dict[str, Dict[str, Any]] = {}
    page = 1
    while True:
        rows = _get_rows(
            VOTE_BILLS_SERVICE,
            {"pIndex": page, "pSize": 100, "AGE": age},
            api_key,
        )
        if not rows:
            break
        for r in rows:
            mapped = map_voted_bill_row(r, age=age)
            if mapped:
                found[mapped["bill_id"]] = mapped
        if len(rows) < 100:
            break
        page += 1
        time.sleep(0.2)
    bills = list(found.values())
    bills.sort(key=lambda b: (b.get("proc_dt") or "", b.get("bill_no") or ""))
    return bills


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


def resolve_vote_bill_id(bill_no: str, proc_dt: str = "", age: int = 22,
                         api_key: Optional[str] = None) -> Optional[str]:
    """본회의 표결 원기록에 등록된 의안ID를 의안번호로 조회한다 (CKCZ-67).

    발의법률안 API의 의안ID로 표결 명단이 조회되지 않는 의안(수정가결로 의결된
    원안 등)은 본회의 표결 시스템에 별도 의안ID로 등록되어 있다. 의안별
    표결현황 API에서 같은 의안번호의 의안ID를 찾아 돌려준다.
    """
    if not bill_no:
        return None
    rows = _get_rows(
        VOTE_BILLS_SERVICE,
        {"pIndex": 1, "pSize": 50, "AGE": age, "BILL_NO": bill_no},
        api_key,
    )
    if not rows:
        return None
    if len(rows) == 1:
        return rows[0]["BILL_ID"]
    # 여러 건이면 처리일이 일치하는 것을 우선한다
    target = (proc_dt or "").replace("-", "")
    for r in rows:
        if (r.get("PROC_DT") or "").replace("-", "") == target:
            return r["BILL_ID"]
    return rows[0]["BILL_ID"]


def run_full_collection() -> Dict[str, int]:
    """의원·이탈 의원 명단과 본회의 표결을 전부 수집한다 (멱등).

    daily-pipeline의 수집 단계(dlt_collect.py)에서 호출한다. 이미 수집한 표결은
    votes.bill_id로 건너뛰므로 매일 돌려도 새 표결만 가져온다.
    """
    from collections import Counter

    from db import get_collected_vote_ids, get_latest_vote_parties, init_vote_tables, save_members, save_vote

    init_vote_tables()

    members = get_members()
    save_members(members)
    print(f"의원 {len(members)}명 조회 -> 저장", flush=True)

    latest_vote_parties = get_latest_vote_parties()
    former = get_former_members(latest_vote_parties=latest_vote_parties)
    departed_extras = get_departed_photo_extras()
    for m in former:
        m.update(departed_extras.get(m["mona_cd"], {}))
    save_members(former, status="이탈")
    photos = sum(1 for m in former if m.get("photo_url"))
    print(f"임기 중 이탈 의원 {len(former)}명 저장 (사진 {photos}명 확보)", flush=True)

    bills = get_voted_bills()
    collected = get_collected_vote_ids()
    saved = skipped = failed = 0
    for i, bill in enumerate(bills, 1):
        if bill["bill_id"] in collected:
            skipped += 1
            continue
        try:
            votes = get_bill_votes(bill["bill_id"])
            if not votes:
                # 원안 의안ID로 명단이 없으면 본회의 표결 원기록(대안) 의안ID로 재시도 (CKCZ-67)
                alt_id = resolve_vote_bill_id(bill.get("bill_no") or "", bill.get("proc_dt") or "")
                if alt_id and alt_id != bill["bill_id"]:
                    votes = get_bill_votes(alt_id)
                    if votes:
                        bill["alt_bill_id"] = alt_id
            if not votes:
                failed += 1
                print(f"[{i}/{len(bills)}] ⚠️ 표결 데이터 없음: {bill['bill_name'][:40]}", flush=True)
                continue
            save_vote(bill, votes)
            saved += 1
            if saved % 25 == 0:
                print(f"[{i}/{len(bills)}] 진행: 저장 {saved} / 건너뜀 {skipped} / 실패 {failed}", flush=True)
        except Exception as exc:
            failed += 1
            print(f"[{i}/{len(bills)}] ❌ {bill['bill_name'][:40]}: {exc}", flush=True)
        time.sleep(0.2)

    print(f"표결 수집 완료 — 저장 {saved} / 건너뜀 {skipped} / 실패 {failed} (대상 {len(bills)}건)", flush=True)
    return {"saved": saved, "skipped": skipped, "failed": failed, "targets": len(bills)}


if __name__ == "__main__":
    import sys
    from collections import Counter

    from db import init_vote_tables, save_members, save_vote

    init_vote_tables()
    full = len(sys.argv) > 1 and sys.argv[1] == "all"

    if full:
        run_full_collection()
    else:
        members = get_members()
        save_members(members[:10])
        print(f"의원 {len(members)}명 조회 -> 10명 저장", flush=True)
        for bill in get_recent_passed_bills(limit=5):
            try:
                votes = get_bill_votes(bill["bill_id"])
                if not votes:
                    continue
                save_vote(bill, votes)
                cnt = Counter(v["result_vote"] for v in votes)
                print(f"표결 저장: [{bill['proc_dt']}] {bill['bill_name'][:40]} {dict(cnt)}", flush=True)
            except Exception as exc:
                print(f"❌ {bill['bill_name'][:40]}: {exc}", flush=True)
            time.sleep(0.2)
