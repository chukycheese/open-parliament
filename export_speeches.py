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
import shutil
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Optional

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "bills.db")
DATA_DIR = os.path.join(BASE, "web", "data")
PUBLIC_DATA_DIR = os.path.join(BASE, "web", "public", "data")
TAGGING_SCRIPT = os.path.join(BASE, "web", "scripts", "tag-speeches.mjs")
RECENT_MEETINGS = 20
RECENT_AGENDAS = 3

# 50자 미만 발언은 태깅하지 않고 '진행·단문'으로 따로 센다. 근거 표는
# web/lib/speechTopics.mjs의 SPEECH_TAG_MIN_CHARS 주석에 있다(40회의·10,572건 실측:
# 50자 기준 태깅 4,523건·글자 보존 90.1%·미분류 41.8%·의원≥10명 110명).
SPEECH_TAG_MIN_CHARS = 50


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


def _short_speech_counts(conn: sqlite3.Connection) -> Dict[str, Dict[str, int]]:
    """50자 미만 발언('진행·단문')을 의원별로 센다. 태깅 표본에서 빠지므로 따로 낸다."""
    rows = conn.execute(
        "SELECT mona_cd, COUNT(*), COALESCE(SUM(chars),0) FROM speeches "
        "WHERE mona_cd IS NOT NULL AND chars < ? GROUP BY mona_cd",
        (SPEECH_TAG_MIN_CHARS,)).fetchall()
    return {mona_cd: {"n": n, "chars": chars} for mona_cd, n, chars in rows}


