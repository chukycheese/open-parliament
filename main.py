"""
국회 법안 수집 및 AI 요약 파이프라인 메인 실행기

사용:
    python main.py [건수]

- 최신 발의 법안을 수집하고, 원문을 요약해 bills.db 에 저장합니다.
- 이미 분석된 법안은 건너뜁니다(멱등).
"""
import json
import os
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

from db import init_db, is_bill_analyzed, save_bill
from fetch_bills import extract_bill_text, get_recent_bills
from summarize_bill import get_nim_client, summarize_bill

load_dotenv()

LOG_DIR = Path(__file__).resolve().parent / "logs"
RUN_LOG = LOG_DIR / "pipeline_runs.jsonl"


def log_run(stats: dict) -> None:
    """실행 1회 결과를 JSONL 로 남겨 파싱 실패율을 추적한다."""
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        stats["ts"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with RUN_LOG.open("a", encoding="utf-8") as fp:
            fp.write(json.dumps(stats, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"-> 실행 로그 기록 실패: {exc}")


def main() -> int:
    count = 3
    if len(sys.argv) > 1:
        try:
            count = max(1, int(sys.argv[1]))
        except ValueError:
            print(f"건수는 숫자여야 합니다: {sys.argv[1]}")
            return 2

    print("=" * 65)
    print("🏛️   국회 법안 수집·요약 파이프라인 (NVIDIA NIM)")
    print("=" * 65)

    assembly_key = os.getenv("ASSEMBLY_API_KEY")
    nvidia_key = os.getenv("NVIDIA_API_KEY")

    if not assembly_key:
        print("\n❌ [오류] ASSEMBLY_API_KEY 가 없습니다. .env 를 확인하세요.\n")
        return 1
    if not nvidia_key:
        print("\n❌ [오류] NVIDIA_API_KEY 가 없습니다. .env 를 확인하세요.\n")
        return 1

    init_db()

    print(f"\n1. 최근 발의 법안 {count}건을 수집합니다...")
    try:
        bills = get_recent_bills(page_size=count)
    except Exception as exc:
        print(f"-> 의안 목록 수집 실패: {exc}")
        return 1
    print(f"-> {len(bills)}건 수집 완료\n")

    try:
        nim_client = get_nim_client()
        model_name = os.getenv("NVIDIA_MODEL", "nvidia/nemotron-3.5-bolt-e4b")
        print(f"2. NVIDIA NIM 연결 완료: [{model_name}]\n")
    except Exception as exc:
        print(f"-> NIM 클라이언트 초기화 실패: {exc}")
        return 1

    saved = skipped = failed = 0
    sources: Counter = Counter()
    failures = []

    for index, bill in enumerate(bills, 1):
        bill_id = bill["bill_id"]
        name = bill["bill_name"]

        print(f"[{index}/{len(bills)}] 📄 {name}")
        print(f"      발의자: {bill.get('proposer', '-')} | 제안일: {bill.get('propose_date', '-')}")

        if is_bill_analyzed(bill_id):
            skipped += 1
            print("      ⏭️  이미 분석됨 — 건너뜁니다.\n")
            continue

        print("      원문 다운로드 및 텍스트 파싱 중...")
        extracted = extract_bill_text(bill_id)
        if not extracted.ok:
            failed += 1
            failures.append({"bill_id": bill_id, "bill_name": name, "error": extracted.error})
            print(f"      ⚠️  원문 추출 실패: {extracted.error}\n")
            continue

        raw_text = extracted.text
        sources[extracted.source] += 1
        print(f"      원문 {len(raw_text):,}자 확보 ({extracted.source}) -> 요약 생성 중...")
        try:
            summary = summarize_bill(bill_name=name, raw_text=raw_text, client=nim_client)
            save_bill(bill, summary.model_dump())
            saved += 1
            print(f"      ✅ 저장 완료: {summary.one_line_summary}\n")
        except Exception as exc:
            failed += 1
            print(f"      ❌ 요약/저장 실패: {exc}\n")

    print("─" * 65)
    if sources:
        detail = ", ".join(f"{kind} {count}건" for kind, count in sorted(sources.items()))
        print(f"파싱 — 성공 {sum(sources.values())}건 ({detail}) / 실패 {len(failures)}건")
    if failures:
        for item in failures:
            print(f"  - {item['bill_name']}: {item['error']}")
        print(f"  실패 상세: logs/parse_failures.jsonl")
    print(f"완료 — 저장 {saved}건 / 건너뜀 {skipped}건 / 실패 {failed}건")
    print("다음 단계: python export_json.py 로 웹 데이터를 갱신하세요.")
    print("─" * 65)

    log_run({
        "requested": count,
        "collected": len(bills),
        "saved": saved,
        "skipped": skipped,
        "failed": failed,
        "parse_sources": dict(sources),
        "failures": failures,
    })

    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
