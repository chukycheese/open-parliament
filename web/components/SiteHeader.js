"use client";

import { useEffect, useState } from "react";

export default function SiteHeader() {
  const [theme, setTheme] = useState("light");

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
          <span>국회 법안 브리프</span>
        </a>
        <nav className="site-nav" aria-label="주요 메뉴">
          <a href="/">법안</a>
          <a href="/votes">표결</a>
          <a href="/members">의원</a>
          <a href="/trials">재판</a>
          <a href="/stats">통계</a>
        </nav>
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
