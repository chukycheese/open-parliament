#!/usr/bin/env python3
"""국회입법예고 · 상임위원회 연락처 · 현역 의원실 연락처 수집기 (이슈 #105 / CKCZ-141)

출처:
1. 국회입법예고 (`pal.assembly.go.kr`) & 열린국회정보 Open API (`open.assembly.go.kr`)
   - 진행중 입법예고 Open API: `nknalejkafmvgzmpt`
   - 종료된 입법예고 Open API: `nohgwtzsamojdozky` (`AGE=22`)
   - 실시간 진행중 웹 목록: `https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/list.do?menuNo=1100026`
   - 진행중 상세(`view.do`): `입법예고기간 : YYYY-MM-DD~YYYY-MM-DD` (시작일 보강)
2. 소관 상임위원회 대표번호 및 홈페이지
   - 대표번호: `pal.assembly.go.kr` 「서비스 이용 문의」 위원회 안내 표
   - 위원회 홈페이지: `https://committee.na.go.kr/cmmit/main/main.do`
3. 현역 의원실 연락처
   - 열린국회정보 Open API `nwvrqwxyaytdsfvhu` (`TEL_NO`, `E_MAIL`, `HOMEPAGE`, `ASSEM_ADDR`)
   - 확인된 값만 기록하며, 없는 값(예: 이탈 의원)은 절대 생성·추정하지 않는다.

실행:
  python fetch_legislative_notices.py
  python fetch_legislative_notices.py --notices-only --skip-ongoing-details
  python fetch_legislative_notices.py --contacts-only
"""
import argparse
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple
import json

import httpx
from bs4 import BeautifulSoup
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

KST = timezone(timedelta(hours=9))

OPEN_API_BASE = "https://open.assembly.go.kr/portal/openapi"
ONGOING_API_SERVICE = "nknalejkafmvgzmpt"
CLOSED_API_SERVICE = "nohgwtzsamojdozky"
MEMBERS_API_SERVICE = "nwvrqwxyaytdsfvhu"

PAL_BASE = "https://pal.assembly.go.kr"
PAL_ONGOING_LIST_URL = f"{PAL_BASE}/napal/lgsltpa/lgsltpaOngoing/list.do?menuNo=1100026"
PAL_ONGOING_VIEW_URL = f"{PAL_BASE}/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId={{bill_id}}"
PAL_DONE_VIEW_URL = f"{PAL_BASE}/napal/lgsltpa/lgsltpaDone/view.do?lgsltPaId={{bill_id}}"
PAL_SEARCH_BILL_NO_URL = f"{PAL_BASE}/napal/search/lgsltpaSearch/list.do?menuNo=1100025&billNo={{bill_no}}"

COMMITTEE_PORTAL_URL = "https://committee.na.go.kr/cmmit/main/main.do"

DEFAULT_OUT_DIR = BASE_DIR / "web" / "data"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"
)

# 제22대 후반기 위원회 명칭 개편 매핑 (국회입법예고 연락처 표는 개편 전 명칭을 유지 중)
COMMITTEE_ALIASES: Dict[str, str] = {
    "재정경제기획위원회": "기획재정위원회",
    "기후에너지환경노동위원회": "환경노동위원회",
    "성평등가족위원회": "여성가족위원회",
}

_DATE_RANGE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})")
_BILL_ID_RE = re.compile(r"lgsltPaId=(PRC_[A-Z0-9]+)")
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_PHONE_RE = re.compile(r"\b02-\d{3,4}-\d{4}\b")


def _today_kst() -> str:
    return datetime.now(KST).strftime("%Y-%m-%d")


def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _clean(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    text = " ".join(str(value).split()).strip()
    return text or None


def _iso_date(value: Optional[str]) -> Optional[str]:
    text = _clean(value)
    if text and _ISO_DATE_RE.match(text):
        return text
    return None


def _make_client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT},
        timeout=httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0),
        follow_redirects=True,
    )


