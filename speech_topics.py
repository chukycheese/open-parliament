"""회의록 발언 원문 보관 정책과 bills.db 크기 관리.

## 왜 필요한가

`bills.db`를 R2에 올리는 워크플로 단계는 Wrangler의 업로드 상한(300 MiB)을 넘으면
실패한다. 2026-12-07 08:01 KST 정기 실행에서 `bills.db`가 309 MiB가 되어
`Upload DB to R2`가 `bills.db is 309 MiB in size`로 실패했다(파이프라인 run 47713645938).
워크플로 YAML은 GitHub App의 `workflows` 권한이 없어 고칠 수 없으므로, 코드가
업로드 직전에 DB를 줄여 둔다.

## 무엇을 남기고 무엇을 지우나

사이트가 쓰는 것은 발언 **건수·글자 수·주제·의원·회의·날짜**다. 원문(全文)은
`web/lib/topicTags.mjs`로 주제를 뽑을 때 말고는 쓰이지 않는다. 그래서

1. 본문을 지우기 전에 발언별 주제를 `speech_topics` 테이블에 저장하고(같은 분류기),
2. 내보내기(`export_speeches.py`)는 저장된 주제를 그대로 집계하며,
3. 보관 기간(`retention_policy()`)이 지난 발언의 본문만 `NULL`로 만든다.

남기는 컬럼: `mnts_id`·`speech_no`·`mona_cd`·`hg_nm`·`poly_nm`·`position`·`committee`·
`subcommittee`·`conf_dt`·`agenda_no`·`agenda_title`·`chars`, 그리고 `speech_topics.topics`.
지우는 것: `speeches.body`(지정 기간 이전). **지운 뒤에 분류기를 다시 적용하려면 그
회의록을 다시 받아야 한다**(`fetch_speeches.py`가 지우지 않은 기간은 재분류 가능).

## 보관 정책 — 업로드 방식에 따라 두 갈래

`bills.db`를 R2에 **그대로** 올리는 워크플로에서는 Wrangler의 300 MiB 상한 때문에
원문을 `KEEP_DAYS_PLAIN`(30일)만 남긴다. 업로드를 **`bills.db.gz`(gzip)**로 바꾼
워크플로에서는 원문을 `KEEP_DAYS_GZIP`(182일 — 수집 창과 같다) 전체 보관한다.

어느 쪽인지는 실행 중에 `.github/workflows/daily-pipeline.yml`을 읽어 판별한다
(`detect_gzip_upload()`). 판별이 gzip 쪽으로 틀리면(오탐) 원문을 덜 지울 뿐이고,
업로드가 실패하면 로그에 드러난다 — **오탐이 데이터 삭제로 이어지지 않는다.**
반대(미탐)는 원문을 지우는 쪽이라, 신호가 하나라도 보이면 gzip으로 본다.

## 크기 목표 (plain 모드에서만)

- 업로드 상한: Wrangler 300 MiB (`wrangler r2 object put`)
- 목표치: `TARGET_BYTES`(270 MiB) — 상한의 90%, 나머지는 여유분
- 목표치를 넘으면 ① 오래된 본문부터 지우고 ② `VACUUM`으로 빈 페이지를 회수하고
  ③ `HARD_LIMIT_BYTES`(285 MiB)를 넘을 때만 본문을 남기지 않은 채 다시 줄인다.
- gzip 모드에서는 업로드 파일이 5배 이상 작아지므로 크기로 원문을 지우지 않는다.
"""
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

BASE = Path(__file__).resolve().parent
DB_PATH = str(BASE / "bills.db")
CLASSIFY_SCRIPT = str(BASE / "web" / "scripts" / "classify-speeches.mjs")
WORKFLOW_PATH = BASE / ".github" / "workflows" / "daily-pipeline.yml"

# 50자 미만은 태깅하지 않는다 — `web/lib/speechTopics.mjs`의 SPEECH_TAG_MIN_CHARS와
# 같은 값이어야 한다(tests/test_speech_retention.py가 둘을 대조한다).
TOPIC_MIN_CHARS = 50

# ─── 보관 정책 상수 (여기 한 곳에서만 정의한다) ───────────────────────────
#: gzip 업로드가 아닐 때 원문을 남기는 기간(일). R2 300 MiB 상한 때문에 짧다.
KEEP_DAYS_PLAIN = 30
#: gzip 업로드일 때 원문을 남기는 기간(일). 수집 창(`SPEECH_WINDOW_DAYS`)과 같다.
KEEP_DAYS_GZIP = 182
#: 예전 이름(30일). 새 코드는 `KEEP_DAYS_PLAIN`을 쓴다.
DEFAULT_KEEP_DAYS = KEEP_DAYS_PLAIN

