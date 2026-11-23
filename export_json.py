#!/usr/bin/env python3
"""bills.db -> web/data/bills.json (정적 사이트 빌드용 데이터 내보내기)"""
import json
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

from db import get_all_bills  # noqa: E402

OUT = os.path.join(BASE, "web", "data", "bills.json")

REQUIRED = ("bill_id", "bill_name", "proposer", "propose_date", "one_line_summary")


def main() -> int:
    bills = get_all_bills(os.path.join(BASE, "bills.db"))
    valid = [b for b in bills if all(b.get(key) for key in REQUIRED)]
    skipped = len(bills) - len(valid)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(valid, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"exported {len(valid)} bills -> {OUT}")
    if skipped:
        print(f"skipped {skipped} incomplete rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
