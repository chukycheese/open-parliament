#!/usr/bin/env python3
"""bills.db -> web/data/*.json (정적 사이트 빌드용 데이터 내보내기)

생성물:
- bills.json            요약된 법안 목록
- members.json          의원 목록 + 표결 집계 + 표결 참여율(vote_participation)
- votes.json            표결 의안 목록 (집계 포함)
- votes/{bill_id}.json  의안별 표결 명단
- members/{mona_cd}.json 의원별 표결 이력

의원 비교(이슈 #1)용 정적 파일 (public/data — 브라우저가 직접 fetch):
- public/data/members-index.json      비교 화면의 의원 선택 목록 (요약)
- public/data/members/{mona_cd}.json  의원별 표결(찬성/반대/기권) + 공동발의 파트너 집계

주제 분류용(이슈: 의원 주최 국회 행사):
- seminars.json          의원 주최 세미나·토론회 (최근 12개월, 주최 원문 + 매칭된 의원 id)
- member-proposals.json  의원별 대표발의 bill_id 목록 (제목 주제 분류는 web/lib/topicTags.mjs)

예산·결산(이슈 #81):
- budget.json           22대 예산안·추경·기금운용계획안·결산과 예결위·본회의 단계, 표결 수
"""
import json
import os
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, Optional

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from db import init_vote_tables, normalize_cmits, normalize_party  # noqa: E402
from db_duckdb import get_all_bills as get_all_bills_duck  # noqa: E402
from seminar_hosts import build_name_index, looks_like_member_name, match_members  # noqa: E402

DATA_DIR = os.path.join(BASE, "web", "data")
PUBLIC_DATA_DIR = os.path.join(BASE, "web", "public", "data")
REQUIRED = ("bill_id", "bill_name", "proposer", "propose_date", "one_line_summary")
RESULTS = ("찬성", "반대", "기권", "불참")
# 표결 '의사 표시'로 집계하는 값 (불참은 참여로 보지 않는다)
CAST_RESULTS = ("찬성", "반대", "기권")
TOP_PARTNERS = 10  # 의원 상세에 노출할 공동발의 파트너 수(전체 상위·교차정당 상위 각각)
KEY_PROPOSAL_PRIORITY = {
    "원안가결": 0,
    "수정가결": 0,
    "대안반영폐기": 1,
    "수정안반영폐기": 1,
}
# analyzed_bills에 없거나 비어 있는 처리결과 메타데이터 (이슈 #2 — /stats 집계용)
PROC_FIELDS = (
    "proc_result", "proc_dt", "committee", "cmt_proc_result", "cmt_proc_dt",
    "committee_dt", "law_proc_dt", "law_proc_result",
    # 발의 주체(의원/정부/위원장) — 이슈 #22. 필드가 없는 예전 DB에서는 None으로 남는다.
    "proposer_kind",
)


def _dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
        f.write("\n")


def _text(value):
    """DuckDB/API에서 온 값을 JSON에 쓸 수 있는 문자열로 정규화한다."""
    if value is None or value == "":
        return None
    if isinstance(value, str):
        return value.strip() or None
    if isinstance(value, float) and value != value:  # NaN
        return None
    iso = getattr(value, "isoformat", None)
    if callable(iso):  # datetime.date / datetime
        return iso()[:10]
    return str(value)


def _load_registry_meta():
    """의안 레지스트리에서 처리결과 메타데이터를 모은다.

    analyzed_bills(요약 완료본)는 요약 시점의 값만 갖고 있어 proc_result가
    대부분 비어 있다. 매일 도는 dlt 수집본(assembly.bill_backlog)을 우선 쓰고,
    없으면 fetch_proposers.py가 채우는 SQLite assembly_bills를 쓴다.
    반환값: {bill_id: {field: value}} — 값이 있는 필드만 담는다.
    """
    meta = {}

    def merge(bill_id, row):
        if not bill_id:
            return
        entry = meta.setdefault(bill_id, {})
        for field in PROC_FIELDS:
            value = _text(row.get(field))
            if value:
                entry[field] = value

    db_path = os.path.join(BASE, "bills.db")
    if os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            conn.row_factory = sqlite3.Row
            # assembly_bills는 스키마가 좁다(처리결과·위원회만 있음) — 있는 열만 읽는다.
            columns = {r[1] for r in conn.execute("PRAGMA table_info(assembly_bills)")}
            fields = [f for f in PROC_FIELDS if f in columns]
            if "bill_id" in columns and fields:
                for r in conn.execute(
                    "SELECT bill_id, " + ", ".join(fields) + " FROM assembly_bills"
                ):
                    merge(r["bill_id"], {f: r[f] for f in fields})
            conn.close()
        except sqlite3.Error as exc:
            print(f"registry(SQLite assembly_bills) 건너뜀: {exc}")

    duck_path = os.path.join(BASE, "bills_dlt.duckdb")
    if os.path.exists(duck_path):
        try:
            import duckdb
            conn = duckdb.connect(duck_path, read_only=True)
            # 수집 스키마가 늘어나는 중이라(이슈 #22 proposer_kind) 있는 열만 읽는다.
            # PRAGMA table_info 행은 (cid, name, type, …) — 이름은 두 번째 열이다.
            columns = {
                r[1] for r in conn.execute(
                    "PRAGMA table_info('assembly.bill_backlog')"
                ).fetchall()
            }
            fields = [f for f in PROC_FIELDS if f in columns]
            if fields:
                rows = conn.execute(
                    "SELECT bill_id, " + ", ".join(fields) + " FROM assembly.bill_backlog"
                ).fetchall()
                for r in rows:
                    merge(r[0], dict(zip(fields, r[1:])))
            conn.close()
        except Exception as exc:  # 테이블 없음·DuckDB 미설치 등
            print(f"registry(DuckDB bill_backlog) 건너뜀: {exc}")
    return meta


def _proposer_party_by_bill():
    """대표발의자 정당(현재 정당 기준). members·bill_proposers가 없으면 빈 dict."""
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        return {}
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        parties = {}
        for r in conn.execute(
            "SELECT p.bill_id, m.poly_nm FROM bill_proposers p "
            "JOIN members m ON m.mona_cd = p.mona_cd "
            "WHERE p.role = '대표발의'"
        ):
            party = normalize_party(_text(r["poly_nm"]))
            if party:
                parties[r["bill_id"]] = party
        conn.close()
        return parties
    except sqlite3.Error as exc:
        print(f"대표발의자 정당 건너뜀: {exc}")
        return {}


