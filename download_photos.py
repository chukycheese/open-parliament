#!/usr/bin/env python3
"""의원 사진을 로컬 에셋(web/public/members/)으로 내려받는다.

- bills.db의 members.photo_url (국회 포털 원본 URL) 기준
- 이미 받은 파일은 건너뛴다 (멱등)
- 로컬 파일이 있으면 정적 사이트가 국회 서버가 아닌 자체 에셋을 사용한다
"""
import os
import sqlite3
import sys
from pathlib import Path

import httpx

BASE = Path(__file__).resolve().parent
OUT_DIR = BASE / "web" / "public" / "members"


def main() -> int:
    conn = sqlite3.connect(BASE / "bills.db")
    rows = conn.execute(
        "SELECT mona_cd, hg_nm, photo_url FROM members WHERE photo_url != ''"
    ).fetchall()
    conn.close()
    if not rows:
        print("photo_url 데이터 없음 — fetch_votes.py 를 먼저 실행하세요.")
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    done = skipped = failed = 0
    with httpx.Client(timeout=30.0, headers={"User-Agent": "Mozilla/5.0"}) as client:
        for mona_cd, hg_nm, url in rows:
            ext = os.path.splitext(url)[1].lower() or ".jpg"
            dest = OUT_DIR / f"{mona_cd}{ext}"
            if dest.exists():
                skipped += 1
                continue
            try:
                response = client.get(url, follow_redirects=True)
                response.raise_for_status()
                dest.write_bytes(response.content)
                done += 1
            except Exception as exc:
                failed += 1
                print(f"❌ {hg_nm} ({mona_cd}): {exc}")
            if done and done % 50 == 0:
                print(f"... {done}/{len(rows)}", flush=True)

    size = sum(f.stat().st_size for f in OUT_DIR.iterdir())
    print(f"완료 — 받음 {done} / 기존 {skipped} / 실패 {failed}, 총 {size / 1e6:.1f}MB")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())