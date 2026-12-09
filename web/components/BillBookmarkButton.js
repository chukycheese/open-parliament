"use client";

import { useState } from "react";
import useBookmarks from "./useBookmarks";
import { isBillBookmarked, toggleBillBookmark } from "@/lib/bookmarks";

/**
 * 개별 법안 저장 토글 (법안 목록·법안 상세 공용, CKCZ-79).
 *
 * 첫 렌더는 저장 전 상태로 그리고, localStorage 는 마운트 후에 읽는다
 * (useBookmarks 가 null → 실제 값으로 바꿔 hydration mismatch 를 피한다).
 */
export default function BillBookmarkButton({
  bill,
  staticDetail = false,
  noticeState,
  hasAlt,
  className = "",
}) {
  const bookmarks = useBookmarks();
  const [announce, setAnnounce] = useState("");
  const saved = bookmarks ? isBillBookmarked(bookmarks, bill?.bill_id) : false;

  if (!bill?.bill_id) return null;

  function handleClick() {
    const nowSaved = toggleBillBookmark(bill, {
      staticDetail,
      noticeState,
      hasAlt,
    });
    setAnnounce(
      nowSaved
        ? `"${bill.bill_name || "법안"}"을 저장한 법안에 추가했습니다.`
        : `"${bill.bill_name || "법안"}"을 저장한 법안에서 해제했습니다.`,
    );
  }

  return (
    <>
      <button
        type="button"
        className={`bookmark-toggle bookmark-toggle-sm${saved ? " is-saved" : ""}${
          className ? ` ${className}` : ""
        }`}
        aria-pressed={saved}
        aria-label={
          saved
            ? `${bill.bill_name || "이 법안"} 저장 해제`
            : `${bill.bill_name || "이 법안"} 저장`
        }
        title={saved ? "저장한 법안에서 해제" : "이 법안을 저장"}
        onClick={handleClick}
      >
        <span aria-hidden="true">{saved ? "★" : "☆"}</span>
        {saved ? "저장한 법안" : "이 법안 저장"}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </>
  );
}
