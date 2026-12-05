"""회의록 발언 집계 → 웹 데이터 (이슈 #43)

수집 단계(fetch_speeches.py)가 남긴 speeches · speech_meetings를 의원별로 집계해
배포용 JSON으로 내보낸다. **원문은 내보내지 않는다** — 배포 산출물에는 숫자와 회의 링크만
넣는다(원문은 R2의 DB에만 있음).

## 산출물

- `web/data/speech-stats.json`            의원별 발언 건수·글자 수·위원회 분포 (요약, 전 의원)
- `web/public/data/speeches/{mona_cd}.json` 의원별 최근 회의 목록 (지연 로딩용)

## 숫자를 읽는 규칙 (화면 문구도 이 규칙을 따른다)

- 발언 1건 = 회의록의 발언자 블록 1개. 위원장·의장의 진행 발언도 한 건이라 **건수만으로
  발언량을 재면 과대평가**된다. 그래서 건수(n)와 글자 수(chars)를 함께 내고, 위원회별로는
  비율을 계산할 수 있게 원자료(건수)를 그대로 둔다.
- 의원 매칭은 이름 기반이며 동명이인(2명 이상)은 매칭하지 않는다. 장관·전문위원 등
  비의원 발언은 mona_cd가 없어 집계에서 빠진다(그 수를 coverage.unmatched_speeches로 노출).
- 주제 분류는 이 모듈이 하지 않는다 — `web/lib/topicTags.mjs`가 main에 들어오면 별도
  단계에서 붙인다. 여기서는 발언·회의 원자료만 낸다.
"""
import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Optional

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "bills.db")
DATA_DIR = os.path.join(BASE, "web", "data")
PUBLIC_DATA_DIR = os.path.join(BASE, "web", "public", "data")
RECENT_MEETINGS = 20
RECENT_AGENDAS = 3


