#!/usr/bin/env python3
"""제22대 국회의원 당선 전 경력 및 고등교육 학력(학교·전공) 수집·정리.

출처:
- 중앙선거관리위원회 선거통계시스템 (info.nec.go.kr):
  - 제22대 국회의원선거(20240410) 지역구 254명 + 비례대표 46명
  - 2026년 재·보궐선거(20260603) 국회의원 당선인 14명
- 열린국회정보 Open API (nwvrqwxyaytdsfvhu / npffdutiapkzbfyvr):
  - 현역 의원 MEM_TITLE([학력]·[경력]) 및 생년월일(동명이인 구분)

실행:
  uv run python fetch_member_profiles.py
  uv run python fetch_member_profiles.py --json-only --db ../bills.db --out web/data/member-profiles.json
"""
import argparse
import html
import json
import os
import re
import sqlite3
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)
load_dotenv(os.path.join(BASE, ".env"))

from member_profile_parser import (  # noqa: E402
    build_member_profile,
    match_nec_to_members,
    normalize_birthdate,
)

DEFAULT_DB = os.path.join(BASE, "bills.db")
DEFAULT_OUT = os.path.join(BASE, "web", "data", "member-profiles.json")

NEC_BASE = "http://info.nec.go.kr"
NEC_CITIES_URL = f"{NEC_BASE}/bizcommon/selectbox/selectbox_cityCodeBySgJson_Old.json"
NEC_REPORT_URL = f"{NEC_BASE}/electioninfo/electionInfo_report.xhtml"
NEC_HEADERS = {"User-Agent": "Mozilla/5.0"}