def _dump_json(path: Path, payload: Dict[str, Any], *, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        if compact:
            json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def _fetch_openapi_pages(
    client: httpx.Client,
    service: str,
    api_key: str,
    extra_params: Optional[Dict[str, Any]] = None,
    page_size: int = 1000,
) -> List[Dict[str, Any]]:
    """열린국회정보 Open API 전체 페이지를 순회한다."""
    rows_all: List[Dict[str, Any]] = []
    page = 1
    while True:
        params = {
            "KEY": api_key,
            "Type": "json",
            "pIndex": page,
            "pSize": page_size,
            **(extra_params or {}),
        }
        resp = client.get(f"{OPEN_API_BASE}/{service}", params=params)
        resp.raise_for_status()
        data = resp.json()
        if service not in data:
            result = data.get("RESULT", {})
            if result.get("CODE") == "INFO-200":
                break
            raise RuntimeError(
                f"열린국회정보 API 오류 ({service}) [{result.get('CODE')}]: {result.get('MESSAGE')}"
            )
        rows = data[service][1].get("row") or []
        rows_all.extend(rows)
        if len(rows) < page_size:
            break
        page += 1
        time.sleep(0.1)
    return rows_all


def parse_pal_ongoing_list_html(html_text: str) -> Tuple[List[Dict[str, Any]], int]:
    """국회입법예고 진행중 목록 HTML에서 행과 최대 페이지 수를 파싱한다."""
    soup = BeautifulSoup(html_text, "html.parser")
    max_page = 1
    for a in soup.select(".pagination a[href]"):
        m = re.search(r"fnSearch\((\d+)\)", a.get("href", ""))
        if m:
            max_page = max(max_page, int(m.group(1)))

    items: List[Dict[str, Any]] = []
    for tr in soup.select("tbody tr"):
        tds = tr.find_all("td", recursive=False)
        if len(tds) < 4:
            continue
        bill_no = _clean(tds[0].get_text())
        link_el = tds[1].find("a", href=_BILL_ID_RE)
        if not link_el:
            continue
        m_id = _BILL_ID_RE.search(link_el.get("href", ""))
        if not m_id:
            continue
        bill_id = m_id.group(1)
        committee = _clean(tds[3].get_text())
        href = link_el.get("href", "")
        link_url = href if href.startswith("http") else f"{PAL_BASE}{href}"
        items.append(
            {
                "bill_id": bill_id,
                "bill_no": bill_no,
                "committee": committee,
                "status": "ongoing",
                "link_url": link_url,
            }
        )
    return items, max_page


def parse_pal_view_period_html(html_text: str) -> Tuple[Optional[str], Optional[str]]:
    """국회입법예고 상세 페이지(`view.do`)에서 입법예고 시작일·종료일을 파싱한다."""
    soup = BeautifulSoup(html_text, "html.parser")
    for td in soup.find_all(["td", "dd", "li"]):
        text = td.get_text(" ", strip=True)
        if "입법예고기간" in text or _DATE_RANGE_RE.search(text):
            m = _DATE_RANGE_RE.search(text)
            if m:
                return _iso_date(m.group(1)), _iso_date(m.group(2))
    m = _DATE_RANGE_RE.search(html_text)
    if m:
        return _iso_date(m.group(1)), _iso_date(m.group(2))
    return None, None


def fetch_ongoing_notices_web(client: httpx.Client) -> List[Dict[str, Any]]:
    """국회입법예고 진행중 웹 목록 전 페이지를 수집한다 (Open API 1일 지연 보완)."""
    all_items: List[Dict[str, Any]] = []
    seen_ids = set()
    page = 1
    max_page = 1
    while page <= max_page:
        resp = client.get(
            PAL_ONGOING_LIST_URL,
            params={"menuNo": "1100026", "pageUnit": "100", "pageIndex": str(page)},
        )
        resp.raise_for_status()
        items, detected_max = parse_pal_ongoing_list_html(resp.text)
        max_page = max(max_page, detected_max)
        if not items:
            break
        for item in items:
            if item["bill_id"] not in seen_ids:
                seen_ids.add(item["bill_id"])
                all_items.append(item)
        page += 1
        time.sleep(0.1)
    return all_items


def _fetch_single_view_period(bill_id: str) -> Tuple[str, Optional[str], Optional[str]]:
    url = PAL_ONGOING_VIEW_URL.format(bill_id=bill_id)
    try:
        with _make_client() as client:
            resp = client.get(url)
            resp.raise_for_status()
            start_dt, end_dt = parse_pal_view_period_html(resp.text)
            return bill_id, start_dt, end_dt
    except Exception:
        return bill_id, None, None


def fetch_ongoing_periods(bill_ids: Iterable[str], max_workers: int = 6) -> Dict[str, Tuple[Optional[str], Optional[str]]]:
    """진행중 입법예고 상세 페이지(`view.do`)에서 시작·종료일을 병렬 조회한다."""
    ids = list(dict.fromkeys(bill_ids))
    periods: Dict[str, Tuple[Optional[str], Optional[str]]] = {}
    if not ids:
        return periods
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(_fetch_single_view_period, bid): bid for bid in ids}
        for fut in as_completed(futures):
            bid, start_dt, end_dt = fut.result()
            if start_dt or end_dt:
                periods[bid] = (start_dt, end_dt)
    return periods


