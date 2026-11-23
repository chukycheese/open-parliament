import Link from "next/link";

export default function SiteHeader() {
  return (
    <header className="site-header">
      <div className="shell">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ◱
          </span>
          <span>국회 법안 브리프</span>
        </Link>
        <nav className="site-nav" aria-label="주요 메뉴">
          <Link href="/">법안</Link>
          <Link href="/votes">표결</Link>
          <Link href="/members">의원</Link>
        </nav>
        <span className="brand-sub">22대 국회</span>
      </div>
    </header>
  );
}
