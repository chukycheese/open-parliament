#!/usr/bin/env python3
"""중앙선거관리위원회 정치후원금센터(give.go.kr) 국회의원 후원회 수집기 (이슈 #134)

출처:
- 후원회 정보(목록): `https://www.give.go.kr/portal/supporter/supporterSearch/list.do?menuNo=200025`
  (화면용 HTML 목록. 대표자·지정권자·모금상태 열이 없다.)
- 후원회 선택 목록(기부하기): `https://www.give.go.kr/portal/donation/support/listSupporter.do?menuNo=200019`
  서버 렌더 HTML에 정당명·선거구·후원회명·모금상태·대표자명·지정권자명이 모두 있고,
  페이지를 넘길 때 같은 경로의 `listSupporter.json`(POST)을 쓴다. 이 수집기는 JSON을 쓴다.
  - POST 파라미터: `pageIndex`, `politicCd`, `searchCnd`, `searchWrd`, `supportGubun`
  - `supportGubun=GUB101` 이 국회의원 후원회다. 페이지당 10건.
  - 응답: `resultCnt`(전체 건수), `resultList`(행 배열)
  - 세션 쿠키가 필요하다: 먼저 `main.do`와 `listSupporter.do`를 GET해 쿠키를 받는다.
- `resultCnt`(310)와 실제 목록 행 수(299)는 다르다. 목록이 끝나면 빈 `resultList`가
  오므로 페이지 수는 행이 빈 페이지에서 멈춘다. 이 차이는 수집 로그에 남긴다.

수집 항목 (행 필드):
  supportNo(후원회 번호) · indexNo(후원회 등록번호) · supportName(후원회명)
  headerName(대표자명) · name(지정권자명 = 의원명) · politicCdNm(정당명)
  congressKind(지역구/비례대표) · sido/sigungu(선거구) · onlineGiveState(모금상태)
  supportState(HST101) · supportYn

모금상태 매핑 (사이트 스크립트의 표기와 같다):
  OK → 모금가능 / STOP → 모금중지 / 그 외(NOPAY 등) → 온라인결제불가

의원 매칭:
  이름이 의원 명부에서 유일하면 그 의원으로 연결한다. 동명이인일 때만 정당·선거구로
  가르고, 가를 수 없으면 추정하지 않고 `ambiguous`로 남긴다 (동명이인 추정 금지 —
  `web/lib/billOpinion.mjs`의 `resolveLeadProposerContact`와 같은 원칙).

실행:
  python fetch_donations.py
  python fetch_donations.py --out-dir web/data --members web/data/members.json
"""
import argparse
import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

import httpx

BASE_DIR = Path(__file__).resolve().parent

KST = timezone(timedelta(hours=9))

GIVE_BASE = "https://www.give.go.kr"
SUPPORTER_LIST_URL = f"{GIVE_BASE}/portal/donation/support/listSupporter.do?menuNo=200019"
SUPPORTER_JSON_URL = f"{GIVE_BASE}/portal/donation/support/listSupporter.json"
SUPPORTER_INFO_URL = f"{GIVE_BASE}/portal/supporter/supporterSearch/list.do?menuNo=200025"
MAIN_URL = f"{GIVE_BASE}/portal/main/main.do"

# 국회의원 후원회 구분 코드
SUPPORT_GUBUN_MEMBER = "GUB101"

PAGE_SIZE = 10
# 310건이면 31페이지다. 사이트가 늘어나도 여기서 멈추지 않도록 넉넉히 둔다.
MAX_PAGES = 80

DEFAULT_OUT_DIR = BASE_DIR / "web" / "data"
DEFAULT_MEMBERS_PATH = BASE_DIR / "web" / "data" / "members.json"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

# onlineGiveState → (화면 표기, 코드)
STATE_LABELS: Dict[str, str] = {
    "OK": "모금가능",
    "STOP": "모금중지",
    "NOPAY": "온라인결제불가",
}
STATE_FALLBACK_LABEL = "온라인결제불가"


def _today_kst() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d")