def aggregate_topics_with_node(conn: sqlite3.Connection,
                               node_bin: Optional[str] = None) -> Dict[str, Any]:
    """50자 이상 발언 본문을 임시 JSONL로 뽑아 node 분류기로 주제를 집계한다.

    분류기는 web/lib/topicTags.mjs 하나만 쓴다(법안·세미나와 같은 기준). 본문은
    임시 폴더에만 쓰고 지운다 — 배포 산출물에는 건수·글자 수만 들어간다.
    """
    tmpdir = tempfile.mkdtemp(prefix="op-speech-topics-")
    src = os.path.join(tmpdir, "speeches.jsonl")
    out = os.path.join(tmpdir, "topics.json")
    has_topics = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='speech_topics'"
    ).fetchone() is not None
    query = (
        "SELECT s.mona_cd, s.chars, t.topics, s.body FROM speeches s "
        "LEFT JOIN speech_topics t "
        "  ON t.mnts_id = s.mnts_id AND t.speech_no = s.speech_no "
        "WHERE s.mona_cd IS NOT NULL AND s.chars >= ?"
    ) if has_topics else (
        "SELECT mona_cd, chars, NULL, body FROM speeches "
        "WHERE mona_cd IS NOT NULL AND chars >= ?"
    )
    try:
        with open(src, "w", encoding="utf-8") as handle:
            for mona_cd, chars, topics, body in conn.execute(query, (SPEECH_TAG_MIN_CHARS,)):
                row = {"mona_cd": mona_cd, "chars": chars, "body": body or ""}
                if topics:
                    # 수집 단계에서 저장한 주제 — 본문을 지워도 같은 기준으로 집계한다.
                    row["topics"] = json.loads(topics)
                handle.write(json.dumps(row, ensure_ascii=False) + "\n")
        proc = subprocess.run(
            [node_bin or os.environ.get("NODE_BIN") or "node", TAGGING_SCRIPT, src, out],
            capture_output=True, text=True, timeout=1800)
        if proc.returncode != 0:
            detail = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:] or ["알 수 없는 오류"]
            raise RuntimeError(f"tag-speeches 실패({proc.returncode}): {detail[0]}")
        with open(out, encoding="utf-8") as handle:
            return json.load(handle)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def build_topic_axis(conn: sqlite3.Connection,
                     aggregator: Optional[Callable[[sqlite3.Connection], Dict[str, Any]]] = None
                     ) -> Dict[str, Any]:
    """의원별 발언 주제 분포를 export용 구조로 만든다.

    aggregator는 테스트에서 갈아 끼운다. 기본값은 node 분류기 호출.
    """
    raw = (aggregator or aggregate_topics_with_node)(conn)
    short = _short_speech_counts(conn)
    members: Dict[str, Dict[str, Any]] = {}
    for mona_cd, agg in (raw.get("members") or {}).items():
        members[mona_cd] = {
            "total": agg.get("total", 0),
            "short": short.get(mona_cd, {}).get("n", 0),
            "short_chars": short.get(mona_cd, {}).get("chars", 0),
            "tagged": agg.get("tagged", 0),
            "tagged_chars": agg.get("tagged_chars", 0),
            "other": agg.get("other", 0),
            "other_chars": agg.get("other_chars", 0),
            "by_topic": agg.get("by_topic", {}),
        }
    # 50자 미만 발언만 있는 의원도 '진행·단문' 건수를 보여 줄 수 있게 넣는다.
    for mona_cd, item in short.items():
        if mona_cd in members:
            continue
        members[mona_cd] = {
            "total": item["n"], "short": item["n"], "short_chars": item["chars"],
            "tagged": 0, "tagged_chars": 0, "other": 0, "other_chars": 0,
            "by_topic": {},
        }
    short_n = sum(item["n"] for item in short.values())
    short_chars = sum(item["chars"] for item in short.values())
    coverage = {
        "min_chars": SPEECH_TAG_MIN_CHARS,
        "total": raw.get("coverage", {}).get("total", 0) + short_n,
        "short": short_n,
        "short_chars": short_chars,
        "tagged": raw.get("coverage", {}).get("tagged", 0),
        "tagged_chars": raw.get("coverage", {}).get("tagged_chars", 0),
        "other": raw.get("coverage", {}).get("other", 0),
        "other_chars": raw.get("coverage", {}).get("other_chars", 0),
        "speakers": len(members),
    }
    return {"coverage": coverage, "members": members}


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
                    members_provider: Optional[Callable[[], Dict[str, str]]] = None,
                    topic_aggregator: Optional[Callable[[sqlite3.Connection], Dict[str, Any]]] = None,
                    ) -> Dict[str, Any]:
    """집계 JSON을 쓴다. 데이터가 없으면 안내만 남기고 넘어간다(배포를 막지 않는다).

    topic_aggregator를 False로 주면 주제 축을 빼고 내보낸다(분류기 없이 확인할 때).
    기본값은 node 분류기 호출이며, 실패해도 발언 집계·배포는 계속한다.
    """
    if not os.path.exists(db_path):
        print("speech export: DB가 없어 건너뜀")
        return {"skipped": True}
    conn = sqlite3.connect(db_path, timeout=60)
    try:
        stats = build_stats(conn)
        if not stats["coverage"]["meetings"]:
            print("speech export: 수집된 회의록이 없어 건너뜀")
            return {"skipped": True}
        topic_axis: Dict[str, Any] = {}
        if topic_aggregator is not False:
            try:
                topic_axis = build_topic_axis(conn, topic_aggregator)
            except Exception as exc:  # noqa: BLE001 - 주제 축이 없어도 발언 집계는 낸다
                print(f"⚠️ 발언 주제 집계 실패 (주제 축 없이 계속): {exc}")
        payload = {
            "generated_at": _now(),
            "period": stats["period"],
            "coverage": stats["coverage"],
            "members": stats["members"],
            "note": ("발언은 회의록의 발언자 블록 단위 집계입니다. 위원장·의장의 진행 발언도 "
                     "포함되며, 회의록이 공개된 회의만 반영됩니다(공개는 회의 후 수 주 소요). "
                     "서면발언·영상회의록은 포함하지 않습니다."),
        }
        if topic_axis:
            payload["topic_coverage"] = topic_axis["coverage"]
            payload["topic_source"] = "web/lib/topicTags.mjs"
            for mona_cd, axis in topic_axis["members"].items():
                if mona_cd in payload["members"]:
                    payload["members"][mona_cd]["topics"] = axis
            payload["note"] += (" 발언 주제는 50자 미만 발언을 빼고 제목과 같은 키워드 기준으로 "
                                "분류하며, 비율은 글자 수로 가중합니다.")
            cov = topic_axis["coverage"]
            print(f"speech topics: 발언 {cov['total']:,}건 중 태깅 {cov['tagged']:,}건 · "
                  f"진행·단문 {cov['short']:,}건 · 미분류 {cov['other']:,}건")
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
