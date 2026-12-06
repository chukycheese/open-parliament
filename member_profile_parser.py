"""의원 학력(고등교육 학교·전공) 및 당선 전 경력 파서 (순수 함수).

출처:
- 중앙선거관리위원회 선거통계시스템 당선인명부 (직업·학력·경력)
- 열린국회정보 Open API 의원 약력 (MEM_TITLE)
"""
import html
import re
from typing import Any, Dict, List, Optional, Tuple

_BULLET_RE = re.compile(r"^[\s□■▶▷▲△●○•·ㆍ\-–—\*◎◇◈◆▪▫]+")
_MULTISPACE_RE = re.compile(r"\s+")
_LEADING_DATE_RE = re.compile(
    r"^(?:\d{4}(?:\.\d{1,2})?\s*~\s*(?:\d{4}(?:\.\d{1,2})?)?|~\s*\d{4}(?:\.\d{1,2})?)\s+"
)

# 초·중·고등학교 배제 패턴 — "경북대학교 사범대학 부속고등학교" 등이 대학으로 오인되지 않도록 먼저 검사
_SECONDARY_SCHOOL_RE = re.compile(
    r"(?:부속|부설)?(?:초등학교|초교|중학교|중교|고등학교|고교|고등공민학교|유치원|국민학교)|검정고시"
)
_HIGHER_ED_RE = re.compile(
    r"(?:대학교|대학원|전문대학|전문대|사관학교|경찰대학|한국과학기술원|KAIST|POSTECH|UNIST|GIST|DGIST|"
    r"여대|교대|외대|과기대|University|Univ\.?|College|School|Institute|스쿨|학사|석사|박사)",
    re.IGNORECASE,
)

# 학교명 경계 — 대학원·스쿨·대학교·단과대 약칭·특수대·영문 대학 순으로 우선 매칭
_SCHOOL_GRAD_RE = re.compile(
    r"^(.+?(?:대학원|케네디스쿨|스쿨|College\s+of\s+[A-Za-z &]+|School\s+of\s+[A-Za-z &]+))"
    r"(?:\s+(.*))?$",
    re.IGNORECASE,
)
_SCHOOL_UNIV_RE = re.compile(
    r"^(.+?(?:대학교|사관학교|경찰대학|한국과학기술원(?:\s*\(KAIST\))?|KAIST|POSTECH|UNIST|GIST|DGIST|"
    r"[가-힣]+(?:여대|교대|외대|과기대)|전문대학|전문대|"
    r"University|Univ\.?|College|Institute))"
    r"(?:\s+(.*))?$",
    re.IGNORECASE,
)
_SCHOOL_GENERIC_RE = re.compile(r"^(.+?대학)(?:\s+(.*))?$")

_STATUS_RE = re.compile(r"(졸업|수료|재학\s*중|재학|중퇴|제적|휴학|이수)")
_DEGREE_RE = re.compile(
    r"("
    r"(?!대)[가-힣]{1,9}(?<!과)(?<!부)(?<!대학)학\s*(?:전문\s*석사|명예\s*박사|박사|석사|학사)"
    r"(?:\s*\([^)]+\))?"
    r"|(?:전문\s*석사|명예\s*박사|박사\s*학위\s*과정|석사\s*학위\s*과정|박사과정|석사과정|박사|석사|학사)"
    r"(?:\s*\([^)]+\))?"
    r"|\b(?:Ph\.?D\.?|J\.?D\.?|LL\.?M\.?|M\.?B\.?A\.?|M\.?P\.?A\.?|M\.?A\.?|M\.?S\.?|B\.?A\.?|B\.?S\.?)\b"
    r")",
    re.IGNORECASE,
)
_DATE_PARENS_RE = re.compile(r"\d{4}\.\d{1,2}\.?(?:\s*~\s*(?:\d{4}\.\d{1,2}\.?)?)?")
_BRACKETS_RE = re.compile(r"(\([^)]*\)|\[[^\]]*\])")