def _alternative_originals() -> Dict[str, Dict[str, Any]]:
    """대안반영폐기 원안 → {decision_date}. (이슈 #80)

    저장소에 커밋된 web/data/bill-alternatives.json(전체 기준선)을 먼저 읽고,
    SQLite 연결 테이블(수집 단계 최신분)로 덮어쓴다. 원안의 처리결과가 비어 있는 경우
    이 색인으로 '대안반영폐기'를 채워 상태 배지와 연결 안내가 어긋나지 않게 한다.
    """
    originals: Dict[str, Dict[str, Any]] = {}
    path = os.path.join(DATA_DIR, "bill-alternatives.json")
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                payload = json.load(f)
            for bill_id, entry in (payload.get("by_original") or {}).items():
                originals[bill_id] = {"decision_date": (entry or {}).get("decision_date")}
        except (OSError, ValueError):
            pass

    db_path = os.path.join(BASE, "bills.db")
    if os.path.exists(db_path):
        try:
            conn = sqlite3.connect(db_path)
            for bill_id, decision_date in conn.execute(
                "SELECT l.bill_id, a.decision_date FROM bill_alternative_links l "
                "JOIN bill_alternatives a ON a.bill_id = l.alt_bill_id"
            ):
                originals[bill_id] = {"decision_date": decision_date}
            conn.close()
        except sqlite3.Error:
            pass
    return originals


def _fill_alternative_results(bills, originals: Dict[str, Dict[str, Any]]) -> int:
    """처리결과가 빈 원안을 '대안반영폐기'로 채운다. 채운 건수를 돌려준다."""
    filled = 0
    for bill in bills:
        if bill.get("proc_result") or bill.get("bill_id") not in originals:
            continue
        bill["proc_result"] = "대안반영폐기"
        bill["proc_dt"] = bill.get("proc_dt") or originals[bill["bill_id"]].get("decision_date")
        filled += 1
    return filled


def export_bill_alternatives() -> None:
    """bills.db의 대안 연결 테이블 + 기존 기준선 JSON → web/data/bill-alternatives.json (이슈 #80).

    fetch_bill_alternatives.py가 채운 bill_alternatives·bill_alternative_links와
    저장소에 커밋된 web/data/bill-alternatives.json을 병합해 내보낸다. 테이블이 없거나
    비어 있으면 저장소에 커밋된 기존 파일을 그대로 둔다(빌드가 데이터 없이도 돈다).
    """
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        print("bill-alternatives 내보내기 건너뜀 (bills.db 없음) — 기존 파일 유지")
        return
    conn = sqlite3.connect(db_path)
    try:
        alt_count = conn.execute("SELECT COUNT(*) FROM bill_alternatives").fetchone()[0]
    except sqlite3.OperationalError as exc:
        print(f"bill-alternatives 내보내기 건너뜀 ({exc}) — 기존 파일 유지")
        conn.close()
        return
    conn.close()
    if not alt_count:
        print("bill-alternatives 내보내기 건너뜀 (0건) — 기존 파일 유지")
        return

    from fetch_bill_alternatives import build_payload, load_existing_substitutes

    data_out = os.path.join(DATA_DIR, "bill-alternatives.json")
    public_out = os.path.join(PUBLIC_DATA_DIR, "bill-alternatives.json")
    merged = load_existing_substitutes(db_path=db_path, out_path=data_out)
    payload = build_payload(list(merged.values()))
    for out_path in (data_out, public_out):
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
    print(
        f"exported bill-alternatives — 대안 {payload['counts']['substitutes']}건 "
        f"· 반영 원안 {payload['counts']['reflected']}건"
    )


def _load_backlog_counts(db_path: Optional[str] = None) -> Dict[str, Optional[int]]:
    """bills.db의 bill_backlog에서 대기·격리·전체 건수를 읽는다."""
    path = db_path or os.path.join(BASE, "bills.db")
    empty = {
        "pending_count": None,
        "blocked_count": None,
        "total_backlog_count": None,
    }
    if not os.path.exists(path):
        return empty
    conn = sqlite3.connect(path)
    try:
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='bill_backlog'"
        ).fetchone() is not None
        if not has_table:
            return empty
        rows = conn.execute(
            "SELECT status, COUNT(*) FROM bill_backlog GROUP BY status"
        ).fetchall()
        counts = {status: count for status, count in rows}
        return {
            "pending_count": counts.get("pending", 0),
            "blocked_count": counts.get("blocked", 0),
            "total_backlog_count": sum(counts.values()),
        }
    except sqlite3.Error as exc:
        print(f"backlog 통계 조회 건너뜀: {exc}")
        return empty
    finally:
        conn.close()


def build_export_meta(
    bills,
    db_path: Optional[str] = None,
    exported_at: Optional[str] = None,
) -> Dict[str, Any]:
    """export_json.py 산출물의 출처·최신 기준일·백로그 현황 메타데이터를 구성한다."""
    latest_created_at = max(
        (b["created_at"] for b in bills if b.get("created_at")),
        default=None,
    )
    latest_propose_date = max(
        (b["propose_date"] for b in bills if b.get("propose_date")),
        default=None,
    )
    backlog = _load_backlog_counts(db_path=db_path)
    return {
        "is_repo_snapshot": False,
        "exported_at": exported_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "latest_created_at": latest_created_at,
        "latest_propose_date": latest_propose_date,
        "pending_count": backlog["pending_count"],
        "blocked_count": backlog["blocked_count"],
        "total_backlog_count": backlog["total_backlog_count"],
    }


def _lead_proposer_by_bill():
    """대표발의 의원(mona_cd, hg_nm) 매핑. bill_proposers가 없으면 빈 dict."""
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        return {}
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        lead = {}
        for r in conn.execute(
            "SELECT bill_id, mona_cd, hg_nm FROM bill_proposers "
            "WHERE role = '대표발의' AND mona_cd IS NOT NULL AND mona_cd != ''"
        ):
            lead[r["bill_id"]] = {
                "mona_cd": r["mona_cd"],
                "hg_nm": _text(r["hg_nm"]),
            }
        conn.close()
        return lead
    except sqlite3.Error as exc:
        print(f"대표발의자 매핑 건너뜀: {exc}")
        return {}


