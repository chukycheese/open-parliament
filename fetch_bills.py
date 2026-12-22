"""
대한민국 국회 의안정보 API 및 원문 텍스트 추출 클라이언트

원문 ZIP 안에는 .hwp / .hwpx / .pdf 가 섞여 들어옵니다.
형식별 추출기를 모두 시도하고, 실패하면 사유를 logs/parse_failures.jsonl 에 남깁니다.
"""
import html
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from dotenv import load_dotenv

load_dotenv()

BASE_URL = "https://open.assembly.go.kr/portal/openapi"
DOWNLOAD_URL = "https://likms.assembly.go.kr/bill/bi/bill/detail/downloadDtlZip.do"
DETAIL_PAGE_URL = "https://likms.assembly.go.kr/bill/billDetail.do"

# 법률안 심사 및 처리(의안검색) — 발의 주체를 가리지 않고 22대 법률안 전체를 준다.
# 기존 nzmimeepazxkubdpn(국회의원 발의법률안)만으로는 정부 제출안·위원장 대안이 빠진다 (이슈 #22).
BILL_SEARCH_SERVICE = "TVBPMBILL11"

# PROPOSER_KIND 응답값 → 화면·통계에서 쓰는 발의 주체 구분
PROPOSER_KINDS = ("의원", "정부", "위원장")

LOG_DIR = Path(__file__).resolve().parent / "logs"
FAILURE_LOG = LOG_DIR / "parse_failures.jsonl"

# 원문으로 인정할 최소 길이. 이보다 짧으면 파싱 실패로 본다.
MIN_TEXT_CHARS = 50
# 장문 법률안 요약 시 LLM 입력 상한. 제안이유 + 핵심 조문 발췌 + 조문 목차로 압축한다.
DEFAULT_MAX_CHARS = 10000
# LIKMS 의안 원문 다운로드/상세조회 타임아웃 및 재시도 설정
LIKMS_TIMEOUT = float(os.getenv("LIKMS_TIMEOUT", "30.0"))
LIKMS_RETRY_ATTEMPTS = max(1, int(os.getenv("LIKMS_RETRY_ATTEMPTS", "3")))
LIKMS_RETRY_BASE_DELAY = float(os.getenv("LIKMS_RETRY_BASE_DELAY", "1.5"))
# 국회 Open API(open.assembly.go.kr) 목록 조회 타임아웃 및 재시도 설정 (이슈 #162, #164).
# TCP 연결 타임아웃(기본 15초)과 응답 읽기 타임아웃(기본 120초)을 분리해
# 죽은 연결에서 4 × 120초를 태우지 않도록 한다.
OPENAPI_CONNECT_TIMEOUT = float(os.getenv("OPENAPI_CONNECT_TIMEOUT", "15.0"))
OPENAPI_READ_TIMEOUT = float(
    os.getenv("OPENAPI_READ_TIMEOUT", os.getenv("OPENAPI_TIMEOUT", "120.0"))
)
OPENAPI_WRITE_TIMEOUT = float(os.getenv("OPENAPI_WRITE_TIMEOUT", "30.0"))
OPENAPI_POOL_TIMEOUT = float(os.getenv("OPENAPI_POOL_TIMEOUT", "15.0"))


def _build_openapi_timeout() -> httpx.Timeout:
    """환경변수 기준으로 국회 Open API 연결/읽기/쓰기/풀 타임아웃을 구성한다."""
    connect = float(os.getenv("OPENAPI_CONNECT_TIMEOUT", "15.0"))
    read = float(os.getenv("OPENAPI_READ_TIMEOUT", os.getenv("OPENAPI_TIMEOUT", "120.0")))
    write = float(os.getenv("OPENAPI_WRITE_TIMEOUT", "30.0"))
    pool = float(os.getenv("OPENAPI_POOL_TIMEOUT", "15.0"))
    return httpx.Timeout(connect=connect, read=read, write=write, pool=pool)


OPENAPI_TIMEOUT = _build_openapi_timeout()
OPENAPI_RETRY_ATTEMPTS = max(1, int(os.getenv("OPENAPI_RETRY_ATTEMPTS", "4")))
OPENAPI_RETRY_BASE_DELAY = float(os.getenv("OPENAPI_RETRY_BASE_DELAY", "2.0"))
_RETRYABLE_HTTP_STATUSES = {429, 500, 502, 503, 504}

_POLICY_KEYWORD_BUCKETS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("labor", (
        "근로기준법", "근로시간", "선택적 근로", "기간제", "파견근로", "파견",
        "무급휴일", "휴일", "연장근로", "야간근로", "최저임금", "노동조합",
        "해고", "외국인투자기업", "외국인근로자", "산업안전보건법",
    )),
    ("env_land", (
        "환경영향평가", "농지법", "농지", "개발제한구역", "산지관리법", "자연공원법",
        "화학물질관리법", "공유수면", "매립", "토지 등의 취득", "환매권", "수용",
    )),
    ("override_exemption", (
        "법률적용 배제", "적용 배제", "적용배제", "적용하지 아니한다",
        "예비타당성", "우선 적용", "면책", "규제특례의 한계", "규제의 신속확인",
    )),
    ("finance_governance", (
        "독점규제", "공정거래", "지주회사", "손자회사", "출자", "조세",
        "부담금 감면", "전액 부담", "기준보조율", "수소배관망", "상생협의회",
        "개발이익", "지역 환원", "이익공유", "국회 보고", "이해충돌",
    )),
    ("rights_safety", (
        "개인정보", "위치정보", "의료기관", "임상시험", "사립학교",
        "특수목적고", "영재학교", "벌칙", "징역", "과태료",
    )),
)
_DOMAIN_LABELS: Dict[str, str] = {
    "labor": "노동·고용",
    "env_land": "환경·토지",
    "override_exemption": "규제·타법특례",
    "finance_governance": "재정·거버넌스",
    "rights_safety": "권리·안전",
}
_ARTICLE_HEADING_PARTS_RE = re.compile(r"^(제(\d+)조(?:의(\d+))?)\(([^)]+)\)$")
_LINE_ARTICLE_RE = re.compile(r"(?:^|\n)\s*(제\d+조(?:의\d+)?\([^)\n]{1,80}\))")
_INLINE_ARTICLE_RE = re.compile(r"(?<![가-힣0-9])(제\d+조(?:의\d+)?\([^)\n]{1,80}\))")
_IMPORTANT_HEADING_RE = re.compile(
    r"특례|제한|금지|배제|지원|보조|협의회|감면|처벌|벌칙|안전|환경|근로|노동|농지|에너지|수소"
)

