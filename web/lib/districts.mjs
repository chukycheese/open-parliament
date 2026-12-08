/**
 * 지역구(선거구) 문자열 파싱과 묶음 (이슈 #103).
 *
 * 원본 국회 데이터의 `orig_nm` 한 필드에서만 만든다. 없는 값을 추정해 채우지 않는다.
 *   "경기 용인시수지구을"  → 시·도 "경기", 선거구 "용인시수지구", 구획 "을"
 *   "서울 종로구"          → 시·도 "서울", 선거구 "종로구", 구획 ""
 *   "세종특별자치시갑"     → 시·도 "세종특별자치시", 선거구 "갑"  (원본에 공백이 없음)
 *   "비례대표"             → 비례대표 (지역구 없음)
 *   ""                     → null (임기 중 이탈 의원 — 원본이 선거구를 주지 않음)
 */

export const ALL = "전체";
export const PROPORTIONAL = "비례대표";

/** 선거구를 나누는 한 글자 (갑·을·병·정·무). */
export const DISTRICT_LETTERS = ["갑", "을", "병", "정", "무"];

const LETTER_SET = new Set(DISTRICT_LETTERS);
const LETTER_ORDER = new Map(DISTRICT_LETTERS.map((letter, index) => [letter, index]));

const compareKo = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "ko");

/**
 * 공백이 있는 값에서 시·도 접두를 모은다. 세종처럼 공백 없이 붙은 값은
 * 이렇게 모은 접두를 longest-match로 잘라 쓴다(고정 목록을 코드에 두지 않는다).
 */
export function collectSidos(members = []) {
  const sidos = new Set();
  for (const member of members) {
    const raw = String(member?.orig_nm ?? "").trim();
    if (!raw || raw === PROPORTIONAL) continue;
    const space = raw.indexOf(" ");
    if (space > 0) sidos.add(raw.slice(0, space));
  }
  return sidos;
}

// 행정구역 이름의 끝 글자(시·도 명칭). 공백이 없는 값에서 접두 경계를 찾을 때만 쓴다
// — 세종특별자치시갑처럼 원본이 붙여서 주는 경우가 있다(2026-12-08 실측 2건).
const ADMIN_SUFFIXES = ["특별자치시", "특별자치도", "특별시", "광역시", "도"];

function splitSido(raw, sidos) {
  const space = raw.indexOf(" ");
  if (space > 0) {
    return { sido: raw.slice(0, space), rest: raw.slice(space + 1).trim() };
  }

  // 1) 같은 데이터에서 모은 시·도 접두와 가장 길게 일치하는 것
  let matched = "";
  for (const sido of sidos ?? []) {
    if (raw.startsWith(sido) && sido.length > matched.length) matched = sido;
  }
  if (matched && raw.length > matched.length) {
    return { sido: matched, rest: raw.slice(matched.length).trim() };
  }

  // 2) 행정구역 명칭으로 끝나는 앞부분을 시·도로 본다("세종특별자치시갑" → "세종특별자치시" + "갑")
  for (const suffix of ADMIN_SUFFIXES) {
    const end = raw.indexOf(suffix) + suffix.length;
    if (raw.indexOf(suffix) > 0 && end < raw.length) {
      return { sido: raw.slice(0, end), rest: raw.slice(end).trim() };
    }
  }

  return { sido: "", rest: raw };
}

/**
 * `orig_nm` 한 값을 선거구 객체로 바꾼다. 값이 비면 null.
 * @param {string} origNm
 * @param {Iterable<string>} [sidos] 공백 없는 값을 자를 때 쓸 시·도 접두 목록
 */
export function parseDistrict(origNm, sidos = []) {
  const full = String(origNm ?? "").trim();
  if (!full) return null;
  if (full === PROPORTIONAL) {
    return {
      full,
      sido: PROPORTIONAL,
      name: PROPORTIONAL,
      letter: "",
      label: PROPORTIONAL,
      display: PROPORTIONAL,
      proportional: true,
    };
  }

  const { sido, rest } = splitSido(full, sidos);
  let name = rest;
  let letter = "";
  if (rest.length > 1 && LETTER_SET.has(rest[rest.length - 1])) {
    letter = rest[rest.length - 1];
    name = rest.slice(0, -1);
  }

  const label = rest || sido || full;
  return {
    full,
    sido,
    name,
    letter,
    label,
    display: [sido, label].filter(Boolean).join(" "),
    proportional: false,
  };
}

