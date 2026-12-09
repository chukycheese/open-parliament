import { SITE_TITLE } from "@/lib/seo";

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="shell">
        <span>{SITE_TITLE}</span>
        <span>
          요약은 AI 보조 결과이며, 최종 판단은 원문을 확인하세요.
        </span>
        <a href="/feed.xml" className="footer-rss" type="application/rss+xml">
          RSS 구독
        </a>
      </div>
    </footer>
  );
}