# hwp5txt / pdftotext 가 남기는 서식 잔여물
_ARTIFACT_RE = re.compile(r"Clickhere:set:\d+:")
_SEPARATOR_LINE_RE = re.compile(r"^(?:[-–—_=]\s*){2,}$")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


@dataclass
class ExtractResult:
    """원문 추출 결과와 진단 정보."""

    text: str = ""
    source: str = ""                 # hwp | hwpx | pdf
    error: str = ""
    tried: List[str] = field(default_factory=list)
    errors: List[str] = field(default_factory=list)
    entries: List[str] = field(default_factory=list)
    http_status: Optional[int] = None
    content_type: str = ""
    byte_size: int = 0
    missing_reason: str = ""
    full_chars: int = 0
    key_articles: List[Dict[str, str]] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return len(self.text) >= MIN_TEXT_CHARS


def _find_tool(name: str) -> Optional[str]:
    """PATH 또는 현재 가상환경 bin 에서 실행 파일을 찾는다."""
    found = shutil.which(name)
    if found:
        return found
    candidate = Path(sys.executable).parent / name
    return str(candidate) if candidate.exists() else None


def normalize_text(text: str) -> str:
    """인코딩·줄바꿈·공백을 정규화하고 파서 잔여물을 제거한다."""
    text = unicodedata.normalize("NFC", text)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROL_RE.sub("", text)
    text = text.replace("\u00a0", " ").replace("\u3000", " ")
    text = _ARTIFACT_RE.sub("", text)

    lines: List[str] = []
    for raw in text.split("\n"):
        line = re.sub(r"[ \t]+", " ", raw).strip()
        if _SEPARATOR_LINE_RE.match(line):
            continue
        if line in {"<표>", "</표>"}:
            continue
        lines.append(line)

    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _hwpx_paragraphs(xml: str) -> List[str]:
    """hwpx(OWPML) section XML 에서 문단 단위 텍스트를 뽑는다."""
    xml = re.sub(r"<hp:(?:tab|lineBreak)\s*/>", " ", xml)
    paragraphs = re.findall(r"<hp:p\b[^>]*>(.*?)</hp:p>", xml, re.S)
    if not paragraphs:
        paragraphs = [xml]

    out: List[str] = []
    for body in paragraphs:
        chunks = re.findall(r"<hp:t\b[^>]*>(.*?)</hp:t>", body, re.S)
        line = " ".join(
            html.unescape(re.sub(r"<[^>]+>", "", chunk)).strip() for chunk in chunks
        )
        line = re.sub(r"\s+", " ", line).strip()
        if line:
            out.append(line)
    return out


