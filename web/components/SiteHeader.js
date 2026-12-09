"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, Moon, Search, Sun, X } from "lucide-react";
import GlobalSearchModal from "./GlobalSearchModal";
import useBookmarks from "./useBookmarks";
import { bookmarkCount } from "@/lib/bookmarks";
import {
  NAV_AXES,
  getActiveNavAxis,
  getActiveNavItemHref,
  getNavAxisById,
} from "@/lib/navigation.mjs";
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
  const pathname = usePathname();
  const [theme, setTheme] = useState("light");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef(null);
  const bookmarks = useBookmarks();

  const handleCloseSearch = useCallback(() => setSearchOpen(false), []);
  const handleToggleSearch = useCallback(() => setSearchOpen((prev) => !prev), []);

  // localStorage 는 마운트 후에만 읽으므로, 서버 렌더와 첫 클라이언트 렌더는
  // 항상 배지 없음(count 0)으로 같다 → hydration mismatch 없음.
  const savedCount = bookmarks ? bookmarkCount(bookmarks) : 0;
  const badgeCount = savedCount > 99 ? "99+" : String(savedCount);

  const activeAxisId = getActiveNavAxis(pathname);
  const activeAxis = getNavAxisById(activeAxisId);
  const activeItemHref = getActiveNavItemHref(pathname);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    const handlePointerDown = (event) => {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [menuOpen]);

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
    <header className="site-header" ref={headerRef}>
      <div className="site-header-main">
        <div className="shell">
          <a href="/" className="brand">
            <BrandMark />
            <span className="brand-text">{SITE_TITLE}</span>
          </a>
          <span className="brand-sub">22대 국회</span>
          <nav className="site-nav" aria-label="주요 메뉴">
            {NAV_AXES.map((axis) => {
              const isActive = axis.id === activeAxisId;
              const ariaCurrent = isActive
                ? activeItemHref === axis.defaultHref
                  ? "page"
                  : "true"
                : undefined;
              return (
                <a
                  key={axis.id}
                  href={axis.defaultHref}
                  className={`site-nav-link${isActive ? " is-active" : ""}`}
                  aria-current={ariaCurrent}
                >
                  {axis.label}
                </a>
              );
            })}
          </nav>
          <div className="header-actions">
            <button
              type="button"
              className="header-search-btn"
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen(true);
              }}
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
            <button
              type="button"
              className={`nav-menu-toggle${menuOpen ? " is-open" : ""}`}
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-controls="site-nav-drawer"
              aria-label={menuOpen ? "전체 메뉴 닫기" : "전체 메뉴 열기"}
              title={menuOpen ? "전체 메뉴 닫기" : "전체 메뉴 열기"}
            >
              {menuOpen ? (
                <X size={16} aria-hidden="true" />
              ) : (
                <Menu size={16} aria-hidden="true" />
              )}
              <span className="nav-menu-toggle-label">메뉴</span>
            </button>
          </div>
        </div>
      </div>

      {activeAxis ? (
        <nav className="site-subnav" aria-label={`${activeAxis.label} 하위 메뉴`}>
          <div className="shell site-subnav-inner">
            <span className="site-subnav-axis">{activeAxis.label}</span>
            <div className="site-subnav-links">
              {activeAxis.items.map((item) => {
                const isItemActive = item.href === activeItemHref;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    className={`site-subnav-link${isItemActive ? " is-active" : ""}`}
                    aria-current={isItemActive ? "page" : undefined}
                  >
                    {item.label}
                  </a>
                );
              })}
            </div>
          </div>
        </nav>
      ) : null}

      {menuOpen ? (
        <nav
          id="site-nav-drawer"
          className="site-nav-drawer"
          aria-label="전체 메뉴"
        >
          <div className="shell">
            <div className="site-nav-drawer-grid">
              {NAV_AXES.map((axis) => {
                const isAxisActive = axis.id === activeAxisId;
                return (
                  <div
                    key={axis.id}
                    className={`site-nav-drawer-group${isAxisActive ? " is-active" : ""}`}
                  >
                    <a
                      href={axis.defaultHref}
                      className="site-nav-drawer-heading"
                      onClick={() => setMenuOpen(false)}
                    >
                      {axis.label}
                    </a>
                    <ul className="site-nav-drawer-list">
                      {axis.items.map((item) => {
                        const isItemActive = item.href === activeItemHref;
                        return (
                          <li key={item.href}>
                            <a
                              href={item.href}
                              className={`site-nav-drawer-link${isItemActive ? " is-active" : ""}`}
                              aria-current={isItemActive ? "page" : undefined}
                              onClick={() => setMenuOpen(false)}
                            >
                              {item.label}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
            <div className="site-nav-drawer-footer">
              <a href="/" onClick={() => setMenuOpen(false)}>
                홈
              </a>
              <a href="/bookmarks/" onClick={() => setMenuOpen(false)}>
                북마크{savedCount > 0 ? ` (${badgeCount})` : ""}
              </a>
            </div>
          </div>
        </nav>
      ) : null}

      <GlobalSearchModal
        open={searchOpen}
        onClose={handleCloseSearch}
        onToggle={handleToggleSearch}
      />
    </header>
  );
}