def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _clean(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = " ".join(str(value).split()).strip()
    return text or None


def _as_int(value: Any) -> Optional[int]:
    try:
        if value is None or value == "":
            return None
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def normalize_state(online_give_state: Optional[str]) -> Tuple[str, str]:
    """온라인 기부 상태 코드를 (표기, 코드)로 바꾼다.

    사이트 스크립트는 OK/STOP만 따로 다루고 나머지는 모두 '온라인으로 기부할 수 없는
    후원회'로 표시한다. 같은 규칙을 따른다.
    """
    code = (_clean(online_give_state) or "").upper()
    if code in STATE_LABELS:
        return STATE_LABELS[code], code or STATE_FALLBACK_LABEL
    return STATE_FALLBACK_LABEL, code or STATE_FALLBACK_LABEL


def donation_url(support_no: Optional[int]) -> Optional[str]:
    """정치후원금센터 후원하기 주소. 후원회 번호가 없으면 센터 후원회 정보 목록."""
    if support_no:
        return f"{GIVE_BASE}/portal/give.do?supportNo={support_no}"
    return SUPPORTER_INFO_URL


def parse_supporter_row(row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """`listSupporter.json`의 한 행을 저장용 형태로 정리한다.

    후원회명·지정권자명이 없으면 쓸 수 없는 행이라 None을 돌려준다.
    """
    if not isinstance(row, dict):
        return None
    name = _clean(row.get("name"))
    support_name = _clean(row.get("supportName"))
    if not name or not support_name:
        return None
    support_no = _as_int(row.get("supportNo"))
    index_no = _as_int(row.get("indexNo"))
    state_label, state_code = normalize_state(row.get("onlineGiveState"))
    district = _clean(row.get("sigungu"))
    kind = _clean(row.get("congressKind"))
    return {
        "support_no": support_no,
        "index_no": index_no,
        "support_name": support_name,
        "representative": _clean(row.get("headerName")),
        "member_name": name,
        "party": _clean(row.get("politicCdNm")),
        "congress_kind": kind,
        "district": district,
        "state": state_label,
        "state_code": state_code,
        "registered": _clean(row.get("supportYn")),
        "url": donation_url(support_no),
    }


def build_supporter_rows(raw_rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """원본 행을 정리하고 supportNo 기준으로 중복을 없앤다 (첫 행 우선)."""
    rows: List[Dict[str, Any]] = []
    seen = set()
    for raw in raw_rows:
        item = parse_supporter_row(raw)
        if not item:
            continue
        key = item["support_no"] or (item["support_name"], item["member_name"])
        if key in seen:
            continue
        seen.add(key)
        rows.append(item)
    return rows


def _district_tokens(member: Dict[str, Any], row: Dict[str, Any]) -> Tuple[set, set]:
    """의원 선거구와 후원회 선거구를 비교할 토막으로 나눈다.

    members.json의 `orig_nm`은 '경기 안양시만안구', '전북 군산시김제시부안군을'처럼
    시도 + 선거구 형태이고, 후원회 목록의 `sigungu`는 '안양시만안구', '동구을'처럼
    선거구만 온다. 공백을 없애고 마지막 토막을 선거구로 본다.
    """
    member_text = _clean(member.get("orig_nm")) or ""
    member_tokens = member_text.split()
    member_district = member_tokens[-1].replace(" ", "") if member_tokens else ""
    row_district = (_clean(row.get("district")) or "").replace(" ", "")
    return {member_district} - {""}, {row_district} - {""}


def _party_matches(member: Dict[str, Any], row: Dict[str, Any]) -> bool:
    return (_clean(member.get("poly_nm")) or "") == (_clean(row.get("party")) or "")


def _district_matches(member: Dict[str, Any], row: Dict[str, Any]) -> bool:
    member_set, row_set = _district_tokens(member, row)
    if not member_set or not row_set:
        return False
    for a in member_set:
        for b in row_set:
            if a == b or a.endswith(b) or b.endswith(a):
                return True
    return False


def match_donations(
    rows: Iterable[Dict[str, Any]],
    members: Iterable[Dict[str, Any]],
) -> Dict[str, Any]:
    """후원회 행을 의원(mona_cd)에 연결한다.

    - 이름이 유일한 의원과 맞으면 그 의원에 연결한다.
    - 동명이인이면 정당(+선거구) 점수로 하나를 고를 수 있을 때만 연결한다.
    - 고를 수 없으면 추정하지 않고 `ambiguous`에 남긴다.
    - 명부에 없는 이름(전직·미등록)은 `unmatched`에 남긴다.
    """
    members_list = [m for m in members if isinstance(m, dict) and _clean(m.get("mona_cd"))]
    rows_list = list(rows)

    by_name: Dict[str, List[Dict[str, Any]]] = {}
    for member in members_list:
        by_name.setdefault(_clean(member.get("hg_nm")) or "", []).append(member)

    matched: Dict[str, Dict[str, Any]] = {}
    ambiguous: List[Dict[str, Any]] = []
    unmatched: List[Dict[str, Any]] = []

    for row in rows_list:
        candidates = by_name.get(row["member_name"]) or []
        if not candidates:
            unmatched.append({**row, "reason": "명부에 없는 이름"})
            continue

        if len(candidates) == 1:
            chosen = candidates[0]
        else:
            scored = []
            for member in candidates:
                score = 0
                if _party_matches(member, row):
                    score += 2
                if _district_matches(member, row):
                    score += 3
                scored.append((score, member))
            scored.sort(key=lambda pair: pair[0], reverse=True)
            best_score, best = scored[0]
            runner_up = scored[1][0] if len(scored) > 1 else -1
            if best_score > 0 and best_score > runner_up:
                chosen = best
            else:
                ambiguous.append(
                    {
                        **row,
                        "reason": "동명이인 — 정당·선거구로 구분할 수 없음",
                        "candidates": [m.get("mona_cd") for m in candidates],
                    }
                )
                continue

        mona_cd = _clean(chosen.get("mona_cd"))
        if mona_cd in matched:
            ambiguous.append({**row, "reason": f"{mona_cd} 중복 후원회", "candidates": [mona_cd]})
            continue
        matched[mona_cd] = {
            "mona_cd": mona_cd,
            "hg_nm": _clean(chosen.get("hg_nm")),
            "party": _clean(chosen.get("poly_nm")),
            "district": _clean(chosen.get("orig_nm")),
            "support_name": row["support_name"],
            "representative": row["representative"],
            "state": row["state"],
            "state_code": row["state_code"],
            "support_no": row["support_no"],
            "index_no": row["index_no"],
            "congress_kind": row["congress_kind"],
            "registered": row["registered"],
            "url": row["url"],
        }

    return {"members": matched, "ambiguous": ambiguous, "unmatched": unmatched}


def build_donations_payload(
    rows: Iterable[Dict[str, Any]],
    members: Iterable[Dict[str, Any]],
    *,
    as_of: Optional[str] = None,
) -> Dict[str, Any]:
    """수집 행과 의원 명부를 합쳐 `web/data/member-donations.json` 페이로드를 만든다."""
    rows_list = list(rows)
    result = match_donations(rows_list, members)
    matched = result["members"]
    by_state = {"모금가능": 0, "모금중지": 0, "온라인결제불가": 0}
    for entry in matched.values():
        by_state[entry["state"]] = by_state.get(entry["state"], 0) + 1
    return {
        "source": {
            "name": "중앙선거관리위원회 정치후원금센터 후원회 정보",
            "url": SUPPORTER_LIST_URL,
            "list_url": SUPPORTER_INFO_URL,
            "support_gubun": SUPPORT_GUBUN_MEMBER,
            "note": "국회의원 후원회 등록 현황입니다. 모금상태는 수집 시점 기준이며, "
            "후원회 등록·모금 여부는 정치후원금센터에서 확인하세요.",
        },
        "as_of": as_of or _today_kst(),
        "generated_at": _now_utc_iso(),
        "counts": {
            "collected": len(rows_list),
            "matched": len(matched),
            "ambiguous": len(result["ambiguous"]),
            "unmatched": len(result["unmatched"]),
            "recruiting": by_state.get("모금가능", 0),
            "stopped": by_state.get("모금중지", 0),
            "online_unavailable": by_state.get("온라인결제불가", 0),
        },
        "members": matched,
        "ambiguous": result["ambiguous"],
        "unmatched": result["unmatched"],
    }


def _make_client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT},
        timeout=httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0),
        follow_redirects=True,
    )