def _extract_hwpx_text(data: bytes) -> tuple[str, str]:
    """hwpx 압축 안의 section XML 을 직접 읽는다(외부 바이너리 불필요)."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            sections = sorted(
                name for name in zf.namelist()
                if re.match(r"Contents/section\d+\.xml$", name)
            )
            if not sections:
                return "", "hwpx 안에 Contents/sectionN.xml 이 없습니다"
            parts: List[str] = []
            for name in sections:
                xml = zf.read(name).decode("utf-8", errors="ignore")
                parts.extend(_hwpx_paragraphs(xml))
            if not parts:
                return "", "hwpx section 에서 텍스트 노드를 찾지 못했습니다"
            return "\n".join(parts), ""
    except Exception as exc:
        return "", f"hwpx 해석 실패: {exc}"


def _extract_pdf_text(path: str) -> tuple[str, str]:
    """pdftotext(poppler) 우선, 없으면 pypdf 로 대체한다."""
    notes: List[str] = []

    tool = _find_tool("pdftotext")
    if tool:
        try:
            res = subprocess.run(
                [tool, "-layout", "-enc", "UTF-8", path, "-"],
                capture_output=True, text=True, timeout=60,
            )
            if res.returncode == 0 and res.stdout.strip():
                return res.stdout, ""
            stderr = (res.stderr or "").strip().splitlines()
            notes.append(f"pdftotext 실패({res.returncode})"
                         + (f": {stderr[-1][:200]}" if stderr else ""))
        except Exception as exc:
            notes.append(f"pdftotext 실행 실패: {exc}")
    else:
        notes.append("pdftotext 미설치")

    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError:
        notes.append("pypdf 미설치")
        return "", " / ".join(notes)

    try:
        reader = PdfReader(path)
        text = "\n".join((page.extract_text() or "") for page in reader.pages)
        if text.strip():
            return text, ""
        notes.append(f"pypdf 텍스트 없음({len(reader.pages)}쪽)")
    except Exception as exc:
        notes.append(f"pypdf 오류: {exc}")
    return "", " / ".join(notes)


def _extract_hwp_text(path: str) -> tuple[str, str]:
    """hwp5txt(pyhwp) 로 바이너리 HWP 를 파싱한다."""
    tool = _find_tool("hwp5txt")
    if not tool:
        return "", "hwp5txt 미설치 (pyhwp: `uv sync` 또는 `pip install pyhwp`)"
    try:
        res = subprocess.run([tool, path], capture_output=True, text=True, timeout=60)
    except Exception as exc:
        return "", f"hwp5txt 실행 실패: {exc}"

    if res.returncode == 0 and res.stdout.strip():
        return res.stdout, ""

    stderr = (res.stderr or "").strip().splitlines()
    return "", "hwp5txt 실패" + (
        f": {stderr[-1][:200]}" if stderr else f" (종료 코드 {res.returncode})"
    )


def _log_failure(bill_id: str, result: ExtractResult) -> None:
    """파싱 실패를 JSONL 로 남긴다. 실패율 집계에 쓴다."""
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        record = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "bill_id": bill_id,
            "error": result.error,
            "tried": result.tried,
            "errors": result.errors,
            "http_status": result.http_status,
            "content_type": result.content_type,
            "bytes": result.byte_size,
            "entries": result.entries,
        }
        with FAILURE_LOG.open("a", encoding="utf-8") as fp:
            fp.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception as exc:
        print(f"[{bill_id}] 실패 로그 기록 중 오류: {exc}")


def _candidates_from_zip(content: bytes, result: ExtractResult) -> List[tuple[str, bytes]]:
    """ZIP 안에서 지원 형식을 우선순위(hwp > hwpx > pdf)대로 모은다."""
    priority = {"hwp": 0, "hwpx": 1, "pdf": 2}
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            result.entries = zf.namelist()
            picked: List[tuple[int, str, bytes]] = []
            for name in result.entries:
                low = name.lower()
                ext = low.rsplit(".", 1)[-1] if "." in low else ""
                if ext in priority:
                    picked.append((priority[ext], name, zf.read(name)))
            picked.sort(key=lambda item: (item[0], item[1]))
            return [(ext_of(name), data) for _, name, data in picked]
    except Exception as exc:
        result.error = f"ZIP 해석 실패: {exc}"
        return []


def ext_of(name: str) -> str:
    low = name.lower()
    return low.rsplit(".", 1)[-1] if "." in low else ""


def _split_articles(text: str) -> tuple[str, List[tuple[int, str, str]]]:
    """법령 본문에서 도입부와 조문 목록[(index, heading, body)]을 추출한다."""
    matches = list(_LINE_ARTICLE_RE.finditer(text))
    if len(matches) < 3:
        matches = list(_INLINE_ARTICLE_RE.finditer(text))

    articles: List[tuple[int, str, str]] = []
    for i, match in enumerate(matches):
        start = match.start(1)
        end = matches[i + 1].start(1) if i + 1 < len(matches) else len(text)
        body = text[start:end].strip()
        if len(body) >= 20 or len(matches) <= 10:
            articles.append((i, match.group(1), body))

    if not matches:
        return text.strip(), []
    intro = text[:matches[0].start(1)].strip()
    return intro, articles


def _rank_article_buckets(
    articles: List[tuple[int, str, str]],
) -> List[tuple[str, List[tuple[int, int, str, str]]]]:
    """5개 정책 도메인별로 적중 조문을 점수 내림차순 정렬한다."""
    bucket_ranked: List[tuple[str, List[tuple[int, int, str, str]]]] = []
    for domain_key, keywords in _POLICY_KEYWORD_BUCKETS:
        scored: List[tuple[int, int, str, str]] = []
        for idx, heading, body in articles:
            score = (
                5 * sum(1 for kw in keywords if kw in heading)
                + sum(1 for kw in keywords if kw in body)
            )
            if score > 0:
                if "에도 불구하고" in body or "적용하지 아니한다" in body:
                    score += 2
                scored.append((score, idx, heading, body))
        scored.sort(key=lambda item: (-item[0], item[1]))
        if scored:
            bucket_ranked.append((domain_key, scored))
    return bucket_ranked


def _parse_article_id_and_parts(heading: str, fallback_idx: int = 0) -> tuple[str, str, str]:
    """'제132조(제목)' → ('art-132', '제132조', '제목') 형태로 분해한다."""
    cleaned = (heading or "").strip()
    m = _ARTICLE_HEADING_PARTS_RE.match(cleaned)
    if not m:
        return f"art-{fallback_idx}", cleaned, ""
    label, main_num, sub_num, title = m.groups()
    art_id = f"art-{main_num}-{sub_num}" if sub_num else f"art-{main_num}"
    return art_id, label, title.strip()


def extract_key_articles(
    text: str,
    max_articles: int = 20,
    max_body_chars: int = 800,
) -> List[Dict[str, str]]:
    """법안 원문에서 조문별 딥링크(#art-N)에 쓸 핵심 조문 발췌 목록을 뽑는다."""
    if not text or max_articles <= 0:
        return []

    _, articles = _split_articles(text)
    if not articles:
        return []

    bucket_ranked = _rank_article_buckets(articles)
    picked: Dict[int, tuple[str, str, str, str, str]] = {}
    seen_ids: set[str] = set()

    if bucket_ranked:
        cursors = [0] * len(bucket_ranked)
        made_progress = True
        while made_progress and len(picked) < max_articles:
            made_progress = False
            for b_idx, (domain_key, ranked) in enumerate(bucket_ranked):
                if len(picked) >= max_articles:
                    break
                while cursors[b_idx] < len(ranked):
                    _, idx, heading, body = ranked[cursors[b_idx]]
                    cursors[b_idx] += 1
                    if idx in picked:
                        continue
                    art_id, label, title = _parse_article_id_and_parts(heading, idx + 1)
                    if art_id in seen_ids:
                        continue
                    seen_ids.add(art_id)
                    picked[idx] = (art_id, label, title, _DOMAIN_LABELS.get(domain_key, "핵심 조문"), body)
                    made_progress = True
                    break
    elif len(articles) <= 5:
        for idx, heading, body in articles[: min(3, max_articles)]:
            art_id, label, title = _parse_article_id_and_parts(heading, idx + 1)
            if art_id in seen_ids:
                continue
            seen_ids.add(art_id)
            picked[idx] = (art_id, label, title, "주요 조문", body)

    results: List[Dict[str, str]] = []
    for idx in sorted(picked):
        art_id, label, title, domain, body = picked[idx]
        heading_prefix = f"{label}({title})" if title else label
        detail_text = body
        if heading_prefix and detail_text.startswith(heading_prefix):
            stripped = detail_text[len(heading_prefix) :].lstrip()
            if stripped:
                detail_text = stripped
        if max_body_chars > 0 and len(detail_text) > max_body_chars:
            detail_text = detail_text[: max_body_chars - 1].rstrip() + "…"
        results.append({
            "id": art_id,
            "label": label,
            "title": title,
            "domain": domain,
            "text": detail_text,
        })
    return results


def condense_bill_text(text: str, max_chars: int = DEFAULT_MAX_CHARS) -> str:
    """장문 법안의 도입부 + 핵심·쟁점 조문 발췌 + 조문 목차를 max_chars 이내로 압축한다.

    단순 앞부분 절단(normalized[:3500])으로는 제안이유 뒤에 배치된 노동·환경·농지·타법 배제 등
    핵심 쟁점 조문이 누락되는 문제를 막는다.
    """
    if max_chars <= 0 or len(text) <= max_chars:
        return text[:max_chars] if max_chars > 0 else ""

    intro, articles = _split_articles(text)

    if len(articles) < 3:
        if max_chars < 20:
            return text[:max_chars]
        sep = "\n...\n"
        head_budget = int(max_chars * 0.65)
        tail_budget = max(0, max_chars - head_budget - len(sep))
        if tail_budget <= 0:
            return text[:max_chars]
        return (text[:head_budget].rstrip() + sep + text[-tail_budget:].lstrip())[:max_chars]

    # 1. 제안이유 및 도입부
    sections: List[str] = []
    if intro:
        intro_cap = min(len(intro), max(int(max_chars * 0.28), 0))
        intro_header = "[제안이유 및 도입부]\n"
        if intro_cap > len(intro_header) + 40:
            body_cap = intro_cap - len(intro_header)
            intro_slice = intro[:body_cap].rstrip()
            if len(intro) > body_cap:
                intro_slice = intro_slice[:-1].rstrip() + "…"
            sections.append(intro_header + intro_slice)

    # 2. 핵심·쟁점 조문 발췌 (5개 도메인 라운드로빈 선정)
    bucket_ranked = [ranked for _, ranked in _rank_article_buckets(articles)]

    used_so_far = sum(len(s) for s in sections) + (2 if sections else 0)
    remaining_total = max_chars - used_so_far
    excerpt_budget = min(int(max_chars * (0.52 if sections else 0.72)), max(0, remaining_total - 200))

    picked: Dict[int, tuple[str, str]] = {}
    excerpt_header = "[핵심·쟁점 조문 발췌]\n"
    excerpt_chars = len(excerpt_header)
    if bucket_ranked and excerpt_budget > len(excerpt_header) + 120:
        cursors = [0] * len(bucket_ranked)
        made_progress = True
        while made_progress and excerpt_chars < excerpt_budget:
            made_progress = False
            for b_idx, ranked in enumerate(bucket_ranked):
                while cursors[b_idx] < len(ranked):
                    _, idx, heading, body = ranked[cursors[b_idx]]
                    cursors[b_idx] += 1
                    if idx in picked:
                        continue
                    snippet = body[:340].rstrip()
                    if len(body) > 340:
                        snippet = snippet[:-1].rstrip() + "…"
                    added_cost = len(snippet) + (2 if picked else 0)
                    if excerpt_chars + added_cost <= excerpt_budget:
                        picked[idx] = (heading, snippet)
                        excerpt_chars += added_cost
                        made_progress = True
                    elif not picked:
                        room = excerpt_budget - len(excerpt_header)
                        if room > 60:
                            picked[idx] = (heading, body[: room - 1].rstrip() + "…")
                            excerpt_chars = excerpt_budget
                    break

    if picked:
        ordered_snippets = [picked[idx][1] for idx in sorted(picked)]
        sections.append(excerpt_header + "\n\n".join(ordered_snippets))

    # 3. 나머지 주요 조문 목차
    used_chars = sum(len(s) for s in sections) + (2 if sections else 0)
    toc_budget = max_chars - used_chars
    toc_header = "[주요 조문 목차]\n"
    if toc_budget > len(toc_header) + 20:
        unpicked = [(idx, heading) for idx, heading, _ in articles if idx not in picked]
        if unpicked:
            all_toc = ", ".join(h for _, h in unpicked)
            room = toc_budget - len(toc_header)
            if len(all_toc) <= room:
                sections.append(toc_header + all_toc)
            else:
                prioritized = [h for _, h in unpicked if _IMPORTANT_HEADING_RE.search(h)]
                if not prioritized:
                    prioritized = [h for _, h in unpicked]
                toc_items: List[str] = []
                cur_len = 0
                for h in prioritized:
                    step = len(h) + (2 if toc_items else 0)
                    if cur_len + step > room - 2:
                        break
                    toc_items.append(h)
                    cur_len += step
                if toc_items:
                    toc_text = ", ".join(toc_items)
                    if len(toc_items) < len(unpicked) and len(toc_text) + 2 <= room:
                        toc_text += " …"
                    sections.append(toc_header + toc_text)

    combined = "\n\n".join(sections).strip()
    if not combined:
        return text[:max_chars]
    return combined[:max_chars]


def _extract_summary_from_detail_html(raw_html: str, max_chars: int = DEFAULT_MAX_CHARS) -> str:
    """의안 상세 HTML에서 제안이유 및 주요내용 영역의 본문 텍스트를 추출한다."""
    if not raw_html:
        return ""
    match = re.search(
        r'<div[^>]*id=["\']summaryContentDiv["\'][^>]*>(.*?)</div>',
        raw_html,
        re.IGNORECASE | re.DOTALL,
    )
    if not match:
        match = re.search(
            r'<div[^>]*class=["\'][^"\']*textType02[^"\']*["\'][^>]*>(.*?)</div>',
            raw_html,
            re.IGNORECASE | re.DOTALL,
        )
    if not match:
        return ""

    block = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", match.group(1), flags=re.I | re.S)
    block = re.sub(r"<br\s*/?>", "\n", block, flags=re.I)
    block = re.sub(r"</p\s*>", "\n", block, flags=re.I)
    block = re.sub(r"<[^>]+>", " ", block)
    return normalize_text(html.unescape(block))[:max_chars]


def _classify_missing_source_from_detail_html(html_text: str) -> Optional[str]:
    """원문이 비어 있는 의안 상세 HTML에서 철회/미공개 사유를 판별한다.

    반드시 의안의 '의결결과' 블록만 검사해 제목·본문 등 다른 위치의 '철회' 단어에 오탐하지 않는다.
    """
    if not html_text:
        return None
    decision_match = re.search(
        r"<strong>\s*의결결과\s*</strong>\s*<div[^>]*>(.*?)</div>",
        html_text,
        re.IGNORECASE | re.DOTALL,
    )
    if decision_match:
        decision_text = re.sub(r"<[^>]+>", " ", html.unescape(decision_match.group(1)))
        decision_text = re.sub(r"\s+", " ", decision_text).strip()
        if "철회" in decision_text:
            return "원문 없음 (철회)"
        return "원문 미공개"
    if "summaryContentDiv" in html_text:
        return "원문 미공개"
    return None


def _request_with_retry(
    method: str,
    url: str,
    *,
    attempts: int,
    timeout: float | httpx.Timeout,
    base_delay: float,
    **kwargs,
) -> httpx.Response:
    """HTTP 요청을 일시 타임아웃·전송 오류·429/5xx 응답에 한해 지수 백오프로 재시도한다.

    재시도 횟수(attempts)와 대기 시간(base_delay)은 인자로 받아 테스트·호출부에서
    조정할 수 있다. 그 외 상태 코드와 오류는 재시도 없이 그대로 돌려준다.
    """
    max_attempts = max(1, attempts)
    fn = httpx.post if method.lower() == "post" else httpx.get

    last_exc: Optional[Exception] = None
    last_resp: Optional[httpx.Response] = None
    for attempt in range(1, max_attempts + 1):
        try:
            response = fn(url, timeout=timeout, **kwargs)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last_exc = exc
            if attempt >= max_attempts:
                raise
        else:
            last_resp = response
            if response.status_code not in _RETRYABLE_HTTP_STATUSES or attempt >= max_attempts:
                return response

        delay = base_delay * (2 ** (attempt - 1)) * random.uniform(0.85, 1.15)
        time.sleep(delay)

    if last_exc is not None:
        raise last_exc
    return last_resp  # type: ignore[return-value]


def _request_likms_with_retry(
    method: str,
    url: str,
    *,
    attempts: Optional[int] = None,
    timeout: Optional[float] = None,
    **kwargs,
) -> httpx.Response:
    """LIKMS 원문 다운로드·상세조회용 재시도 래퍼 (CKCZ-195 기본값)."""
    return _request_with_retry(
        method,
        url,
        attempts=attempts if attempts is not None else LIKMS_RETRY_ATTEMPTS,
        timeout=timeout if timeout is not None else LIKMS_TIMEOUT,
        base_delay=LIKMS_RETRY_BASE_DELAY,
        **kwargs,
    )


def _request_openapi_with_retry(
    method: str,
    url: str,
    *,
    attempts: Optional[int] = None,
    timeout: Optional[float | httpx.Timeout] = None,
    **kwargs,
) -> httpx.Response:
    """국회 Open API 목록 조회용 재시도 래퍼 (이슈 #162, #164).

    러너→open.assembly.go.kr 구간의 일시적 접속·읽기 타임아웃과 429/5xx에
    지수 백오프로 재시도한다. connect(15s)와 read(120s) 타임아웃을 분리해
    불응답 TCP 연결이 전체 재시도 예산을 소진하지 않게 한다.
    """
    return _request_with_retry(
        method,
        url,
        attempts=attempts if attempts is not None else OPENAPI_RETRY_ATTEMPTS,
        timeout=timeout if timeout is not None else OPENAPI_TIMEOUT,
        base_delay=OPENAPI_RETRY_BASE_DELAY,
        **kwargs,
    )


def _fetch_detail_page_fallback(
    bill_id: str, max_chars: int = DEFAULT_MAX_CHARS
) -> tuple[Optional[str], Optional[str]]:
    """ZIP 다운로드 실패 시 의안 상세 페이지 HTML에서 제안이유 텍스트와 미공개 사유를 함께 조회한다."""
    try:
        response = _request_likms_with_retry(
            "get",
            DETAIL_PAGE_URL,
            attempts=min(2, LIKMS_RETRY_ATTEMPTS),
            timeout=LIKMS_TIMEOUT,
            params={"billId": bill_id},
            headers={"User-Agent": "Mozilla/5.0"},
            follow_redirects=True,
        )
    except Exception:
        return None, None
    if response.status_code != 200:
        return None, None
    extracted = _extract_summary_from_detail_html(response.text, max_chars=max_chars)
    if len(extracted) >= MIN_TEXT_CHARS:
        return extracted, None
    return None, _classify_missing_source_from_detail_html(response.text)


def _fetch_detail_page_summary(bill_id: str, max_chars: int = DEFAULT_MAX_CHARS) -> Optional[str]:
    """ZIP 다운로드 실패 시 의안 상세 페이지 HTML에서 제안이유 텍스트를 폴백 추출한다."""
    extracted, _ = _fetch_detail_page_fallback(bill_id, max_chars=max_chars)
    return extracted


def _try_html_fallback(bill_id: str, result: ExtractResult, max_chars: int) -> bool:
    """상세 HTML 제안이유 추출이 성공하면 result를 채우고 True를 반환한다."""
    fallback_text, missing_reason = _fetch_detail_page_fallback(bill_id, max_chars=max_chars)
    if not fallback_text:
        if missing_reason:
            result.missing_reason = missing_reason
        return False
    result.tried.append("html_summary")
    result.full_chars = len(fallback_text)
    result.text = fallback_text
    result.source = "html_summary"
    result.error = ""
    result.missing_reason = ""
    return True


def extract_bill_text(bill_id: str, max_chars: int = DEFAULT_MAX_CHARS) -> ExtractResult:
    """
    국회 LIKMS 에서 의안 원문 ZIP 을 받아 텍스트를 추출한다.

    지원 형식: .hwp(hwp5txt) / .hwpx(내장 XML) / .pdf(pdftotext 또는 pypdf) / HTML 제안이유 폴백
    실패 시 result.error 에 사유가, logs/parse_failures.jsonl 에 진단 정보가 남는다.
    """
    result = ExtractResult()

    try:
        response = _request_likms_with_retry(
            "post",
            DOWNLOAD_URL,
            data={"billId": bill_id, "billCd": "BKC_0004"},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=LIKMS_TIMEOUT,
            follow_redirects=True,
        )
    except Exception as exc:
        if _try_html_fallback(bill_id, result, max_chars):
            return result
        result.error = f"다운로드 실패: {exc}"
        _log_failure(bill_id, result)
        return result

    result.http_status = response.status_code
    result.content_type = response.headers.get("content-type", "")
    result.byte_size = len(response.content)

    if response.status_code != 200:
        if _try_html_fallback(bill_id, result, max_chars):
            return result
        if response.status_code in (400, 404) and result.missing_reason:
            if result.missing_reason == "원문 없음 (철회)":
                result.error = "원문 없음 (철회)"
            else:
                result.error = f"{result.missing_reason} (다운로드 HTTP {response.status_code})"
        else:
            result.error = f"다운로드 HTTP {response.status_code}"
        _log_failure(bill_id, result)
        return result
    if result.byte_size < 1000:
        if _try_html_fallback(bill_id, result, max_chars):
            return result
        if result.missing_reason == "원문 없음 (철회)":
            result.error = "원문 없음 (철회)"
        elif result.missing_reason == "원문 미공개":
            result.error = "원문 미공개 (빈 응답)"
        else:
            result.error = f"응답이 너무 작습니다 ({result.byte_size} bytes)"
        _log_failure(bill_id, result)
        return result

    content = response.content
    candidates: List[tuple[str, bytes]] = []

    if content[:4] == b"%PDF":
        candidates.append(("pdf", content))
    elif content[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        candidates.append(("hwp", content))
    elif content[:2] == b"PK":
        candidates = _candidates_from_zip(content, result)
        if not candidates and not result.error:
            result.error = (
                "ZIP 안에 지원 형식이 없습니다: "
                + (", ".join(result.entries) or "항목 없음")
            )
    else:
        result.error = f"알 수 없는 응답 형식 (content-type={result.content_type})"

    if not candidates:
        if _try_html_fallback(bill_id, result, max_chars):
            return result
        if not result.error:
            result.error = "원문 파일을 찾지 못했습니다"
        _log_failure(bill_id, result)
        return result

    with tempfile.TemporaryDirectory() as tmpdir:
        for kind, payload in candidates:
            if kind not in result.tried:
                result.tried.append(kind)

            if kind == "hwp":
                path = os.path.join(tmpdir, "bill.hwp")
                with open(path, "wb") as fp:
                    fp.write(payload)
                text, err = _extract_hwp_text(path)
            elif kind == "hwpx":
                text, err = _extract_hwpx_text(payload)
            else:
                path = os.path.join(tmpdir, "bill.pdf")
                with open(path, "wb") as fp:
                    fp.write(payload)
                text, err = _extract_pdf_text(path)

            normalized = normalize_text(text) if text else ""
            if len(normalized) >= MIN_TEXT_CHARS:
                result.full_chars = len(normalized)
                result.text = condense_bill_text(normalized, max_chars=max_chars)
                result.key_articles = extract_key_articles(normalized)
                result.source = kind
                return result

            if err:
                result.errors.append(f"{kind}: {err}")
            elif text:
                result.errors.append(f"{kind}: 텍스트가 너무 짧음({len(normalized)}자)")

    if _try_html_fallback(bill_id, result, max_chars):
        return result
    result.error = " / ".join(result.errors) or "원문 텍스트를 추출하지 못했습니다"
    _log_failure(bill_id, result)
    return result


def fetch_bill_text(bill_id: str, max_chars: int = DEFAULT_MAX_CHARS) -> str:
    """기존 호출부 호환용. 실패하면 빈 문자열."""
    return extract_bill_text(bill_id, max_chars=max_chars).text


def normalize_proposer_kind(value: Optional[str]) -> Optional[str]:
    """API의 PROPOSER_KIND를 '의원' | '정부' | '위원장'으로 정규화한다.

    모르는 값이나 빈 값은 추정하지 않고 None으로 둔다 — 화면에서는 '미상'으로
    표시하고 통계 비율의 분모에서 빼지 않는다.
    """
    text = (value or "").strip()
    if not text:
        return None
    for kind in PROPOSER_KINDS:
        if kind in text:
            return kind
    return None


def _value(row: Dict[str, Any], key: str) -> Optional[str]:
    """빈 문자열은 None으로 — DB·화면에서 '값 없음'과 구분되지 않게."""
    value = row.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def map_catalog_row(row: Dict[str, Any], age: int = 22) -> Dict[str, Any]:
    """의안검색 API(TVBPMBILL11) 응답 1행을 수집 스키마로 옮긴다.

    필드 이름은 2026-12-05 실제 응답으로 확인한 것을 쓴다. 응답에 없는 값은
    None으로 두고 다른 API 값으로 추정해 채우지 않는다.
    """
    return {
        "bill_id": _value(row, "BILL_ID"),
        "bill_no": _value(row, "BILL_NO"),
        "bill_name": _value(row, "BILL_NAME"),
        "age": str(row.get("AGE") or age),
        "proposer": _value(row, "PROPOSER"),
        "proposer_kind": normalize_proposer_kind(row.get("PROPOSER_KIND")),
        "rst_proposer": _value(row, "RST_PROPOSER"),
        "rst_mona_cd": _value(row, "RST_MONA_CD"),
        "propose_date": _value(row, "PROPOSE_DT"),
        "committee": _value(row, "CURR_COMMITTEE"),
        "committee_id": _value(row, "CURR_COMMITTEE_ID"),
        "detail_link": _value(row, "LINK_URL"),
        "proc_result": _value(row, "PROC_RESULT_CD"),
        "proc_dt": _value(row, "PROC_DT"),
        "cmt_proc_result": _value(row, "CMT_PROC_RESULT_CD"),
        "cmt_proc_dt": _value(row, "CMT_PROC_DT"),
        "committee_dt": _value(row, "COMMITTEE_DT"),
        "law_proc_dt": _value(row, "LAW_PROC_DT"),
        "law_proc_result": _value(row, "LAW_PROC_RESULT_CD"),
        "pass_gubun": _value(row, "PASS_GUBUN"),
    }


def get_bill_catalog_page(
    api_key: Optional[str] = None,
    page_index: int = 1,
    page_size: int = 1000,
    age: int = 22,
) -> List[Dict[str, Any]]:
    """의안검색 API 한 페이지를 발의 주체 구분과 함께 돌려준다 (이슈 #22)."""
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key or key == "your_assembly_api_key_here":
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")

    response = _request_openapi_with_retry(
        "get",
        f"{BASE_URL}/{BILL_SEARCH_SERVICE}",
        params={
            "KEY": key,
            "Type": "json",
            "pIndex": page_index,
            "pSize": page_size,
            "AGE": age,
        },
    )
    response.raise_for_status()
    data = response.json()
    if BILL_SEARCH_SERVICE not in data:
        result = data.get("RESULT", {})
        if result.get("CODE") == "INFO-200":
            return []
        raise RuntimeError(f"국회 API 오류 [{result.get('CODE')}]: {result.get('MESSAGE')}")
    rows = data[BILL_SEARCH_SERVICE][1].get("row", [])
    return [map_catalog_row(r, age=age) for r in rows if r.get("BILL_ID")]


def get_bill_catalog(age: int = 22, page_size: int = 1000,
                     max_pages: int = 0, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """22대 법률안 전체(의원·정부·위원장)를 페이지네이션으로 수집한다."""
    bills: List[Dict[str, Any]] = []
    page = 1
    while True:
        if max_pages and page > max_pages:
            break
        rows = get_bill_catalog_page(
            api_key=api_key, page_index=page, page_size=page_size, age=age
        )
        if not rows:
            break
        bills.extend(rows)
        if len(rows) < page_size:
            break
        page += 1
        time.sleep(0.2)
    return bills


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

    response = _request_openapi_with_retry("get", endpoint, params=params)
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
            "proc_result": r.get("PROC_RESULT"),
            "proc_dt": r.get("PROC_DT"),
            "cmt_proc_result": r.get("CMT_PROC_RESULT_CD"),
            "cmt_proc_dt": r.get("CMT_PROC_DT"),
            "committee_dt": r.get("COMMITTEE_DT"),
            "law_proc_dt": r.get("LAW_PROC_DT"),
            "law_proc_result": r.get("LAW_PROC_RESULT_CD"),
        })
    return bills


def update_bill_metadata(db_path: str = "bills.db") -> int:
    """이미 분석된 법안의 처리결과·위원회 메타데이터를 API 목록으로 갱신한다.

    요약은 그대로 두고 상태 필드만 채운다 (CKCZ-66). 멱등 — 몇 번 돌아도 무해.
    """
    import sqlite3

    known = {}
    page = 1
    with httpx.Client(timeout=30.0) as client:
        while True:
            try:
                page_bills = get_recent_bills(page_index=page, page_size=100)
            except Exception as exc:
                print(f"목록 {page}페이지 조회 실패: {exc}")
                break
            if not page_bills:
                break
            for b in page_bills:
                known[b["bill_id"]] = b
            if len(page_bills) < 100:
                break
            page += 1

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    updated = 0
    for (bill_id,) in cur.execute("SELECT bill_id FROM analyzed_bills").fetchall():
        meta = known.get(bill_id)
        if not meta:
            continue
        cur.execute(
            """UPDATE analyzed_bills SET proc_result=?, proc_dt=?, committee=?,
               cmt_proc_result=?, cmt_proc_dt=?, committee_dt=?, law_proc_dt=?,
               law_proc_result=?
               WHERE bill_id=?""",
            (
                meta.get("proc_result"), meta.get("proc_dt"), meta.get("committee"),
                meta.get("cmt_proc_result"), meta.get("cmt_proc_dt"),
                meta.get("committee_dt"), meta.get("law_proc_dt"),
                meta.get("law_proc_result"),
                bill_id,
            ),
        )
        updated += 1
    conn.commit()
    conn.close()
    print(f"메타데이터 갱신: {updated}건")
    return updated


BILLJUDGECONF_SERVICE = "BILLJUDGECONF"  # 의안 위원회심사 회의정보 조회


def get_committee_meetings(bill_id: str, api_key: Optional[str] = None) -> List[Dict[str, Any]]:
    """법안 1건의 위원회 심사 회의 기록을 조회한다 (CKCZ-69).

    소위·법안심사소위 회의명, 회의일, 회의 결과(상정/의결 등).
    기록이 없는 법안(계류 초반 등)은 INFO-200 → 빈 목록.
    """
    key = api_key or os.getenv("ASSEMBLY_API_KEY")
    if not key or key == "your_assembly_api_key_here":
        raise ValueError("ASSEMBLY_API_KEY가 설정되지 않았습니다. .env 파일을 확인해주세요.")

    response = _request_openapi_with_retry(
        "get",
        f"{BASE_URL}/{BILLJUDGECONF_SERVICE}",
        params={
            "KEY": key, "Type": "json", "pIndex": 1, "pSize": 100,
            "BILL_ID": bill_id,
        },
    )
    response.raise_for_status()
    data = response.json()
    if BILLJUDGECONF_SERVICE not in data:
        return []
    rows = data[BILLJUDGECONF_SERVICE][1].get("row", []) or []
    meetings = []
    for r in rows:
        meetings.append({
            "conf_nm": (r.get("JRCMIT_CONF_NM") or "").strip(),
            "conf_dt": r.get("JRCMIT_CONF_DT") or "",
            "conf_rslt": (r.get("JRCMIT_CONF_RSLT") or "").strip(),
        })
    return meetings


def update_committee_meetings(db_path: str = "bills.db", workers: int = 4) -> int:
    """분석된 법안 전체의 위원회 심사 회의 기록을 수집·저장한다 (CKCZ-69). 멱등."""
    import sqlite3
    from concurrent.futures import ThreadPoolExecutor

    from db import init_vote_tables, save_committee_meetings

    init_vote_tables(db_path)
    conn = sqlite3.connect(db_path, timeout=60.0)
    bill_ids = [r[0] for r in conn.execute("SELECT bill_id FROM analyzed_bills").fetchall()]
    conn.close()

    stats = {"with": 0, "fail": 0}
    lock = threading.Lock()

    def worker(bill_id: str) -> None:
        try:
            meetings = get_committee_meetings(bill_id)
            save_committee_meetings(bill_id, meetings, db_path)
            with lock:
                if meetings:
                    stats["with"] += 1
        except Exception as exc:
            with lock:
                stats["fail"] += 1
            print(f"⚠️ 회의정보 조회 실패 {bill_id}: {exc}", flush=True)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i, _ in enumerate(pool.map(worker, bill_ids), 1):
            if i % 100 == 0:
                print(f"  {i}/{len(bill_ids)} 처리 (회의기록 {stats['with']}건, 실패 {stats['fail']}건)", flush=True)
    print(f"위원회 심사 회의정보: {len(bill_ids)}건 중 회의기록 {stats['with']}건 저장")
    return stats["with"]


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "metadata":
        update_bill_metadata()
        sys.exit(0)
    if command == "meetings":
        update_committee_meetings()
        sys.exit(0)
    try:
        sample_bills = get_recent_bills(page_size=2)
        print(f"최신 법안 {len(sample_bills)}건 조회 완료:")
        for b in sample_bills:
            print(f"- {b['bill_name']} ({b['proposer']}, {b['propose_date']})")
            print("  원문 다운로드 및 텍스트 파싱 중...")
            res = extract_bill_text(b["bill_id"])
            if res.ok:
                print(f"  {res.source} 추출 성공: {len(res.text)}자")
                print("  미리보기:", res.text[:200].replace("\n", " ") + "...\n")
            else:
                print(f"  실패: {res.error}\n")
    except Exception as e:
        print(f"오류: {e}")
