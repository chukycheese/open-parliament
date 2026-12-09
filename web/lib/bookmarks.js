/**
 * 관심 의원·키워드·법안 북마크 저장소 (이슈 #4, CKCZ-79)
 *
 * 서버·로그인 없이 브라우저 localStorage 만 쓴다. 스키마가 바뀔 수 있으니
 * 키에 버전(op.bookmarks.v1)을 붙이고, 읽을 때 항상 형태를 검증한다.
 *
 * 저장 형태 (v1 — bills 는 나중에 추가된 선택 필드라 기존 저장분과 호환된다)
 *   {
 *     members:  [{ mona_cd, hg_nm, poly_nm, savedAt }],
 *     keywords: [{ q, savedAt }],
 *     bills:    [{ bill_id, bill_name, proposer, ..., s, savedAt }]
 *   }
 *
 * 정적 export에서는 서버 렌더 시점에 localStorage 가 없으므로, 이 모듈은
 * 반드시 클라이언트 컴포넌트의 useEffect 이후에만 호출한다(useBookmarks 훅).
 */

import { procStatusGroup } from "./billStatus.mjs";

export const BOOKMARK_KEY = "op.bookmarks.v1";
export const BOOKMARK_EVENT = "op:bookmarks-changed";

const EMPTY = { members: [], keywords: [], bills: [] };

