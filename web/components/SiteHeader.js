"use client";

import { useCallback, useEffect, useState } from "react";
import { Moon, Search, Sun } from "lucide-react";
import GlobalSearchModal from "./GlobalSearchModal";
import useBookmarks from "./useBookmarks";
import { bookmarkCount } from "@/lib/bookmarks";
import { SITE_TITLE } from "@/lib/seo";
import {
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  computeNextTheme,
  readStoredTheme,
  resolveTheme,
  writeStoredTheme,
} from "@/lib/theme";

// 브랜드 마크 — 국회의사당 청록색 돔 (public/icon.svg 와 같은 도형)
function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" role="presentation" focusable="false">
        <rect width="64" height="64" rx="14" fill="#1c1917" />
        <path d="M 21 23 C 21 12 43 12 43 23 Z" fill="#10b981" />
        <rect x="19.5" y="23" width="25" height="2.5" rx="0.5" fill="#10b981" />
        <rect x="11" y="25.5" width="42" height="4" rx="1" fill="#fafaf9" />
        <rect x="14" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="20.5" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="27" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="33.5" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="40" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="46.5" y="29.5" width="3.5" height="14.5" rx="0.5" fill="#fafaf9" />
        <rect x="11" y="44" width="42" height="3" rx="0.5" fill="#fafaf9" />
        <rect x="8.5" y="47" width="47" height="4" rx="1" fill="#fafaf9" />
      </svg>
    </span>
  );
}

export default function SiteHeader() {
  const [theme, setTheme] = useState("light");
  const [searchOpen, setSearchOpen] = useState(false);
  const bookmarks = useBookmarks();
  const handleCloseSearch = useCallback(() => setSearchOpen(false), []);
  const handleToggleSearch = useCallback(() => setSearchOpen((prev) => !prev), []);
  // localStorage 는 마운트 후에만 읽으므로, 서버 렌더와 첫 클라이언트 렌더는
  // 항상 배지 없음(count 0)으로 같다 → hydration mismatch 없음.
  const savedCount = bookmarks ? bookmarkCount(bookmarks) : 0;
  const badgeCount = savedCount > 99 ? "99+" : String(savedCount);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const syncFromEnv = () => {
      const stored = readStoredTheme();
      applyThemeToDocument(stored);
      setTheme(resolveTheme(stored, mediaQuery.matches));
    };

    syncFromEnv();

    const handleMediaChange = (event) => {
      const stored = readStoredTheme();
      if (!stored) {
        applyThemeToDocument(null);
        setTheme(resolveTheme(null, event.matches));
      }
    };

    const handleStorage = (event) => {
      if (event.key === null || event.key === THEME_STORAGE_KEY) {
        syncFromEnv();
      }
    };

    mediaQuery.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      mediaQuery.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  function toggleTheme() {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = computeNextTheme(readStoredTheme(), prefersDark);
    writeStoredTheme(next.stored);
    applyThemeToDocument(next.stored);
    setTheme(next.resolved);
  }

  return (
    <header className="site-header">
      <div className="shell">
        <a href="/" className="brand">
          <BrandMark />
          <span className="brand-text">{SITE_TITLE}</span>
        </a>
        <nav className="site-nav" aria-label="주요 메뉴">
          <a href="/">법안</a>
          <a href="/petitions/">청원</a>
          <a href="/votes/">표결</a>
          <a href="/budget/">예산</a>
          <a href="/members/">의원</a>
          <a href="/sessions/">회기</a>
          <a href="/seminars/">행사</a>
          <a href="/trials/">재판</a>
          <a href="/stats/">통계</a>
        </nav>
        <button
          type="button"
          className="header-search-btn"
          onClick={() => setSearchOpen(true)}
          aria-label="빠른 검색 (Cmd/Ctrl+K)"
          title="빠른 검색 (Cmd/Ctrl+K)"
        >
          <Search size={15} aria-hidden="true" />
          <kbd className="header-search-kbd" aria-hidden="true">
            ⌘K
          </kbd>
        </button>
        <a
          href="/bookmarks/"
          className="bookmark-link"
          aria-label={`북마크 ${savedCount}개`}
          title="저장한 법안·관심 의원·키워드 북마크"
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
          aria-pressed={theme === "dark"}
          aria-label={theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환"}
          title={theme === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환"}
        >
          {theme === "dark" ? (
            <Sun size={16} aria-hidden="true" />
          ) : (
            <Moon size={16} aria-hidden="true" />
          )}
        </button>
        <span className="brand-sub">22대 국회</span>
      </div>
      <GlobalSearchModal
        open={searchOpen}
        onClose={handleCloseSearch}
        onToggle={handleToggleSearch}
      />
    </header>
  );
}
