"""
국회 법안 수집 및 AI 요약 파이프라인 메인 실행기

사용:
    python main.py [건수]

- 최신 발의 법안을 수집하고, 원문을 요약해 bills.db 에 저장합니다.
- 이미 분석된 법안은 건너뜁니다(멱등).
"""
import os
import sys

from dotenv import load_dotenv

from db import init_db, is_bill_analyzed, save_bill
from fetch_bills import fetch_bill_text, get_recent_bills
from summarize_bill import get_nim_client, summarize_bill

load_dotenv()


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
        model_name = os.getenv("NVIDIA_MODEL", "meta/llama-3.3-70b-instruct")
        print(f"2. NVIDIA NIM 연결 완료: [{model_name}]\n")
    except Exception as exc:
        print(f"-> NIM 클라이언트 초기화 실패: {exc}")
        return 1

    saved = skipped = failed = 0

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
        raw_text = fetch_bill_text(bill_id)
        if not raw_text:
            failed += 1
            print("      ⚠️  원문 텍스트를 추출하지 못했습니다 (파서 확인 필요).\n")
            continue

        print(f"      원문 {len(raw_text):,}자 확보 -> 요약 생성 중...")
        try:
            summary = summarize_bill(bill_name=name, raw_text=raw_text, client=nim_client)
            save_bill(bill, summary.model_dump())
            saved += 1
            print(f"      ✅ 저장 완료: {summary.one_line_summary}\n")
        except Exception as exc:
            failed += 1
            print(f"      ❌ 요약/저장 실패: {exc}\n")

    print("─" * 65)
    print(f"완료 — 저장 {saved}건 / 건너뜀 {skipped}건 / 실패 {failed}건")
    print("다음 단계: python export_json.py 로 웹 데이터를 갱신하세요.")
    print("─" * 65)

    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