def merge_legislative_notices(
    *,
    closed_api_rows: List[Dict[str, Any]],
    ongoing_api_rows: List[Dict[str, Any]],
    ongoing_web_rows: List[Dict[str, Any]],
    ongoing_periods: Optional[Dict[str, Tuple[Optional[str], Optional[str]]]] = None,
    previous_by_bill_id: Optional[Dict[str, Dict[str, Any]]] = None,
    as_of: Optional[str] = None,
) -> Dict[str, Any]:
    """Open API와 실시간 웹 목록을 병합해 bill_id/bill_no 기준 색인을 만든다."""
    periods = ongoing_periods or {}
    prev = previous_by_bill_id or {}
    by_bill_id: Dict[str, Dict[str, Any]] = {}

    def upsert(
        bill_id: Optional[str],
        bill_no: Optional[str],
        *,
        status: str,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        link_url: Optional[str] = None,
        committee: Optional[str] = None,
    ) -> None:
        bid = _clean(bill_id)
        bno = _clean(bill_no)
        if not bid:
            return
        existing = by_bill_id.get(bid) or {}
        prev_entry = prev.get(bid) or {}
        resolved_start = _iso_date(start_date) or existing.get("start_date") or _iso_date(prev_entry.get("start_date"))
        resolved_end = _iso_date(end_date) or existing.get("end_date")
        default_link = (
            PAL_ONGOING_VIEW_URL.format(bill_id=bid)
            if status == "ongoing"
            else PAL_DONE_VIEW_URL.format(bill_id=bid)
        )
        resolved_link = _clean(link_url) or existing.get("link_url") or default_link
        item: Dict[str, Any] = {
            "bill_id": bid,
            "bill_no": bno or existing.get("bill_no"),
            "status": status,
            "start_date": resolved_start,
            "end_date": resolved_end,
        }
        # 진행 중이거나 기본 종료 링크와 다를 때만 link_url을 저장해 JSON 크기를 절감한다.
        if status == "ongoing" or resolved_link != PAL_DONE_VIEW_URL.format(bill_id=bid):
            item["link_url"] = resolved_link
        by_bill_id[bid] = item

    # 1) 종료된 입법예고 (Open API)
    for row in closed_api_rows:
        upsert(
            row.get("BILL_ID"),
            row.get("BILL_NO"),
            status="closed",
            end_date=row.get("NOTI_ED_DT"),
            link_url=row.get("LINK_URL"),
            committee=row.get("CURR_COMMITTEE"),
        )

    # 2) 진행중 입법예고 (Open API — 종료 목록보다 우선)
    for row in ongoing_api_rows:
        bid = _clean(row.get("BILL_ID"))
        st, ed = periods.get(bid, (None, None)) if bid else (None, None)
        upsert(
            bid,
            row.get("BILL_NO"),
            status="ongoing",
            start_date=st,
            end_date=ed or row.get("NOTI_ED_DT"),
            link_url=row.get("LINK_URL"),
            committee=row.get("CURR_COMMITTEE"),
        )

    # 3) 진행중 입법예고 (실시간 웹 — Open API 지연분 보완 및 최신 기간 반영)
    for row in ongoing_web_rows:
        bid = _clean(row.get("bill_id"))
        st, ed = periods.get(bid, (None, None)) if bid else (None, None)
        upsert(
            bid,
            row.get("bill_no"),
            status="ongoing",
            start_date=st,
            end_date=ed,
            link_url=row.get("link_url"),
            committee=row.get("committee"),
        )

    by_bill_no: Dict[str, str] = {}
    ongoing_count = 0
    closed_count = 0
    for bid, entry in by_bill_id.items():
        if entry["bill_no"]:
            by_bill_no[entry["bill_no"]] = bid
        if entry["status"] == "ongoing":
            ongoing_count += 1
        else:
            closed_count += 1

    today = as_of or _today_kst()
    return {
        "source": {
            "name": "국회입법예고 · 열린국회정보 Open API",
            "urls": [
                PAL_ONGOING_LIST_URL,
                f"{OPEN_API_BASE}/{ONGOING_API_SERVICE}",
                f"{OPEN_API_BASE}/{CLOSED_API_SERVICE}",
            ],
            "search_url_pattern": PAL_SEARCH_BILL_NO_URL,
        },
        "as_of": today,
        "generated_at": _now_utc_iso(),
        "counts": {
            "total": len(by_bill_id),
            "ongoing": ongoing_count,
            "closed": closed_count,
        },
        "by_bill_id": by_bill_id,
        "by_bill_no": by_bill_no,
    }


