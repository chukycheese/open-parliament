"""
dlt 기반 수집 프로토타입 (CKCZ-77 대안)
- 국회 API -> dlt source -> SQLite (bills_dlt.db) 증분 적재
- 기존 backfill.py와 병행 비교용

이슈 #22: 의원 발의법안 API(nzmimeepazxkubdpn) 대신 의안검색 API(TVBPMBILL11)를
쓴다. 정부 제출 법안과 위원장 대안이 같은 목록에 들어오고, PROPOSER_KIND로
발의 주체(의원/정부/위원장)를 함께 저장한다. 기존 bill_backlog 리소스 이름과
bill_id 기본키는 그대로 두어 이미 쌓인 요약 진행 상태(status/attempts)가
유지된다.
"""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

import dlt

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_bills import get_bill_catalog_page

AGE = 22
PAGE_SIZE = 1000
MAX_PAGES = int(os.getenv("DLT_MAX_PAGES", "0"))  # 0 = 전체


@dlt.resource(name="bill_backlog", write_disposition="merge", primary_key="bill_id")
def assembly_bills(age: int = AGE, page_size: int = PAGE_SIZE, max_pages: int = MAX_PAGES):
    page = 1
    while True:
        if max_pages and page > max_pages:
            break
        bills = get_bill_catalog_page(page_index=page, page_size=page_size, age=age)
        if not bills:
            break
        yield bills
        if len(bills) < page_size:
            break
        page += 1


def collect_votes() -> None:
    """본회의 표결도 같은 수집 단계에서 가져온다 (이슈 #22).

    GitHub App에 workflows 쓰기 권한이 없어 워크플로 파일에 별도 step을 넣을 수
    없으므로, 파이프라인이 이미 실행하는 이 스크립트 끝에서 호출한다. 표결 수집이
    실패해도 법안 수집·요약·배포는 계속되도록 예외를 삼킨다.
    """
    if os.getenv("SKIP_VOTE_COLLECT") == "1":
        print("SKIP_VOTE_COLLECT=1 — 표결 수집 건너뜀")
        return
    try:
        from fetch_votes import run_full_collection

        run_full_collection()
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 표결 수집 실패 (계속 진행): {exc}")


def collect_session_data() -> None:
    """회기·본회의·상임위 일정도 같은 수집 단계에서 가져온다 (이슈 #23).

    collect_votes()와 같은 이유로 워크플로 step 대신 이 스크립트에서 호출한다.
    실패해도 나머지 수집·배포는 계속된다.
    """
    if os.getenv("SKIP_SESSION_COLLECT") == "1":
        print("SKIP_SESSION_COLLECT=1 — 회기 수집 건너뜀")
        return
    try:
        from fetch_sessions import collect

        collect()
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 회기·일정 수집 실패 (계속 진행): {exc}")


def collect_seminar_data() -> None:
    """의원 주최 세미나·토론회 일정도 같은 수집 단계에서 가져온다 (이슈 #57).

    Open API 키가 없거나 최근 구간을 못 받으면 국회도서관 공개 목록으로 대체한다.
    실패해도 나머지 수집·배포는 계속된다(법안·표결 수집과 같은 방식).
    """
    if os.getenv("SKIP_SEMINAR_COLLECT") == "1":
        print("SKIP_SEMINAR_COLLECT=1 — 세미나 수집 건너뜀")
        return
    try:
        from fetch_seminars import collect as collect_seminars

        collect_seminars()
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 세미나 수집 실패 (계속 진행): {exc}")


def collect_attendance() -> None:
    """본회의·위원회 출결 파일도 같은 수집 단계에서 받아 파싱한다 (이슈 #25).

    API가 아니라 정보공개포털의 xlsx/pdf 파일이라 처음 실행은 파일 수만큼
    내려받는다. 이미 파싱한 파일은 attendance_files로 건너뛴다.
    """
    if os.getenv("SKIP_ATTENDANCE_COLLECT") == "1":
        print("SKIP_ATTENDANCE_COLLECT=1 — 출결 수집 건너뜀")
        return
    try:
        from fetch_attendance import collect as collect_files

        collect_files()
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 출결 수집 실패 (계속 진행): {exc}")


