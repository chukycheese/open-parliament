#!/usr/bin/env python3
"""bills.db -> web/data/*.json (정적 사이트 빌드용 데이터 내보내기)

생성물:
- bills.json            요약된 법안 목록
- members.json          의원 목록 + 표결 참여 집계
- votes.json            표결 의안 목록 (집계 포함)
- votes/{bill_id}.json  의안별 표결 명단
- members/{mona_cd}.json 의원별 표결 이력
"""
import json
import os
import sqlite3
import sys
from collections import Counter, defaultdict

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from db import init_vote_tables  # noqa: E402
from db_duckdb import get_all_bills as get_all_bills_duck  # noqa: E402

DATA_DIR = os.path.join(BASE, "web", "data")
REQUIRED = ("bill_id", "bill_name", "proposer", "propose_date", "one_line_summary")
RESULTS = ("찬성", "반대", "기권", "불참")


def _dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False)
        f.write("\n")


def export_bills():
    bills = get_all_bills_duck(os.path.join(BASE, "bills_dlt.duckdb"))
    valid = [b for b in bills if all(b.get(key) for key in REQUIRED)]
    # 위원회 심사 회의 기록 (CKCZ-69 타임라인) — DuckDB에서 읽기
    import duckdb
    con = duckdb.connect(os.path.join(BASE, "bills_dlt.duckdb"), read_only=True)
    meetings_by_bill = defaultdict(list)
    for r in con.execute(
        "SELECT bill_id, conf_nm, conf_dt, conf_rslt FROM committee_meetings ORDER BY bill_id, ord"
    ).fetchall():
        meetings_by_bill[r[0]].append({"nm": r[1], "dt": r[2], "rslt": r[3]})
    con.close()
    for b in valid:
        if b["bill_id"] in meetings_by_bill:
            b["committee_meetings"] = meetings_by_bill[b["bill_id"]]
    _dump(os.path.join(DATA_DIR, "bills.json"), valid)
    print(f"exported {len(valid)} bills")
    return len(bills) - len(valid)


def export_members_and_votes():
    conn = sqlite3.connect(os.path.join(BASE, "bills.db"))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    members = [dict(r) for r in cur.execute("SELECT * FROM members ORDER BY hg_nm")]
    public_dir = os.path.join(DATA_DIR, "..", "public", "members")
    for m in members:
        url = m.get("photo_url") or ""
        if url:
            ext = os.path.splitext(url)[1].lower() or ".jpg"
            local = os.path.join(public_dir, f"{m['mona_cd']}{ext}")
            if os.path.exists(local):
                m["photo_url"] = f"/members/{m['mona_cd']}{ext}"  # 로컬 에셋 우선
    votes = [dict(r) for r in cur.execute("SELECT * FROM votes ORDER BY proc_dt DESC, bill_name")]
    if not members or not votes:
        print("no member/vote data — run fetch_votes.py first")
        return

    # 의원별 표결 집계
    tally = defaultdict(Counter)
    for r in cur.execute("SELECT mona_cd, result_vote, COUNT(*) AS n FROM member_votes GROUP BY 1, 2"):
        tally[r["mona_cd"]][r["result_vote"]] = r["n"]

    # 의원별 발의 집계 (CKCZ-68)
    proposer_tally = defaultdict(Counter)
    for r in cur.execute("SELECT mona_cd, role, COUNT(*) AS n FROM bill_proposers GROUP BY 1, 2"):
        proposer_tally[r["mona_cd"]][r["role"]] = r["n"]

    recent_proposals = defaultdict(list)  # mona_cd -> 최근 대표발의 목록
    for r in cur.execute("""
        SELECT p.mona_cd AS mona_cd, b.bill_name AS bill_name, b.propose_dt AS propose_dt,
               b.proc_result AS proc_result
        FROM bill_proposers p JOIN assembly_bills b ON b.bill_id = p.bill_id
        WHERE p.role = '대표발의'
        ORDER BY b.propose_dt DESC
    """):
        if len(recent_proposals[r["mona_cd"]]) < 8:
            recent_proposals[r["mona_cd"]].append({
                "bill_name": r["bill_name"],
                "propose_dt": r["propose_dt"],
                "proc_result": r["proc_result"],
            })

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
    for m in members:
        counts = {k: tally[m["mona_cd"]].get(k, 0) for k in RESULTS}
        propose_counts = {
            "대표발의": proposer_tally[m["mona_cd"]].get("대표발의", 0),
            "공동발의": proposer_tally[m["mona_cd"]].get("공동발의", 0),
        }
        summary = {
            **m,
            "vote_counts": counts,
            "vote_total": sum(counts.values()),
            "propose_counts": propose_counts,
        }
        member_index.append(summary)
        hist = sorted(history[m["mona_cd"]], key=lambda x: x["proc_dt"] or "", reverse=True)
        _dump(os.path.join(DATA_DIR, "members", f"{m['mona_cd']}.json"), {
            "member": summary,
            "votes": hist,
            "proposals": recent_proposals.get(m["mona_cd"], []),
        })
    _dump(os.path.join(DATA_DIR, "members.json"), member_index)
    # 공유 사진 맵 (lazy load용, 한 번만 fetch)
    photos = {m["mona_cd"]: m.get("photo_url") for m in members if m.get("photo_url")}
    _dump(os.path.join(BASE, "web", "public", "data", "photos.json"), photos)
    print(f"exported {len(member_index)} members (+ per-member history)")

    for v in votes:
        roster = [
            {"mona_cd": r["mona_cd"], "hg_nm": r["hg_nm"], "poly_nm": r["poly_nm"],
             "result_vote": r["result_vote"]}
            for r in cur.execute(
                "SELECT mv.mona_cd, mv.hg_nm, mv.poly_nm, mv.result_vote "
                "FROM member_votes mv WHERE mv.bill_id = ? ORDER BY mv.hg_nm",
                (v["bill_id"],),
            )
        ]
        # 정적 서빙용 (lazy load) — public/data/votes/에만 저장 (드리프트 방지)
        _dump(os.path.join(BASE, "web", "public", "data", "votes", f"{v['bill_id']}.json"), {"vote": v, "roster": roster})
    _dump(os.path.join(DATA_DIR, "votes.json"), votes)
    print(f"exported {len(votes)} votes (+ per-vote roster)")
    conn.close()


def main() -> int:
    init_vote_tables()
    skipped = export_bills()
    export_members_and_votes()
    if skipped:
        print(f"skipped {skipped} incomplete bill rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())