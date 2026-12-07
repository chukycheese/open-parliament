#!/usr/bin/env python3
"""R2 업로드·웹 배포 직전 DB 상태 점검.

수집이 깨진 실행에서 빈 DB를 R2에 덮어쓰거나, 요약 데이터가 빠진 사이트를
배포하면 라이브가 조용히 비어 버린다. 업로드·배포 전에 이 스크립트로
최소 조건만 확인한다.

통과 조건
- bills_dlt.duckdb: analyzed_bills 테이블에 1건 이상 (사이트의 법안 데이터 원본)
- bills.db: bill_backlog 또는 analyzed_bills 테이블에 1건 이상 (백로그·요약 상태)

사용:
    python verify_db.py [--duck PATH] [--sqlite PATH]
"""
import argparse
import os
import sqlite3
import sys
from pathlib import Path

import duckdb

BASE = Path(__file__).resolve().parent
DUCK_PATH = BASE / "bills_dlt.duckdb"
SQLITE_PATH = BASE / "bills.db"


def count_duck(path, table: str) -> int:
    con = duckdb.connect(str(path), read_only=True)
    try:
        return con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    finally:
        con.close()


def count_sqlite(path, table: str) -> int:
    """테이블이 없으면 0건으로 본다."""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        return con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    except sqlite3.Error:
        return 0
    finally:
        con.close()


def check(duck_path=DUCK_PATH, sqlite_path=SQLITE_PATH) -> list:
    """문제 목록을 돌려준다. 빈 리스트면 통과."""
    duck_path = Path(duck_path)
    sqlite_path = Path(sqlite_path)
    problems = []

    if not duck_path.exists():
        problems.append(f"{duck_path.name}: 파일 없음")
    else:
        try:
            n = count_duck(duck_path, "analyzed_bills")
            print(f"  {duck_path.name} analyzed_bills: {n:,}건")
            if n <= 0:
                problems.append(
                    f"{duck_path.name} analyzed_bills: 0건 — 요약 데이터가 없어 사이트를 만들 수 없습니다"
                )
        except Exception as exc:  # 파일 손상·테이블 없음 포함
            problems.append(f"{duck_path.name} 열기 실패: {exc}")

    if not sqlite_path.exists():
        problems.append(f"{sqlite_path.name}: 파일 없음")
    else:
        try:
            backlog = count_sqlite(sqlite_path, "bill_backlog")
            analyzed = count_sqlite(sqlite_path, "analyzed_bills")
            print(f"  {sqlite_path.name} bill_backlog: {backlog:,}건 / analyzed_bills: {analyzed:,}건")
            if backlog + analyzed <= 0:
                problems.append(
                    f"{sqlite_path.name}: bill_backlog·analyzed_bills 모두 0건 — 수집 단계 실패가 의심됩니다"
                )
        except Exception as exc:
            problems.append(f"{sqlite_path.name} 열기 실패: {exc}")
        _print_size_report(sqlite_path)

    return problems


def _print_size_report(sqlite_path) -> None:
    """bills.db 크기·테이블별 점유를 찍는다(판정에는 쓰지 않는다).

    R2 업로드 상한(300 MiB)을 넘으면 평문 모드에서는 누가 봐도 알 수 있게 경고한다.
    gzip 업로드 모드에서는 업로드 파일(`bills.db.gz`)이 5배 이상 작아 원본 크기와 무관하므로
    경고하지 않고 모드만 보여 준다. 실제로 줄이는 것은 업로드 직전에 도는
    `migrate_to_duckdb.py`의 `speech_topics.enforce_size_budget()`이고, 이 함수는
    읽기 전용이다(배포 워크플로가 받은 DB를 건드리지 않게).
    """
    try:
        import speech_topics

        conn = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
        try:
            report = speech_topics.size_report(conn, str(sqlite_path))
        finally:
            conn.close()
        print("  bills.db 크기:")
        for line in speech_topics.format_size_report(report, top=10).splitlines():
            print(line)
        gzip_mode, reason = speech_topics.detect_gzip_upload()
        if gzip_mode:
            print(f"  발언 원문 보관: gzip 모드 — 업로드 파일(bills.db.gz)은 원본보다 5배 이상 작아 "
                  f"300 MiB 상한과 무관합니다 (근거: {reason})")
            return
        limit = speech_topics.R2_UPLOAD_LIMIT_BYTES
        if report["file_bytes"] > limit:
            message = (
                f"bills.db {report['file_bytes'] / 1048576:.1f} MiB — R2 업로드 상한 "
                f"{limit / 1048576:.0f} MiB을 넘었습니다. 발언 원문 정리가 실행되는지 확인하세요."
            )
            print(f"  ⚠️ {message}")
            if os.getenv("GITHUB_ACTIONS"):
                print(f"::warning::{message}")
    except Exception as exc:  # noqa: BLE001 - 크기 보고가 점검을 막지 않는다
        print(f"  bills.db 크기 보고 건너뜀 ({exc})")


def main() -> int:
    parser = argparse.ArgumentParser(description="DB 상태 점검 (빈 DB 업로드·배포 방지)")
    parser.add_argument("--duck", default=str(DUCK_PATH))
    parser.add_argument("--sqlite", default=str(SQLITE_PATH))
    args = parser.parse_args()

    print("DB 점검:")
    problems = check(args.duck, args.sqlite)
    if problems:
        print("\n❌ DB 점검 실패 — R2 업로드/웹 배포를 중단합니다.")
        for problem in problems:
            print(f"  - {problem}")
            if os.getenv("GITHUB_ACTIONS"):
                print(f"::error::{problem}")
        return 1
    print("✅ DB 점검 통과")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
