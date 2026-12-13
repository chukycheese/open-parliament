const VALID_ARTICLE_ID_RE = /^[a-zA-Z0-9_-]+$/;

/**
 * 핵심 조문 목록을 정규화·중복 제거한다.
 */
export function normalizeKeyArticles(articles = []) {
  if (!Array.isArray(articles)) return [];
  const seen = new Set();
  const normalized = [];

  for (const raw of articles) {
    if (!raw || typeof raw !== "object") continue;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    const domain = typeof raw.domain === "string" ? raw.domain.trim() : "";
    const text = typeof raw.text === "string" ? raw.text.trim() : "";

    if (!id || !VALID_ARTICLE_ID_RE.test(id) || !label || !text) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    normalized.push({ id, label, title, domain, text });
  }
  return normalized;
}

/**
 * 조문 앵커(#art-N)로 이동하는 상대 경로를 만든다.
 */
export function buildArticleAnchorHref(
  billId,
  articleId,
  { staticDetail = false } = {},
) {
  const safeBillId = billId == null ? "" : String(billId).trim();
  const safeArticleId =
    typeof articleId === "string" && VALID_ARTICLE_ID_RE.test(articleId.trim())
      ? articleId.trim()
      : "";
  if (!safeBillId) return "";
  const basePath = staticDetail
    ? `/bills/${encodeURIComponent(safeBillId)}/`
    : `/bills/view/?id=${encodeURIComponent(safeBillId)}`;
  return safeArticleId ? `${basePath}#${safeArticleId}` : basePath;
}

/**
 * 클립보드 복사·공유용 전체 URL을 만든다.
 */
export function buildArticleShareUrl(
  billId,
  articleId,
  { staticDetail = false, siteUrl = "" } = {},
) {
  const href = buildArticleAnchorHref(billId, articleId, { staticDetail });
  if (!href) return "";
  const origin = typeof siteUrl === "string" ? siteUrl.trim().replace(/\/+$/, "") : "";
  return origin ? `${origin}${href}` : href;
}
