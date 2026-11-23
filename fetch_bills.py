"""
대한민국 국회 의안정보 API 및 원문 텍스트 추출 클라이언트
"""
import html
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE_URL = "https://open.assembly.go.kr/portal/openapi"
DOWNLOAD_URL = "https://likms.assembly.go.kr/bill/bi/bill/detail/downloadDtlZip.do"


def _find_tool(name: str) -> Optional[str]:
    """PATH 또는 현재 가상환경 bin 에서 실행 파일을 찾는다."""
    found = shutil.which(name)
    if found:
        return found
    candidate = Path(sys.executable).parent / name
    return str(candidate) if candidate.exists() else None


def _extract_hwpx_text(data: bytes, max_chars: int) -> str:
    """hwpx(OWPML) 압축 안의 section XML 에서 텍스트 노드를 추출한다."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            parts: List[str] = []
            for name in sorted(zf.namelist()):
                if re.match(r"Contents/section\d+\.xml$", name):
                    xml = zf.read(name).decode("utf-8", errors="ignore")
                    for match in re.finditer(r"<hp:t[^>]*>(.*?)</hp:t>", xml, re.S):
                        text = html.unescape(re.sub(r"<[^>]+>", "", match.group(1))).strip()
                        if text:
                            parts.append(text)
            return "\n".join(parts)[:max_chars]
    except Exception as exc:
        print(f"hwpx 텍스트 추출 중 오류: {exc}")
        return ""


def _extract_pdf_text(path: str, max_chars: int) -> str:
    tool = _find_tool("pdftotext")
    if not tool:
        return ""
    try:
        res = subprocess.run(
            [tool, "-layout", path, "-"], capture_output=True, text=True, timeout=60
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip()[:max_chars]
    except Exception as exc:
        print(f"pdf 텍스트 추출 중 오류: {exc}")
    return ""


def get_recent_bills(
    api_key: Optional[str] = None,
    page_index: int = 1,
    page_size: int = 5,
    age: int = 22,  # 제22대 국회
) -> List[Dict[str, Any]]:
    """
    최근 발의된 법률안 목록을 조회합니다.
    API 코드: nzmimeepazxkubdpn (국회의원 발의법률안)
    """
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key or key == "your_assembly_api_key_here":
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")

    service_code = "nzmimeepazxkubdpn"
    endpoint = f"{BASE_URL}/{service_code}"
    params = {
        "KEY": key,
        "Type": "json",
        "pIndex": page_index,
        "pSize": page_size,
        "AGE": age,
    }

    response = httpx.get(endpoint, params=params, timeout=10.0)
    response.raise_for_status()
    data = response.json()

    if service_code not in data:
        if "RESULT" in data:
            code = data["RESULT"].get("CODE")
            msg = data["RESULT"].get("MESSAGE")
            raise RuntimeError(f"국회 API 오류 [{code}]: {msg}")
        return []

    rows = data[service_code][1].get("row", [])
    bills = []
    for r in rows:
        bills.append({
            "bill_id": r.get("BILL_ID"),
            "bill_no": r.get("BILL_NO"),
            "bill_name": r.get("BILL_NAME"),
            "proposer": r.get("PROPOSER"),
            "propose_date": r.get("PROPOSE_DT"),
            "committee": r.get("COMMITTEE"),
            "detail_link": r.get("DETAIL_LINK"),
        })
    return bills


def fetch_bill_text(bill_id: str, max_chars: int = 3500) -> str:
    """
    국회 LIKMS 시스템에서 의안 원문 파일(ZIP)을 내려받아 텍스트를 추출합니다.
    지원 형식: .hwp (hwp5txt), .hwpx (내장 XML), .pdf (pdftotext)
    """
    try:
        response = httpx.post(
            DOWNLOAD_URL,
            data={"billId": bill_id, "billCd": "BKC_0004"},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=15.0,
            follow_redirects=True
        )
        if response.status_code != 200 or len(response.content) < 1000:
            return ""

        zf = zipfile.ZipFile(io.BytesIO(response.content))
        with tempfile.TemporaryDirectory() as tmpdir:
            for name in zf.namelist():
                lower = name.lower()
                if lower.endswith(".hwp"):
                    tool = _find_tool("hwp5txt")
                    if not tool:
                        print(f"[{bill_id}] hwp5txt 실행 파일을 찾지 못했습니다.")
                        continue
                    file_path = os.path.join(tmpdir, name)
                    with open(file_path, "wb") as f:
                        f.write(zf.read(name))
                    res = subprocess.run([tool, file_path], capture_output=True, text=True)
                    if res.returncode == 0 and res.stdout.strip():
                        return res.stdout.strip()[:max_chars]
                elif lower.endswith(".hwpx"):
                    text = _extract_hwpx_text(zf.read(name), max_chars)
                    if text:
                        return text
                elif lower.endswith(".pdf"):
                    file_path = os.path.join(tmpdir, name)
                    with open(file_path, "wb") as f:
                        f.write(zf.read(name))
                    text = _extract_pdf_text(file_path, max_chars)
                    if text:
                        return text
    except Exception as e:
        print(f"[{bill_id}] 텍스트 추출 중 오류: {e}")
    return ""


if __name__ == "__main__":
    try:
        sample_bills = get_recent_bills(page_size=2)
        print(f"최신 법안 {len(sample_bills)}건 조회 완료:")
        for b in sample_bills:
            print(f"- {b['bill_name']} ({b['proposer']}, {b['propose_date']})")
            print("  원문 다운로드 및 텍스트 파싱 중...")
            text = fetch_bill_text(b["bill_id"])
            print(f"  추출된 텍스트 길이: {len(text)}자")
            print("  미리보기:", text[:200].replace("\n", " ") + "...\n")
    except Exception as e:
        print(f"오류: {e}")