_TRAILING_NOISE_MAJOR = {"프로그램", "과정", "전공", "학과", "학부", "학위과정", "연구과정"}

_POST_22ND_PREFIX_RE = re.compile(r"^(?:\(?현\)?|現)")
_POST_22ND_SUFFIX_RE = re.compile(r"\(\s*현\s*\)$")
_PARLIAMENT_ROLE_RE = re.compile(
    r"(?:국회|상임위|특별위원회|특위|위원회\s*(?:간사|위원장|위원)|원내(?:대표|부대표|대변인|수석)|"
    r"의원연맹|의원친선|국회포럼|연구단체)"
)
_TERM_22_DATE_RE = re.compile(r"^2024\.\s*0?[56](?:\s*~|\s*\.|$)|^202[56]\.")

_SECTION_EDU_RE = re.compile(r"^(?:\[|<|□|■)?\s*학력\s*(?:\]|>)?$")
_SECTION_CAREER_RE = re.compile(r"^(?:\[|<|□|■)?\s*(?:주요\s*)?(?:경력|약력)\s*(?:\]|>)?$")

_CAREER_SPLIT_RE = re.compile(r"(?:^|\s+)(?=(?:\(?[전현]\)|[前現](?:\s|$)))")


def clean_text(text: Any) -> str:
    """HTML 엔티티·선행 글머리표·중복 공백·말미 쉼표를 정리한다."""
    raw = html.unescape(str(text or "")).replace("\xa0", " ")
    raw = _BULLET_RE.sub("", raw.strip())
    return _MULTISPACE_RE.sub(" ", raw).strip().rstrip(",")


def normalize_birthdate(raw: Optional[str]) -> Optional[str]:
    """'1967.11.06 (56세)', '19671106', '1967-11-06' → 'YYYY-MM-DD'."""
    if not raw:
        return None
    m = re.search(r"(\d{4})[-.\s]?(\d{2})[-.\s]?(\d{2})", str(raw))
    if not m:
        return None
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"


def is_higher_education(line: str) -> bool:
    """초·중·고등학교·검정고시를 제외하고 전문대/대학/대학원 이상만 True."""
    clean = clean_text(line)
    if not clean:
        return False
    if _SECONDARY_SCHOOL_RE.search(clean) and not re.search(r"(?:대학원|학사|석사|박사)", clean):
        return False
    return bool(_HIGHER_ED_RE.search(clean))


def _clean_degree_text(deg: str) -> str:
    return _MULTISPACE_RE.sub("", deg.strip()) if re.match(r"^[가-힣\s()]+$", deg) else deg.strip()


