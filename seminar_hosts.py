"""세미나 주최 문자열(NAME)에서 의원 이름을 뽑아 members와 맞춘다.

국회「의원 주최 세미나 일정」의 NAME 필드는 자유 문자열이다.
- "남인순 의원실"
- "백선희·이수진·서미화·김윤·강경숙 의원실"
- "김준혁·고민정·김주영·박해철·김문수·곽상언·강경숙 의원실, 국무총리소속 사회대개혁위원회"
- "민병덕·박주민·…·김윤 의원등"
- "한국국제보건의료재단, 서울대학교 의과대학 통일의학센터, 국회국제보건의료포럼" (의원 없음)

그래서 구분자(쉼표·가운뎃점·및)로 나눈 뒤 "의원실/의원/의원등/실" 접미사를 떼고,
남은 토큰이 members의 이름과 **정확히** 같을 때만 매칭한다. 이름이 같은 의원이
둘 이상(동명이인)이면 어느 쪽인지 알 수 없으므로 매칭하지 않고 ambiguous로
돌려준다 — 임의로 한 명에게 붙이지 않는다.
"""

from __future__ import annotations

import re
from typing import Dict, Iterable, List, Sequence

# 긴 접미사부터 떼야 "의원님실"이 "실"만 떨어져 나가는 일이 없다.
_SUFFIXES = ("의원님실", "의원실", "의원등", "의원", "실")
_SPLIT_RE = re.compile(r"[,·ㆍ/、]|및|(?<=\s)and(?=\s)", re.IGNORECASE)
_BRACKET_RE = re.compile(r"\([^)]*\)|\[[^\]]*\]")
_SPACE_RE = re.compile(r"\s+")


def split_hosts(host: str | None) -> List[str]:
    """주최 문자열을 개별 주최 단위로 나눈다."""
    if not host:
        return []
    parts = _SPLIT_RE.split(str(host))
    return [part.strip() for part in parts if part and part.strip()]


def normalize_host_token(token: str) -> str:
    """토큰 하나에서 괄호·접미사·기호를 떼고 이름만 남긴다."""
    text = _BRACKET_RE.sub(" ", str(token or ""))
    text = text.replace("(사)", " ").replace("사단법인", " ")
    text = _SPACE_RE.sub(" ", text).strip(" .·-—\"'“”‘’")
    changed = True
    while changed:
        changed = False
        for suffix in _SUFFIXES:
            if text.endswith(suffix):
                text = text[: -len(suffix)].strip(" .·-—\"'“”‘’")
                changed = True
                break
    return _SPACE_RE.sub(" ", text).strip()


def extract_names(host: str | None) -> List[str]:
    """주최 문자열에서 (접미사를 뗀) 이름 후보 목록. 중복은 순서를 지켜 제거."""
    seen = set()
    names: List[str] = []
    for token in split_hosts(host):
        name = normalize_host_token(token)
        if not name or name in seen:
            continue
        seen.add(name)
        names.append(name)
    return names


def looks_like_member_name(name: str) -> bool:
    """한글 2~4자 이름 형태인지 (기관명·위원회명을 걸러 내는 느슨한 규칙)."""
    return bool(re.fullmatch(r"[가-힣]{2,4}", name or ""))


def match_members(
    host: str | None,
    name_to_ids: Dict[str, Sequence[str]],
) -> Dict[str, List[str]]:
    """주최 문자열을 의원 id로 매칭한다.

    Returns:
        {"matched": [mona_cd...], "ambiguous": [이름...], "unmatched": [토큰...]}
        - matched: 이름이 정확히 한 명에게만 해당하는 의원 id (등장 순서 유지)
        - ambiguous: 이름이 같은 의원이 둘 이상이라 붙이지 못한 이름
        - unmatched: 의원 이름으로 확인되지 않은 토큰(기관·단체·위원회 등)
    """
    matched: List[str] = []
    ambiguous: List[str] = []
    unmatched: List[str] = []
    for name in extract_names(host):
        ids = list(name_to_ids.get(name, ()))
        if len(ids) == 1:
            if ids[0] not in matched:
                matched.append(ids[0])
        elif len(ids) > 1:
            ambiguous.append(name)
        else:
            unmatched.append(name)
    return {"matched": matched, "ambiguous": ambiguous, "unmatched": unmatched}


def build_name_index(members: Iterable[dict]) -> Dict[str, List[str]]:
    """members 목록(hg_nm, mona_cd)에서 이름 → id 목록 색인을 만든다."""
    index: Dict[str, List[str]] = {}
    for member in members:
        name = (member.get("hg_nm") or "").strip()
        code = (member.get("mona_cd") or "").strip()
        if not name or not code:
            continue
        index.setdefault(name, []).append(code)
    return index
