"use client";

import { useState } from "react";
import useBookmarks from "./useBookmarks";
import { isKeywordBookmarked, toggleKeywordBookmark } from "@/lib/bookmarks";

/**
 * 법안 tags[] 키워드 저장 토글 (법안 목록·법안 상세 공용).
 * 태그를 누르면 /bookmarks 의 키워드로 저장되고, 다시 누르면 해제된다.
 */
export default function TagBookmarkList({ tags }) {
  const bookmarks = useBookmarks();
  const [announce, setAnnounce] = useState("");
  if (!Array.isArray(tags) || tags.length === 0) return null;

  function handleClick(tag) {
    const nowSaved = toggleKeywordBookmark(tag);
    setAnnounce(
      nowSaved ? `키워드 "${tag}"를 저장했습니다.` : `키워드 "${tag}" 저장을 해제했습니다.`,
    );
  }

  return (
    <>
      <div className="tags">
        {tags.map((tag) => {
          const saved = bookmarks ? isKeywordBookmarked(bookmarks, tag) : false;
          return (
            <button
              type="button"
              key={tag}
              className={`tag tag-button${saved ? " is-saved" : ""}`}
              aria-pressed={saved}
              onClick={() => handleClick(tag)}
              title={saved ? "이 키워드 저장 해제" : "이 키워드를 저장"}
            >
              {tag}
              <span className="tag-mark" aria-hidden="true">
                {saved ? "★" : "+"}
              </span>
            </button>
          );
        })}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </>
  );
}