def parse_education_entry(raw_line: str, source: str = "nec") -> Optional[Dict[str, Any]]:
    """고등교육 학력 1줄 → {school, major, degree, status, raw, source}."""
    clean = _LEADING_DATE_RE.sub("", clean_text(raw_line)).strip()
    if not clean or not is_higher_education(clean):
        return None

    bracket_chunks: List[str] = []
    # 바깥쪽 괄호/대괄호 내용을 수집 (예: "(법학석사)", "[언론학석사(방송)]", "(2000.7.~2001.6.)")
    def _collect_bracket(match: re.Match) -> str:
        inner = match.group(1)[1:-1].strip()
        bracket_chunks.append(inner)
        return " "

    # KAIST 같은 영문 약칭 괄호는 학교명에 남기기 위해 보존
    preserved = re.sub(r"\((KAIST|POSTECH|UNIST|GIST|DGIST|EMBA|MBA)\)", r"__KEEP_\1__", clean, flags=re.I)
    # 대괄호 내부에 소괄호가 섞인 경우("[언론학석사(방송)]") 먼저 처리
    no_square = re.sub(r"\[([^\]]+)\]", lambda m: (bracket_chunks.append(m.group(1).strip()), " ")[1], preserved)
    core = _BRACKETS_RE.sub(_collect_bracket, no_square)
    core = re.sub(r"__KEEP_([A-Za-z]+)__", r"(\1)", core)
    core = _MULTISPACE_RE.sub(" ", core).strip()

    status: Optional[str] = None
    degree: Optional[str] = None

    # 괄호 안과 본문에서 학위·이수 상태 추출
    all_meta = " ".join(bracket_chunks + [core])
    st_match = _STATUS_RE.search(all_meta)
    if st_match:
        status = re.sub(r"\s+", "", st_match.group(1))

    # 괄호 안에서 학위 우선 추출 (예: "언론학석사(방송)" 또는 "행정학석사, 2000.7.~")
    for chunk in bracket_chunks:
        chunk_no_date = _DATE_PARENS_RE.sub("", chunk).strip(" ,·/")
        chunk_no_date = _STATUS_RE.sub("", chunk_no_date).strip(" ,·/")
        if not chunk_no_date:
            continue
        dm = _DEGREE_RE.search(chunk_no_date)
        if dm:
            degree = _clean_degree_text(chunk_no_date)
            break

    # 본문에서 학위·상태 제거하면서 추출
    if not degree:
        dm = _DEGREE_RE.search(core)
        if dm:
            degree = _clean_degree_text(dm.group(1))

    core_clean = _DEGREE_RE.sub(" ", core)
    core_clean = _STATUS_RE.sub(" ", core_clean)
    core_clean = _DATE_PARENS_RE.sub(" ", core_clean)
    core_clean = _MULTISPACE_RE.sub(" ", core_clean).strip(" ,·/")

    # 학교 / 전공 분리 (', 사법연수원...' 등 쉼표 뒤 부가 비고는 전공에서 제외)
    major_source = core_clean.split(",", 1)[0].strip()
    school = ""
    major: Optional[str] = None
    match = (
        _SCHOOL_GRAD_RE.match(major_source)
        or _SCHOOL_UNIV_RE.match(major_source)
        or _SCHOOL_GENERIC_RE.match(major_source)
    )
    if match:
        school = match.group(1).strip()
        rest = (match.group(2) or "").strip(" ,·/")
        # "전공 졸업" 잔여 키워드만 남은 경우 제외
        if rest and rest not in _TRAILING_NOISE_MAJOR and not _STATUS_RE.fullmatch(rest):
            major = rest
    else:
        school = major_source or clean

    if not school:
        school = clean

    return {
        "school": school,
        "major": major,
        "degree": degree,
        "status": status,
        "raw": clean,
        "source": source,
    }


def parse_nec_careers(raw_career: Optional[str]) -> List[str]:
    """선관위 경력 문자열('(전)... (현)...')을 항목 리스트로 분리한다."""
    clean = clean_text(raw_career)
    if not clean:
        return []
    parts = [p.strip(" ,·;/") for p in _CAREER_SPLIT_RE.split(clean) if p.strip()]
    out: List[str] = []
    for p in parts:
        normalized = re.sub(r"^(?:\(?([전현])\)?)\s*", r"(\1) ", p)
        normalized = re.sub(r"^前\s*", "(전) ", normalized)
        normalized = re.sub(r"^現\s*", "(현) ", normalized)
        normalized = _MULTISPACE_RE.sub(" ", normalized).strip()
        if normalized:
            out.append(normalized)
    return out


def is_post_22nd_election_career(line: str) -> bool:
    """제22대 국회 당선 이후 의정활동 직함·경력인지 판별한다 (MEM_TITLE 필터용)."""
    clean = clean_text(line)
    if not clean:
        return True
    if _TERM_22_DATE_RE.search(clean):
        return True
    if re.search(r"(?:제?22대)\s*(?:국회의원|국회\b)", clean):
        return True
    is_current = bool(_POST_22ND_PREFIX_RE.search(clean) or _POST_22ND_SUFFIX_RE.search(clean))
    if is_current and _PARLIAMENT_ROLE_RE.search(clean):
        return True
    return False


