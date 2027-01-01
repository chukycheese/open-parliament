"""발언 수집(fetch_speeches.py) 연속 실패 감지 (이슈 #178)

daily-pipeline의 "Collect speeches (minutes)" 단계는 `continue-on-error: true`라
단계가 며칠 연속 실패해도 잡은 성공 처리된다. Pipeline Watchdog의 기존 36시간
미실행 점검은 잡 결론만 보므로 이 실패를 잡지 못한다.

실행 간 연속 실패는 상태 파일로도, 단계 결론으로도 알 수 없다. 러너는 매번 새로
뜨고, jobs API의 단계 `conclusion`은 continue-on-error가 흡수한 실패를
success로 보고한다(2027-01-01 run 53048318519에서 확인). 그래서 이 스크립트는
pipeline 잡의 **로그 텍스트**에서 fetch_speeches.py가 남기는 상태 마커를 찾는다:

    SPEECH_COLLECT_STATUS: ok | failed

마커가 없으면(마커 도입 전 실행) 구버전 로그 형식으로 판별한다 —
`##[group]Run uv run python fetch_speeches.py` 세그먼트 안에 runner의
`##[error]Process completed with exit code N.` 표식이 있으면 실패다. 단계
그룹 자체가 없으면(생략, 로그 보존기간 경과) 상태를 알 수 없으므로 안전하게
집계를 멈춘다 — 확인된 성공 없이 알리지 않는다.

    gh api ".../runs?per_page=10" > runs.json
    python3 speech_watchdog.py --runs-json runs.json --out speech_watchdog_result.json

`alert`는 연속 실패 수가 `--threshold`(기본 3) 이상일 때 true다. 워크플로는 이
값을 보고 ci-alert 이슈에 알린다. 이 스크립트 자체는 항상 종료 코드 0으로 끝난다.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from typing import Any, Callable, Dict, List, Optional

PIPELINE_JOB_NAME = "pipeline"
SPEECH_STEP_NAME = "Collect speeches (minutes)"
# fetch_speeches.py가 실행 결과로 찍는 상태 마커. fetch_speeches.STATUS_MARKER_*와
# 같은 문자열이어야 한다(회귀 테스트 test_speech_failure_workflow.py가 검사).
MARKER_OK = "SPEECH_COLLECT_STATUS: ok"
MARKER_FAILED = "SPEECH_COLLECT_STATUS: failed"
# 마커 도입(이슈 #178) 전 실행의 로그 형태. 단계 실패 시 runner가 잡 로그에
# `##[error]Process completed with exit code N.`을 남긴다.
SPEECH_STEP_GROUP = "##[group]Run uv run python fetch_speeches.py"
STEP_ERROR_RE = re.compile(r"##\[error\]Process completed with (exit code \d+|signal \w+)")
DEFAULT_THRESHOLD = 3
DEFAULT_MAX_RUNS = 7

JobsFetcher = Callable[[Dict[str, Any]], List[Dict[str, Any]]]
LogFetcher = Callable[[Dict[str, Any]], Optional[str]]


def speech_status_from_log(log_text: Optional[str]) -> Optional[bool]:
    """잡 로그 텍스트 → 발언 수집 상태. ok=True, failed=False, 모름=None.

    마커가 둘 다 있으면(정상 수집 후 재실행 등) 마지막 등장을 따른다. 마커가
    전혀 없으면 마커 도입 전 로그 형식을 검사한다(레거시 폴백).
    """
    if not log_text:
        return None
    has_ok = MARKER_OK in log_text
    has_failed = MARKER_FAILED in log_text
    if has_ok and has_failed:
        return log_text.rfind(MARKER_OK) > log_text.rfind(MARKER_FAILED)
    if has_ok or has_failed:
        return has_ok
    return legacy_speech_status_from_log(log_text)


def legacy_speech_status_from_log(log_text: str) -> Optional[bool]:
    """마커가 없는 구버전 로그: fetch_speeches 단계 세그먼트의 실패 표식으로 판별.

    단계 그룹이 없으면(생략됨) None. 그룹이 있고 세그먼트 안에 runner의
    `##[error]Process completed with exit code N.` 표식이 있으면 실패다.
    """
    start = log_text.find(SPEECH_STEP_GROUP)
    if start < 0:
        return None
    end = log_text.find("##[group]", start + len(SPEECH_STEP_GROUP))
    segment = log_text[start:end] if end > 0 else log_text[start:]
    return not STEP_ERROR_RE.search(segment)


def count_consecutive_speech_failures(
        runs: List[Dict[str, Any]],
        fetch_jobs: JobsFetcher,
        fetch_log: LogFetcher,
        max_runs: int = DEFAULT_MAX_RUNS) -> Dict[str, Any]:
    """최신 실행부터 역순으로 발언 수집의 연속 실패 수를 센다.

    - 실행 결론이 cancelled면 건너뛴다(폐기된 실행은 상태가 아니다).
    - 잡 로그의 마커가 'failed'면 센다.
    - 'ok'거나 마커를 찾을 수 없으면(워크플로 개정 전, 로그 만료 등) 멈춘다.
    - `pipeline` 잡이 없으면 안전하게 멈춘다.
    """
    consecutive = 0
    latest_failure: Optional[Dict[str, Any]] = None
    checked = 0
    for run in runs:
        if run.get("conclusion") == "cancelled":
            continue
        if checked >= max_runs:
            break
        checked += 1
        jobs = fetch_jobs(run)
        job = next((j for j in jobs if j.get("name") == PIPELINE_JOB_NAME), None)
        if job is None:
            break
        try:
            log_text = fetch_log(job)
        except Exception:  # noqa: BLE001 - 로그를 못 읽으면 상태를 알 수 없다
            break
        status = speech_status_from_log(log_text)
        if status is False:
            consecutive += 1
            if latest_failure is None:
                latest_failure = {
                    "run_id": run.get("id"),
                    "created_at": run.get("created_at"),
                    "url": run.get("html_url", ""),
                }
        else:
            break
    return {
        "consecutive_failures": consecutive,
        "latest_failure": latest_failure,
        "checked_runs": checked,
    }


def gh_fetch_jobs(repository: str) -> JobsFetcher:
    """`gh api`로 실행의 잡 목록을 가져오는 콜백."""
    def fetch(run: Dict[str, Any]) -> List[Dict[str, Any]]:
        result = subprocess.run(
            ["gh", "api", f"repos/{repository}/actions/runs/{run.get('id')}/jobs?per_page=100"],
            capture_output=True, text=True, check=True)
        return json.loads(result.stdout).get("jobs") or []
    return fetch


def gh_fetch_job_log(repository: str) -> LogFetcher:
    """`gh api`로 잡 로그 텍스트를 가져오는 콜백.

    로그에는 ANSI 이스케이프가 섞여 있어 최신 gh는 평문 출력을 막는다 —
    --allow-escape-sequences로 그대로 받는다(워치독은 문자열 검색만 한다).
    """
    def fetch(job: Dict[str, Any]) -> Optional[str]:
        result = subprocess.run(
            ["gh", "api", "--allow-escape-sequences",
             f"repos/{repository}/actions/jobs/{job.get('id')}/logs"],
            capture_output=True, text=True, check=True)
        return result.stdout
    return fetch


def build_result(runs: List[Dict[str, Any]], threshold: int,
                 max_runs: int, checked_at: str,
                 repo: Optional[str] = None,
                 fetch_jobs: Optional[JobsFetcher] = None,
                 fetch_log: Optional[LogFetcher] = None) -> Dict[str, Any]:
    if fetch_jobs is None or fetch_log is None:
        repository = repo or os.environ["GITHUB_REPOSITORY"]
        fetch_jobs = fetch_jobs or gh_fetch_jobs(repository)
        fetch_log = fetch_log or gh_fetch_job_log(repository)
    counted = count_consecutive_speech_failures(runs, fetch_jobs, fetch_log,
                                                max_runs=max_runs)
    return {
        **counted,
        "alert": counted["consecutive_failures"] >= threshold,
        "threshold": threshold,
        "checked_at": checked_at,
    }


def main(argv: Optional[List[str]] = None,
         fetch_jobs: Optional[JobsFetcher] = None,
         fetch_log: Optional[LogFetcher] = None) -> int:
    from datetime import datetime, timezone

    parser = argparse.ArgumentParser(description="발언 수집 연속 실패 감지 (이슈 #178)")
    parser.add_argument("--runs-json", default="runs.json",
                        help="gh api .../actions/workflows/daily-pipeline.yml/runs 응답 파일")
    parser.add_argument("--out", default="speech_watchdog_result.json",
                        help="결과 JSON 경로 (워크플로 알림 단계가 읽는다)")
    parser.add_argument("--threshold", type=int, default=DEFAULT_THRESHOLD,
                        help="알림 기준 연속 실패 수. 기본 3")
    parser.add_argument("--max-runs", type=int, default=DEFAULT_MAX_RUNS,
                        help="몇 개의 최근 실행을 볼지. 기본 7")
    parser.add_argument("--repo", default=os.getenv("GITHUB_REPOSITORY"),
                        help="owner/repo. 기본 GITHUB_REPOSITORY")
    args = parser.parse_args(argv)
    if not args.repo and fetch_jobs is None and fetch_log is None:
        print("⚠️ --repo 또는 GITHUB_REPOSITORY가 필요합니다")
        return 1

    try:
        with open(args.runs_json, encoding="utf-8") as fp:
            runs = json.load(fp).get("workflow_runs") or []
    except (OSError, ValueError) as exc:
        print(f"⚠️ 실행 목록을 읽지 못했습니다({args.runs_json}): {exc}")
        runs = []

    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    result = build_result(runs, args.threshold, args.max_runs, checked_at,
                          repo=args.repo, fetch_jobs=fetch_jobs, fetch_log=fetch_log)
    with open(args.out, "w", encoding="utf-8") as fp:
        json.dump(result, fp, ensure_ascii=False, indent=2)
        fp.write("\n")
    latest = result["latest_failure"]
    print(f"발언 수집 연속 실패: {result['consecutive_failures']}회 "
          f"(최근 {result['checked_runs']}개 실행 확인, 알림 기준 {result['threshold']}회)")
    if latest:
        print(f"최근 실패 실행: {latest.get('created_at')} {latest.get('url')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