def export_bills():
    bills = get_all_bills_duck(os.path.join(BASE, "bills_dlt.duckdb"))
    valid = [b for b in bills if all(b.get(key) for key in REQUIRED)]
    registry = _load_registry_meta()
    proposer_parties = _proposer_party_by_bill()
    lead_proposers = _lead_proposer_by_bill()
    result_filled = 0
    for b in valid:
        reg = registry.get(b["bill_id"]) or {}
        for field in PROC_FIELDS:
            if not b.get(field) and reg.get(field):
                b[field] = reg[field]
                if field == "proc_result":
                    result_filled += 1
        b["proposer_party"] = proposer_parties.get(b["bill_id"])
        if b["bill_id"] in lead_proposers:
            b["lead_proposer"] = lead_proposers[b["bill_id"]]
        # 발의 주체는 항상 키를 둔다 — 화면·통계가 '미상'을 따로 셀 수 있게.
        b.setdefault("proposer_kind", None)
    # 위원회 심사 회의 기록 (CKCZ-69 타임라인) — DuckDB에서 읽기
    # (dlt만 돌린 새 DB에는 테이블이 없을 수 있으므로 없으면 건너뛴다)
    import duckdb
    con = duckdb.connect(os.path.join(BASE, "bills_dlt.duckdb"), read_only=True)
    meetings_by_bill = defaultdict(list)
    try:
        for r in con.execute(
            "SELECT bill_id, conf_nm, conf_dt, conf_rslt FROM committee_meetings ORDER BY bill_id, ord"
        ).fetchall():
            meetings_by_bill[r[0]].append({"nm": r[1], "dt": r[2], "rslt": r[3]})
    except Exception as exc:
        print(f"committee_meetings 건너뜀: {exc}")
    con.close()
    for b in valid:
        if b["bill_id"] in meetings_by_bill:
            b["committee_meetings"] = meetings_by_bill[b["bill_id"]]
    alt_filled = _fill_alternative_results(valid, _alternative_originals())
    _dump(os.path.join(DATA_DIR, "bills.json"), valid)
    export_meta = build_export_meta(valid)
    _dump(os.path.join(DATA_DIR, "export-meta.json"), export_meta)
    print(
        f"exported {len(valid)} bills "
        f"(처리결과 보강 {result_filled}건, 대표발의자 정당 {len(proposer_parties)}건, "
        f"대안반영폐기 보강 {alt_filled}건)"
    )
    print(
        f"exported export-meta.json "
        f"(latest_created_at={export_meta['latest_created_at']}, "
        f"latest_propose_date={export_meta['latest_propose_date']}, "
        f"pending={export_meta['pending_count']}, blocked={export_meta['blocked_count']})"
    )
    return len(bills) - len(valid)


def build_partner_counts(conn):
    """의원별 공동발의 파트너 집계.

    같은 의안에 이름을 올린 의원 쌍을 세므로 대표발의·공동발의가 모두 반영되고,
    같은 정당 의원(타당)도 그대로 포함된다.
    반환값: ({mona_cd: Counter(partner -> 건수)}, {bill_id: set(mona_cd)}, {mona_cd: [bill_id]})
    """
    proposers_by_bill = defaultdict(set)
    bills_by_member = defaultdict(list)
    for r in conn.execute(
        "SELECT bill_id, mona_cd FROM bill_proposers "
        "WHERE mona_cd IS NOT NULL AND mona_cd != ''"
    ):
        proposers_by_bill[r["bill_id"]].add(r["mona_cd"])
        bills_by_member[r["mona_cd"]].append(r["bill_id"])
    counts = defaultdict(Counter)
    for monas in proposers_by_bill.values():
        if len(monas) < 2:
            continue
        for m in monas:
            for other in monas:
                if other != m:
                    counts[m][other] += 1
    return counts, proposers_by_bill, bills_by_member


def pick_partners(counter, is_same_party, limit_overall=10, limit_cross=10):
    """전체 상위 N + 교차정당 상위 N을 합쳐 파트너 후보를 고른다.

    전체 상위만 쓰면 교차정당(타당) 발의가 목록에서 빠질 수 있어,
    타당 전용 필터가 빈 화면이 되지 않도록 교차정당 상위를 따로 챙긴다.
    """
    overall = [p for p, _ in counter.most_common(limit_overall)]
    cross = [p for p, _ in counter.most_common() if not is_same_party(p)]
    picked = list(dict.fromkeys(overall + cross[:limit_cross]))
    return picked


def build_party_majority(conn):
    """표결×정당별 다수 의견 계산 (찬성/반대/기권).

    web/lib/voteMajority.js의 computeMajority와 같은 규칙을 쓴다:
    최다 득표가 유일할 때만 다수로 인정하고, 동률이면 None.
    반환값: {bill_id: {poly_nm: '찬성' | '반대' | '기권' | None}}
    """
    tally = defaultdict(lambda: defaultdict(Counter))
    for r in conn.execute("SELECT bill_id, poly_nm, result_vote FROM member_votes"):
        if r["result_vote"] in CAST_RESULTS:
            tally[r["bill_id"]][normalize_party(r["poly_nm"])][r["result_vote"]] += 1
    majority = {}
    for bill_id, parties in tally.items():
        row = {}
        for party, counter in parties.items():
            ranked = counter.most_common()
            if not ranked:
                continue
            top, top_n = ranked[0]
            tied = len(ranked) > 1 and ranked[1][1] == top_n
            row[party] = None if tied else top
        majority[bill_id] = row
    return majority


def build_party_line_stats(conn, majority):
    """의원별 정당 일치율: 표를 던진 표결 중 소속 정당 다수와 같은 표의 비율.

    반환값: {mona_cd: {"matched": int, "total": int, "rate": float | None}}
    """
    stats = defaultdict(lambda: {"matched": 0, "total": 0})
    for r in conn.execute("SELECT bill_id, mona_cd, poly_nm, result_vote FROM member_votes"):
        if r["result_vote"] not in CAST_RESULTS:
            continue
        decided = majority.get(r["bill_id"], {}).get(normalize_party(r["poly_nm"]))
        if not decided:
            continue
        entry = stats[r["mona_cd"]]
        entry["total"] += 1
        if r["result_vote"] == decided:
            entry["matched"] += 1
    for entry in stats.values():
        entry["rate"] = (
            round(entry["matched"] / entry["total"] * 100, 1) if entry["total"] else None
        )
    return stats


def _clear_public_compare_data():
    """의원 데이터가 없을 때 이전 실행이 남긴 비교용 정적 파일을 지운다 (드리프트 방지)."""
    members_dir = os.path.join(PUBLIC_DATA_DIR, "members")
    if os.path.isdir(members_dir):
        for name in os.listdir(members_dir):
            if name.endswith(".json"):
                os.remove(os.path.join(members_dir, name))
    for name in ("members-index.json", "vote-names.json"):
        path = os.path.join(PUBLIC_DATA_DIR, name)
        if os.path.exists(path):
            os.remove(path)


def prune_stale_vote_rosters(dir_path: str, keep_ids) -> int:
    """현재 표결 목록에 없는 표결 명단 파일(public/data/votes/*.json)을 지운다.

    표결 수집이 실패하거나 DB를 복구하는 동안 votes 테이블이 비면 모든 명단을
    지워 버릴 수 있으므로, keep_ids가 비어 있으면 아무것도 지우지 않는다.
    반환값은 지운 파일 수.
    """
    keep = {str(bill_id) for bill_id in keep_ids if bill_id}
    if not keep:
        print("정리 건너뜀: 표결 목록이 비어 있어 잔여 명단을 지우지 않습니다")
        return 0
    if not os.path.isdir(dir_path):
        return 0
    removed = 0
    for name in os.listdir(dir_path):
        if not name.endswith(".json"):
            continue
        if name[: -len(".json")] in keep:
            continue
        os.remove(os.path.join(dir_path, name))
        removed += 1
    if removed:
        print(f"정리: 현재 목록에 없는 표결 명단 {removed}개 삭제 (현재 {len(keep)}건 유지)")
    return removed


