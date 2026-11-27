"""
dlt 기반 수집 프로토타입 (CKCZ-77 대안)
- 국회 API -> dlt source -> SQLite (bills_dlt.db) 증분 적재
- 기존 backfill.py와 병행 비교용
"""
import os
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

import dlt

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_bills import get_recent_bills

AGE = 22
PAGE_SIZE = 1000
MAX_PAGES = int(os.getenv("DLT_MAX_PAGES", "0"))  # 0 = 전체


@dlt.resource(name="bill_backlog", write_disposition="merge", primary_key="bill_id")
def assembly_bills(age: int = AGE, page_size: int = PAGE_SIZE, max_pages: int = MAX_PAGES):
    page = 1
    while True:
        if max_pages and page > max_pages:
            break
        bills = get_recent_bills(page_index=page, page_size=page_size, age=age)
        if not bills:
            break
        yield bills
        if len(bills) < page_size:
            break
        page += 1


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
    except Exception as e:
        print("count err:", e)
    con.close()


if __name__ == "__main__":
    main()
