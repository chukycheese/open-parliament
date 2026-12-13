"""
22대 전체 법안 백필 (CKCZ-77)

사용:
    python backfill.py collect [--max-pages N]   # 22대 법안 목록 전체 수집
    python backfill.py estimate [--sample 20]    # 표본 처리 후 비용·시간 추정
    python backfill.py run [--limit N] [--workers N] [--max-seconds S]
    python backfill.py status
    python backfill.py retry-failed

`run` 은 시간 예산(--max-seconds, 기본 3.5시간)을 넘기면 지금까지 저장분을 남기고
정상 종료합니다. **영구 실패율**이 50%를 넘을 때만 exit code 1 로 job 을 실패시켜,
소수 실패로 파이프라인의 R2 업로드·배포가 멈추지 않게 합니다.

게이트 규칙 (이슈 #61):
- 429(요청 한도) 실패는 영구 실패와 분리해 세지 않는다. 쿼터가 떨어지면 다음 실행의
  `retry-failed` 가 pending 으로 되돌리므로 구조적 실패가 아니다.
- 처리 건수가 MIN_SAMPLE_FOR_GATE 보다 적은 실행(진단용 limit=1 등)은 비율이
  의미가 없어 게이트를 열지 않는다.

진행 상태는 bills.db 의 bill_backlog 테이블에 남습니다.
요약 완료본은 기존 analyzed_bills 에 저장됩니다.
"""
import argparse
import json
import os
import subprocess
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

from db import (
    DB_PATH,
    backlog_stats,
    get_backlog_batch,
    get_bill_metadata,
    get_bills_missing_key_articles,
    init_backlog_table,
    init_db,
    is_bill_analyzed,
    mark_backlog,
    reset_failed_backlog,
    save_bill,
    sync_analyzed_backlog,
    update_bill_key_articles,
    upsert_backlog,
)
from fetch_bills import extract_bill_text, get_recent_bills
from summarize_bill import get_nim_client, summarize_bill

load_dotenv()

PAGE_SIZE = 1000
LOG_DIR = Path(__file__).resolve().parent / "logs"
RUN_LOG = LOG_DIR / "backfill_runs.jsonl"

# 실행 1회 기본값 — 5시간 job 타임아웃 안에서 끝나는 배치 크기 (이슈 #7)
DEFAULT_LIMIT = 200
DEFAULT_WORKERS = 4
DEFAULT_MAX_SECONDS = 3.5 * 3600  # 12,600초: 330분 job 안에서 내보내기·배포까지 남기는 예산
# 영구 실패율이 이 값을 넘을 때만 job 실패로 본다 (파싱·LLM 호출이 통째로 깨진 신호)
FAILURE_THRESHOLD = 0.5
# 이보다 적게 처리한 실행은 표본이 작아 실패율을 게이트로 쓰지 않는다 (이슈 #61:
# 진단용 limit=1 실행에서 1건 실패 = 100% 로 잡혀 ci(alert) 이슈가 계속 열렸다)
MIN_SAMPLE_FOR_GATE = 20
# 이 시간(초) 미만으로 즉시 실패한 건은 원문 파싱/입력 오류 가능성이 높아 로그에 노출한다
FAST_FAILURE_SECONDS = 2.0
MAX_VISIBLE_FAILURE_LOGS = 50