def _attendance_for(attendance, mona_cd):
    """의원 1명의 출석 집계(비율 포함). 자료가 없으면 None."""
    if not attendance:
        return None

    def bucket(kind):
        raw = (attendance.get(kind) or {}).get("members", {}).get(mona_cd)
        if not raw:
            return None
        row = dict(raw)
        row["rate"] = (
            round(row["attended"] / row["meetings"] * 1000) / 10 if row.get("meetings") else None
        )
        return row

    plenary, committee = bucket("plenary"), bucket("committee")
    if not plenary and not committee:
        return None
    return {"plenary": plenary, "committee": committee}


def select_member_proposals(rows, recent_limit=8, key_limit=5):
    """의원별 최근 대표발의와 주요 통과·대안반영 법안을 추린다.

    반환: (recent_by_member, key_by_member, outcome_counts)
    - recent_by_member: 발의일 내림차순 상위 recent_limit건
    - key_by_member: 가결(원안·수정가결) 우선, 다음 대안반영 순으로 최대 key_limit건
    - outcome_counts: {mona_cd: {"passed": int, "alternative": int}} (전체 대표발의 기준)
    """
    by_member = defaultdict(list)
    for raw in rows:
        r = dict(raw)
        mona_cd = r.get("mona_cd")
        if not mona_cd:
            continue
        by_member[mona_cd].append({
            "bill_id": r.get("bill_id"),
            "bill_name": r.get("bill_name") or "",
            "propose_dt": _text(r.get("propose_dt")) or "",
            "proc_result": _text(r.get("proc_result")),
            "proc_dt": _text(r.get("proc_dt")),
            "detail_link": _text(r.get("detail_link")),
            "one_line_summary": _text(r.get("one_line_summary")),
        })

    recent_by_member = {}
    key_by_member = {}
    outcome_counts = {}

    for mona_cd, items in by_member.items():
        recent_sorted = sorted(
            items,
            key=lambda x: (x["propose_dt"], x["bill_id"] or ""),
            reverse=True,
        )
        recent_by_member[mona_cd] = recent_sorted[:max(0, recent_limit)]

        passed_count = 0
        alt_count = 0
        key_candidates = []
        for item in items:
            normalized = "".join((item["proc_result"] or "").split())
            tier = KEY_PROPOSAL_PRIORITY.get(normalized)
            if tier is None:
                continue
            if tier == 0:
                passed_count += 1
            else:
                alt_count += 1
            sort_date = item["proc_dt"] or item["propose_dt"] or ""
            key_candidates.append((tier, sort_date, item["propose_dt"], item["bill_id"] or "", item))

        # 같은 우선순위 내에서는 최신 처리일·발의일 순, 그다음 가결(0) → 대안반영(1) 순
        key_candidates.sort(key=lambda c: (c[1], c[2], c[3]), reverse=True)
        key_candidates.sort(key=lambda c: c[0])

        key_by_member[mona_cd] = [c[4] for c in key_candidates[:max(0, key_limit)]]
        outcome_counts[mona_cd] = {"passed": passed_count, "alternative": alt_count}

    return recent_by_member, key_by_member, outcome_counts


def _fill_proposal_rows(rows):
    """의원 발의 행에 대안반영폐기 처리결과를 채워 넘긴다 (이슈 #80)."""
    originals = _alternative_originals()
    for raw in rows:
        row = dict(raw)
        if not row.get("proc_result") and row.get("bill_id") in originals:
            row["proc_result"] = "대안반영폐기"
            row["proc_dt"] = row.get("proc_dt") or originals[row["bill_id"]].get("decision_date")
        yield row