function emptyBookmarks() {
  return { members: [], keywords: [], bills: [] };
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

export function normalizeNoticeState(value) {
  const s = String(value ?? "").trim();
  if (s === "ongoing" || s === "closed" || s === "none") return s;
  return "";
}

export function isOngoingNoticeEntry(notice) {
  if (!notice || typeof notice !== "object") return false;
  const status = String(notice.status ?? notice.state ?? "").trim();
  if (status === "closed" || status === "none") return false;
  if (status === "ongoing") return true;
  return Boolean(notice.end_date || notice.start_date || notice.bill_no);
}

/**
 * 법안 북마크는 목록을 그리기에 충분한 스냅샷만 저장한다. bill_id 만 있으면
 * 되고, 나머지 표시용 필드는 없으면 빈 문자열로 둔다.
 * 기존 저장분(saved_* 필드 없음)도 proc_result 기준으로 자연스럽게 보완한다.
 */
function normalizeBillBookmark(raw) {
  if (!raw || typeof raw !== "object") return null;
  const bill_id = String(raw.bill_id ?? "").trim();
  if (!bill_id) return null;
  const proc_result = String(raw.proc_result ?? "").trim();
  const saved_proc_result =
    raw.saved_proc_result !== undefined && raw.saved_proc_result !== null
      ? String(raw.saved_proc_result).trim()
      : proc_result;
  const saved_notice_state = normalizeNoticeState(raw.saved_notice_state);
  const saved_has_alt =
    raw.saved_has_alt !== undefined && raw.saved_has_alt !== null
      ? Boolean(raw.saved_has_alt)
      : procStatusGroup(proc_result).key === "alternative";
  return {
    bill_id,
    bill_name: String(raw.bill_name ?? "").trim(),
    bill_no: String(raw.bill_no ?? "").trim(),
    proposer: String(raw.proposer ?? "").trim(),
    proposer_party: String(raw.proposer_party ?? "").trim(),
    committee: String(raw.committee ?? "").trim(),
    propose_date: String(raw.propose_date ?? "").trim(),
    proc_result,
    proc_dt: String(raw.proc_dt ?? "").trim(),
    one_line_summary: String(raw.one_line_summary ?? "").trim(),
    // 정적 상세 페이지(/bills/[id]/)가 있는 법안인지. 없으면 /bills/view/ 로 보낸다.
    s: raw.s === 1 || raw.s === true ? 1 : 0,
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
    saved_proc_result,
    saved_notice_state,
    saved_has_alt,
  };
}

/**
 * 법안 목록 항목(색인 엔트리)이나 상세 법안을 저장용 스냅샷으로 바꾼다.
 * `staticDetail` 은 정적 상세 페이지에서 저장할 때 true 로 넘긴다.
 */
export function toBookmarkEntry(
  bill,
  { staticDetail = false, noticeState, hasAlt } = {},
) {
  if (!bill || typeof bill !== "object") return null;
  return normalizeBillBookmark({
    ...bill,
    s: staticDetail || bill.s === 1 || bill.s === true ? 1 : 0,
    saved_notice_state:
      noticeState !== undefined ? noticeState : bill.saved_notice_state,
    saved_has_alt: hasAlt !== undefined ? Boolean(hasAlt) : bill.saved_has_alt,
  });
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

  // bills 필드가 없는 기존 저장분(의원·키워드만)도 그대로 읽힌다.
  const bills = [];
  const seenBills = new Set();
  for (const item of Array.isArray(parsed.bills) ? parsed.bills : []) {
    const bill = normalizeBillBookmark(item);
    if (!bill || seenBills.has(bill.bill_id)) continue;
    seenBills.add(bill.bill_id);
    bills.push(bill);
  }

  return { members, keywords, bills };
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
  return (
    (value.members?.length ?? 0) +
    (value.keywords?.length ?? 0) +
    (value.bills?.length ?? 0)
  );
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

export function isBillBookmarked(bookmarks, billId) {
  const id = String(billId ?? "").trim();
  if (!id) return false;
  return (bookmarks?.bills ?? []).some((b) => b.bill_id === id);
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

/**
 * 개별 법안 저장/해제. 저장했으면 true, 해제했으면 false.
 * `options.staticDetail` 은 정적 상세 페이지에서 저장할 때 넘긴다.
 */
export function toggleBillBookmark(bill, options = {}) {
  const target = toBookmarkEntry(bill, options);
  if (!target) return false;
  const current = readBookmarks();
  const exists = current.bills.some((b) => b.bill_id === target.bill_id);
  const bills = exists
    ? current.bills.filter((b) => b.bill_id !== target.bill_id)
    : [{ ...target, savedAt: new Date().toISOString() }, ...current.bills];
  writeBookmarks({ ...current, bills });
  return !exists;
}

export function removeBillBookmark(billId) {
  const id = String(billId ?? "").trim();
  if (!id) return;
  const current = readBookmarks();
  writeBookmarks({
    ...current,
    bills: current.bills.filter((b) => b.bill_id !== id),
  });
}

/**
 * 저장한 법안의 변동 확인 시 기준 스냅샷을 최신 상태로 갱신한다.
 */
export function acknowledgeBillChanges(
  billId,
  { latestBill = null, latestNotice = null, hasAlt } = {},
) {
  const id = String(billId ?? "").trim();
  if (!id) return null;
  const current = readBookmarks();
  let updatedEntry = null;
  const bills = current.bills.map((entry) => {
    if (entry.bill_id !== id) return entry;
    const nextProcResult =
      latestBill && typeof latestBill === "object"
        ? String(latestBill.proc_result ?? "").trim()
        : entry.saved_proc_result;
    const nextProcDt =
      latestBill && typeof latestBill === "object"
        ? String(latestBill.proc_dt ?? "").trim()
        : entry.proc_dt;
    const nextCommittee =
      latestBill && typeof latestBill === "object" && latestBill.committee
        ? String(latestBill.committee).trim()
        : entry.committee;
    const nextNoticeState = isOngoingNoticeEntry(latestNotice)
      ? "ongoing"
      : entry.saved_notice_state === "ongoing" || entry.saved_notice_state === "closed"
        ? "closed"
        : "none";
    const nextHasAlt =
      hasAlt !== undefined
        ? Boolean(hasAlt)
        : entry.saved_has_alt || procStatusGroup(nextProcResult).key === "alternative";

    updatedEntry = normalizeBillBookmark({
      ...entry,
      committee: nextCommittee,
      proc_result: nextProcResult,
      proc_dt: nextProcDt,
      saved_proc_result: nextProcResult,
      saved_notice_state: nextNoticeState,
      saved_has_alt: nextHasAlt,
    });
    return updatedEntry;
  });
  if (!updatedEntry) return null;
  writeBookmarks({ ...current, bills });
  return updatedEntry;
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
