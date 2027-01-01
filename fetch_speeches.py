"""국회 회의록(발언) 수집·정규화 (이슈 #43)

## 왜 Open API가 아니라 회의록 사이트에서 받는가

열린국회정보 Open API의 회의록 계열 오퍼레이션을 명세서(xlsx, 2026-12-06 확인)로
확인한 결과, **발언 단위 응답이 없다**. 본회의 회의록(nzbyfwhwaoanttzje)은 회의 1건이
여러 안건 행으로 오고 필드는 회의번호·회의명·회의종류·대수·회의일자·안건명·영상/회의록/PDF
링크·회의ID 뿐이다. 발언 텍스트는 내려오지 않는다(요청제한 200,000회/일, pSize 최대
1,000). 그래서 발언 텍스트는 국회가 공개하는 회의록 원문(record.assembly.go.kr)의
회의록 뷰어 HTML에서 읽는다. 목록도 같은 사이트의 회의록 트리(회기 → 위원회 → 회의)를
쓰므로 API 할당량(개발계정 월 10,000회)을 쓰지 않는다.

## 응답 구조 (2026-12-06 실제 응답으로 확인)

- 목록: POST /assembly/mnts/async/sess.do {th_sch, sess_sch, class_id_sch}
        POST /assembly/mnts/async/cmit.do {th_sch, sess_sch, class_id_sch, cmit_cd_sch, ...}
        항목마다 data-id(회의록 id) · 제N차 (YYYY. MM. DD.) · (부록) 표시
- 원문: GET /assembly/viewer/minutes/xml.do?id={회의록 id}&type=view  (HTML, 0.2~6MB)
        <div id="spk_N" class="itemM speaker spk_mem" data-mem_id data-name data-pos>
          <div class="talk"><div class="txt"><span class="spk_sub">발언 문단</span>...
        안건 제목은 본문의 <p class="tit_sm angun"><a id="itemM">제목</a>
        시각 표시는 <p class="tit_sm taR">(15시40분)</p>

발언 1건 = 발언자 블록 1개. 위원장·의장의 진행 발언도 한 건씩 들어오므로 건수만으로
발언량을 재면 과대평가된다 → 집계에서는 건수와 글자 수를 함께 낸다(이슈 #43 한계 항목).

## 저장

SQLite(bills.db)에 speeches(발언 본문 포함) · speech_meetings(회의 단위)를 둔다.
수집 직후 `speech_topics.maintain_after_collect()`가 발언별 주제를 `speech_topics`에
저장하고, 보관 기간(gzip 업로드면 182일, 평문 업로드면 30일)이 지난 발언의 본문·
안건명만 지운다. 집계에 쓰는 컬럼과 주제는 남기므로 화면 숫자는 그대로다.
배포 산출물에는 원문을 넣지 않는다(집계만 export_speeches.py에서 낸다).

## 원문 복구(backfill)

2026-12-07 실행의 과잉 삭제로 모든 발언의 본문이 NULL이 되었다. gzip 업로드 모드에서는
`backfill_speech_bodies()`가 수집 기간 창(182일) 안의 빈 발언을 회의록에서 다시 받아
`body`·`agenda_title`만 채운다. 회의록 파서는 위의 `parse_minutes()`를 그대로 쓰고,
한 실행에 회의 `SPEECH_BACKFILL_MAX_MEETINGS`(기본 60)개까지만 처리한다.
평문 업로드 모드에서는 30일 보관 정책이 다시 지우므로 복구를 아예 하지 않는다.
"""
import html as html_mod
import json
import os
import re
import sqlite3
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE = Path(__file__).resolve().parent
DB_PATH = str(BASE / "bills.db")

AGE = 22
SITE = "https://record.assembly.go.kr/assembly"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
HEADERS = {
    "User-Agent": USER_AGENT,
    "Referer": f"{SITE}/mnts/total/{AGE}.do",
    "X-Requested-With": "XMLHttpRequest",
}

# 첫 실행은 소량으로. 파이프라인에서 env로 조절한다.
# 2026-12-06 첫 CI 실행: 14일 창(58회의 목록)에서 회의록 수집 155초·40회의·16,858발언,
# 6개월 창 목록은 27초(517회의)라 창을 넓혀도 실행 시간 부담이 작다 → 182일(6개월)로 둔다.
# 이미 받은 회의는 건너뛰므로 40회의/실행 기준 약 13일이면 6개월치가 채워진다.
DEFAULT_WINDOW_DAYS = int(os.getenv("SPEECH_WINDOW_DAYS", "182"))
DEFAULT_MAX_MEETINGS = int(os.getenv("SPEECH_MAX_MEETINGS", "40"))
DEFAULT_MAX_SECONDS = int(os.getenv("SPEECH_MAX_SECONDS", "900"))
# 원문 복구 상한 — 실측 회의당 약 4초라 60회의 ≈ 4분.
DEFAULT_BACKFILL_MAX_MEETINGS = int(os.getenv("SPEECH_BACKFILL_MAX_MEETINGS", "60"))
DEFAULT_BACKFILL_MAX_SECONDS = int(os.getenv("SPEECH_BACKFILL_MAX_SECONDS", "900"))

