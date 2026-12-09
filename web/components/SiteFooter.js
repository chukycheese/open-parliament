import { NAV_AXES } from "@/lib/navigation.mjs";
import { SITE_TITLE } from "@/lib/seo";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell">
        <nav className="footer-nav-grid" aria-label="하단 전체 메뉴">
          {NAV_AXES.map((axis) => (
            <div key={axis.id} className="footer-nav-group">
              <h2 className="footer-nav-heading">
                <a href={axis.defaultHref}>{axis.label}</a>
              </h2>
              <ul className="footer-nav-list">
                {axis.items.map((item) => (
                  <li key={item.href}>
                    <a href={item.href}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="footer-meta">
          <span>{SITE_TITLE}</span>
          <span>요약은 AI 보조 결과이며, 최종 판단은 원문을 확인하세요.</span>
          <span className="footer-meta-links">
            <a href="/bookmarks/">북마크</a>
            <a href="/feed.xml" className="footer-rss" type="application/rss+xml">
              RSS 구독
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