def export_members_and_votes(attendance=None):
    conn = sqlite3.connect(os.path.join(BASE, "bills.db"))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    members = [dict(r) for r in cur.execute("SELECT * FROM members ORDER BY hg_nm")]
    public_dir = os.path.join(DATA_DIR, "..", "public", "members")
    for m in members:
        m["poly_nm"] = normalize_party(m.get("poly_nm"))
        m["cmits"] = normalize_cmits(m.get("cmits"))
        url = m.get("photo_url") or ""
        if url:
            ext = os.path.splitext(url)[1].lower() or ".jpg"
            local = os.path.join(public_dir, f"{m['mona_cd']}{ext}")
            if os.path.exists(local):
                m["photo_url"] = f"/members/{m['mona_cd']}{ext}"  # 로컬 에셋 우선
    votes = [dict(r) for r in cur.execute("SELECT * FROM votes ORDER BY proc_dt DESC, bill_name")]
    if not members or not votes:
        print("no member/vote data — run fetch_votes.py first")
        _clear_public_compare_data()
        conn.close()
        return

    # 의원별 표결 집계
    tally = defaultdict(Counter)
    for r in cur.execute("SELECT mona_cd, result_vote, COUNT(*) AS n FROM member_votes GROUP BY 1, 2"):
        tally[r["mona_cd"]][r["result_vote"]] = r["n"]

    # 의원별 발의 집계 (CKCZ-68)
    proposer_tally = defaultdict(Counter)
    for r in cur.execute("SELECT mona_cd, role, COUNT(*) AS n FROM bill_proposers GROUP BY 1, 2"):
        proposer_tally[r["mona_cd"]][r["role"]] = r["n"]

    # 의원별 최근 대표발의 + 주요 통과·대안반영 법안 (요약·링크 포함)
    has_analyzed = cur.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='analyzed_bills'"
    ).fetchone() is not None
    if has_analyzed:
        lead_sql = """
            SELECT p.mona_cd AS mona_cd, b.bill_id AS bill_id, b.bill_name AS bill_name,
                   b.propose_dt AS propose_dt, b.proc_result AS proc_result,
                   b.proc_dt AS proc_dt, b.detail_link AS detail_link,
                   ab.one_line_summary AS one_line_summary
            FROM bill_proposers p
            JOIN assembly_bills b ON b.bill_id = p.bill_id
            LEFT JOIN analyzed_bills ab ON ab.bill_id = b.bill_id
            WHERE p.role = '대표발의'
            ORDER BY b.propose_dt DESC
        """
    else:
        lead_sql = """
            SELECT p.mona_cd AS mona_cd, b.bill_id AS bill_id, b.bill_name AS bill_name,
                   b.propose_dt AS propose_dt, b.proc_result AS proc_result,
                   b.proc_dt AS proc_dt, b.detail_link AS detail_link,
                   NULL AS one_line_summary
            FROM bill_proposers p
            JOIN assembly_bills b ON b.bill_id = p.bill_id
            WHERE p.role = '대표발의'
            ORDER BY b.propose_dt DESC
        """
    recent_proposals, key_proposals, outcome_counts = select_member_proposals(
        _fill_proposal_rows(cur.execute(lead_sql))
    )

    # 공동발의 파트너 집계 + 표결 성향 (이슈 #1: 의원 비교·공동발의 관계도)
    partner_counts, proposers_by_bill, bills_by_member = build_partner_counts(conn)
    party_majority = build_party_majority(conn)
    party_line = build_party_line_stats(conn, party_majority)
    member_basic = {
        m["mona_cd"]: {
            "hg_nm": m.get("hg_nm"),
            "poly_nm": m.get("poly_nm"),
            "orig_nm": m.get("orig_nm"),
            "status": m.get("status"),
        }
        for m in members
    }
    # bill_proposers에만 남아 있는(지난 임기) 의원 이름 보완용
    proposer_names = {
        r["mona_cd"]: r["hg_nm"]
        for r in cur.execute("SELECT mona_cd, hg_nm FROM bill_proposers WHERE hg_nm IS NOT NULL")
    }
    bill_meta = {
        r["bill_id"]: {
            "bill_id": r["bill_id"],
            "bill_name": r["bill_name"],
            "propose_dt": r["propose_dt"],
            "detail_link": r["detail_link"],
        }
        for r in cur.execute("SELECT bill_id, bill_name, propose_dt, detail_link FROM assembly_bills")
    }

    vote_meta = {v["bill_id"]: v for v in votes}
    history = defaultdict(list)
    for r in cur.execute("SELECT * FROM member_votes"):
        v = vote_meta.get(r["bill_id"])
        if not v:
            continue
        history[r["mona_cd"]].append({
            "bill_id": r["bill_id"],
            "bill_name": v["bill_name"],
            "proc_dt": v["proc_dt"],
            "proc_result": v["proc_result"],
            "result_vote": r["result_vote"],
        })

    member_index = []
    compare_index = []
    for m in members:
        mona_cd = m["mona_cd"]
        counts = {k: tally[mona_cd].get(k, 0) for k in RESULTS}
        # 본회의 표결 참여율 (이슈 #24) — 찬성·반대·기권은 참여, 불참은 불참.
        # 분모는 그 의원이 명단에 오른 표결 수(임기 중 이탈 전 표결은 제외된다).
        vote_total = sum(counts[k] for k in RESULTS)
        participated = sum(counts[k] for k in CAST_RESULTS)
        vote_participation = {
            "total": vote_total,
            "cast": participated,
            "absent": counts["불참"],
            "rate": round(participated / vote_total * 1000) / 10 if vote_total else None,
        }
        propose_counts = {
            "대표발의": proposer_tally[mona_cd].get("대표발의", 0),
            "공동발의": proposer_tally[mona_cd].get("공동발의", 0),
        }
        line = party_line.get(mona_cd) or {"matched": 0, "total": 0, "rate": None}

        def party_of(other):
            return (member_basic.get(other) or {}).get("poly_nm")

        def is_same_party(other):
            other_party = party_of(other)
            return bool(other_party) and other_party == m.get("poly_nm")

        partners = []
        for other in pick_partners(partner_counts[mona_cd], is_same_party,
                                   limit_overall=TOP_PARTNERS, limit_cross=TOP_PARTNERS):
            shared = [
                bill_meta[b]
                for b in bills_by_member.get(mona_cd, [])
                if b in bill_meta and other in proposers_by_bill.get(b, ())
            ]
            shared.sort(key=lambda x: x.get("propose_dt") or "", reverse=True)
            partners.append({
                "mona_cd": other,
                "hg_nm": (member_basic.get(other) or {}).get("hg_nm")
                or proposer_names.get(other, ""),
                "poly_nm": party_of(other),
                "orig_nm": (member_basic.get(other) or {}).get("orig_nm"),
                "count": partner_counts[mona_cd][other],
                "same_party": is_same_party(other),
                "recent": shared[:2],
            })
        partners.sort(key=lambda p: (-p["count"], p["hg_nm"] or ""))
        summary = {
            **m,
            "attendance": _attendance_for(attendance, mona_cd),
            "vote_counts": counts,
            "vote_total": sum(counts.values()),
            "vote_participation": vote_participation,
            "propose_counts": propose_counts,
            "proposal_outcomes": outcome_counts.get(mona_cd, {"passed": 0, "alternative": 0}),
            "party_line": line,
            "partner_total": len(partner_counts[mona_cd]),
        }
        member_index.append(summary)
        hist = sorted(history[mona_cd], key=lambda x: x["proc_dt"] or "", reverse=True)
        _dump(os.path.join(DATA_DIR, "members", f"{mona_cd}.json"), {
            "member": summary,
            "votes": hist,
            "proposals": recent_proposals.get(mona_cd, []),
            "key_proposals": key_proposals.get(mona_cd, []),
            "partners": partners,
        })

        # 비교 화면용 (브라우저가 직접 fetch) — 표를 던진 표결만 담는다.
        compare_member = {
            "id": mona_cd,
            "name": m.get("hg_nm"),
            "party": m.get("poly_nm"),
            "district": m.get("orig_nm"),
            "status": m.get("status"),
            "photo": m.get("photo_url"),
            "votes": counts,
            "vote_participation": vote_participation,
            "propose": propose_counts,
            "party_line": line,
            "attendance": _attendance_for(attendance, mona_cd),
        }
        compare_index.append(compare_member)
        _dump(os.path.join(PUBLIC_DATA_DIR, "members", f"{mona_cd}.json"), {
            "member": compare_member,
            # [bill_id, 결과] — 의안명·의결일은 vote-names.json에서 찾는다 (용량 절감)
            "votes": [
                [v["bill_id"], v["result_vote"]]
                for v in hist
                if v["result_vote"] in CAST_RESULTS
            ],
            "partners": [[other, n] for other, n in partner_counts[mona_cd].items()],
        })
    _dump(os.path.join(PUBLIC_DATA_DIR, "members-index.json"), compare_index)
    _dump(
        os.path.join(PUBLIC_DATA_DIR, "vote-names.json"),
        {v["bill_id"]: [v["bill_name"], v["proc_dt"]] for v in votes},
    )
    _dump(os.path.join(DATA_DIR, "members.json"), member_index)
    # 공유 사진 맵 (lazy load용, 한 번만 fetch)
    photos = {m["mona_cd"]: m.get("photo_url") for m in members if m.get("photo_url")}
    _dump(os.path.join(BASE, "web", "public", "data", "photos.json"), photos)
    print(f"exported {len(member_index)} members (+ per-member history)")

    for v in votes:
        roster = [
            {"mona_cd": r["mona_cd"], "hg_nm": r["hg_nm"],
             "poly_nm": normalize_party(r["poly_nm"]),
             "result_vote": r["result_vote"]}
            for r in cur.execute(
                "SELECT mv.mona_cd, mv.hg_nm, mv.poly_nm, mv.result_vote "
                "FROM member_votes mv WHERE mv.bill_id = ? ORDER BY mv.hg_nm",
                (v["bill_id"],),
            )
        ]
        # 정적 서빙용 (lazy load) — public/data/votes/에만 저장 (드리프트 방지)
        _dump(os.path.join(BASE, "web", "public", "data", "votes", f"{v['bill_id']}.json"), {"vote": v, "roster": roster})
    # 예전 실행이 남긴 명단 파일 정리 (이슈 #39) — 현재 목록 밖 파일은 배포 자산에서 뺀다
    prune_stale_vote_rosters(
        os.path.join(PUBLIC_DATA_DIR, "votes"), [v["bill_id"] for v in votes]
    )
    _dump(os.path.join(DATA_DIR, "votes.json"), votes)
    print(f"exported {len(votes)} votes (+ per-vote roster)")
    conn.close()


