/**
 * 관심 의원·키워드 북마크 저장소 (이슈 #4)
 *
 * 서버·로그인 없이 브라우저 localStorage 만 쓴다. 스키마가 바뀔 수 있으니
 * 키에 버전(op.bookmarks.v1)을 붙이고, 읽을 때 항상 형태를 검증한다.
 *
 * 저장 형태
 *   {
 *     members:  [{ mona_cd, hg_nm, poly_nm, savedAt }],
 *     keywords: [{ q, savedAt }]
 *   }
 *
 * 정적 export에서는 서버 렌더 시점에 localStorage 가 없으므로, 이 모듈은
 * 반드시 클라이언트 컴포넌트의 useEffect 이후에만 호출한다(useBookmarks 훅).
 */

export const BOOKMARK_KEY = "op.bookmarks.v1";
export const BOOKMARK_EVENT = "op:bookmarks-changed";

const EMPTY = { members: [], keywords: [] };

function emptyBookmarks() {
  return { members: [], keywords: [] };
}

function hasWindow() {
  return typeof window !== "undefined";
}

/** 키워드 비교용 정규화: 앞뒤 공백 제거, 연속 공백 축약, 소문자. */
export function normalizeKeyword(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function keywordKey(value) {
  return normalizeKeyword(value).toLowerCase();
}

function normalizeMember(raw) {
  if (!raw || typeof raw !== "object") return null;
  const mona_cd = String(raw.mona_cd ?? "").trim();
  if (!mona_cd) return null;
  return {
    mona_cd,
    hg_nm: String(raw.hg_nm ?? "").trim(),
    poly_nm: String(raw.poly_nm ?? "").trim(),
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
  };
}

/**
 * 저장된 원본(JSON 문자열 또는 객체)을 안전한 형태로 바꾼다.
 * 알 수 없는 필드는 버리고, 중복은 첫 항목만 남긴다.
 */
export function normalizeBookmarks(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return emptyBookmarks();
    }
  }
  if (!parsed || typeof parsed !== "object") return emptyBookmarks();

  const members = [];
  const seenMembers = new Set();
  for (const item of Array.isArray(parsed.members) ? parsed.members : []) {
    const member = normalizeMember(item);
    if (!member || seenMembers.has(member.mona_cd)) continue;
    seenMembers.add(member.mona_cd);
    members.push(member);
  }

  const keywords = [];
  const seenKeywords = new Set();
  for (const item of Array.isArray(parsed.keywords) ? parsed.keywords : []) {
    const value = typeof item === "string" ? item : item?.q;
    const q = normalizeKeyword(value);
    const key = keywordKey(q);
    if (!q || seenKeywords.has(key)) continue;
    seenKeywords.add(key);
    keywords.push({
      q,
      savedAt: typeof item?.savedAt === "string" ? item.savedAt : "",
    });
  }

  return { members, keywords };
}

/** localStorage 에서 읽는다. 브라우저 밖(서버)에서는 빈 북마크. */
export function readBookmarks() {
  if (!hasWindow()) return emptyBookmarks();
  try {
    return normalizeBookmarks(window.localStorage.getItem(BOOKMARK_KEY));
  } catch {
    return emptyBookmarks();
  }
}

/**
 * 저장하고 같은 탭의 다른 컴포넌트(헤더 배지 등)에 즉시 알린다.
 * storage 이벤트는 다른 탭에서만 발생하므로 커스텀 이벤트를 함께 보낸다.
 */
export function writeBookmarks(next) {
  if (!hasWindow()) return emptyBookmarks();
  const value = normalizeBookmarks(next);
  try {
    window.localStorage.setItem(BOOKMARK_KEY, JSON.stringify(value));
  } catch {
    // 저장 공간이 가득 찼거나 시크릿 모드에서 막힌 경우 — 조용히 넘어간다.
  }
  window.dispatchEvent(new CustomEvent(BOOKMARK_EVENT, { detail: value }));
  return value;
}

