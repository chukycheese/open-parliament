"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BOOKMARKS_CHANGED_EVENT,
  has,
  toggle,
} from "@/lib/bookmarks";

/**
 * 법안 북마크(즐겨찾기) 토글 버튼.
 * 채워진 별(★) = 북마크됨, 빈 별(☆) = 북마크 안 됨.
 *
 * SSR 안전: 서버 렌더링에서는 항상 빈 별로 렌더하고,
 * 클라이언트 마운트 후 useEffect에서 localStorage 상태로 동기화한다.
 */
export default function BookmarkButton({ billId, className = "", label }) {
  const [bookmarked, setBookmarked] = useState(false);
  const [mounted, setMounted] = useState(false);

  const sync = useCallback(() => {
    setBookmarked(has(billId));
  }, [billId]);

  useEffect(() => {
    setMounted(true);
    sync();
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [sync]);

  const onClick = useCallback(
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      setBookmarked(toggle(billId));
    },
    [billId],
  );

  const stateLabel = bookmarked ? "북마크 해제" : "북마크 추가";

  return (
    <button
      type="button"
      className={`bookmark-button ${bookmarked ? "is-bookmarked" : ""} ${className}`.trim()}
      aria-pressed={mounted ? bookmarked : false}
      aria-label={label ? `${label} ${stateLabel}` : stateLabel}
      title={stateLabel}
      onClick={onClick}
    >
      <span aria-hidden="true">{bookmarked ? "★" : "☆"}</span>
    </button>
  );
}