def export_sessions():
    """회기·본회의·상임위 일정을 web/data/sessions.json으로 내보낸다 (이슈 #23).

    집계(개회일수·회의일수·회기별 법안 처리)는 build-stats.mjs가 한다.
    테이블이 없거나 비어 있으면 파일을 만들지 않는다 — 화면은 '미수집'으로 안내한다.
    """
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        return
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        sessions = [dict(r) for r in conn.execute(
            "SELECT sess_no, eraco, label, kind, kind_source, bg_dt, ed_dt "
            "FROM sessions ORDER BY sess_no"
        )]
        if not sessions:
            return
        plenary = [dict(r) for r in conn.execute(
            "SELECT sess_no, cha, meeting_date, meeting_time, title, link_url "
            "FROM plenary_meetings ORDER BY meeting_date, sess_no, cha"
        )]
        committee = [dict(r) for r in conn.execute(
            "SELECT sess_no, meeting_date, meeting_time, committee, degree, title "
            "FROM committee_schedule ORDER BY meeting_date, committee"
        )]
    except sqlite3.Error as exc:
        print(f"sessions export 건너뜀: {exc}")
        conn.close()
        return
    conn.close()

    for row in sessions:
        row.pop("id", None)
    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "age": 22,
        "sessions": [
            {
                "no": r["sess_no"],
                "label": r.get("label"),
                "kind": r.get("kind"),
                "kind_source": r.get("kind_source"),
                "bg": r.get("bg_dt"),
                "ed": r.get("ed_dt"),
            }
            for r in sessions
        ],
        "plenary": [
            {
                "session": r["sess_no"],
                "cha": r.get("cha"),
                "date": r.get("meeting_date"),
                "time": r.get("meeting_time"),
                "title": r.get("title"),
                "link": r.get("link_url"),
            }
            for r in plenary
        ],
        "committee": [
            {
                "session": r["sess_no"],
                "date": r.get("meeting_date"),
                "time": r.get("meeting_time"),
                "committee": r.get("committee"),
                "degree": r.get("degree"),
                "title": r.get("title"),
            }
            for r in committee
        ],
    }
    _dump(os.path.join(DATA_DIR, "sessions.json"), payload)
    print(
        f"exported {len(payload['sessions'])} sessions "
        f"({len(payload['plenary'])} plenary, {len(payload['committee'])} committee meetings)"
    )


def export_attendance():
    """출결 자료(본회의·위원회)를 의원별 출석률 원자료로 내보낸다 (이슈 #25).

    비율은 build-stats.mjs(lib/attendance.mjs)가 계산한다. 여기서는 파일별 합계를
    의원 단위로 더하고, 이름이 의원 명단과 맞지 않으면 unmatched에 남긴다.
    """
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        return None
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        files = [dict(r) for r in conn.execute(
            "SELECT kind, period, published_at, title, member_rows FROM attendance_files"
        )]
        if not files:
            return None
        records = [dict(r) for r in conn.execute(
            "SELECT kind, period, scope, member_name, party, meetings, attended, absent, "
            "leave, trip, absent_note FROM attendance_records"
        )]
        member_rows = [dict(r) for r in conn.execute("SELECT mona_cd, hg_nm, poly_nm FROM members")]
    except sqlite3.Error as exc:
        print(f"attendance export 건너뜀: {exc}")
        conn.close()
        return None
    finally:
        conn.close()

    by_name: Dict[str, list] = {}
    for m in member_rows:
        m["poly_nm"] = normalize_party(m.get("poly_nm"))
        name = (m.get("hg_nm") or "").strip()
        if name:
            by_name.setdefault(name, []).append(m)

    def resolve(name: str, party: str):
        """이름(+정당)으로 의원을 찾는다. 동명이인을 구분할 수 없으면 (None, True)."""
        candidates = by_name.get(name) or []
        if not candidates:
            return None, False
        if len(candidates) == 1:
            return candidates[0], False
        normalized_party = normalize_party(party) or ""
        if normalized_party:
            matched = [c for c in candidates if (c.get("poly_nm") or "") == normalized_party]
            if len(matched) == 1:
                return matched[0], False
        return None, True

    def summarize(kind: str) -> Dict[str, Any]:
        kind_files = sorted(
            [f for f in files if f["kind"] == kind],
            key=lambda f: (f.get("period") or "", f.get("published_at") or ""),
        )
        buckets: Dict[str, Dict[str, int]] = {}
        unmatched: Dict[str, int] = {}
        ambiguous: Dict[str, int] = {}
        for r in records:
            if r["kind"] != kind:
                continue
            name = (r.get("member_name") or "").strip()
            member, is_ambiguous = resolve(name, (r.get("party") or "").strip())
            if is_ambiguous:
                ambiguous[name] = ambiguous.get(name, 0) + 1
                continue
            if not member:
                unmatched[name] = unmatched.get(name, 0) + 1
                continue
            bucket = buckets.setdefault(member["mona_cd"], {
                "meetings": 0, "attended": 0, "absent": 0,
                "leave": 0, "trip": 0, "absent_note": 0, "scopes": 0,
            })
            for field in ("meetings", "attended", "absent", "leave", "trip", "absent_note"):
                bucket[field] += int(r.get(field) or 0)
            bucket["scopes"] += 1
        periods = [f.get("period") for f in kind_files if f.get("period")]
        published = max((f.get("published_at") or "" for f in kind_files), default="")
        return {
            "files": len(kind_files),
            "first_period": periods[0] if periods else None,
            "latest_period": periods[-1] if periods else None,
            "latest_published": published or None,
            "members": buckets,
            "unmatched": sorted(unmatched),
            "ambiguous": sorted(ambiguous),
        }

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "plenary": summarize("plenary"),
        "committee": summarize("committee"),
        "member_duplicates": sorted({n for n, ms in by_name.items() if len(ms) > 1}),
        "source": {
            "plenary": "국회 정보공개포털 본회의 출결현황(xlsx, 회기별)",
            "committee": "국회 정보공개포털 위원회 출결현황(pdf, 월별)",
        },
    }
    _dump(os.path.join(DATA_DIR, "attendance.json"), payload)
    return payload
    print(
        f"exported attendance — 본회의 {payload['plenary']['files']}개 파일"
        f"({payload['plenary']['members'].__len__()}명) · "
        f"위원회 {payload['committee']['files']}개 파일"
        f"({payload['committee']['members'].__len__()}명) · "
        f"이름 미매칭 {len(payload['plenary']['unmatched'])}/{len(payload['committee']['unmatched'])}"
    )