def _post_json_page(
    client: httpx.Client,
    page: int,
    *,
    retries: int = 3,
) -> Dict[str, Any]:
    """`listSupporter.json` 한 페이지를 재시도와 함께 가져온다."""
    payload = {
        "pageIndex": page,
        "politicCd": "",
        "searchCnd": "",
        "searchWrd": "",
        "supportGubun": SUPPORT_GUBUN_MEMBER,
    }
    headers = {
        "Referer": SUPPORTER_LIST_URL,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    }
    last_error: Optional[Exception] = None
    for attempt in range(1, retries + 1):
        try:
            resp = client.post(SUPPORTER_JSON_URL, data=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, dict) or "resultList" not in data:
                raise ValueError("예상한 JSON 형식이 아닙니다")
            return data
        except Exception as exc:  # noqa: BLE001 — 재시도 후 마지막 오류를 그대로 올린다
            last_error = exc
            if attempt < retries:
                time.sleep(0.6 * attempt)
    raise RuntimeError(f"후원회 목록 {page}페이지를 가져오지 못했습니다: {last_error}")


def fetch_supporters(client: httpx.Client) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """국회의원 후원회 전체 목록을 페이지 단위로 수집한다.

    반환: (정리된 행 목록, 수집 통계). 사이트가 준 `resultCnt`와 실제 행 수가
    다르면 통계에 그대로 남긴다.
    """
    # 세션 쿠키·Referer 확보
    client.get(MAIN_URL)
    client.get(SUPPORTER_LIST_URL)

    raw_rows: List[Dict[str, Any]] = []
    reported_total: Optional[int] = None
    pages = 0
    while pages < MAX_PAGES:
        data = _post_json_page(client, pages + 1)
        pages += 1
        if reported_total is None:
            reported_total = _as_int(data.get("resultCnt"))
        page_rows = data.get("resultList") or []
        if not page_rows:
            break
        raw_rows.extend(page_rows)
        if len(page_rows) < PAGE_SIZE:
            break
        time.sleep(0.15)

    rows = build_supporter_rows(raw_rows)
    stats = {
        "pages": pages,
        "raw_rows": len(raw_rows),
        "reported_total": reported_total,
        "collected": len(rows),
    }
    return rows, stats


