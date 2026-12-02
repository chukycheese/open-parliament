"use client";

import { useState } from "react";
import useBookmarks from "./useBookmarks";
import { isMemberBookmarked, toggleMemberBookmark } from "@/lib/bookmarks";

/**
 * 의원 상세(/members/[id]/)의 "관심 의원" 저장 토글.
 * 첫 렌더는 저장 전 상태로 그리고, localStorage 는 마운트 후에 읽는다.
 */
export default function MemberBookmarkButton({ member }) {
  const bookmarks = useBookmarks();
  const saved = bookmarks ? isMemberBookmarked(bookmarks, member.mona_cd) : false;
  const [announce, setAnnounce] = useState("");

  function handleClick() {
    const nowSaved = toggleMemberBookmark({
      mona_cd: member.mona_cd,
      hg_nm: member.hg_nm,
      poly_nm: member.poly_nm,
    });
    setAnnounce(
      nowSaved
        ? `${member.hg_nm} 의원을 관심 의원으로 저장했습니다.`
        : `${member.hg_nm} 의원을 관심 의원에서 해제했습니다.`,
    );
  }

  return (
    <div className="bookmark-cta">
      <button
        type="button"
        className={`bookmark-toggle${saved ? " is-saved" : ""}`}
        aria-pressed={saved}
        onClick={handleClick}
      >
        <span aria-hidden="true">{saved ? "★" : "☆"}</span>
        {saved ? "관심 의원 저장됨" : "관심 의원 저장"}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