def export_member_proposals():
    """의원별 대표발의 bill_id 목록을 내보낸다 (활동 주제 분포 계산용).

    bill_proposers가 없는 DB(초기 수집 상태)에서는 기존 파일을 건드리지 않는다.
    제목 → 주제 분류는 빌드 단계의 web/lib/topicTags.mjs가 같은 기준으로 한다.
    """
    path = os.path.join(BASE, "bills.db")
    if not os.path.exists(path):
        return
    conn = sqlite3.connect(path)
    try:
        rows = conn.execute(
            "SELECT p.mona_cd, p.bill_id FROM bill_proposers p "
            "JOIN assembly_bills b ON b.bill_id = p.bill_id "
            "WHERE p.role = '대표발의' ORDER BY b.propose_dt DESC"
        ).fetchall()
    except sqlite3.OperationalError as exc:
        print(f"member-proposals 건너뜀: {exc}")
        conn.close()
        return
    conn.close()
    if not rows:
        print("member-proposals 건너뜀: 대표발의 기록 없음")
        return
    proposals: Dict[str, list] = defaultdict(list)
    for mona_cd, bill_id in rows:
        proposals[mona_cd].append(bill_id)
    _dump(os.path.join(DATA_DIR, "member-proposals.json"), proposals)
    print(f"exported member-proposals — {len(proposals)}명 {len(rows)}건")


def _window_start(latest: str, months: int) -> str:
    """'2026-12-04'에서 months개월 전 날짜(문자열)."""
    year, month, day = (int(part) for part in latest.split("-"))
    month -= months
    while month <= 0:
        month += 12
        year -= 1
    return f"{year:04d}-{month:02d}-{day:02d}"


def export_seminars(window_months: int = 12):
    """의원 주최 세미나·토론회를 web/data/seminars.json으로 내보낸다.

    주최 원문(host)은 그대로 두고, 이름이 정확히 한 의원에게만 해당할 때만
    member_ids에 담는다(동명이인은 ambiguous_names으로 남긴다).
    seminars 테이블이 없거나 비어 있으면 저장소에 커밋된 파일을 유지한다.
    """
    path = os.path.join(BASE, "bills.db")
    if not os.path.exists(path):
        return
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT event_id, sdate, stime, etime, title, location, host_raw, link, source "
                "FROM seminars ORDER BY sdate DESC, stime"
            )
        ]
        members = [dict(r) for r in conn.execute("SELECT mona_cd, hg_nm FROM members")]
    except sqlite3.OperationalError as exc:
        print(f"seminars 내보내기 건너뜀 ({exc}) — 기존 web/data/seminars.json 유지")
        conn.close()
        return
    conn.close()
    if not rows:
        print("seminars 내보내기 건너뜀 (수집 0건) — 기존 web/data/seminars.json 유지")
        return

    latest = max(r["sdate"] for r in rows)
    # 앞으로의 일정도 들어오므로 시작일은 오늘 기준으로 잡는다 (최신 날짜 기준이면
    # 최근 지난 행사가 창 밖으로 밀려난다).
    start = _window_start(datetime.now().strftime("%Y-%m-%d"), window_months)
    name_to_ids = build_name_index(members)

    events = []
    matched = 0
    ambiguous = 0
    unmatched_names = 0
    for r in rows:
        if r["sdate"] < start:
            continue
        match = match_members(r["host_raw"], name_to_ids)
        if match["matched"]:
            matched += 1
        if match["ambiguous"]:
            ambiguous += 1
        unmatched_names += sum(
            1 for name in match["unmatched"] if looks_like_member_name(name)
        )
        events.append(
            {
                "id": r["event_id"],
                "date": r["sdate"],
                "time": r["stime"],
                "end_time": r["etime"],
                "title": r["title"],
                "place": r["location"],
                "host": r["host_raw"],
                "link": r["link"],
                "member_ids": match["matched"],
                "ambiguous_names": match["ambiguous"],
            }
        )

    sources = sorted({r["source"] for r in rows if r.get("source")})
    source_label = {
        "openapi": "국회도서관 「국회의원 세미나 일정」 (열린국회정보 Open API)",
        "nanet-list": "국회도서관 「국회의원 세미나 일정」 (세미나일정 공개 목록)",
    }.get(sources[0], "국회도서관 「국회의원 세미나 일정」") if len(sources) == 1 else "국회도서관 「국회의원 세미나 일정」"

    payload = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": source_label,
        "window": {"from": start, "to": latest},
        "count": len(events),
        "db_total": len(rows),
        "events": events,
    }
    _dump(os.path.join(DATA_DIR, "seminars.json"), payload)
    print(
        f"exported {len(events)} seminars ({start}~{latest}, db {len(rows)}) "
        f"의원 매칭 {matched}건 · 동명이인 미매칭 {ambiguous}건 · 이름 후보 미확인 {unmatched_names}건"
    )
def export_speech_stats() -> None:
    """회의록 발언 집계 (#43). 실패해도 법안·의원 내보내기를 막지 않는다."""
    try:
        from export_speeches import export_speeches

        export_speeches()
    except Exception as exc:  # noqa: BLE001 - 내보내기 전체를 실패시키지 않는다
        print(f"⚠️ 발언 집계 내보내기 실패 (계속 진행): {exc}")


def export_member_profiles() -> None:
    """의원 학력·당선 전 경력(member_profiles)을 web/data/member-profiles.json으로 내보낸다.

    테이블이 없거나 비어 있으면 저장소에 커밋된 web/data/member-profiles.json을 유지한다.
    """
    path = os.path.join(BASE, "bills.db")
    if not os.path.exists(path):
        return
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT mona_cd, nec_job, nec_edu_raw, nec_election, "
                "education_json, pre_careers_json FROM member_profiles ORDER BY mona_cd"
            )
        ]
    except sqlite3.OperationalError as exc:
        print(f"member-profiles 내보내기 건너뜀 ({exc}) — 기존 web/data/member-profiles.json 유지")
        conn.close()
        return
    conn.close()
    if not rows:
        print("member-profiles 내보내기 건너뜀 (0건) — 기존 web/data/member-profiles.json 유지")
        return

    from fetch_member_profiles import build_profiles_payload

    profiles = {}
    for r in rows:
        profiles[r["mona_cd"]] = {
            "nec_job": r["nec_job"],
            "nec_edu_raw": r["nec_edu_raw"],
            "nec_election": r["nec_election"],
            "education": json.loads(r["education_json"] or "[]"),
            "pre_careers": json.loads(r["pre_careers_json"] or "[]"),
        }
    _dump(os.path.join(DATA_DIR, "member-profiles.json"), build_profiles_payload(profiles))
    print(f"exported {len(profiles)} member profiles")