# 연결·읽기 타임아웃 분리 (이슈 #178). TCP 연결은 정상 호스트 기준 1초 안에
# 끝나므로 connect에 120초를 쓰면 러너 IP가 차단됐을 때 3회 재시도 × 120초 ≈
# 6분을 통째로 소진한다(2026-12-29~31 CI 로그 실측). connect를 15초로 제한하면
# 같은 실패가 약 50초에 끝나고, 읽기 등 나머지는 기존 120초를 그대로 쓴다.
DEFAULT_CONNECT_TIMEOUT = float(os.getenv("SPEECH_CONNECT_TIMEOUT", "15"))
DEFAULT_READ_TIMEOUT = float(os.getenv("SPEECH_READ_TIMEOUT", "120"))

# 실행 결과 상태 파일 (이슈 #178). 마지막 성공 시각과 연속 실패 수를 기록해
# 재실행 시 이어서 센다. CI 러너는 매번 새로 뜨므로 실행 간 연속 실패 집계는
# Pipeline Watchdog(speech_watchdog.py)이 실행 이력으로 한다.
STATUS_PATH = os.getenv("SPEECH_STATUS_PATH", str(BASE / "logs" / "speech_status.json"))
# 실행 로그에 찍는 상태 마커. continue-on-error가 단계 실패를 흡수해 jobs API의
# 단계 conclusion은 success로 보고하므로, Watchdog은 잡 로그에서 이 마커로
# 성공/실패를 판별한다. speech_watchdog.MARKER_*와 같은 문자열이어야 한다.
STATUS_MARKER_OK = "SPEECH_COLLECT_STATUS: ok"
STATUS_MARKER_FAILED = "SPEECH_COLLECT_STATUS: failed"

# 본회의 / 특별위원회 / 예산결산특별위원회 / 국정감사 / 국정조사 (사이트 탭 class_id_sch)
CLASS_TABS = {
    1: "본회의",
    2: "상임위원회",
    3: "특별위원회",
    4: "예산결산특별위원회",
    5: "국정감사",
    6: "국정조사",
}

_SPK_RE = re.compile(r'<div id="spk_\d+" class="item(\d+) speaker ([^"]*)"([^>]*)>')
_AGENDA_RE = re.compile(r'<p class="tit_sm angun[^"]*">(.*?)</p>', re.S)
_AGENDA_ID_RE = re.compile(r'id="item(\d+)"')
_TIME_RE = re.compile(r'<p class="tit_sm taR"')
_TAG_RE = re.compile(r"<[^>]+>")
_TITLE_RE = re.compile(
    r'<div class="tit">\s*<h2><strong>(.*?)</strong><span class="date">(.*?)</span>', re.S)
_SESSION_RE = re.compile(r"제\s*(\d+)\s*회")
_KIND_RE = re.compile(r"\((정기회|임시회)\)")
_DEGREE_RE = re.compile(r"제\s*(\d+)\s*차")
_DATE_RE = re.compile(r"(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})")


# ─── HTTP ────────────────────────────────────────────────

def _client() -> httpx.Client:
    return httpx.Client(
        headers=HEADERS,
        timeout=httpx.Timeout(DEFAULT_READ_TIMEOUT, connect=DEFAULT_CONNECT_TIMEOUT),
        follow_redirects=True,
    )


def _post(client: httpx.Client, path: str, data: Dict[str, Any]) -> str:
    for attempt in range(3):
        try:
            response = client.post(SITE + path, data=data)
            response.raise_for_status()
            return response.text
        except httpx.HTTPError:
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError("unreachable")


def _get(client: httpx.Client, url: str) -> str:
    for attempt in range(3):
        try:
            response = client.get(url)
            response.raise_for_status()
            return response.text
        except httpx.HTTPError:
            if attempt == 2:
                raise
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError("unreachable")


# ─── 실행 상태 기록 (이슈 #178) ───────────────────────────