def init_profile_tables(db_path: str = DEFAULT_DB) -> None:
    conn = sqlite3.connect(db_path)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS member_profiles (
            mona_cd TEXT PRIMARY KEY,
            nec_job TEXT,
            nec_edu_raw TEXT,
            nec_election TEXT,
            education_json TEXT NOT NULL,
            pre_careers_json TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.commit()
    conn.close()


def _strip_tags(cell_html: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", cell_html)
    return re.sub(r"\s+", " ", html.unescape(txt)).strip()


def _parse_nec_table(report_html: str, *, is_pr: bool, election: str, city_name: str = "") -> List[Dict[str, Any]]:
    records: List[Dict[str, Any]] = []
    trs = re.findall(r"<tr[^>]*>(.*?)</tr>", report_html, re.S)
    for tr in trs[1:]:
        cells = [_strip_tags(td) for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
        if len(cells) < 8:
            continue
        name = cells[2].split("(")[0].strip()
        if is_pr:
            party, district = cells[0], "비례대표"
        else:
            party, district = cells[1], f"{city_name} {cells[0]}".strip()
        records.append({
            "election": election,
            "name": name,
            "party": party,
            "district": district,
            "birth": normalize_birthdate(cells[4]),
            "job": cells[5],
            "edu": cells[6],
            "career": cells[7],
        })
    return records


def fetch_nec_elected(election_name: str = "20240410", election_type: str = "2", include_pr: bool = True) -> List[Dict[str, Any]]:
    """중앙선관위 EPEI01 당선인명부를 조회한다."""
    records: List[Dict[str, Any]] = []
    with httpx.Client(headers=NEC_HEADERS, follow_redirects=True, timeout=20.0) as client:
        if include_pr:
            res_pr = client.post(
                NEC_REPORT_URL,
                data={
                    "electionId": "0000000000",
                    "requestURI": "/electioninfo/0000000000/ep/epei01.jsp",
                    "topMenuId": "EP",
                    "secondMenuId": "EPEI01",
                    "menuId": "EPEI01",
                    "statementId": "EPEI01_#91",
                    "oldElectionType": "1",
                    "electionType": election_type,
                    "electionName": election_name,
                    "electionCode": "7",
                    "cityCode": "-1",
                    "proportionalRepresentationCode": "-1",
                },
            )
            res_pr.raise_for_status()
            records.extend(_parse_nec_table(res_pr.text, is_pr=True, election=election_name))

        r_cities = client.get(
            NEC_CITIES_URL,
            params={"electionId": "0000000000", "electionCode": election_name, "subElectionCode": "2"},
        )
        r_cities.raise_for_status()
        cities = (r_cities.json().get("jsonResult") or {}).get("body") or []

        for c in cities:
            res = client.post(
                NEC_REPORT_URL,
                data={
                    "electionId": "0000000000",
                    "requestURI": "/electioninfo/0000000000/ep/epei01.jsp",
                    "topMenuId": "EP",
                    "secondMenuId": "EPEI01",
                    "menuId": "EPEI01",
                    "statementId": "EPEI01_#1",
                    "oldElectionType": "1",
                    "electionType": election_type,
                    "electionName": election_name,
                    "electionCode": "2",
                    "cityCode": str(c["CODE"]),
                    "sggCityCode": "-1",
                },
            )
            res.raise_for_status()
            records.extend(_parse_nec_table(res.text, is_pr=False, election=election_name, city_name=c["NAME"]))

    return records


def fetch_all_nec_records() -> List[Dict[str, Any]]:
    """제22대 총선(20240410) + 2026 재·보궐선거(20260603) 당선인명부 수집."""
    all_records: List[Dict[str, Any]] = []
    for ename, etype, pr in (("20240410", "2", True), ("20260603", "4", False)):
        try:
            rows = fetch_nec_elected(ename, election_type=etype, include_pr=pr)
            print(f"[NEC {ename}] {len(rows)}명 수집", flush=True)
            all_records.extend(rows)
        except Exception as exc:  # noqa: BLE001
            print(f"⚠️ [NEC {ename}] 수집 실패 (계속 진행): {exc}", flush=True)
    return all_records


def fetch_assembly_bio() -> tuple[Dict[str, str], Dict[str, str]]:
    """열린국회정보 Open API에서 MEM_TITLE 및 생년월일(동명이인 구분용) 조회."""
    api_key = os.getenv("ASSEMBLY_API_KEY")
    if not api_key:
        print("⚠️ ASSEMBLY_API_KEY 없음 — 국회 약력(MEM_TITLE) 조회 건너뜀", flush=True)
        return {}, {}

    from fetch_votes import DEPARTED_INFO_API, MEMBERS_SERVICE, UNIT_CD_22, _get_rows

    mem_titles: Dict[str, str] = {}
    birthdates: Dict[str, str] = {}

    try:
        active = _get_rows(MEMBERS_SERVICE, {"pIndex": 1, "pSize": 400}, api_key)
        for r in active:
            code = r.get("MONA_CD")
            if not code:
                continue
            if r.get("MEM_TITLE"):
                mem_titles[code] = r["MEM_TITLE"]
            bday = normalize_birthdate(r.get("BTH_DATE"))
            if bday:
                birthdates[code] = bday
    except Exception as exc:  # noqa: BLE001
        print(f"⚠️ 현역 의원 약력 조회 실패: {exc}", flush=True)

    try:
        page = 1
        while True:
            rows = _get_rows(DEPARTED_INFO_API, {"pIndex": page, "pSize": 100, "UNIT_CD": UNIT_CD_22}, api_key)
            for r in rows:
                code = r.get("MONA_CD")
                bday = normalize_birthdate(r.get("BTH_DATE"))
                if code and bday and code not in birthdates:
                    birthdates[code] = bday
            if len(rows) < 100:
                break
            page += 1
    except Exception as exc:  # noqa: BLE001
        print(f"⚠️ 이탈 의원 생년월일 조회 실패: {exc}", flush=True)

    print(f"[국회 API] 약력(MEM_TITLE) {len(mem_titles)}명 · 생년월일 {len(birthdates)}명", flush=True)
    return mem_titles, birthdates


def build_profiles_payload(profiles: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": [
            "중앙선거관리위원회 제22대 국회의원선거·2026 재·보궐선거 당선인명부",
            "국회 열린국회정보 현역국회의원 약력",
        ],
        "count": len(profiles),
        "members": profiles,
    }


def save_profiles_to_db(profiles: Dict[str, Dict[str, Any]], db_path: str = DEFAULT_DB) -> None:
    init_profile_tables(db_path)
    conn = sqlite3.connect(db_path)
    conn.executemany(
        """
        INSERT OR REPLACE INTO member_profiles (
            mona_cd, nec_job, nec_edu_raw, nec_election,
            education_json, pre_careers_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        """,
        [
            (
                mona_cd,
                p.get("nec_job"),
                p.get("nec_edu_raw"),
                p.get("nec_election"),
                json.dumps(p.get("education") or [], ensure_ascii=False),
                json.dumps(p.get("pre_careers") or [], ensure_ascii=False),
            )
            for mona_cd, p in profiles.items()
        ],
    )
    conn.commit()
    conn.close()


def collect_and_export(db_path: str = DEFAULT_DB, out_path: str = DEFAULT_OUT, json_only: bool = False) -> int:
    if not os.path.exists(db_path):
        print(f"DB 없음 ({db_path}) — 의원 프로필 수집 건너뜀")
        return 0

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    db_members = [dict(r) for r in conn.execute("SELECT mona_cd, hg_nm, poly_nm, orig_nm, status FROM members ORDER BY hg_nm")]
    conn.close()
    if not db_members:
        print("members 테이블 비어 있음 — 건너뜀")
        return 0

    nec_records = fetch_all_nec_records()
    mem_titles, birthdates = fetch_assembly_bio()
    nec_by_member = match_nec_to_members(nec_records, db_members, birthdates=birthdates)

    profiles: Dict[str, Dict[str, Any]] = {}
    with_edu = 0
    with_career = 0
    for m in db_members:
        mona_cd = m["mona_cd"]
        profile = build_member_profile(
            nec_record=nec_by_member.get(mona_cd),
            mem_title_raw=mem_titles.get(mona_cd),
        )
        if profile["education"]:
            with_edu += 1
        if profile["pre_careers"]:
            with_career += 1
        profiles[mona_cd] = profile

    if not json_only:
        save_profiles_to_db(profiles, db_path=db_path)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(build_profiles_payload(profiles), f, ensure_ascii=False)
        f.write("\n")

    print(
        f"[member-profiles] 전체 {len(db_members)}명 · 선관위 매칭 {len(nec_by_member)}명 · "
        f"고등교육 {with_edu}명 · 당선 전 경력 {with_career}명 -> {out_path}",
        flush=True,
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="의원 학력·당선 전 경력 수집")
    parser.add_argument("--db", default=DEFAULT_DB)
    parser.add_argument("--out", default=DEFAULT_OUT)
    parser.add_argument("--json-only", action="store_true", help="DB 쓰기 없이 JSON 파일만 생성")
    args = parser.parse_args()
    return collect_and_export(db_path=args.db, out_path=args.out, json_only=args.json_only)


if __name__ == "__main__":
    raise SystemExit(main())