def _dump(path: str, obj: Any) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(obj, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")


def _now() -> str:
    return datetime.now(timezone.utc).astimezone(timezone(timedelta(hours=9))).isoformat(timespec="seconds")


def has_speech_data(conn: sqlite3.Connection) -> bool:
    try:
        conn.execute("SELECT 1 FROM speech_meetings LIMIT 1").fetchone()
        return True
    except sqlite3.OperationalError:
        return False


def build_stats(conn: sqlite3.Connection) -> Dict[str, Any]:
    """의원별 발언 집계. speeches·speech_meetings가 없으면 빈 구조."""
    period = {"from": None, "to": None}
    coverage = {"meetings": 0, "speeches": 0, "chars": 0, "member_speeches": 0,
                "unmatched_speeches": 0, "members": 0}
    members: Dict[str, Dict[str, Any]] = {}
    if not has_speech_data(conn):
        return {"period": period, "coverage": coverage, "members": {}}

    row = conn.execute(
        "SELECT MIN(conf_dt), MAX(conf_dt), COUNT(*), COALESCE(SUM(n_speeches),0), "
        "COALESCE(SUM(chars),0) FROM speech_meetings").fetchone()
    if row:
        period = {"from": row[0], "to": row[1]}
        coverage.update({"meetings": row[2], "speeches": row[3], "chars": row[4]})

    row = conn.execute(
        "SELECT COUNT(*), COALESCE(SUM(chars),0) FROM speeches WHERE mona_cd IS NOT NULL").fetchone()
    coverage["member_speeches"] = row[0]
    coverage["member_chars"] = row[1]
    coverage["unmatched_speeches"] = coverage["speeches"] - row[0]

    for mona_cd, n, chars, meetings, last in conn.execute("""
        SELECT mona_cd, COUNT(*), COALESCE(SUM(chars),0),
               COUNT(DISTINCT mnts_id), MAX(conf_dt)
        FROM speeches WHERE mona_cd IS NOT NULL
        GROUP BY mona_cd
    """):
        members[mona_cd] = {"n": n, "chars": chars, "meetings": meetings,
                           "committees": {}, "last": last}

    for mona_cd, committee, n in conn.execute("""
        SELECT mona_cd, COALESCE(committee, '기타'), COUNT(*)
        FROM speeches WHERE mona_cd IS NOT NULL
        GROUP BY mona_cd, COALESCE(committee, '기타')
    """):
        if mona_cd in members:
            members[mona_cd]["committees"][committee] = n

    coverage["members"] = len(members)
    return {"period": period, "coverage": coverage, "members": members}


def build_member_detail(conn: sqlite3.Connection, mona_cd: str) -> Optional[Dict[str, Any]]:
    """의원 1명의 최근 회의 목록(원문 없음)."""
    if not has_speech_data(conn):
        return None
    rows = conn.execute("""
        SELECT s.mnts_id, s.conf_dt, m.title, m.committee, m.subcommittee, m.source_url,
               COUNT(*), COALESCE(SUM(s.chars),0)
        FROM speeches s JOIN speech_meetings m ON m.mnts_id = s.mnts_id
        WHERE s.mona_cd = ?
        GROUP BY s.mnts_id
        ORDER BY s.conf_dt DESC, s.mnts_id DESC
        LIMIT ?
    """, (mona_cd, RECENT_MEETINGS)).fetchall()
    if not rows:
        return None
    meetings = []
    for mnts_id, conf_dt, title, committee, subcommittee, url, n, chars in rows:
        agendas = [r[0] for r in conn.execute("""
            SELECT agenda_title FROM speeches
            WHERE mnts_id = ? AND mona_cd = ? AND agenda_title != ''
            GROUP BY agenda_title ORDER BY MIN(speech_no) LIMIT ?
        """, (mnts_id, mona_cd, RECENT_AGENDAS))]
        meetings.append({"date": conf_dt, "title": title, "committee": committee,
                         "subcommittee": subcommittee, "n": n, "chars": chars,
                         "url": url, "agendas": agendas})
    total = conn.execute("""
        SELECT COUNT(*), COALESCE(SUM(chars),0), COUNT(DISTINCT mnts_id)
        FROM speeches WHERE mona_cd = ?
    """, (mona_cd,)).fetchone()
    return {"mona_cd": mona_cd,
            "totals": {"n": total[0], "chars": total[1], "meetings": total[2]},
            "recent": meetings}


def export_speeches(db_path: str = DB_PATH,
                    data_dir: str = DATA_DIR,
                    public_dir: str = PUBLIC_DATA_DIR,
                    members_provider: Optional[Callable[[], Dict[str, str]]] = None) -> Dict[str, Any]:
    """집계 JSON을 쓴다. 데이터가 없으면 안내만 남기고 넘어간다(배포를 막지 않는다)."""
    if not os.path.exists(db_path):
        print("speech export: DB가 없어 건너뜀")
        return {"skipped": True}
    conn = sqlite3.connect(db_path, timeout=60)
    try:
        stats = build_stats(conn)
        if not stats["coverage"]["meetings"]:
            print("speech export: 수집된 회의록이 없어 건너뜀")
            return {"skipped": True}
        payload = {
            "generated_at": _now(),
            "period": stats["period"],
            "coverage": stats["coverage"],
            "members": stats["members"],
            "note": ("발언은 회의록의 발언자 블록 단위 집계입니다. 위원장·의장의 진행 발언도 "
                     "포함되며, 회의록이 공개된 회의만 반영됩니다(공개는 회의 후 수 주 소요). "
                     "서면발언·영상회의록은 포함하지 않습니다."),
        }
        _dump(os.path.join(data_dir, "speech-stats.json"), payload)

        detail_dir = os.path.join(public_dir, "speeches")
        os.makedirs(detail_dir, exist_ok=True)
        # 이전 산출물 정리 (의원이 사라지면 남지 않게)
        existing = {name for name in os.listdir(detail_dir) if name.endswith(".json")}
        written = set()
        for mona_cd in stats["members"]:
            detail = build_member_detail(conn, mona_cd)
            if not detail:
                continue
            name = f"{mona_cd}.json"
            _dump(os.path.join(detail_dir, name), detail)
            written.add(name)
        for name in existing - written:
            os.remove(os.path.join(detail_dir, name))
        print(f"speech export: 회의 {stats['coverage']['meetings']}건 · 발언 "
              f"{stats['coverage']['speeches']:,}건 · 의원 {len(written)}명")
        return {"skipped": False, **stats["coverage"]}
    finally:
        conn.close()


if __name__ == "__main__":
    export_speeches()