def export_budget(db_path: str = None) -> int:
    """예산·결산(budget_items)을 web/data/budget.json으로 내보낸다 (이슈 #81).

    `fetch_budget.py`가 모은 예산안·기금운용계획안·추경·결산 항목에 본회의 표결
    (votes·member_votes, 의안번호로 연결)을 붙여 /budget 탭이 바로 읽는 모양으로 만든다.
    DB나 테이블이 없는 클론·빌드 게이트에서는 저장소에 커밋된 budget.json을 그대로 두고
    넘어간다(다른 페이지의 빌드 입력이 사라지지 않게).
    """
    from fetch_budget import KINDS, attach_votes

    path = db_path or os.path.join(BASE, "bills.db")
    out_path = os.path.join(DATA_DIR, "budget.json")
    if not os.path.exists(path):
        print("budget: bills.db 없음 — 기존 web/data/budget.json 유지")
        return 0
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    try:
        has_budget = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='budget_items'"
        ).fetchone() is not None
        has_votes = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='votes'"
        ).fetchone() is not None
        if not has_budget:
            print("budget: budget_items 없음 — 기존 web/data/budget.json 유지")
            return 0
        items = [dict(r) for r in conn.execute("SELECT * FROM budget_items")]
        if not items:
            print("budget: 0건 — 기존 web/data/budget.json 유지")
            return 0
        vote_rows = [dict(r) for r in conn.execute("SELECT * FROM votes")] if has_votes else []
        party_tally = defaultdict(lambda: defaultdict(Counter))
        if has_votes:
            for row in conn.execute(
                "SELECT bill_id, poly_nm, result_vote, COUNT(*) AS n FROM member_votes "
                "WHERE result_vote IN ('찬성', '반대', '기권') GROUP BY 1, 2, 3"
            ):
                party = normalize_party(row["poly_nm"])
                if party:
                    party_tally[row["bill_id"]][party][row["result_vote"]] = row["n"]
    finally:
        conn.close()

    joined = attach_votes(items, vote_rows)
    out_items = []
    for item in joined:
        vote_bill_id = item.get("vote_bill_id")
        party_votes = []
        for party, counts in (party_tally.get(vote_bill_id) or {}).items():
            party_votes.append({
                "party": party,
                "yes": counts.get("찬성", 0),
                "no": counts.get("반대", 0),
                "abstain": counts.get("기권", 0),
            })
        party_votes.sort(key=lambda p: (-(p["yes"] + p["no"] + p["abstain"]), p["party"]))
        out_items.append({
            "key": item.get("key"),
            "bill_no": item.get("bill_no"),
            "bill_id": item.get("bill_id"),
            "bill_name": item.get("bill_name"),
            "bill_kind": item.get("bill_kind"),
            "kind": item.get("kind"),
            "fiscal_year": item.get("fiscal_year"),
            "proposer": item.get("proposer"),
            "committee": item.get("committee"),
            "propose_dt": item.get("propose_dt"),
            "judge_submit_dt": item.get("judge_submit_dt"),
            "judge_present_dt": item.get("judge_present_dt"),
            "judge_resolve_dt": item.get("judge_resolve_dt"),
            "plenary_present_dt": item.get("plenary_present_dt"),
            "plenary_resolve_dt": item.get("plenary_resolve_dt"),
            "proc_result": item.get("proc_result"),
            "votes": {
                "yes": item.get("vote_yes"),
                "no": item.get("vote_no"),
                "abstain": item.get("vote_abstain"),
                "total": item.get("vote_total"),
            },
            "vote_bill_id": vote_bill_id,
            "vote_date": item.get("vote_date"),
            "party_votes": party_votes,
            "link_url": item.get("link_url"),
        })

    out_items.sort(
        key=lambda i: (
            i.get("plenary_resolve_dt") or "",
            i.get("propose_dt") or "",
            i.get("bill_no") or "",
        ),
        reverse=True,
    )
    by_kind: Dict[str, int] = {}
    for item in out_items:
        by_kind[item["kind"]] = by_kind.get(item["kind"], 0) + 1
    years = sorted({i["fiscal_year"] for i in out_items if i.get("fiscal_year")}, reverse=True)
    plenary_dates = [i["plenary_resolve_dt"] for i in out_items if i.get("plenary_resolve_dt")]
    payload = {
        "age": 22,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "data_updated_at": max(plenary_dates) if plenary_dates else None,
        "source": {
            "name": "국회 의정활동 통합현황 · 본회의 처리안건(예산안·결산)",
            "url": "https://open.assembly.go.kr/portal/bpm/prc/prcMstPage.do",
            "judge_source": "열린국회정보 Open API 예결산 심사정보(BUDGETJUDGE)",
            "note": "본회의에서 처리된 예산안·기금운용계획안·추가경정예산안·결산만 담았습니다. "
                    "표결 수는 국회가 공표한 찬성·반대·기권 수입니다.",
        },
        "counts": {
            "total": len(out_items),
            "resolved": len(plenary_dates),
            "by_kind": by_kind,
        },
        "years": years,
        "kinds": list(KINDS),
        "items": out_items,
    }
    _dump(out_path, payload)
    print(f"exported {len(out_items)} budget items ({by_kind})")
    return len(out_items)


def export_member_contacts():
    """bills.db members 테이블에 저장된 확인된 의원실 연락처를 내보낸다.

    연락처 컬럼이 없거나 비어 있으면 기존 web/data/member-contacts.json을 유지한다.
    """
    db_path = os.path.join(BASE, "bills.db")
    if not os.path.exists(db_path):
        print("member-contacts 내보내기 건너뜀 (bills.db 없음) — 기존 파일 유지")
        return
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(members)")}
        needed = {"mona_cd", "hg_nm", "poly_nm", "tel_no", "e_mail", "homepage", "assem_addr"}
        if not needed.issubset(cols):
            print("member-contacts 내보내기 건너뜀 (연락처 컬럼 없음) — 기존 파일 유지")
            conn.close()
            return
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT mona_cd, hg_nm, poly_nm, tel_no, e_mail, homepage, assem_addr "
                "FROM members WHERE tel_no IS NOT NULL OR e_mail IS NOT NULL "
                "OR homepage IS NOT NULL OR assem_addr IS NOT NULL"
            )
        ]
    except sqlite3.Error as exc:
        print(f"member-contacts 내보내기 건너뜀 ({exc}) — 기존 파일 유지")
        conn.close()
        return
    conn.close()
    if not rows:
        print("member-contacts 내보내기 건너뜀 (연락처 데이터 0건) — 기존 파일 유지")
        return
    from fetch_legislative_notices import build_member_contacts_payload

    payload = build_member_contacts_payload(rows)
    _dump(os.path.join(DATA_DIR, "member-contacts.json"), payload)
    print(f"exported member-contacts — {payload['count']}명")


def main() -> int:
    init_vote_tables()
    skipped = export_bills()
    export_bill_alternatives()
    attendance = export_attendance()
    export_members_and_votes(attendance)
    export_member_contacts()
    export_sessions()
    export_member_proposals()
    export_seminars()
    export_speech_stats()
    export_member_profiles()
    export_budget()
    if skipped:
        print(f"skipped {skipped} incomplete bill rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())