def _load_members(members_path: Path) -> List[Dict[str, Any]]:
    if not members_path.exists():
        return []
    with open(members_path, encoding="utf-8") as f:
        data = json.load(f)
    return data if isinstance(data, list) else []


def _dump_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def run(
    *,
    out_dir: Path = DEFAULT_OUT_DIR,
    members_path: Path = DEFAULT_MEMBERS_PATH,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """후원회 목록을 수집해 `member-donations.json`으로 저장한다.

    수집이 실패하면 기존 파일을 건드리지 않고 예외를 올린다.
    """
    with _make_client() as client:
        rows, stats = fetch_supporters(client)
    if not rows:
        raise RuntimeError("후원회 목록이 비어 있습니다 — 저장하지 않았습니다")

    members = _load_members(members_path)
    if not members:
        raise RuntimeError(f"의원 명부를 읽지 못했습니다: {members_path}")

    payload = build_donations_payload(rows, members)
    payload["counts"]["raw_rows"] = stats["raw_rows"]
    payload["counts"]["reported_total"] = stats["reported_total"]
    payload["counts"]["pages"] = stats["pages"]

    counts = payload["counts"]
    print(
        "후원회 수집: {collected}건(원본 {raw_rows}, 센터 표시 {reported_total}) · "
        "매칭 {matched}명 · 모금가능 {recruiting} · 모금중지 {stopped} · "
        "온라인결제불가 {online_unavailable} · 동명이인 {ambiguous} · 미매칭 {unmatched}".format(
            **counts
        )
    )
    if payload["ambiguous"]:
        for entry in payload["ambiguous"]:
            print(f"  [동명이인] {entry['member_name']} · {entry['support_name']} ({entry['state']})")
    if payload["unmatched"]:
        for entry in payload["unmatched"]:
            print(f"  [미매칭] {entry['member_name']} · {entry['support_name']} ({entry['state']})")

    out_path = out_dir / "member-donations.json"
    if dry_run:
        print(f"dry-run: {out_path}에 저장하지 않았습니다")
    else:
        _dump_json(out_path, payload)
        print(f"exported member-donations.json: {counts['matched']}명")
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description="선관위 정치후원금센터 국회의원 후원회 수집")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="출력 디렉터리 (기본 web/data)")
    parser.add_argument(
        "--members",
        default=str(DEFAULT_MEMBERS_PATH),
        help="의원 명부 JSON 경로 (기본 web/data/members.json)",
    )
    parser.add_argument("--dry-run", action="store_true", help="파일을 쓰지 않고 결과만 확인")
    args = parser.parse_args()

    try:
        run(
            out_dir=Path(args.out_dir),
            members_path=Path(args.members),
            dry_run=args.dry_run,
        )
    except Exception as exc:  # noqa: BLE001 — 파이프라인에서는 0이 아닌 종료코드로 알린다
        print(f"후원회 수집 실패: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