def parse_pal_committee_contacts_html(html_text: str) -> Dict[str, str]:
    """국회입법예고 페이지의 상임위원회 대표번호 표(`table.privacy`)를 파싱한다."""
    soup = BeautifulSoup(html_text, "html.parser")
    phones: Dict[str, str] = {}
    for table in soup.select("table.privacy"):
        caption = table.find("caption")
        if caption and "위원회" not in caption.get_text():
            continue
        for tr in table.select("tbody tr"):
            tds = tr.find_all("td")
            if len(tds) < 2:
                continue
            name = _clean(tds[0].get_text())
            phone_raw = _clean(tds[1].get_text()) or ""
            m_phone = _PHONE_RE.search(phone_raw)
            if name and m_phone:
                phones[name] = m_phone.group(0)
    return phones


def parse_committee_homepages_html(html_text: str) -> Dict[str, str]:
    """위원회 포털(`committee.na.go.kr`)에서 위원회명 -> 공식 홈페이지 URL을 파싱한다."""
    soup = BeautifulSoup(html_text, "html.parser")
    homepages: Dict[str, str] = {}
    for a in soup.find_all("a", href=True):
        href = _clean(a["href"]) or ""
        if not re.match(r"^https?://[a-z0-9.-]+\.na\.go\.kr/?$", href, re.I):
            continue
        if "committee.na.go.kr" in href:
            continue
        name = _clean(a.get_text())
        if name and ("위원회" in name):
            homepages[name] = href.rstrip("/")
    return homepages


def build_committee_contacts_payload(
    *,
    phones: Dict[str, str],
    homepages: Dict[str, str],
    as_of: Optional[str] = None,
) -> Dict[str, Any]:
    """검증된 상임위원회 대표번호·홈페이지 사전을 만든다 (없는 값은 생성하지 않음)."""
    committees: Dict[str, Dict[str, Any]] = {}
    all_names = sorted(set(phones.keys()) | set(homepages.keys()) | set(COMMITTEE_ALIASES.keys()))
    for name in all_names:
        alias_target = COMMITTEE_ALIASES.get(name)
        phone = phones.get(name)
        phone_source_name = name if phone else None
        if not phone and alias_target and alias_target in phones:
            phone = phones[alias_target]
            phone_source_name = alias_target
        homepage = homepages.get(name) or (homepages.get(alias_target) if alias_target else None)
        if not phone and not homepage:
            continue
        committees[name] = {
            "name": name,
            "phone": phone,
            "phone_source_name": phone_source_name,
            "homepage": homepage,
        }

    # 개편 전 명칭에도 홈페이지가 있으면 연결해 준다
    for new_name, old_name in COMMITTEE_ALIASES.items():
        if old_name in committees and new_name in committees:
            if not committees[old_name].get("homepage") and committees[new_name].get("homepage"):
                committees[old_name]["homepage"] = committees[new_name]["homepage"]

    return {
        "source": {
            "name": "국회입법예고 · 국회 위원회 포털",
            "phone_url": PAL_ONGOING_LIST_URL,
            "homepage_url": COMMITTEE_PORTAL_URL,
        },
        "as_of": as_of or _today_kst(),
        "generated_at": _now_utc_iso(),
        "aliases": COMMITTEE_ALIASES,
        "committees": committees,
    }


def fetch_committee_contacts(client: httpx.Client) -> Dict[str, Any]:
    """국회입법예고·위원회 포털에서 상임위 대표번호와 홈페이지를 수집한다."""
    r_pal = client.get(PAL_ONGOING_LIST_URL)
    r_pal.raise_for_status()
    phones = parse_pal_committee_contacts_html(r_pal.text)

    r_portal = client.get(COMMITTEE_PORTAL_URL)
    r_portal.raise_for_status()
    homepages = parse_committee_homepages_html(r_portal.text)

    return build_committee_contacts_payload(phones=phones, homepages=homepages)


