// localStorage 기반 법안 북마크(즐겨찾기) 스토어.
// 서버(SSR)에서는 window가 없으므로 모든 접근을 가드하고, 서버에서는 빈 목록으로 동작한다.
// 클라이언트 컴포넌트에서는 useEffect 안에서 호출해 hydration 불일치를 피한다.

export const BOOKMARKS_STORAGE_KEY = "open-parliament-bookmarks";

// 북마크 변경 시 같은 탭의 다른 컴포넌트에 알리는 커스텀 이벤트.
// (탭 간 동기화는 브라우저 기본 "storage" 이벤트를 사용한다.)
export const BOOKMARKS_CHANGED_EVENT = "open-parliament:bookmarks-changed";

function canUseStorage() {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
}

function readBookmarks() {
  if (!canUseStorage()) return [];
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === "string");
  } catch {
    return [];
  }
}

function writeBookmarks(ids) {
  if (!canUseStorage()) return;
  try {
    window.localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // 저장 실패(용량 초과, 프라이빗 모드 등)는 조용히 무시한다.
  }
  emitChange();
}

function emitChange() {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT));
  } catch {
    // CustomEvent 미지원 환경 방어
  }
}

/** 북마크된 법안 ID 목록을 반환한다 (저장 순서). */
export function list() {
  return readBookmarks();
}

/** 해당 법안이 북마크되어 있는지 여부. */
export function has(billId) {
  if (!billId) return false;
  return readBookmarks().includes(billId);
}

/** 법안 북마크 추가. 이미 있으면 아무것도 하지 않는다. */
export function add(billId) {
  if (!billId || typeof billId !== "string") return list();
  const ids = readBookmarks();
  if (ids.includes(billId)) return ids;
  const next = [...ids, billId];
  writeBookmarks(next);
  return next;
}

/** 법안 북마크 해제. 없으면 아무것도 하지 않는다. */
export function remove(billId) {
  if (!billId) return list();
  const ids = readBookmarks();
  if (!ids.includes(billId)) return ids;
  const next = ids.filter((id) => id !== billId);
  writeBookmarks(next);
  return next;
}

/** 추가/해제 토글. 토글 후 북마크 여부를 반환한다. */
export function toggle(billId) {
  if (has(billId)) {
    remove(billId);
    return false;
  }
  add(billId);
  return true;
}

/** 북마크 전체 삭제. */
export function clear() {
  writeBookmarks([]);
  return [];
}