def parse_mem_title(mem_title_raw: Optional[str]) -> Tuple[List[str], List[str]]:
    """열린국회정보 MEM_TITLE을 (학력 줄 목록, 경력 줄 목록)으로 나눈다."""
    if not mem_title_raw:
        return [], []
    text = html.unescape(str(mem_title_raw)).replace("\r\n", "\n").replace("\r", "\n")

    # 4칸 이상 들여쓰기로 줄바꿈된 연속 행 이어붙이기
    raw_lines = text.split("\n")
    merged: List[str] = []
    for raw_line in raw_lines:
        stripped = raw_line.strip()
        if not stripped:
            merged.append("")
            continue
        if merged and merged[-1] and raw_line.startswith(("    ", "\t")) and not _BULLET_RE.match(raw_line):
            merged[-1] = f"{merged[-1]} {stripped}"
        else:
            merged.append(stripped)

    edu_lines: List[str] = []
    career_lines: List[str] = []
    section: Optional[str] = None

    for line in merged:
        if not line:
            continue
        c = clean_text(line)
        if not c:
            continue
        if _SECTION_EDU_RE.match(line) or _SECTION_EDU_RE.match(c):
            section = "edu"
            continue
        if _SECTION_CAREER_RE.match(line) or _SECTION_CAREER_RE.match(c):
            section = "career"
            continue

        if section == "edu":
            if is_higher_education(c):
                edu_lines.append(c)
            continue

        if section == "career":
            career_lines.append(c)
            continue

        # 섹션 헤더 없는 혼합형: 직함/근무/교수 등 경력 단서가 없으면 순수 학력 줄로 분류
        has_career_role = bool(
            re.search(
                r"(?:교수|강사|교사|총장|부총장|처장|실장|학장|학생회장|위원|대표|의원|변호사|판사|검사|장관|차관|시장|구청장|국장|본부장|이사|원장|연구사|연구원|기자|앵커|대변인|비서관|보좌관)",
                c,
            )
            or re.search(r"^(?:\(?[전현]\)|[前現])", c)
        )
        if is_higher_education(c) and not has_career_role:
            edu_lines.append(c)
        elif not (_SECONDARY_SCHOOL_RE.search(c) and not has_career_role):
            career_lines.append(c)

    return edu_lines, career_lines


def _fingerprint(text: str) -> str:
    """중복 제거용 정규화 키 (전/현 접두·구두점·공백 제거)."""
    stripped = re.sub(r"^(?:\(?[전현]\)|[前現])\s*", "", clean_text(text))
    return re.sub(r"[^가-힣a-zA-Z0-9]", "", stripped).lower()


def _edu_key(entry: Dict[str, Any]) -> Tuple[str, str]:
    school_norm = re.sub(
        r"[^가-힣a-zA-Z0-9]",
        "",
        re.sub(r"대학원$|대학교$|여대$|교대$|외대$|과기대$", "", entry["school"]),
    ).lower()
    deg = entry.get("degree") or ""
    level_match = re.search(r"(전문석사|명예박사|박사|석사|학사|Ph\.?D|J\.?D|LL\.?M|M\.?B\.?A)", deg, re.I)
    if level_match:
        detail_norm = re.sub(r"[^가-힣a-zA-Z0-9]", "", level_match.group(1)).lower()
    else:
        detail = entry.get("major") or deg
        detail_norm = re.sub(r"[^가-힣a-zA-Z0-9]", "", detail).lower()
    return (school_norm, detail_norm)