export function bookmarkCount(bookmarks) {
  const value = bookmarks ?? EMPTY;
  return (value.members?.length ?? 0) + (value.keywords?.length ?? 0);
}

export function isMemberBookmarked(bookmarks, mona_cd) {
  if (!mona_cd) return false;
  return (bookmarks?.members ?? []).some((m) => m.mona_cd === String(mona_cd));
}

export function isKeywordBookmarked(bookmarks, keyword) {
  const key = keywordKey(keyword);
  if (!key) return false;
  return (bookmarks?.keywords ?? []).some((k) => keywordKey(k.q) === key);
}

/** 관심 의원 저장/해제. 저장했으면 true, 해제했으면 false. */
export function toggleMemberBookmark(member) {
  const current = readBookmarks();
  const target = normalizeMember(member);
  if (!target) return false;
  const exists = current.members.some((m) => m.mona_cd === target.mona_cd);
  const members = exists
    ? current.members.filter((m) => m.mona_cd !== target.mona_cd)
    : [{ ...target, savedAt: new Date().toISOString() }, ...current.members];
  writeBookmarks({ ...current, members });
  return !exists;
}

/** 키워드 저장/해제. 저장했으면 true, 해제했으면 false. */
export function toggleKeywordBookmark(keyword) {
  const q = normalizeKeyword(keyword);
  if (!q) return false;
  const current = readBookmarks();
  const key = keywordKey(q);
  const exists = current.keywords.some((k) => keywordKey(k.q) === key);
  const keywords = exists
    ? current.keywords.filter((k) => keywordKey(k.q) !== key)
    : [{ q, savedAt: new Date().toISOString() }, ...current.keywords];
  writeBookmarks({ ...current, keywords });
  return !exists;
}

export function removeMemberBookmark(mona_cd) {
  const current = readBookmarks();
  writeBookmarks({
    ...current,
    members: current.members.filter((m) => m.mona_cd !== String(mona_cd)),
  });
}

export function removeKeywordBookmark(keyword) {
  const key = keywordKey(keyword);
  const current = readBookmarks();
  writeBookmarks({
    ...current,
    keywords: current.keywords.filter((k) => keywordKey(k.q) !== key),
  });
}

export function clearBookmarks() {
  writeBookmarks(emptyBookmarks());
}

/**
 * 같은 탭(커스텀 이벤트)과 다른 탭(storage 이벤트)의 변경을 모두 구독한다.
 * 반환값은 해제 함수.
 */
export function subscribeBookmarks(onChange) {
  if (!hasWindow()) return () => {};
  const handleCustom = (event) => {
    onChange(normalizeBookmarks(event?.detail));
  };
  const handleStorage = (event) => {
    if (event.key && event.key !== BOOKMARK_KEY) return;
    onChange(readBookmarks());
  };
  window.addEventListener(BOOKMARK_EVENT, handleCustom);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(BOOKMARK_EVENT, handleCustom);
    window.removeEventListener("storage", handleStorage);
  };
}

/**
 * 법안이 키워드와 맞는지: 태그·제목·한 줄 요약에서 부분 일치(대소문자 무시).
 */
export function billMatchesKeyword(bill, keyword) {
  const key = keywordKey(keyword);
  if (!key || !bill) return false;
  const haystack = [
    bill.bill_name,
    bill.one_line_summary,
    ...(Array.isArray(bill.tags) ? bill.tags : []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(key);
}

/** 저장한 키워드 중 하나라도 맞는 법안만 남긴다. */
export function filterBillsByKeywords(bills, keywords) {
  const keys = (keywords ?? []).map((k) => keywordKey(k.q ?? k)).filter(Boolean);
  if (keys.length === 0) return [];
  return (bills ?? []).filter((bill) =>
    keys.some((key) => {
      const haystack = [
        bill.bill_name,
        bill.one_line_summary,
        ...(Array.isArray(bill.tags) ? bill.tags : []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(key);
    }),
  );
}
