"use client";

import { useEffect, useState } from "react";
import useBookmarks from "./useBookmarks";
import { bookmarkCount } from "@/lib/bookmarks";

export default function SiteHeader() {
  const [theme, setTheme] = useState("light");
  const bookmarks = useBookmarks();
  // localStorage 는 마운트 후에만 읽으므로, 서버 렌더와 첫 클라이언트 렌더는
  // 항상 배지 없음(count 0)으로 같다 → hydration mismatch 없음.
  const savedCount = bookmarks ? bookmarkCount(bookmarks) : 0;
  const badgeCount = savedCount > 99 ? "99+" : String(savedCount);

  useEffect(() => {
    const stored = localStorage.getItem("theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = stored || (prefersDark ? "dark" : "light");
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("theme", next);
  }

  return (
    <header className="site-header">
      <div className="shell">
        <a href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ◱
          </span>
          <span className="brand-text">국회 법안 브리프</span>
        </a>
        <nav className="site-nav" aria-label="주요 메뉴">
          <a href="/">법안</a>
          <a href="/votes">표결</a>
          <a href="/members">의원</a>
          <a href="/trials">재판</a>
          <a href="/stats">통계</a>
        </nav>
        <a
          href="/bookmarks/"
          className="bookmark-link"
          aria-label={`북마크 ${savedCount}개`}
          title="관심 의원·키워드 북마크"
        >
          <span className="bookmark-link-icon" aria-hidden="true">
            ★
          </span>
          <span className="bookmark-link-label">북마크</span>
          {savedCount > 0 ? (
            <span className="bookmark-count" aria-hidden="true">
              {badgeCount}
            </span>
          ) : null}
        </a>
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환"}
        >
          {theme === "dark" ? "☀️" : "🌙"}
        </button>
        <span className="brand-sub">22대 국회</span>
      </div>
    </header>
  );
}