def collect_speeches() -> None:
    """회의록 발언도 같은 수집 단계에서 받는다 (이슈 #43).

    표결·회기·출결과 같은 이유로 워크플로 step 대신 여기서 호출한다. 회의록 원문은
    법안 API보다 훨씬 커서 기간 창(SPEECH_WINDOW_DAYS)과 회의 수 상한
    (SPEECH_MAX_MEETINGS)을 두고 조금씩 채운다. 실패해도 나머지 수집·배포는 계속된다.
    """
    if os.getenv("SKIP_SPEECH_COLLECT") == "1":
        print("SKIP_SPEECH_COLLECT=1 — 회의록 수집 건너뜀")
        return
    try:
        from fetch_speeches import collect

        summary = collect()
        print(f"회의록 발언: 회의 {summary['collected']}건 · 발언 {summary['speeches']:,}건 "
              f"· 실패 {len(summary['failed'])}건")
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 회의록 수집 실패 (계속 진행): {exc}")


def collect_alternatives() -> None:
    """위원회 대안 ↔ 대안반영폐기 연결도 같은 수집 단계에서 갱신한다 (이슈 #80).

    의안정보시스템의 대안정보 탭(anBillInfo.do)을 대안 목록만큼(2026-12-07 기준
    123건) 조회한다. GitHub App에 workflows 쓰기 권한이 없어 워크플로 step을
    추가할 수 없으므로 표결·회기 수집과 같은 방식으로 여기서 호출한다.
    실패해도 나머지 수집·배포는 계속된다.
    """
    if os.getenv("SKIP_ALTERNATIVES_COLLECT") == "1":
        print("SKIP_ALTERNATIVES_COLLECT=1 — 대안 연결 수집 건너뜀")
        return
    try:
        from fetch_bill_alternatives import collect as collect_alts

        summary = collect_alts()
        print(f"대안 연결: 대안 {summary['substitutes']}건 · 반영 원안 {summary['reflected']}건 "
              f"· 실패 {summary['failed']}건")
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 대안 연결 수집 실패 (계속 진행): {exc}")


def collect_budget_data() -> None:
    """예산안·결산 처리 현황도 같은 수집 단계에서 가져온다 (이슈 #81).

    표결·회기 수집과 같은 이유로 워크플로 step 대신 여기서 호출한다. 인증키 없이도
    의정활동 통합현황(본회의 처리안건)을 읽어 예산·결산 목록을 채우고, 키가 있으면
    Open API로 예결산 심사정보를 보강한다. 실패해도 나머지 수집·배포는 계속된다.
    """
    if os.getenv("SKIP_BUDGET_COLLECT") == "1":
        print("SKIP_BUDGET_COLLECT=1 — 예산·결산 수집 건너뜀")
        return
    try:
        from fetch_budget import collect as collect_budget

        summary = collect_budget()
        print(f"예산·결산: 웹 목록 {summary['portal']}건 · API {summary['api']}건 "
              f"· 저장 {summary['saved']}건")
    except Exception as exc:  # noqa: BLE001 - 수집 단계 전체를 실패시키지 않는다
        print(f"⚠️ 예산·결산 수집 실패 (계속 진행): {exc}")


def main():
    db_path = Path(__file__).resolve().parent / "bills_dlt.duckdb"
    pipeline = dlt.pipeline(
        pipeline_name="assembly_bills",
        destination=dlt.destinations.duckdb(str(db_path)),
        dataset_name="assembly",
    )
    load_info = pipeline.run(assembly_bills())
    print("load_info:", load_info)
    # row count
    import duckdb

    con = duckdb.connect(str(db_path), read_only=True)
    try:
        cur = con.execute("SELECT COUNT(*) FROM assembly.bill_backlog")
        print("bill_backlog rows:", cur.fetchone()[0])
        cur = con.execute(
            "SELECT COALESCE(proposer_kind, '미상') AS kind, COUNT(*) "
            "FROM assembly.bill_backlog GROUP BY 1 ORDER BY 2 DESC"
        )
        print("proposer_kind:", dict(cur.fetchall()))
    except Exception as e:
        print("count err:", e)
    con.close()

    collect_votes()
    collect_session_data()
    collect_seminar_data()
    collect_attendance()
    collect_speeches()
    collect_alternatives()
    collect_budget_data()


if __name__ == "__main__":
    main()
