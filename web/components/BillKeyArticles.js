"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import CitationCopyButton from "@/components/CitationCopyButton";
import { buildArticleShareUrl, normalizeKeyArticles } from "@/lib/billArticles.mjs";
import { SITE_URL } from "@/lib/seo";

/**
 * 법안 원문 핵심·쟁점 조문 발췌 블록 (#144).
 * 네이티브 <details> 기반으로 브라우저 Ctrl+F 찾기·접근성·URL 해시(#art-N) 딥링크를 지원한다.
 */
export default function BillKeyArticles({
  billId,
  articles = [],
  staticDetail = false,
}) {
  const items = useMemo(() => normalizeKeyArticles(articles), [articles]);
  const [targetedId, setTargetedId] = useState("");

  const focusArticleById = useCallback(
    (rawId, { scroll = true } = {}) => {
      const id = (rawId || "").replace(/^#/, "").trim();
      if (!id || !items.some((item) => item.id === id)) return;
      setTargetedId(id);
      window.requestAnimationFrame(() => {
        const el = document.getElementById(id);
        if (!el) return;
        if ("open" in el) el.open = true;
        if (scroll) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    },
    [items],
  );

  useEffect(() => {
    if (!items.length || typeof window === "undefined") return undefined;

    const syncFromHash = () => {
      if (window.location.hash) {
        focusArticleById(window.location.hash, { scroll: true });
      }
    };

    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, [focusArticleById, items.length]);

  if (!items.length) return null;

  return (
    <section className="section bill-key-articles" aria-labelledby="key-articles-heading">
      <h2 id="key-articles-heading">원문 핵심 조문 발췌 ({items.length}개)</h2>
      <p className="subtle bill-articles-intro">
        국회 제출 원문에서 발췌한 주요 조문입니다. 조문을 누르거나 링크를 복사해 해당 조문으로 바로 공유할 수 있습니다.
      </p>

      <nav className="bill-article-chips" aria-label="핵심 조문 바로가기">
        {items.map((art) => (
          <a
            key={art.id}
            href={`#${art.id}`}
            className={`bill-article-chip${targetedId === art.id ? " is-active" : ""}`}
            onClick={() => focusArticleById(art.id, { scroll: true })}
          >
            {art.label}
          </a>
        ))}
      </nav>

      <div className="bill-article-list">
        {items.map((art) => {
          const shareUrl = buildArticleShareUrl(billId, art.id, {
            staticDetail,
            siteUrl: SITE_URL,
          });
          return (
            <details
              key={art.id}
              id={art.id}
              className={`bill-article-card${targetedId === art.id ? " is-targeted" : ""}`}
            >
              <summary className="bill-article-summary">
                {art.domain ? (
                  <span className="badge bill-article-domain">{art.domain}</span>
                ) : null}
                <span className="bill-article-label">{art.label}</span>
                {art.title ? (
                  <span className="bill-article-heading-title">{art.title}</span>
                ) : null}
              </summary>
              <div className="bill-article-content">
                <p className="bill-article-text">{art.text}</p>
                {shareUrl ? (
                  <div className="bill-article-actions">
                    <CitationCopyButton
                      text={shareUrl}
                      label="이 조문 링크 복사"
                      className="bill-article-copy-btn"
                    />
                  </div>
                ) : null}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
