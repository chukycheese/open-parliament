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
        <span className="brand-sub">22대 국회</span>
      </div>
    </header>
  );
}
