"use client";

import { useEffect, useState } from "react";
import { readBookmarks, subscribeBookmarks } from "@/lib/bookmarks";

/**
 * localStorage 북마크를 구독한다.
 *
 * 정적 export에서는 서버 렌더 시점에 localStorage 가 없다. 첫 렌더는 항상
 * null("아직 모름")이고, useEffect 이후에 실제 값을 넣어 hydration mismatch 를
 * 피한다. 그래서 화면에서는 bookmarks === null 을 "불러오는 중"으로 다룬다.
 */
export default function useBookmarks() {
  const [bookmarks, setBookmarks] = useState(null);

  useEffect(() => {
    setBookmarks(readBookmarks());
    return subscribeBookmarks((next) => setBookmarks(next));
  }, []);

  return bookmarks;
}