def build_member_contacts_payload(
    rows: List[Dict[str, Any]],
    *,
    as_of: Optional[str] = None,
) -> Dict[str, Any]:
    """열린국회정보 `nwvrqwxyaytdsfvhu` 응답에서 확인된 의원실 연락처만 추출한다."""
    members: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        mona_cd = _clean(row.get("MONA_CD") or row.get("mona_cd"))
        if not mona_cd:
            continue
        tel = _clean(row.get("TEL_NO") or row.get("tel_no"))
        email = _clean(row.get("E_MAIL") or row.get("e_mail"))
        homepage = _clean(row.get("HOMEPAGE") or row.get("homepage"))
        office = _clean(row.get("ASSEM_ADDR") or row.get("assem_addr"))
        if not any((tel, email, homepage, office)):
            continue
        members[mona_cd] = {
            "mona_cd": mona_cd,
            "hg_nm": _clean(row.get("HG_NM") or row.get("hg_nm")),
            "poly_nm": _clean(row.get("POLY_NM") or row.get("poly_nm")),
            "tel": tel,
            "email": email,
            "homepage": homepage,
            "office": office,
        }
    return {
        "source": {
            "name": "열린국회정보 Open API (국회의원 인적사항)",
            "service": MEMBERS_API_SERVICE,
            "url": f"{OPEN_API_BASE}/{MEMBERS_API_SERVICE}",
        },
        "as_of": as_of or _today_kst(),
        "generated_at": _now_utc_iso(),
        "count": len(members),
        "members": members,
    }


def fetch_member_contacts(client: httpx.Client, api_key: str) -> Dict[str, Any]:
    rows = _fetch_openapi_pages(client, MEMBERS_API_SERVICE, api_key, page_size=500)
    return build_member_contacts_payload(rows)


def run(
    *,
    out_dir: Path = DEFAULT_OUT_DIR,
    notices_only: bool = False,
    contacts_only: bool = False,
    skip_ongoing_details: bool = False,
    api_key: Optional[str] = None,
) -> Dict[str, Any]:
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key:
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 또는 환경변수를 확인해주세요.")

    summary: Dict[str, Any] = {}
    notices_path = out_dir / "legislative-notices.json"
    committee_path = out_dir / "committee-contacts.json"
    member_contacts_path = out_dir / "member-contacts.json"

    previous_by_bill_id: Dict[str, Dict[str, Any]] = {}
    if notices_path.exists():
        try:
            with open(notices_path, encoding="utf-8") as f:
                previous_by_bill_id = json.load(f).get("by_bill_id") or {}
        except (OSError, ValueError):
            previous_by_bill_id = {}

    with _make_client() as client:
        if not contacts_only:
            ongoing_api = _fetch_openapi_pages(client, ONGOING_API_SERVICE, key, page_size=1000)
            closed_api = _fetch_openapi_pages(
                client, CLOSED_API_SERVICE, key, extra_params={"AGE": "22"}, page_size=1000
            )
            ongoing_web = fetch_ongoing_notices_web(client)
            ongoing_ids = list(
                dict.fromkeys(
                    [r["bill_id"] for r in ongoing_web if r.get("bill_id")]
                    + [r["BILL_ID"] for r in ongoing_api if r.get("BILL_ID")]
                )
            )
            periods = {} if skip_ongoing_details else fetch_ongoing_periods(ongoing_ids)
            notices_payload = merge_legislative_notices(
                closed_api_rows=closed_api,
                ongoing_api_rows=ongoing_api,
                ongoing_web_rows=ongoing_web,
                ongoing_periods=periods,
                previous_by_bill_id=previous_by_bill_id,
            )
            _dump_json(notices_path, notices_payload, compact=True)
            summary["notices"] = notices_payload["counts"]
            print(
                f"exported legislative-notices.json: {notices_payload['counts']['total']}건 "
                f"(진행 {notices_payload['counts']['ongoing']} / 종료 {notices_payload['counts']['closed']})"
            )

        if not notices_only:
            committee_payload = fetch_committee_contacts(client)
            _dump_json(committee_path, committee_payload)
            summary["committees"] = len(committee_payload["committees"])
            print(f"exported committee-contacts.json: {len(committee_payload['committees'])}개 위원회")

            member_payload = fetch_member_contacts(client, key)
            _dump_json(member_contacts_path, member_payload)
            summary["member_contacts"] = member_payload["count"]
            print(f"exported member-contacts.json: {member_payload['count']}명")

    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="국회입법예고·위원회·의원실 연락처 수집")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="출력 디렉터리 (기본 web/data)")
    parser.add_argument("--notices-only", action="store_true", help="입법예고만 수집")
    parser.add_argument("--contacts-only", action="store_true", help="상임위·의원실 연락처만 수집")
    parser.add_argument("--skip-ongoing-details", action="store_true", help="진행중 상세(시작일) 조회 생략")
    args = parser.parse_args()

    run(
        out_dir=Path(args.out_dir),
        notices_only=args.notices_only,
        contacts_only=args.contacts_only,
        skip_ongoing_details=args.skip_ongoing_details,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