def build_member_profile(
    nec_record: Optional[Dict[str, Any]] = None,
    mem_title_raw: Optional[str] = None,
) -> Dict[str, Any]:
    """선관위 당선인 정보 + 국회 MEM_TITLE을 결합해 구조화된 의원 프로필을 생성한다."""
    nec_job = clean_text(nec_record.get("job")) if nec_record and nec_record.get("job") else None
    nec_edu_raw = clean_text(nec_record.get("edu")) if nec_record and nec_record.get("edu") else None
    nec_election = nec_record.get("election") if nec_record else None

    education: List[Dict[str, Any]] = []
    seen_edu: Dict[Tuple[str, str], int] = {}

    def _add_edu(raw_line: str, source: str) -> None:
        parsed = parse_education_entry(raw_line, source=source)
        if not parsed:
            return
        key = _edu_key(parsed)
        if key in seen_edu:
            existing = education[seen_edu[key]]
            for field in ("major", "degree", "status"):
                if not existing.get(field) and parsed.get(field):
                    existing[field] = parsed[field]
            return
        seen_edu[key] = len(education)
        education.append(parsed)

    if nec_edu_raw:
        _add_edu(nec_edu_raw, "nec")

    mem_edu_lines, mem_career_lines = parse_mem_title(mem_title_raw)
    for line in mem_edu_lines:
        _add_edu(line, "assembly")

    pre_careers: List[Dict[str, str]] = []
    seen_career = set()

    def _add_career(text: str, source: str) -> None:
        fp = _fingerprint(text)
        if not fp or fp in seen_career:
            return
        seen_career.add(fp)
        pre_careers.append({"text": clean_text(text), "source": source})

    # 선관위 경력은 후보 등록 당시 제출분이므로 모두 당선 전 경력
    if nec_record and nec_record.get("career"):
        for item in parse_nec_careers(nec_record.get("career")):
            _add_career(item, "nec")

    # 국회 약력은 22대 의정활동 직함을 제외한 뒤 추가
    for line in mem_career_lines:
        if is_post_22nd_election_career(line):
            continue
        _add_career(line, "assembly")

    return {
        "nec_job": nec_job,
        "nec_edu_raw": nec_edu_raw,
        "nec_election": nec_election,
        "education": education,
        "pre_careers": pre_careers,
    }


def match_nec_to_members(
    nec_records: List[Dict[str, Any]],
    db_members: List[Dict[str, Any]],
    birthdates: Optional[Dict[str, str]] = None,
) -> Dict[str, Dict[str, Any]]:
    """선관위 당선인 레코드를 DB 의원(`mona_cd`)에 매칭한다 (동명이인은 생년월일·지역구로 구분)."""
    by_name: Dict[str, List[Dict[str, Any]]] = {}
    for rec in nec_records:
        name = (rec.get("name") or "").strip()
        if name:
            by_name.setdefault(name, []).append(rec)

    matched: Dict[str, Dict[str, Any]] = {}
    bdays = birthdates or {}

    for m in db_members:
        mona_cd = m.get("mona_cd")
        name = (m.get("hg_nm") or "").strip()
        candidates = by_name.get(name) or []
        if not mona_cd or not candidates:
            continue
        if len(candidates) == 1:
            matched[mona_cd] = candidates[0]
            continue

        # 동명이인 구분 1: 생년월일 일치
        bday = normalize_birthdate(bdays.get(mona_cd) or m.get("bth_date"))
        if bday:
            bday_hits = [c for c in candidates if normalize_birthdate(c.get("birth")) == bday]
            if len(bday_hits) == 1:
                matched[mona_cd] = bday_hits[0]
                continue

        # 동명이인 구분 2: 선거구 토큰 겹침 (예: 해남, 완도, 군산)
        orig_tokens = {tok for tok in re.split(r"[\s·ㆍ,]+", m.get("orig_nm") or "") if len(tok) >= 2}
        best_rec = None
        best_score = 0
        for c in candidates:
            dist = c.get("district") or ""
            score = sum(1 for tok in orig_tokens if tok[:2] in dist)
            if score > best_score:
                best_score = score
                best_rec = c
        if best_rec and best_score > 0:
            matched[mona_cd] = best_rec

    return matched