function compareDistricts(a, b) {
  const byName = compareKo(a.name, b.name);
  if (byName !== 0) return byName;
  const orderA = LETTER_ORDER.get(a.letter) ?? -1;
  const orderB = LETTER_ORDER.get(b.letter) ?? -1;
  if (orderA !== orderB) return orderA - orderB;
  return compareKo(a.full, b.full);
}

function groupKeyOf(district) {
  return district.proportional ? PROPORTIONAL : district.sido || "기타";
}

/**
 * 의원 목록으로 지역구 색인을 만든다.
 * - groups: 시·도 묶음(의원 수 많은 순, 비례대표는 맨 끝)
 * - byFull: 원본 선거구 문자열 → 선거구(소속 의원 포함)
 * - byMemberId: mona_cd → 선거구 (선거구가 없는 의원은 null)
 */
export function buildDistrictIndex(members = []) {
  const sidos = collectSidos(members);
  const byFull = new Map();
  const byMemberId = new Map();

  for (const member of members) {
    const district = parseDistrict(member?.orig_nm, sidos);
    if (member?.mona_cd) byMemberId.set(member.mona_cd, district);
    if (!district) continue;
    if (!byFull.has(district.full)) byFull.set(district.full, { ...district, members: [] });
    byFull.get(district.full).members.push(member);
  }

  const groupsByKey = new Map();
  for (const district of byFull.values()) {
    const key = groupKeyOf(district);
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, { key, label: key, count: 0, districts: [] });
    }
    const group = groupsByKey.get(key);
    group.districts.push(district);
    group.count += district.members.length;
  }

  const groups = [...groupsByKey.values()]
    .map((group) => ({ ...group, districts: [...group.districts].sort(compareDistricts) }))
    .sort((a, b) => {
      if (a.key === PROPORTIONAL) return 1;
      if (b.key === PROPORTIONAL) return -1;
      return b.count - a.count || compareKo(a.key, b.key);
    });

  return {
    sidos: [...sidos],
    groups,
    byFull,
    byMemberId,
    districts: groups.flatMap((group) => group.districts),
  };
}

/** 시·도 선택값을 색인에 맞게 정리한다. 모르는 값이면 전체. */
export function resolveSido(index, sido) {
  if (!sido || sido === ALL) return ALL;
  return index?.groups?.some((group) => group.key === sido) ? sido : ALL;
}

/** 시·도·선거구 선택값을 색인에 맞게 정리한다(선거구는 그 시·도 안에 있어야 한다). */
export function resolveDistrictSelection(index, { sido, district } = {}) {
  const nextSido = resolveSido(index, sido);
  if (nextSido === ALL) return { sido: ALL, district: ALL };
  const entry = index?.byFull?.get(district);
  if (!entry || groupKeyOf(entry) !== nextSido) return { sido: nextSido, district: ALL };
  return { sido: nextSido, district: entry.full };
}

/** 선택한 시·도의 선거구 목록. */
export function districtsOfSido(index, sido) {
  if (!index || !sido || sido === ALL) return [];
  return index.groups.find((group) => group.key === sido)?.districts ?? [];
}

/** 의원이 선택한 지역구(시·도 또는 선거구)에 속하는지 판정하는 함수를 만든다. */
export function buildDistrictFilter(index, { sido = ALL, district = ALL } = {}) {
  const selection = resolveDistrictSelection(index, { sido, district });
  if (selection.sido === ALL) return () => true;

  if (selection.district !== ALL) {
    const target = index.byFull.get(selection.district);
    return (member) => Boolean(member?.mona_cd) && index.byMemberId.get(member.mona_cd)?.full === target.full;
  }

  return (member) =>
    Boolean(member?.mona_cd) &&
    groupKeyOf(index.byMemberId.get(member.mona_cd) ?? {}) === selection.sido;
}

/** 선택 상태를 화면에 보여 줄 문구로. */
export function describeDistrictSelection(index, { sido = ALL, district = ALL } = {}) {
  const selection = resolveDistrictSelection(index, { sido, district });
  if (selection.sido === ALL) return "";
  if (selection.district !== ALL) return index.byFull.get(selection.district)?.display ?? "";
  return selection.sido;
}