R2_UPLOAD_LIMIT_BYTES = 300 * 1024 * 1024
TARGET_BYTES = 270 * 1024 * 1024
#: 크기가 이 선을 넘어도 plain 모드에서는 30일 안쪽 원문을 지우지 않는다(여유 15 MiB).
HARD_LIMIT_BYTES = TARGET_BYTES + 15 * 1024 * 1024
# 이 비율 이상이 빈 페이지(freelist)면 VACUUM으로 회수한다.
FREELIST_VACUUM_RATIO = 0.05

# gzip 업로드 판별 신호. 워크플로가 `bills.db.gz`를 R2에 올리거나("r2 object put"),
# `bills.db`를 gzip으로 압축하는 단계가 있으면 gzip 모드로 본다. 한 줄 단위로 찾는다.
_GZIP_PUT_RE = re.compile(r"r2\s+object\s+put\b[^\n]*bills\.db\.gz")
_GZIP_CMD_RE = re.compile(r"\bgzip\b[^\n]*\bbills\.db\b(?![.\w])")

TOPIC_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS speech_topics (
    mnts_id TEXT NOT NULL,
    speech_no INTEGER NOT NULL,
    topics TEXT NOT NULL,              -- JSON 배열, 예: ["labor","health"]
    tagged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (mnts_id, speech_no)
)
"""


# ─── 보관 정책 판별 ───────────────────────────────────────

def detect_gzip_upload(workflow_path: Optional[Any] = None) -> Tuple[bool, str]:
    """워크플로가 `bills.db`를 gzip으로 올리는지 판별한다. (gzip 여부, 근거)를 돌려준다.

    판별은 `.github/workflows/daily-pipeline.yml`의 텍스트에서
      - `wrangler r2 object put ... bills.db.gz` (압축본 업로드) 또는
      - `gzip ... bills.db` (압축 단계)
    를 찾는다(주석 줄도 신호로 센다). 정규식이라 오탐 가능성이 있지만, 오탐은
    "gzip 모드"로 기울 뿐이라 원문을 **덜** 지운다 — 업로드가 실제로 평문이면
    Wrangler 300 MiB 상한에서 실패하고 로그에 드러난다(데이터 삭제 없음).
    반대로 미탐은 원문을 지우는 쪽이므로, 신호가 하나라도 보이면 gzip으로 본다.

    `SPEECH_STORAGE_MODE=gzip|plain`으로 강제할 수 있다(운영·테스트용).
    """
    forced = (os.getenv("SPEECH_STORAGE_MODE") or "").strip().lower()
    if forced in ("gzip", "plain"):
        return forced == "gzip", f"환경변수 SPEECH_STORAGE_MODE={forced}"
    path = Path(workflow_path) if workflow_path is not None else WORKFLOW_PATH
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        # 파일을 못 읽으면 평문으로 본다(경고를 남긴다). CI 체크아웃에는 항상 있다.
        return False, f"워크플로 파일을 읽지 못함({exc}) → 평문으로 판단"
    for line in text.splitlines():
        if _GZIP_PUT_RE.search(line):
            return True, f"{path.name}: bills.db.gz를 R2에 업로드"
        if _GZIP_CMD_RE.search(line):
            return True, f"{path.name}: bills.db gzip 단계"
    return False, f"{path.name}: bills.db를 그대로 업로드(gzip 단계 없음)"


def retention_policy(gzip_mode: Optional[bool] = None, keep_days: Optional[int] = None,
                     workflow_path: Optional[Any] = None) -> Dict[str, Any]:
    """이번 실행의 원문 보관 정책을 정한다.

    우선순위: `keep_days` 인자 > `SPEECH_BODY_KEEP_DAYS` 환경변수 > 모드별 기본값
    (`KEEP_DAYS_GZIP` 182일 / `KEEP_DAYS_PLAIN` 30일).
    `gzip_mode`를 주지 않으면 `detect_gzip_upload()`가 워크플로를 읽어 판별한다.
    """
    if gzip_mode is None:
        gzip_mode, reason = detect_gzip_upload(workflow_path)
    else:
        reason = "호출자가 지정"
    env_days = os.getenv("SPEECH_BODY_KEEP_DAYS")
    if keep_days is not None:
        days, source = int(keep_days), "인자"
    elif env_days not in (None, ""):
        days, source = int(env_days), "환경변수 SPEECH_BODY_KEEP_DAYS"
    else:
        days = KEEP_DAYS_GZIP if gzip_mode else KEEP_DAYS_PLAIN
        source = "gzip 모드 기본값" if gzip_mode else "평문 모드 기본값"
    return {
        "gzip": bool(gzip_mode),
        "keep_days": days,
        "keep_days_source": source,
        "reason": reason,
        # gzip 모드에서는 업로드 파일이 작아 크기 때문에 원문을 지울 이유가 없다.
        "allow_force_prune": not gzip_mode,
    }


def describe_policy(policy: Dict[str, Any]) -> str:
    """정책을 로그 한 줄로 만든다."""
    mode = "gzip" if policy["gzip"] else "평문"
    tail = "크기 초과 시에도 원문 강제 삭제 없음" if policy["gzip"] else "hard limit 초과 시에만 강제 삭제"
    return (f"발언 원문 보관: {mode} 모드 · {policy['keep_days']}일 보관({policy['keep_days_source']}) "
            f"· {tail} — 근거: {policy['reason']}")


def _to_mib(value: Optional[int]) -> str:
    if value is None:
        return "—"
    return f"{value / 1048576:.1f} MiB"


def init_topic_table(conn: sqlite3.Connection) -> None:
    conn.execute(TOPIC_TABLE_SQL)
    conn.commit()


def has_topic_table(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='speech_topics'"
    ).fetchone()
    return row is not None


def pending_speeches(conn: sqlite3.Connection, min_chars: int = TOPIC_MIN_CHARS,
                     limit: Optional[int] = None) -> List[Tuple[str, int, int, str]]:
    """아직 주제를 저장하지 않은 발언(본문이 남아 있는 것)을 가져온다."""
    if not has_topic_table(conn):
        return []
    sql = (
        "SELECT s.mnts_id, s.speech_no, s.chars, s.body "
        "FROM speeches s "
        "LEFT JOIN speech_topics t "
        "  ON t.mnts_id = s.mnts_id AND t.speech_no = s.speech_no "
        "WHERE t.mnts_id IS NULL AND s.body IS NOT NULL AND s.chars >= ? "
        "ORDER BY s.mnts_id, s.speech_no"
    )
    if limit:
        sql += " LIMIT ?"
        rows = conn.execute(sql, (min_chars, limit)).fetchall()
    else:
        rows = conn.execute(sql, (min_chars,)).fetchall()
    return [(r[0], int(r[1]), int(r[2] or 0), r[3] or "") for r in rows]


def _classify_with_node(rows: List[Tuple[str, int, int, str]],
                        node_bin: Optional[str] = None) -> Dict[str, List[str]]:
    """행 묶음을 node 분류기로 넘겨 {발언 id: [주제...]}로 돌려준다."""
    tmpdir = tempfile.mkdtemp(prefix="op-classify-")
    src = os.path.join(tmpdir, "in.jsonl")
    out = os.path.join(tmpdir, "out.jsonl")
    try:
        with open(src, "w", encoding="utf-8") as handle:
            for mnts_id, speech_no, chars, body in rows:
                handle.write(json.dumps(
                    {"id": f"{mnts_id}-{speech_no}", "chars": chars, "body": body},
                    ensure_ascii=False) + "\n")
        proc = subprocess.run(
            [node_bin or os.environ.get("NODE_BIN") or "node", CLASSIFY_SCRIPT, src, out],
            capture_output=True, text=True, timeout=1800)
        if proc.returncode != 0:
            detail = (proc.stderr or proc.stdout or "").strip().splitlines()[-1:] or ["알 수 없는 오류"]
            raise RuntimeError(f"classify-speeches 실패({proc.returncode}): {detail[0]}")
        mapping: Dict[str, List[str]] = {}
        with open(out, encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                item = json.loads(line)
                if item.get("id"):
                    mapping[item["id"]] = [str(t) for t in (item.get("topics") or [])]
        return mapping
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def store_topics(conn: sqlite3.Connection, mapping: Dict[str, List[str]]) -> int:
    """{발언 id: [주제...]}를 `speech_topics`에 저장한다. 발언 id는 `회의id-번호`."""
    if not mapping:
        return 0
    init_topic_table(conn)
    rows = []
    for key, topics in mapping.items():
        mnts_id, _, speech_no = key.rpartition("-")
        if not mnts_id:
            continue
        try:
            rows.append((mnts_id, int(speech_no), json.dumps(topics, ensure_ascii=False)))
        except ValueError:
            continue
    conn.executemany(
        "INSERT OR REPLACE INTO speech_topics (mnts_id, speech_no, topics) VALUES (?, ?, ?)",
        rows)
    conn.commit()
    return len(rows)


def classify_pending(conn: sqlite3.Connection, node_bin: Optional[str] = None,
                     min_chars: int = TOPIC_MIN_CHARS, batch_size: int = 20000,
                     classifier: Optional[Callable[[List[Tuple[str, int, int, str]]],
                                                   Dict[str, List[str]]]] = None,
                     log: Callable[[str], None] = print) -> int:
    """아직 주제가 없는 발언을 분류해 저장한다. 저장한 건수를 돌려준다."""
    run = classifier or (lambda rows: _classify_with_node(rows, node_bin))
    if not has_topic_table(conn):
        init_topic_table(conn)
    stored = 0
    while True:
        rows = pending_speeches(conn, min_chars=min_chars, limit=batch_size)
        if not rows:
            break
        mapping = run(rows)
        stored += store_topics(conn, mapping)
        log(f"발언 주제 저장: +{len(mapping):,}건 (누적 {stored:,}건)")
        if len(rows) < batch_size:
            break
    return stored


def prune_speech_bodies(conn: sqlite3.Connection, keep_days: int = DEFAULT_KEEP_DAYS,
                        min_chars: int = TOPIC_MIN_CHARS,
                        today: Optional[date] = None,
                        require_topics: bool = True) -> int:
    """`keep_days`보다 오래된 발언의 원문(`body`)과 안건명(`agenda_title`)을 지운다.

    집계 컬럼(`chars`·`mona_cd`·`committee`·`conf_dt` 등)은 그대로 둔다. 안건명을 함께
    지우는 이유: 화면은 의원별 **최근 20개 회의**의 안건만 보여 주므로(export_speeches.
    build_member_detail) 기간이 지난 발언의 안건명은 쓰이지 않고, 발언마다 같은 안건명을
    반복 저장해 행마다 100B 넘게 차지한다.

    require_topics=True면 주제가 저장된 발언(또는 50자 미만이라 분류 대상이 아닌 발언)만
    지운다 — 주제를 잃지 않기 위해서다. False면 기간만 보고 지운다(주제가 없는 발언은
    이후 '미분류'로 집계된다).
    """
    if keep_days is None:
        return 0
    cutoff = ((today or date.today()) - timedelta(days=keep_days)).isoformat()
    sql = (
        "UPDATE speeches SET body = NULL, agenda_title = NULL "
        "WHERE (body IS NOT NULL OR agenda_title IS NOT NULL) AND conf_dt < ?"
    )
    params: List[Any] = [cutoff]
    if require_topics:
        if not has_topic_table(conn):
            return 0
        sql += (
            " AND (chars < ? OR EXISTS (SELECT 1 FROM speech_topics t "
            "WHERE t.mnts_id = speeches.mnts_id AND t.speech_no = speeches.speech_no))"
        )
        params.append(min_chars)
    cur = conn.execute(sql, params)
    conn.commit()
    return cur.rowcount or 0


def size_report(conn: sqlite3.Connection, path: str) -> Dict[str, Any]:
    """파일 크기·빈 페이지·테이블별 점유(bytes)를 잰다(dbstat 사용 가능하면)."""
    report: Dict[str, Any] = {
        "path": path,
        "file_bytes": os.path.getsize(path) if os.path.exists(path) else 0,
        "page_size": None,
        "page_count": None,
        "freelist_count": None,
        "tables": [],
    }
    try:
        report["page_size"] = conn.execute("PRAGMA page_size").fetchone()[0]
        report["page_count"] = conn.execute("PRAGMA page_count").fetchone()[0]
        report["freelist_count"] = conn.execute("PRAGMA freelist_count").fetchone()[0]
    except sqlite3.Error:
        return report
    try:
        report["tables"] = [
            (name, int(size or 0))
            for name, size in conn.execute(
                "SELECT name, SUM(pgsize) FROM dbstat GROUP BY name ORDER BY 2 DESC")
        ]
    except sqlite3.Error:
        report["tables"] = []
    return report


def format_size_report(report: Dict[str, Any], top: int = 12) -> str:
    lines = [
        f"  파일 {_to_mib(report['file_bytes'])}"
        f" · 페이지 {report['page_size']}B × {report['page_count']}"
        f" · 빈 페이지 {report['freelist_count']}"
    ]
    for name, size in report["tables"][:top]:
        lines.append(f"    {name:34s} {_to_mib(size):>10s}")
    return "\n".join(lines)


def vacuum(path: str) -> int:
    """VACUUM으로 빈 페이지를 회수한다. 회수된 파일 크기를 돌려준다."""
    conn = sqlite3.connect(path, timeout=120, isolation_level=None)
    try:
        conn.execute("VACUUM")
    finally:
        conn.close()
    return os.path.getsize(path)


def _connect(path: str) -> sqlite3.Connection:
    return sqlite3.connect(path, timeout=120)


def enforce_size_budget(path: str = DB_PATH, target_bytes: int = TARGET_BYTES,
                        hard_limit_bytes: int = HARD_LIMIT_BYTES,
                        keep_days: Optional[int] = None,
                        gzip_mode: Optional[bool] = None,
                        node_bin: Optional[str] = None,
                        classifier: Optional[Callable[..., Dict[str, List[str]]]] = None,
                        log: Callable[[str], None] = print) -> Dict[str, Any]:
    """업로드 직전에 `bills.db`를 목표 크기 아래로 줄인다.

    순서: ① 남은 본문의 주제를 모두 저장 → ② 보관 기간이 지난 본문 삭제 → ③ VACUUM
    → ④ **hard_limit**(기본 285 MiB)을 넘을 때만 본문 전체 삭제 → ⑤ VACUUM.

    gzip 모드(`retention_policy()`가 판별)에서는 ①의 기간만 182일로 늘리고,
    ③의 크기 기준 VACUUM과 ④의 강제 삭제를 하지 않는다 — 업로드가 `bills.db.gz`라
    Wrangler 300 MiB 상한과 무관하기 때문이다.

    ④를 target이 아니라 hard_limit에서 하는 이유: 2026-12-07 첫 실행에서 VACUUM 뒤
    270.7 MiB가 되어 목표(270.0)를 0.7 MiB 넘겼다고 본문을 전부 지웠다. 상한(300)까지
    40 MiB 넘게 남았는데도 기간 안쪽 원문까지 잃은 것이라, 여유분 안이면 보관 기간을
    지키도록 바꿨다.
    """
    policy = retention_policy(gzip_mode=gzip_mode, keep_days=keep_days)
    log(describe_policy(policy))
    result: Dict[str, Any] = {"before_bytes": os.path.getsize(path) if os.path.exists(path) else 0,
                              "target_bytes": target_bytes,
                              "hard_limit_bytes": hard_limit_bytes,
                              "gzip": policy["gzip"], "keep_days": policy["keep_days"],
                              "steps": []}
    conn = _connect(path)
    try:
        before = size_report(conn, path)
        result["before"] = before
        log("발언 원문 정리 전:\n" + format_size_report(before))

        stored = classify_pending(conn, node_bin=node_bin, classifier=classifier, log=log)
        pruned = prune_speech_bodies(conn, keep_days=policy["keep_days"])
        freelist = conn.execute("PRAGMA freelist_count").fetchone()[0]
        page_count = conn.execute("PRAGMA page_count").fetchone()[0] or 1
        result["steps"].append({"stored_topics": stored, "pruned_bodies": pruned,
                                "freelist_ratio": round(freelist / page_count, 3)})
        log(f"오래된 본문 삭제: {pruned:,}건(기준 {policy['keep_days']}일) "
            f"· 빈 페이지 {freelist:,}({freelist / page_count:.1%})")
    finally:
        conn.close()

    size = os.path.getsize(path)
    # gzip 모드에서는 파일이 커도 업로드가 압축본이라 VACUUM할 이유가 없다.
    size_trigger = (not policy["gzip"]) and size > target_bytes
    if size_trigger or result["steps"][0]["freelist_ratio"] >= FREELIST_VACUUM_RATIO:
        size = vacuum(path)
        result["steps"].append({"vacuumed_bytes": size})
        log(f"VACUUM 후: {_to_mib(size)}")

    if size > hard_limit_bytes:
        if policy["allow_force_prune"]:
            conn = _connect(path)
            try:
                forced = prune_speech_bodies(conn, keep_days=0, require_topics=False)
            finally:
                conn.close()
            size = vacuum(path)
            result["steps"].append({"forced_pruned_bodies": forced, "vacuumed_bytes": size})
            log(f"hard limit 초과 — 본문 전체 삭제 {forced:,}건 후 VACUUM: {_to_mib(size)}")
        else:
            result["steps"].append({"kept_bodies_over_hard_limit": True,
                                    "bytes": size})
            log(f"gzip 모드 — {_to_mib(size)}로 hard limit({_to_mib(hard_limit_bytes)})을 넘지만 "
                "업로드 파일(bills.db.gz)은 작으므로 원문을 지우지 않는다")

    result["after_bytes"] = size
    # gzip 모드에서는 파일 크기가 업로드 상한과 무관하다.
    result["ok"] = True if policy["gzip"] else size <= hard_limit_bytes
    if policy["gzip"]:
        log(f"✅ bills.db {_to_mib(size)} — gzip 모드(182일 보관, 업로드는 bills.db.gz)")
    elif not result["ok"]:
        log(f"⚠️ bills.db {_to_mib(size)} — hard limit {_to_mib(hard_limit_bytes)}를 넘습니다. "
            f"R2 업로드 상한은 {_to_mib(R2_UPLOAD_LIMIT_BYTES)}입니다. "
            "워크플로 gzip 업로드 패치(downloads/open-parliament-workflow-patch/db-gzip)를 적용해야 합니다.")
    else:
        log(f"✅ bills.db {_to_mib(size)} — hard limit {_to_mib(hard_limit_bytes)} 이내"
            f"(목표 {_to_mib(target_bytes)})")
    return result


def maintain_after_collect(db_path: str = DB_PATH, keep_days: Optional[int] = None,
                           node_bin: Optional[str] = None,
                           classifier: Optional[Callable[..., Dict[str, List[str]]]] = None,
                           gzip_mode: Optional[bool] = None,
                           log: Callable[[str], None] = print) -> Dict[str, Any]:
    """수집 직후 호출: 주제를 저장하고 보관 기간이 지난 본문을 지운다(VACUUM은 업로드 직전에).

    보관 기간은 `retention_policy()`가 정한다(gzip 업로드면 182일, 아니면 30일).
    `SKIP_SPEECH_DIET=1`이면 아무것도 하지 않는다.
    """
    if os.getenv("SKIP_SPEECH_DIET") == "1":
        log("SKIP_SPEECH_DIET=1 — 발언 원문 정리 건너뜀")
        return {"skipped": True}
    policy = retention_policy(gzip_mode=gzip_mode, keep_days=keep_days)
    log(describe_policy(policy))
    conn = _connect(db_path)
    try:
        if not has_topic_table(conn) and not _has_speeches(conn):
            return {"skipped": True, "reason": "speeches 테이블 없음"}
        stored = classify_pending(conn, node_bin=node_bin, classifier=classifier, log=log)
        pruned = prune_speech_bodies(conn, keep_days=policy["keep_days"])
        log(f"발언 원문 정리: 주제 {stored:,}건 저장 · 본문 {pruned:,}건 삭제(기준 {policy['keep_days']}일)")
        return {"stored_topics": stored, "pruned_bodies": pruned,
                "keep_days": policy["keep_days"], "gzip": policy["gzip"]}
    finally:
        conn.close()


def _has_speeches(conn: sqlite3.Connection) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='speeches'").fetchone()
    return row is not None


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="bills.db 발언 원문 정리·크기 점검")
    parser.add_argument("--db", default=DB_PATH)
    parser.add_argument("--report-only", action="store_true")
    parser.add_argument("--target-mib", type=float, default=TARGET_BYTES / 1048576)
    parser.add_argument("--keep-days", type=int, default=None,
                        help="보관 기간(일). 생략하면 워크플로의 업로드 방식으로 정한다")
    args = parser.parse_args()

    if args.report_only:
        conn = _connect(args.db)
        try:
            print(format_size_report(size_report(conn, args.db), top=25))
        finally:
            conn.close()
        raise SystemExit(0)

    outcome = enforce_size_budget(args.db, target_bytes=int(args.target_mib * 1048576),
                                 keep_days=args.keep_days)
    raise SystemExit(0 if outcome["ok"] else 1)