def log_run(payload: dict) -> None:
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        payload["ts"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with RUN_LOG.open("a", encoding="utf-8") as fp:
            fp.write(json.dumps(payload, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"  실행 로그 기록 실패: {exc}")


def _env_seconds(name: str, default: float) -> float:
    """환경변수(초)를 안전하게 읽는다 — 잘못된 값이면 기본값."""
    try:
        return float(os.getenv(name) or default)
    except (TypeError, ValueError):
        return float(default)


def fmt_duration(seconds: float) -> str:
    seconds = int(seconds)
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f"{h}시간 {m}분"
    if m:
        return f"{m}분 {s}초"
    return f"{s}초"


def collect(max_pages: int = 0) -> int:
    init_backlog_table()
    page = 1
    collected = 0
    while True:
        if max_pages and page > max_pages:
            break
        try:
            bills = get_recent_bills(page_index=page, page_size=PAGE_SIZE)
        except Exception as exc:
            print(f"  page {page}: 오류 — {exc}")
            return 1
        if not bills:
            break
        upsert_backlog(bills)
        collected += len(bills)
        print(f"  page {page:2d}: {len(bills):4d}건 (누적 {collected:,}건)")
        if len(bills) < PAGE_SIZE:
            break
        page += 1

    synced = sync_analyzed_backlog()
    stats = backlog_stats()
    print(f"\n수집 완료: {collected:,}건 / 기존 요약 반영 {synced}건")
    print(f"상태: {json.dumps(stats, ensure_ascii=False)}")
    log_run({"command": "collect", "collected": collected, "synced": synced, "stats": stats})
    return 0


def process_one(
    bill: dict,
    client,
    force: bool = False,
    db_path: Optional[str] = None,
) -> dict:
    """법안 1건 처리. 파싱 실패/요약 실패를 구분해 돌려준다."""
    started = time.monotonic()
    bill_id = bill["bill_id"]
    target_db = db_path or DB_PATH

    if not force and is_bill_analyzed(bill_id, db_path=target_db):
        return {"ok": True, "stage": "already", "seconds": 0.0, "usage": []}

    extracted = extract_bill_text(bill_id)
    if not extracted.ok:
        return {
            "ok": False,
            "stage": "parse",
            "error": extracted.error,
            "seconds": time.monotonic() - started,
            "usage": [],
        }

    usage: list = []
    try:
        summary = summarize_bill(
            bill_name=bill["bill_name"],
            raw_text=extracted.text,
            client=client,
            usage_sink=usage,
        )
    except Exception as exc:
        return {
            "ok": False,
            "stage": "summary",
            "error": str(exc),
            "seconds": time.monotonic() - started,
            "usage": usage,
        }

    payload = summary.model_dump()
    if extracted.key_articles:
        payload["key_articles"] = extracted.key_articles
    save_bill(bill, payload, db_path=target_db)
    return {
        "ok": True,
        "stage": "saved",
        "seconds": time.monotonic() - started,
        "chars": len(extracted.text),
        "source": extracted.source,
        "usage": usage,
    }


def summarize_usage(results: list) -> dict:
    prompt = completion = total = 0
    for res in results:
        for u in res.get("usage", []):
            prompt += u.get("prompt_tokens", 0)
            completion += u.get("completion_tokens", 0)
            total += u.get("total_tokens", 0)
    return {"prompt_tokens": prompt, "completion_tokens": completion, "total_tokens": total}


def estimate(sample: int, workers: int) -> int:
    init_db()
    init_backlog_table()
    sync_analyzed_backlog()

    stats = backlog_stats()
    pending = stats.get("pending", 0)
    if pending == 0:
        print("처리할 pending 법안이 없습니다.")
        return 0

    batch = get_backlog_batch("pending", limit=sample)
    print(f"표본 {len(batch)}건 처리 (전체 pending {pending:,}건)\n")

    client = get_nim_client()
    results = []
    started = time.monotonic()
    for i, bill in enumerate(batch, 1):
        res = process_one(bill, client)
        results.append(res)
        err_msg = None if res["ok"] else f'{res["stage"]}: {res["error"]}'[:500]
        is_rl = False if res["ok"] else is_rate_limit_error(res.get("error") or "")
        mark_backlog(
            bill["bill_id"],
            "summarized" if res["ok"] else "failed",
            err_msg,
            is_rate_limit=is_rl,
        )
        status = "✅" if res["ok"] else "❌"
        print(f"  [{i}/{len(batch)}] {status} {bill['bill_name'][:32]:32} {res['seconds']:.1f}s"
              + ("" if res["ok"] else f" — {res['stage']}: {res['error'][:60]}"))

    elapsed = time.monotonic() - started
    ok = [r for r in results if r["ok"] and r["stage"] != "already"]
    failed = [r for r in results if not r["ok"]]
    usage = summarize_usage(results)

    avg_seconds = elapsed / max(len(batch), 1)
    remaining = max(pending - len(batch), 0)
    sequential = avg_seconds * remaining
    parallel = sequential / max(workers, 1)
    avg_tokens = usage["total_tokens"] / max(len(ok), 1)

    print("\n" + "─" * 60)
    print(f"표본 결과   : 성공 {len(ok)}건 / 실패 {len(failed)}건 / 소요 {fmt_duration(elapsed)}")
    print(f"건당 평균   : {avg_seconds:.1f}초, {avg_tokens:,.0f} tokens")
    print(f"토큰 합계   : 입력 {usage['prompt_tokens']:,} / 출력 {usage['completion_tokens']:,} / 전체 {usage['total_tokens']:,}")
    print(f"남은 {remaining:,}건 예상: 순차 {fmt_duration(sequential)} / workers={workers} {fmt_duration(parallel)}")
    print(f"전체 토큰 추정: 약 {avg_tokens * (remaining + len(ok)):,.0f} tokens")
    print("─" * 60)

    log_run({
        "command": "estimate",
        "sample": len(batch),
        "ok": len(ok),
        "failed": len(failed),
        "elapsed_seconds": round(elapsed, 1),
        "avg_seconds": round(avg_seconds, 2),
        "usage": usage,
        "remaining": remaining,
        "workers": workers,
        "eta_seconds": round(parallel, 0),
    })
    return 0


def is_rate_limit_error(error: str) -> bool:
    """429(요청 한도) 때문에 생긴 실패인지 판별한다.

    openai.RateLimitError 의 메시지는 'Error code: 429 - ...' 형태이고, 서버에 따라
    'rate limit' / 'too many requests' 로만 올 수도 있어 둘 다 본다.
    """
    text = (error or "").lower()
    return (
        "429" in text
        or "rate limit" in text
        or "ratelimit" in text
        or "too many requests" in text
    )


def is_withdrawn_error(error: str) -> bool:
    """의안 상세에서 철회로 인해 원문이 없는 경우인지 판별한다."""
    return "원문 없음 (철회)" in (error or "")


def is_source_unavailable_error(error: str) -> bool:
    """국회 원문 자체가 미공개/철회 상태라 발생하는 실패인지 판별한다."""
    text = error or ""
    return (
        "원문 없음 (철회)" in text
        or "원문 미공개" in text
        or "다운로드 HTTP 400" in text
        or "다운로드 HTTP 404" in text
    )


def run_exit_code(
    processed: int,
    failed: int,
    rate_limited: int = 0,
    source_unavailable: int = 0,
) -> int:
    """백필 실행의 exit code — 영구 실패만 게이트로 센다 (이슈 #61, #127).

    건별 실패(원문 파싱 실패 등)로 job 전체가 실패하면 뒤 단계(내보내기·배포·R2 업로드)까지
    멈춰 진행분을 잃는다. 그래서 **평가 가능한 표본 대비 영구 실패율**이 절반을 넘을 때만 구조적 실패로 본다.

    - 429 실패는 쿼터 문제라 다음 실행에서 다시 시도되므로 영구 실패에서 뺀다.
    - 국회 원문 미공개·철회 법안은 인프라 장애가 아니므로 표본(분모)과 영구 실패(분자) 양쪽에서 뺀다.
    - 평가 가능한 처리 건수가 MIN_SAMPLE_FOR_GATE 미만이면 비율이 의미가 없어 실패로 보지 않는다.
    """
    if processed <= 0:
        return 0
    unavail = max(source_unavailable, 0)
    evaluable = max(processed - unavail, 0)
    permanent = max(failed - max(rate_limited, 0) - unavail, 0)
    if evaluable < MIN_SAMPLE_FOR_GATE:
        return 0
    return 1 if permanent / evaluable > FAILURE_THRESHOLD else 0


def _run_checkpoint(checkpoint_cmd: str) -> bool:
    """배치 사이에 중간 저장 명령(예: DuckDB 마이그레이션 + R2 업로드)을 실행한다."""
    print("\n💾 중간 체크포인트 실행 중...")
    try:
        result = subprocess.run(checkpoint_cmd, shell=True, check=False)
    except Exception as exc:
        print(f"  ⚠️ 체크포인트 실행 오류 (백필은 계속 진행): {exc}")
        return False
    if result.returncode == 0:
        print("  ✅ 체크포인트 완료")
        return True
    print(f"  ⚠️ 체크포인트 실패 (exit {result.returncode}, 백필은 계속 진행)")
    return False


def run(
    limit: int,
    workers: int,
    max_seconds: float = DEFAULT_MAX_SECONDS,
    checkpoint_every: int = 0,
    checkpoint_cmd: str = "",
) -> int:
    init_db()
    init_backlog_table()
    sync_analyzed_backlog()

    client = get_nim_client()
    stats = backlog_stats()
    pending = stats.get("pending", 0)
    if pending == 0:
        print("처리할 pending 법안이 없습니다.")
        return 0

    workers = max(1, workers)
    target = min(limit, pending) if limit else pending
    budget = fmt_duration(max_seconds) if max_seconds else "없음"
    print(f"백필 시작: 대상 {target:,}건 / pending {pending:,}건 / workers={workers}"
          f" / 시간 예산 {budget}\n")

    processed = saved = failed = rate_limited = blocked = source_unavailable = 0
    all_results: list = []
    error_counts: Counter = Counter()
    logged_failures = 0
    started = time.monotonic()
    consecutive_rate_limit = 0
    rate_limit_abort = int(os.getenv("NVIDIA_RATE_LIMIT_ABORT", "15"))
    timed_out = False
    batch_errors = 0
    since_checkpoint = 0
    checkpoints_run = 0

    while processed < target:
        if max_seconds and time.monotonic() - started >= max_seconds:
            timed_out = True
            print(f"\n⏱ 시간 예산({budget}) 도달 — 여기까지 저장분으로 정상 종료합니다.")
            break

        batch_size = min(workers * 4, target - processed)
        try:
            batch = get_backlog_batch("pending", limit=batch_size)
        except Exception as exc:
            batch_errors += 1
            print(f"  대기열 조회 실패 ({batch_errors}/10): {exc} — 5초 후 재시도")
            if batch_errors >= 10:
                break
            time.sleep(5)
            continue
        batch_errors = 0
        if not batch:
            break

        aborted = False
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = {pool.submit(process_one, bill, client): bill for bill in batch}
            for future in as_completed(futures):
                bill = futures[future]
                try:
                    res = future.result()
                except Exception as exc:
                    res = {"ok": False, "stage": "unknown", "error": str(exc),
                           "seconds": 0.0, "usage": []}
                all_results.append(res)
                rate_limit = False if res["ok"] else is_rate_limit_error(res.get("error") or "")
                err_msg = None if res["ok"] else f'{res["stage"]}: {res["error"]}'[:500]
                src_unavail = False if (res["ok"] or rate_limit) else is_source_unavailable_error(err_msg or "")
                withdrawn = False if (res["ok"] or rate_limit) else is_withdrawn_error(err_msg or "")
                status_label = "summarized" if res["ok"] else "failed"
                try:
                    mark_kwargs = {"is_rate_limit": rate_limit}
                    if withdrawn:
                        mark_kwargs["block_threshold"] = 1
                    marked = mark_backlog(
                        bill["bill_id"],
                        "summarized" if res["ok"] else "failed",
                        err_msg,
                        **mark_kwargs,
                    )
                    if isinstance(marked, str):
                        status_label = marked
                except Exception as exc:
                    print(f"  상태 기록 실패 ({bill['bill_id']}): {exc}")
                processed += 1
                since_checkpoint += 1
                if res["ok"]:
                    saved += 1
                    consecutive_rate_limit = 0
                else:
                    failed += 1
                    if src_unavail:
                        source_unavailable += 1
                    if status_label == "blocked":
                        blocked += 1
                    if err_msg:
                        error_counts[err_msg[:120]] += 1
                    if rate_limit:
                        rate_limited += 1
                        consecutive_rate_limit += 1
                    else:
                        consecutive_rate_limit = 0

                    is_fast_failure = res.get("seconds", 0.0) < FAST_FAILURE_SECONDS
                    if not rate_limit or is_fast_failure or status_label == "blocked":
                        if logged_failures < MAX_VISIBLE_FAILURE_LOGS:
                            print(
                                f"  ❌ [{status_label}] {bill['bill_id']} "
                                f"({bill.get('bill_no') or '-'}) "
                                f"{(bill.get('bill_name') or '')[:30]} "
                                f"({res.get('seconds', 0.0):.2f}s) — {err_msg[:200]}"
                            )
                            logged_failures += 1
                        elif logged_failures == MAX_VISIBLE_FAILURE_LOGS:
                            print(
                                f"  ... 상세 실패 로그 {MAX_VISIBLE_FAILURE_LOGS}건 초과 "
                                f"— 종료 요약에서 원인별 건수를 집계합니다."
                            )
                            logged_failures += 1

                if consecutive_rate_limit >= rate_limit_abort:
                    aborted = True
                    print(f"\n🛑 429가 {consecutive_rate_limit}건 연속 발생 — 실행 중단")
                    print(f"   쿼터 회복 후 다시 실행하면 pending부터 이어집니다.")
                    for pending_future in futures:
                        pending_future.cancel()
                    break

                if max_seconds and time.monotonic() - started >= max_seconds:
                    timed_out = True
                    print(f"\n⏱ 시간 예산({budget}) 도달 — 진행 중인 배치를 정리하고 종료합니다.")
                    for pending_future in futures:
                        pending_future.cancel()
                    break

                if processed % 10 == 0 or processed == target:
                    elapsed = time.monotonic() - started
                    rate = processed / max(elapsed, 1)
                    eta = (target - processed) / max(rate, 1e-9)
                    print(f"  {processed:,}/{target:,} — 저장 {saved:,} / 실패 {failed} "
                          f"| {rate:.2f}건/초 | 남은 {fmt_duration(eta)}")

        if checkpoint_every > 0 and checkpoint_cmd and since_checkpoint >= checkpoint_every:
            _run_checkpoint(checkpoint_cmd)
            checkpoints_run += 1
            since_checkpoint = 0

        if aborted or timed_out:
            break

    elapsed = time.monotonic() - started
    usage = summarize_usage(all_results)
    rate_per_sec = processed / elapsed if elapsed else 0.0
    limit_ratio = rate_limited / processed * 100 if processed else 0.0
    print("\n" + "─" * 60)
    print(f"완료: 저장 {saved:,}건 / 실패 {failed}건"
          + (f" (격리 {blocked}건)" if blocked else "")
          + f" / 소요 {fmt_duration(elapsed)}"
          f"{' / 시간 예산 도달' if timed_out else ''}")
    print(f"실효 처리량: {rate_per_sec:.2f}건/초 · 429 {rate_limited:,}건({limit_ratio:.0f}%)"
          + (f" · 체크포인트 {checkpoints_run}회" if checkpoints_run else ""))
    print(f"토큰: 입력 {usage['prompt_tokens']:,} / 출력 {usage['completion_tokens']:,}")
    if error_counts:
        print("주요 실패 사유:")
        for reason, cnt in error_counts.most_common(5):
            print(f"  - ({cnt}건) {reason}")
    print(f"현재 상태: {json.dumps(backlog_stats(), ensure_ascii=False)}")
    print("─" * 60)

    code = run_exit_code(
        processed,
        failed,
        rate_limited,
        source_unavailable=source_unavailable,
    )
    evaluable = max(processed - source_unavailable, 0)
    permanent_failed = max(failed - rate_limited - source_unavailable, 0)
    if failed and rate_limited:
        print(f"ℹ️ 429(요청 한도) 실패 {rate_limited:,}건은 영구 실패가 아닙니다 — "
              f"다음 실행의 retry-failed 가 pending 으로 되돌립니다.")
    if source_unavailable:
        print(f"ℹ️ 원문 미공개·철회 {source_unavailable:,}건은 인프라 장애가 아니므로 "
              f"영구 실패율 게이트에서 제외합니다.")
    if failed and evaluable < MIN_SAMPLE_FOR_GATE:
        print(f"ℹ️ 평가 가능 처리 {evaluable}건은 표본이 작아(기준 {MIN_SAMPLE_FOR_GATE}건) "
              f"실패율을 게이트로 쓰지 않습니다.")
    if code:
        print(f"::error::영구 실패율 {permanent_failed}/{evaluable}건"
              f" ({permanent_failed / max(evaluable, 1) * 100:.0f}%) — 임계값"
              f" {FAILURE_THRESHOLD * 100:.0f}% 초과")
    elif failed:
        print(f"::warning::백필 실패 {failed:,}건 (429 {rate_limited:,}건, 원문 미공개·철회 {source_unavailable:,}건) — "
              f"영구 실패율이 임계값 이하라 다음 단계로 진행합니다.")
    log_run({
        "command": "run",
        "target": target,
        "saved": saved,
        "failed": failed,
        "blocked": blocked,
        "rate_limited": rate_limited,
        "source_unavailable": source_unavailable,
        "evaluable": evaluable,
        "permanent_failed": permanent_failed,
        "min_sample_for_gate": MIN_SAMPLE_FOR_GATE,
        "rate_per_sec": round(rate_per_sec, 3),
        "timed_out": timed_out,
        "checkpoints_run": checkpoints_run,
        "exit_code": code,
        "elapsed_seconds": round(elapsed, 1),
        "usage": usage,
        "workers": workers,
        "top_errors": [{"error": k, "count": v} for k, v in error_counts.most_common(5)],
        "stats": backlog_stats(),
    })
    return code


def reanalyze(
    bill_refs: list[str],
    workers: int = DEFAULT_WORKERS,
    db_path: Optional[str] = None,
) -> int:
    """지정한 의안번호/bill_id 목록을 기존 메타데이터를 유지한 채 재요약한다."""
    target_db = db_path or DB_PATH
    init_db(target_db)
    init_backlog_table(target_db)

    refs = [r.strip() for r in bill_refs if r and r.strip()]
    if not refs:
        print("재요약할 의안번호가 없습니다.")
        return 1

    bills = []
    missing = []
    for ref in refs:
        meta = get_bill_metadata(ref, db_path=target_db)
        if meta:
            bills.append(meta)
        else:
            missing.append(ref)

    if missing:
        print(f"⚠️ DB에서 찾지 못한 의안: {', '.join(missing)}")
    if not bills:
        return 1

    print(f"대상 {len(bills)}건 재요약 시작 (workers={workers})")
    client = get_nim_client()
    results = []
    failed = len(missing)

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = {
            pool.submit(process_one, bill, client, True, target_db): bill
            for bill in bills
        }
        for future in as_completed(futures):
            bill = futures[future]
            try:
                res = future.result()
            except Exception as exc:
                res = {"ok": False, "stage": "unknown", "error": str(exc),
                       "seconds": 0.0, "usage": []}
            results.append(res)
            if res["ok"]:
                mark_backlog(bill["bill_id"], "summarized", None, db_path=target_db)
                print(
                    f"  ✅ {bill.get('bill_no') or bill['bill_id']} "
                    f"{(bill.get('bill_name') or '')[:36]} ({res['seconds']:.1f}s)"
                )
            else:
                failed += 1
                print(
                    f"  ❌ {bill.get('bill_no') or bill['bill_id']} "
                    f"({res['stage']}): {res.get('error')}"
                )

    usage = summarize_usage(results)
    print(f"재요약 완료: 성공 {len(bills) - (failed - len(missing))}건 / 실패 {failed}건 "
          f"| 토큰 {usage['total_tokens']:,}")
    return 0 if failed == 0 else 1


def backfill_articles(
    limit: int = 50,
    workers: int = 2,
    max_seconds: float = 0.0,
    db_path: Optional[str] = None,
) -> int:
    """기존 요약 법안(key_articles IS NULL)에서 LLM 없이 원문 핵심 조문(#art-N)만 추출해 채운다."""
    target_db = db_path or DB_PATH
    init_db(target_db)

    targets = get_bills_missing_key_articles(limit=limit, db_path=target_db)
    if not targets:
        print("핵심 조문 백필 대상 법안(key_articles IS NULL)이 없습니다.")
        return 0

    workers = max(1, workers)
    print(f"핵심 조문(#art-N) 경량 백필 시작: 대상 {len(targets):,}건 / workers={workers} (LLM 미호출)")

    started = time.monotonic()
    updated = with_articles = empty_articles = unavail = failed = attempted = 0

    def _extract_one(bill: dict):
        return extract_bill_text(bill["bill_id"])

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(_extract_one, b): b for b in targets}
        for future in as_completed(futures):
            bill = futures[future]
            attempted += 1
            try:
                extracted = future.result()
            except Exception as exc:
                failed += 1
                print(f"  ❌ {bill.get('bill_no') or bill['bill_id']} 예외: {exc}")
                continue

            if extracted.ok:
                articles = list(extracted.key_articles or [])
                update_bill_key_articles(bill["bill_id"], articles, db_path=target_db)
                updated += 1
                if articles:
                    with_articles += 1
                else:
                    empty_articles += 1
            elif is_source_unavailable_error(extracted.error):
                update_bill_key_articles(bill["bill_id"], [], db_path=target_db)
                updated += 1
                unavail += 1
            else:
                failed += 1
                print(
                    f"  ⚠️ {bill.get('bill_no') or bill['bill_id']} "
                    f"{(bill.get('bill_name') or '')[:30]} — {extracted.error[:120]}"
                )

            if max_seconds and time.monotonic() - started >= max_seconds:
                for pending_future in futures:
                    pending_future.cancel()
                print(f"  ⏱ 시간 예산({fmt_duration(max_seconds)}) 도달 — 중단")
                break

    elapsed = time.monotonic() - started
    print(
        f"핵심 조문 백필 완료: 갱신 {updated:,}건(조문 {with_articles:,} / 미발견 {empty_articles:,} / "
        f"미공개·철회 {unavail:,}) · 일시 실패 {failed:,}건 · 소요 {fmt_duration(elapsed)}"
    )
    return 1 if attempted > 0 and updated == 0 and failed == attempted else 0


def status() -> int:
    init_backlog_table()
    stats = backlog_stats()
    print(json.dumps(stats, ensure_ascii=False, indent=2))

    failed = get_backlog_batch("failed", limit=5)
    if failed:
        print("\n최근 실패 예시:")
        for row in failed:
            print(f"  - {row['bill_no']} {(row['bill_name'] or '')[:36]}: {(row['error'] or '')[:80]}")

    blocked = get_backlog_batch("blocked", limit=5)
    if blocked:
        print("\n격리(blocked) 예시:")
        for row in blocked:
            print(
                f"  - {row['bill_no']} {(row['bill_name'] or '')[:36]} "
                f"(연속 실패 {row.get('non_429_failures', 0)}회): {(row['error'] or '')[:80]}"
            )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="22대 법안 전체 백필")
    sub = parser.add_subparsers(dest="command", required=True)

    p_collect = sub.add_parser("collect", help="22대 법안 목록 전체 수집")
    p_collect.add_argument("--max-pages", type=int, default=0)

    p_est = sub.add_parser("estimate", help="표본 처리 후 비용·시간 추정")
    p_est.add_argument("--sample", type=int, default=20)
    p_est.add_argument("--workers", type=int, default=2)

    p_run = sub.add_parser("run", help="백필 실행")
    p_run.add_argument("--limit", type=int, default=DEFAULT_LIMIT,
                       help=f"이번 실행에서 처리할 건수, 0=전부 (기본 {DEFAULT_LIMIT})")
    p_run.add_argument("--workers", type=int, default=DEFAULT_WORKERS,
                       help=f"동시 처리 워커 수 (기본 {DEFAULT_WORKERS})")
    p_run.add_argument("--max-seconds", type=float,
                       default=_env_seconds("BACKFILL_MAX_SECONDS", DEFAULT_MAX_SECONDS),
                       help="실행 시간 예산(초). 도달하면 저장분을 남기고 정상 종료 (0=무제한)")
    p_run.add_argument("--checkpoint-every", type=int, default=0,
                       help="N건마다 체크포인트 명령 실행 (0=비활성)")
    p_run.add_argument("--checkpoint-cmd", type=str, default="",
                       help="체크포인트 시 실행할 셸 명령")

    sub.add_parser("status", help="진행 상태")
    sub.add_parser("retry-failed", help="실패 건을 pending으로 되돌림 (blocked 제외)")
    sub.add_parser("retry-blocked", help="격리(blocked) 건을 pending으로 되돌림")
    p_re = sub.add_parser("reanalyze", help="특정 의안을 최신 요약 로직으로 재요약")
    p_re.add_argument("--bills", required=True, help="의안번호 또는 bill_id 쉼표 구분 목록")
    p_re.add_argument("--workers", type=int, default=DEFAULT_WORKERS)
    p_art = sub.add_parser(
        "backfill-articles",
        help="기존 요약 법안(key_articles IS NULL)에 원문 핵심 조문(#art-N)만 LLM 없이 채움",
    )
    p_art.add_argument("--limit", type=int, default=50, help="처리 건수 (0=전체, 기본 50)")
    p_art.add_argument("--workers", type=int, default=2, help="동시 다운로드 워커 수 (기본 2)")
    p_art.add_argument("--max-seconds", type=float, default=0.0, help="시간 예산(초, 0=무제한)")

    args = parser.parse_args()

    if args.command == "collect":
        return collect(args.max_pages)
    if args.command == "estimate":
        return estimate(args.sample, args.workers)
    if args.command == "run":
        return run(
            args.limit,
            args.workers,
            args.max_seconds,
            args.checkpoint_every,
            args.checkpoint_cmd,
        )
    if args.command == "status":
        return status()
    if args.command == "retry-failed":
        init_backlog_table()
        changed = reset_failed_backlog()
        print(f"실패 {changed}건을 pending으로 되돌렸습니다 (blocked 제외).")
        return 0
    if args.command == "retry-blocked":
        init_backlog_table()
        changed = reset_failed_backlog(include_blocked=True)
        print(f"실패·격리 {changed}건을 pending으로 되돌렸습니다.")
        return 0
    if args.command == "reanalyze":
        return reanalyze(args.bills.split(","), args.workers)
    if args.command == "backfill-articles":
        return backfill_articles(args.limit, args.workers, args.max_seconds)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