def read_status(path: str = STATUS_PATH) -> Dict[str, Any]:
    """이전 실행의 상태 JSON. 없거나 깨졌으면 빈 dict."""
    try:
        with open(path, encoding="utf-8") as fp:
            data = json.load(fp)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write_status(status: Dict[str, Any], path: str = STATUS_PATH) -> None:
    """실행 결과를 상태 JSON으로 남긴다. 기록 실패는 수집에 영향을 주지 않는다."""
    try:
        parent = os.path.dirname(path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(path, "w", encoding="utf-8") as fp:
            json.dump(status, fp, ensure_ascii=False, indent=2)
            fp.write("\n")
    except OSError as exc:
        print(f"⚠️ 상태 파일 기록 실패({path}): {exc}")


def record_success(summary: Dict[str, Any], started_at: str, finished_at: str,
                   path: str = STATUS_PATH) -> Dict[str, Any]:
    """성공 상태를 기록한다. 연속 실패 수는 0으로 돌고, 실패 중이던 기간은
    `failed_streak`로 남겨 둔다."""
    previous = read_status(path)
    status = {
        "ok": True,
        "started_at": started_at,
        "finished_at": finished_at,
        "last_success_at": finished_at,
        "consecutive_failures": 0,
        "failed_streak": previous.get("consecutive_failures") or 0,
        **{key: summary[key] for key in
           ("since", "listed", "collected", "speeches", "chars", "matched") if key in summary},
        "failed_meetings": len(summary.get("failed") or []),
    }
    write_status(status, path)
    print(STATUS_MARKER_OK)
    return status


def record_failure(error: str, started_at: str, finished_at: str,
                   path: str = STATUS_PATH) -> Dict[str, Any]:
    """실패 상태를 기록한다. 이전 상태의 연속 실패 수를 이어받아 1 늘리고,
    마지막 성공 시각이 알려져 있으면 보존한다."""
    previous = read_status(path)
    consecutive = int(previous.get("consecutive_failures") or 0) + 1
    if previous.get("ok"):
        last_success = previous.get("last_success_at") or previous.get("finished_at")
    else:
        last_success = previous.get("last_success_at")
    status = {
        "ok": False,
        "error": error,
        "started_at": started_at,
        "finished_at": finished_at,
        "last_success_at": last_success,
        "consecutive_failures": consecutive,
    }
    write_status(status, path)
    print(STATUS_MARKER_FAILED)
    print(f"::warning::발언 수집 실패 — 연속 {consecutive}회. 상태: {path}. "
          f"실행 이력 기준 연속 실패 알림은 Pipeline Watchdog이 담당합니다(이슈 #178)")
    return status


# ─── 목록 파싱 ────────────────────────────────────────────

def clean_text(value: str) -> str:
    """HTML 조각 → 한 줄 텍스트."""
    text = re.sub(r"<br\s*/?>", " ", value or "")
    text = _TAG_RE.sub("", text)
    text = html_mod.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def parse_dot_date(text: str) -> Optional[str]:
    match = _DATE_RE.search(text or "")
    if not match:
        return None
    return f"{match.group(1)}-{int(match.group(2)):02d}-{int(match.group(3)):02d}"


def parse_meeting_entries(page: str) -> List[Dict[str, Any]]:
    """목록 응답 → 회의 항목. 부록(보존부록) 항목은 뺀다."""
    entries: Dict[str, Dict[str, Any]] = {}
    for match in re.finditer(r'<a\b[^>]*class="tit ord_num"[^>]*>', page):
        tag = match.group(0)
        mid = re.search(r'data-id="(\d+)"', tag)
        if not mid:
            continue
        strong = re.search(r"<strong>(.*?)</strong>", page[match.end():match.end() + 1500], re.S)
        raw_label = strong.group(1) if strong else ""
        # (부록) 링크는 회의 항목에 늘 붙는다 — 항목 판별에서는 지우고 본다.
        raw_label = re.sub(r'<a\b[^>]*class="btn_appendix"[^>]*>.*?</a>', "", raw_label, flags=re.S)
        label = clean_text(raw_label).lstrip("-> ").strip()
        title_attr = re.search(r'title="([^"]*)"', tag)
        title = title_attr.group(1).strip() if title_attr and title_attr.group(1).strip() else label
        if "부록" in label or "부록" in title:
            continue
        conf_dt = parse_dot_date(label) or parse_dot_date(title)
        degree = _DEGREE_RE.search(label) or _DEGREE_RE.search(title)
        entries.setdefault(mid.group(1), {
            "mnts_id": mid.group(1),
            "label": label,
            "title": title,
            "conf_dt": conf_dt,
            "degree": int(degree.group(1)) if degree else None,
        })
    return list(entries.values())


def parse_session_tree(page: str) -> List[Dict[str, Any]]:
    """전체회의록 목록 페이지 → 회기 목록. (제439회 (2026. 09. 01. ~ 2026. 12. 09.))"""
    sessions: Dict[int, Dict[str, Any]] = {}
    for match in re.finditer(
            r'data-sess="(\d+)"\s+data-th="\d+"\s+data-class="1"(.{0,600}?)</a>', page, re.S):
        sess_no = int(match.group(1))
        label = clean_text(match.group(2))
        dates = _DATE_RE.findall(label)
        if not dates or sess_no in sessions:
            continue
        kind = _KIND_RE.search(label)
        sessions[sess_no] = {
            "sess_no": sess_no,
            "kind": kind.group(1) if kind else None,
            "bg_dt": f"{dates[0][0]}-{int(dates[0][1]):02d}-{int(dates[0][2]):02d}",
            "ed_dt": (f"{dates[1][0]}-{int(dates[1][1]):02d}-{int(dates[1][2]):02d}"
                      if len(dates) > 1 else None),
        }
    return [sessions[k] for k in sorted(sessions)]


def parse_committee_tree(page: str) -> List[Dict[str, str]]:
    """상임위원회 탭 페이지 → [{code, name}]."""
    committees: Dict[str, str] = {}
    for match in re.finditer(r'class="tit cmit" id="cmit_([A-Z]+)"[^>]*>(.*?)</a>', page, re.S):
        committees.setdefault(match.group(1), clean_text(match.group(2)))
    return [{"code": code, "name": name} for code, name in committees.items()]


def _session_pages(client: httpx.Client, sess_no: int, class_id: int) -> str:
    return _post(client, "/mnts/async/sess.do", {
        "th_sch": AGE, "sess_sch": sess_no, "class_id_sch": class_id, "cmit_chk": "all"})


def _committee_meetings_page(client: httpx.Client, code: str, class_id: int) -> str:
    """위원회 1개의 회의록 목록(전체 회기). sess_sch를 비우면 회기 전체가 한 번에 온다."""
    return _post(client, "/mnts/async/cmit.do", {
        "council_cd_sch": "", "th_sch": AGE, "class_id_sch": class_id, "sess_sch": "",
        "cmit_cd_sch": code, "cmit_id_sch": code, "cmit_chk": "all",
        "cmit_chk_cmit": "", "cmit_chk_sub": "", "cmit_chk_etc": "", "conf_year": ""})


def list_meetings(client: httpx.Client, since: str,
                  committees: Optional[Dict[int, List[Dict[str, str]]]] = None
                  ) -> List[Dict[str, Any]]:
    """since(YYYY-MM-DD) 이후 회의록 목록. 최신순.

    본회의(1)·예결위(4)는 회기별 탭, 상임위(2)·특위(3)·국정감사(5)·국정조사(6)는
    위원회별 목록을 쓴다. 요청 수를 줄이려고 위원회 목록은 sess_sch 없이 한 번에 받는다.
    """
    index = _get(client, f"{SITE}/mnts/total/{AGE}.do")
    sessions = [s for s in parse_session_tree(index)
                if (s["ed_dt"] or s["bg_dt"] or "") >= since]

    if committees is None:
        committees = {class_id: parse_committee_tree(
            _get(client, f"{SITE}/mnts/total/{AGE}.do?class_id_sch={class_id}&cmit_chk=all"))
            for class_id in (2, 3, 5, 6)}

    found: Dict[str, Dict[str, Any]] = {}

    def take(entry: Dict[str, Any], session: Optional[Dict[str, Any]], label: str) -> None:
        if not entry["conf_dt"] or entry["conf_dt"] < since:
            return
        entry.update({"sess_no": session["sess_no"] if session else None,
                      "sess_kind": session["kind"] if session else None,
                      "class_label": label})
        found.setdefault(entry["mnts_id"], entry)

    for session in sessions:
        for class_id in (1, 4):
            try:
                page = _session_pages(client, session["sess_no"], class_id)
            except httpx.HTTPError as exc:
                print(f"⚠️ 회기 {session['sess_no']} {CLASS_TABS[class_id]} 목록 실패: {exc}")
                continue
            for entry in parse_meeting_entries(page):
                take(entry, session, CLASS_TABS[class_id])

    for class_id in (2, 3, 5, 6):
        for committee in committees.get(class_id, []):
            try:
                page = _committee_meetings_page(client, committee["code"], class_id)
            except httpx.HTTPError as exc:
                print(f"⚠️ {CLASS_TABS[class_id]} {committee['name']} 목록 실패: {exc}")
                continue
            for entry in parse_meeting_entries(page):
                entry["committee_hint"] = committee["name"]
                take(entry, None, CLASS_TABS[class_id])
    meetings = sorted(found.values(), key=lambda m: (m["conf_dt"] or "", m["mnts_id"]), reverse=True)
    return meetings


# ─── 회의록 원문 파싱 ─────────────────────────────────────

def parse_minutes_meta(page: str) -> Dict[str, Any]:
    """회의록 머리글 → 회의명·일자·회기·위원회·소위."""
    match = _TITLE_RE.search(page)
    if not match:
        return {"title": "", "conf_dt": None, "sess_no": None, "sess_kind": None,
                "committee": None, "subcommittee": None, "degree": None}
    title = clean_text(match.group(1))
    conf_dt = parse_dot_date(clean_text(match.group(2)))
    sess = _SESSION_RE.search(title)
    kind = _KIND_RE.search(title)
    degree = _DEGREE_RE.search(title)
    rest = _SESSION_RE.sub("", title)
    rest = _KIND_RE.sub("", rest)
    rest = re.sub(r"제\s*\d+\s*대\s*(국회)?", "", rest)
    rest = _DEGREE_RE.sub("", rest).strip()
    rest = re.sub(r"\s+", " ", rest)
    sub = re.search(r"\(([^)]*소위원회)\)", rest)
    committee = re.sub(r"\([^)]*\)", "", rest).strip() or None
    return {
        "title": title,
        "conf_dt": conf_dt,
        "sess_no": int(sess.group(1)) if sess else None,
        "sess_kind": kind.group(1) if kind else None,
        "degree": int(degree.group(1)) if degree else None,
        "committee": committee,
        "subcommittee": sub.group(1).strip() if sub else None,
    }


def parse_minutes(page: str) -> Dict[str, Any]:
    """회의록 원문 HTML → 발언 목록.

    발언 1건의 본문은 다음 발언자·안건 제목·시각 표시가 나오기 전까지로 자른다.
    (자르지 않으면 다음 안건 제목이 앞 발언 끝에 붙는다.)
    """
    meta = parse_minutes_meta(page)
    agendas: Dict[str, str] = {}
    events: List[Tuple[int, str, Any]] = []
    for match in _AGENDA_RE.finditer(page):
        id_match = _AGENDA_ID_RE.search(match.group(1))
        if not id_match:
            continue
        key = f"item{id_match.group(1)}"
        title = clean_text(re.sub(r'<a\b[^>]*class="btn_move[^>]*>.*?</a>', '', match.group(1), flags=re.S))
        agendas.setdefault(key, title)
        events.append((match.start(), "agenda", key))
    for match in _SPK_RE.finditer(page):
        events.append((match.start(), "speech", (match.group(1), match.group(2), match.group(3))))
    for match in _TIME_RE.finditer(page):
        events.append((match.start(), "break", None))
    events.sort(key=lambda e: e[0])

    speeches: List[Dict[str, Any]] = []
    for i, (pos, kind, data) in enumerate(events):
        if kind != "speech":
            continue
        end = events[i + 1][0] if i + 1 < len(events) else len(page)
        item_no, cls, attrs = data
        block = page[pos:end]
        talk_at = block.find('<div class="talk">')
        body = clean_text(block[talk_at:]) if talk_at >= 0 else ""
        name = re.search(r'data-name="([^"]*)"', attrs)
        position = re.search(r'data-pos="([^"]*)"', attrs)
        mem_id = re.search(r'data-mem_id="([^"]*)"', attrs)
        speeches.append({
            "speech_no": len(speeches) + 1,
            "item_no": f"item{item_no}",
            "agenda_title": agendas.get(f"item{item_no}", ""),
            "speaker": clean_text(name.group(1)) if name else "",
            "position": clean_text(position.group(1)) if position else "",
            "site_member_id": mem_id.group(1) if mem_id else None,
            "body": body,
            "chars": len(body),
        })
    return {**meta, "agendas": agendas, "speeches": speeches}


def parse_minutes_url(mnts_id: str) -> str:
    return f"{SITE}/viewer/minutes/xml.do?id={mnts_id}&type=view"


def fetch_minutes(client: httpx.Client, mnts_id: str) -> str:
    return _get(client, parse_minutes_url(mnts_id))


# ─── 의원 매칭 ────────────────────────────────────────────

def unique_member_map(conn: sqlite3.Connection) -> Dict[str, Dict[str, str]]:
    """이름 → {mona_cd, poly_nm}. 동명이인(2명 이상)은 넣지 않는다(이슈 #43 방침).

    members 테이블이 없으면(로컬 단독 실행) 빈 map을 돌려주고 수집만 계속한다.
    """
    try:
        rows = conn.execute(
            "SELECT mona_cd, hg_nm, poly_nm FROM members WHERE hg_nm IS NOT NULL").fetchall()
    except sqlite3.OperationalError:
        print("⚠️ members 테이블이 없어 의원 매칭 없이 수집합니다")
        return {}
    buckets: Dict[str, List[Any]] = {}
    for mona_cd, hg_nm, poly_nm in rows:
        name = re.sub(r"\s+", "", str(hg_nm))
        if name:
            buckets.setdefault(name, []).append((mona_cd, poly_nm))
    return {name: {"mona_cd": items[0][0], "poly_nm": items[0][1] or ""}
            for name, items in buckets.items() if len(items) == 1}


# ─── DB ──────────────────────────────────────────────────

def init_speech_tables(db_path: str = DB_PATH) -> None:
    conn = sqlite3.connect(db_path, timeout=60)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS speech_meetings (
            mnts_id TEXT PRIMARY KEY,
            title TEXT,
            sess_no INTEGER,
            sess_kind TEXT,
            class_label TEXT,
            committee TEXT,
            subcommittee TEXT,
            conf_dt TEXT,
            n_speeches INTEGER,
            chars INTEGER,
            n_members INTEGER,
            source_url TEXT,
            collected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS speeches (
            mnts_id TEXT NOT NULL,
            speech_no INTEGER NOT NULL,
            mona_cd TEXT,
            hg_nm TEXT,
            poly_nm TEXT,
            position TEXT,
            committee TEXT,
            subcommittee TEXT,
            conf_dt TEXT,
            agenda_no TEXT,
            agenda_title TEXT,
            chars INTEGER,
            body TEXT,
            PRIMARY KEY (mnts_id, speech_no)
        )
    """)
    cur.execute("CREATE INDEX IF NOT EXISTS idx_speeches_member ON speeches (mona_cd, conf_dt)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_speeches_date ON speeches (conf_dt)")
    conn.commit()
    conn.close()


def collected_ids(db_path: str = DB_PATH) -> set:
    if not os.path.exists(db_path):
        return set()
    conn = sqlite3.connect(db_path, timeout=60)
    try:
        return {row[0] for row in conn.execute("SELECT mnts_id FROM speech_meetings")}
    except sqlite3.OperationalError:
        return set()
    finally:
        conn.close()


def save_meeting(conn: sqlite3.Connection, meeting: Dict[str, Any],
                 parsed: Dict[str, Any], members: Dict[str, Dict[str, str]]) -> Dict[str, int]:
    rows = []
    matched = 0
    for speech in parsed["speeches"]:
        member = members.get(re.sub(r"\s+", "", speech["speaker"]))
        if member:
            matched += 1
        rows.append((
            meeting["mnts_id"], speech["speech_no"],
            member["mona_cd"] if member else None,
            speech["speaker"], member["poly_nm"] if member else None,
            speech["position"], parsed["committee"], parsed["subcommittee"],
            parsed["conf_dt"], speech["item_no"], speech["agenda_title"],
            speech["chars"], speech["body"],
        ))
    conn.executemany("""
        INSERT OR REPLACE INTO speeches (
            mnts_id, speech_no, mona_cd, hg_nm, poly_nm, position,
            committee, subcommittee, conf_dt, agenda_no, agenda_title, chars, body
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, rows)
    conn.execute("""
        INSERT OR REPLACE INTO speech_meetings (
            mnts_id, title, sess_no, sess_kind, class_label, committee, subcommittee,
            conf_dt, n_speeches, chars, n_members, source_url, collected_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, (
        meeting["mnts_id"], parsed["title"], meeting.get("sess_no") or parsed["sess_no"],
        meeting.get("sess_kind") or parsed["sess_kind"], meeting.get("class_label"),
        parsed["committee"], parsed["subcommittee"], parsed["conf_dt"],
        len(rows), sum(speech["chars"] for speech in parsed["speeches"]),
        len({speech["speaker"] for speech in parsed["speeches"]}),
        parse_minutes_url(meeting["mnts_id"]),
    ))
    return {"speeches": len(rows), "chars": sum(s["chars"] for s in parsed["speeches"]),
            "matched": matched}


# ─── 원문 복구(backfill) ─────────────────────────────────

def count_meetings_missing_bodies(conn: sqlite3.Connection, since: str) -> int:
    """`since`(YYYY-MM-DD) 이후 발언 중 본문이 NULL인 회의 수."""
    try:
        return int(conn.execute(
            "SELECT COUNT(DISTINCT mnts_id) FROM speeches "
            "WHERE body IS NULL AND conf_dt >= ?", (since,)).fetchone()[0] or 0)
    except sqlite3.OperationalError:
        return 0


def meetings_missing_bodies(conn: sqlite3.Connection, since: str,
                            limit: Optional[int] = None) -> List[Dict[str, Any]]:
    """`since` 이후 본문이 비어 있는 회의를 최신순으로 돌려준다.

    이미 본문이 있는 회의는 나오지 않으므로 복구를 다시 돌려도 같은 일을 하지 않는다(멱등).
    """
    sql = ("SELECT mnts_id, MIN(conf_dt) AS conf_dt, COUNT(*) AS missing "
           "FROM speeches WHERE body IS NULL AND conf_dt >= ? "
           "GROUP BY mnts_id ORDER BY conf_dt DESC, mnts_id DESC")
    params: List[Any] = [since]
    if limit:
        sql += " LIMIT ?"
        params.append(int(limit))
    try:
        rows = conn.execute(sql, params).fetchall()
    except sqlite3.OperationalError:
        return []
    return [{"mnts_id": row[0], "conf_dt": row[1], "missing": int(row[2] or 0)} for row in rows]


def restore_meeting_bodies(conn: sqlite3.Connection, mnts_id: str,
                           parsed: Dict[str, Any]) -> Dict[str, int]:
    """파싱된 회의록으로 그 회의의 빈 본문·안건명만 채운다.

    - `body`가 NULL인 행만 UPDATE한다. 이미 본문이 있는 행은 건드리지 않는다.
    - 발화자 이름이 저장된 `hg_nm`과 다르면 건너뛴다 — 회의록이 개정되어 발언 번호가
      달라졌을 때 다른 사람 발언을 붙이는 것을 막는다(이름은 같은 파서가 저장한 값이다).
    - 없는 발언 번호를 새로 INSERT하지 않는다(건수·집계를 바꾸지 않는다).
    """
    try:
        rows = conn.execute(
            "SELECT speech_no, hg_nm FROM speeches WHERE mnts_id = ? AND body IS NULL",
            (mnts_id,)).fetchall()
    except sqlite3.OperationalError:
        return {"filled": 0, "name_mismatch": 0, "candidates": 0}
    wanted = {int(no): (name or "") for no, name in rows}
    updates: List[Tuple[Any, ...]] = []
    mismatch = 0
    for speech in parsed.get("speeches") or []:
        no = int(speech["speech_no"])
        if no not in wanted:
            continue
        saved_name = re.sub(r"\s+", "", wanted[no])
        new_name = re.sub(r"\s+", "", speech.get("speaker") or "")
        if saved_name and new_name and saved_name != new_name:
            mismatch += 1
            continue
        # 파싱된 본문이 빈 문자열이어도 그대로 쓴다 — NULL로 두면 이 회의가 매 실행마다
        # 다시 "복구 필요"로 잡혀 상한을 소모한다(빈 발언은 원래 저장도 ''다).
        updates.append((speech.get("body") or "", speech.get("agenda_title") or "",
                        mnts_id, no))
    if updates:
        conn.executemany(
            "UPDATE speeches SET body = ?, "
            "agenda_title = COALESCE(NULLIF(agenda_title, ''), ?) "
            "WHERE mnts_id = ? AND speech_no = ? AND body IS NULL",
            updates)
        conn.commit()
    return {"filled": len(updates), "name_mismatch": mismatch, "candidates": len(wanted)}


def backfill_speech_bodies(db_path: str = DB_PATH, window_days: Optional[int] = None,
                           max_meetings: Optional[int] = None,
                           max_seconds: Optional[int] = None,
                           since: Optional[str] = None,
                           gzip_mode: Optional[bool] = None,
                           client: Optional[httpx.Client] = None,
                           fetch_page: Optional[Any] = None,
                           log: Any = print) -> Dict[str, Any]:
    """회의록에서 빈 발언 원문을 다시 받아 채운다. gzip 업로드 모드에서만 한다.

    평문 업로드 모드에서는 보관 기간(30일)이 다시 지우므로 손해만 보고 복구하지 않는다.
    한 실행에 회의 `max_meetings`(기본 60)개까지만 처리하고 남은 회의 수를 로그로 남긴다.
    """
    import speech_topics

    policy = speech_topics.retention_policy(gzip_mode=gzip_mode)
    log(speech_topics.describe_policy(policy))
    if not policy["gzip"]:
        log("발언 원문 복구 건너뜀 — gzip 업로드가 아니어서 30일 보관 정책이 다시 지웁니다")
        return {"skipped": True, "reason": "non-gzip"}

    window_days = DEFAULT_WINDOW_DAYS if window_days is None else window_days
    max_meetings = DEFAULT_BACKFILL_MAX_MEETINGS if max_meetings is None else max_meetings
    max_seconds = DEFAULT_BACKFILL_MAX_SECONDS if max_seconds is None else max_seconds
    since = since or _window_start(window_days)

    init_speech_tables(db_path)
    own_client = False
    page_loader = fetch_page
    if page_loader is None:
        if client is None:
            client = _client()
            own_client = True
        page_loader = lambda mid: fetch_minutes(client, mid)  # noqa: E731
    started = time.monotonic()
    summary: Dict[str, Any] = {
        "since": since, "gzip": True, "remaining_before": 0, "remaining_after": 0,
        "attempted": 0, "restored_meetings": 0, "restored_speeches": 0,
        "name_mismatch": 0, "failed": [], "stopped_by": None,
    }
    conn = sqlite3.connect(db_path, timeout=120)
    try:
        summary["remaining_before"] = count_meetings_missing_bodies(conn, since)
        todo = meetings_missing_bodies(conn, since, limit=max_meetings)
        log(f"발언 원문 복구: 기간 {since} 이후 본문 없는 회의 {summary['remaining_before']:,}개 "
            f"· 이번 실행 상한 {max_meetings}개")
        for meeting in todo:
            if time.monotonic() - started > max_seconds:
                summary["stopped_by"] = "time"
                print(f"⏱️ 복구 시간 예상({max_seconds}s) 소진 — 남은 회의는 다음 실행에서")
                break
            mid = meeting["mnts_id"]
            summary["attempted"] += 1
            try:
                parsed = parse_minutes(page_loader(mid))
            except Exception as exc:  # noqa: BLE001 - 한 회의 실패로 전체를 멈추지 않는다
                summary["failed"].append({"mnts_id": mid, "error": str(exc)})
                print(f"⚠️ 회의 {mid} 회의록 재수집 실패: {exc}")
                continue
            if not parsed["speeches"]:
                summary["failed"].append({"mnts_id": mid, "error": "발언 0건 (형식 확인 필요)"})
                continue
            stat = restore_meeting_bodies(conn, mid, parsed)
            summary["name_mismatch"] += stat["name_mismatch"]
            summary["restored_speeches"] += stat["filled"]
            if stat["filled"]:
                summary["restored_meetings"] += 1
            elif stat["name_mismatch"]:
                summary["failed"].append({"mnts_id": mid,
                                          "error": f"발화자 불일치 {stat['name_mismatch']}건"})
            time.sleep(0.3)
        summary["remaining_after"] = count_meetings_missing_bodies(conn, since)
    finally:
        conn.close()
        if own_client:
            client.close()
    log(f"발언 원문 복구: 회의 {summary['restored_meetings']}개 · 발언 "
        f"{summary['restored_speeches']:,}건 채움 · 실패 {len(summary['failed'])}개 · "
        f"남은 회의 {summary['remaining_after']:,}개")
    return summary


# ─── 수집 실행 ────────────────────────────────────────────

def _window_start(days: int, today: Optional[date] = None) -> str:
    """수집 기간 창의 시작일. 기본 14일(첫 배포 측정용)."""
    today = today or datetime.now(timezone.utc).astimezone(timezone(timedelta(hours=9))).date()
    return (today - timedelta(days=days)).isoformat()


def collect(window_days: int = DEFAULT_WINDOW_DAYS,
            max_meetings: int = DEFAULT_MAX_MEETINGS,
            max_seconds: int = DEFAULT_MAX_SECONDS,
            db_path: str = DB_PATH,
            since: Optional[str] = None,
            client: Optional[httpx.Client] = None) -> Dict[str, Any]:
    """회의록 발언 수집. 실패한 회의는 건너뛰고 계속한다."""
    since = since or _window_start(window_days)
    init_speech_tables(db_path)
    done = collected_ids(db_path)
    own_client = client is None
    client = client or _client()
    started = time.monotonic()
    summary = {"since": since, "listed": 0, "new": 0, "collected": 0, "speeches": 0,
               "chars": 0, "matched": 0, "failed": [], "skipped_existing": 0}

    try:
        meetings = list_meetings(client, since)
        summary["listed"] = len(meetings)
        pending = [m for m in meetings if m["mnts_id"] not in done]
        summary["skipped_existing"] = len(meetings) - len(pending)
        conn = sqlite3.connect(db_path, timeout=120)
        try:
            members = unique_member_map(conn)
            for meeting in pending:
                if summary["collected"] >= max_meetings:
                    break
                if time.monotonic() - started > max_seconds:
                    print(f"⏱️ 시간 예산({max_seconds}s) 소진 — 남은 회의는 다음 실행에서")
                    break
                try:
                    page = fetch_minutes(client, meeting["mnts_id"])
                    parsed = parse_minutes(page)
                except Exception as exc:  # noqa: BLE001 - 한 회의 실패로 전체를 멈추지 않는다
                    summary["failed"].append({"mnts_id": meeting["mnts_id"], "error": str(exc)})
                    print(f"⚠️ 회의 {meeting['mnts_id']} 수집 실패: {exc}")
                    continue
                if not parsed["speeches"]:
                    summary["failed"].append({"mnts_id": meeting["mnts_id"],
                                              "error": "발언 0건 (형식 확인 필요)"})
                    continue
                stat = save_meeting(conn, meeting, parsed, members)
                conn.commit()
                summary["collected"] += 1
                summary["new"] += 1
                summary["speeches"] += stat["speeches"]
                summary["chars"] += stat["chars"]
                summary["matched"] += stat["matched"]
                time.sleep(0.3)
        finally:
            conn.close()
    finally:
        if own_client:
            client.close()
    return summary


def main(argv: Optional[List[str]] = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="국회 회의록 발언 수집 (이슈 #43)")
    parser.add_argument("--window", type=int, default=DEFAULT_WINDOW_DAYS,
                        help="수집 기간 창(일). 기본 14")
    parser.add_argument("--max", type=int, default=DEFAULT_MAX_MEETINGS,
                        help="이번 실행에서 받을 회의 수 상한. 기본 40")
    parser.add_argument("--max-seconds", type=int, default=DEFAULT_MAX_SECONDS)
    parser.add_argument("--backfill-max", type=int, default=DEFAULT_BACKFILL_MAX_MEETINGS,
                        help="이번 실행에서 원문을 복구할 회의 수 상한. 기본 60")
    parser.add_argument("--backfill-max-seconds", type=int, default=DEFAULT_BACKFILL_MAX_SECONDS)
    parser.add_argument("--since", type=str, default=None, help="YYYY-MM-DD (테스트용)")
    parser.add_argument("--list-only", action="store_true", help="목록만 세고 끝낸다")
    parser.add_argument("--db", type=str, default=DB_PATH)
    args = parser.parse_args(argv)

    if args.list_only:
        since = args.since or _window_start(args.window)
        with _client() as client:
            meetings = list_meetings(client, since)
        print(f"기간 {since} 이후 회의록 {len(meetings)}건")
        by_month: Dict[str, int] = {}
        for meeting in meetings:
            by_month[meeting["conf_dt"][:7]] = by_month.get(meeting["conf_dt"][:7], 0) + 1
        for month in sorted(by_month):
            print(f"  {month}: {by_month[month]}")
        return 0

    started_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        summary = collect(window_days=args.window, max_meetings=args.max,
                          max_seconds=args.max_seconds, db_path=args.db, since=args.since)
    except Exception as exc:  # noqa: BLE001 - 실패를 상태로 남긴 뒤 그대로 실패 종료한다
        record_failure(f"{type(exc).__name__}: {exc}", started_at,
                       datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
        raise
    record_success(summary, started_at, datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    print(f"기간 {summary['since']} 이후 · 목록 {summary['listed']}건 · 이미 수집 "
          f"{summary['skipped_existing']}건 · 이번 {summary['collected']}건 · 발언 "
          f"{summary['speeches']:,}건 · 글자 {summary['chars']:,} · 매칭 {summary['matched']:,} · "
          f"실패 {len(summary['failed'])}건")

    # 원문 복구(gzip 업로드 모드에서만) — 주제 저장·기간 정리보다 먼저 해야 복구분까지
    # 같은 실행에서 분류되고, 아직 빈 발언을 보관 기간으로 오해해 지우지 않는다.
    if os.getenv("SPEECH_SKIP_BACKFILL") != "1":
        try:
            backfill_speech_bodies(db_path=args.db, window_days=args.window,
                                   max_meetings=args.backfill_max,
                                   max_seconds=args.backfill_max_seconds)
        except Exception as exc:  # noqa: BLE001 - 복구가 실패해도 수집 결과는 남긴다
            print(f"⚠️ 발언 원문 복구 실패 (계속 진행): {exc}")
    else:
        print("SPEECH_SKIP_BACKFILL=1 — 발언 원문 복구 건너뜀")

    # 원문 보관 정책(이슈: bills.db 300 MiB 초과) — 본문을 지우기 전에 발언별 주제를
    # `speech_topics`에 저장하고, 보관 기간(gzip 182일 / 평문 30일)이 지난 본문만 지운다.
    # 기간은 `speech_topics.retention_policy()`가 워크플로의 업로드 방식으로 정한다.
    try:
        import speech_topics

        speech_topics.maintain_after_collect(args.db)
    except Exception as exc:  # noqa: BLE001 - 원문 정리가 실패해도 수집 결과는 남긴다
        print(f"⚠️ 발언 원문 정리 실패 (계속 진행): {exc}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
