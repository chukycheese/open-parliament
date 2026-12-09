"use client";

import { useState } from "react";
import useBookmarks from "./useBookmarks";
import { isKeywordBookmarked, toggleKeywordBookmark } from "@/lib/bookmarks";
import { buildBillsFilterHref } from "@/lib/urlFilters.mjs";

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
          const queryText = String(tag).replace(/^#/, "");
          return (
            <span
              key={tag}
              className={`tag-pill${saved ? " is-saved" : ""}`}
            >
              <a
                href={buildBillsFilterHref({ q: queryText })}
                className="tag-link"
                title={`"${queryText}" 관련 법안 검색`}
              >
                {tag}
              </a>
              <button
                type="button"
                className="tag-bookmark-btn"
                aria-pressed={saved}
                aria-label={saved ? `${tag} 키워드 북마크 해제` : `${tag} 키워드 북마크`}
                onClick={() => handleClick(tag)}
                title={saved ? "이 키워드 저장 해제" : "이 키워드를 저장"}
              >
                <span className="tag-mark" aria-hidden="true">
                  {saved ? "★" : "+"}
                </span>
              </button>
            </span>
          );
        })}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
    </>
  );
}
