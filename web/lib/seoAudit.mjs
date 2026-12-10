/**
 * 빌드 산출물(out/)의 검색·AI 노출 요건 검사 (이슈 #125).
 *
 * 페이지마다 손으로 canonical을 넣다 보면 한두 개가 빠진다. 그래서 실제 HTML을
 * 읽어 확인한다: canonical이 절대 주소로 한 번만, sitemap과 같은 경로로 실렸는지,
 * JSON-LD가 깨지지 않고 들어갔는지, robots.txt·llms.txt가 기대한 내용인지.
 */
import { STATIC_SITEMAP_ROUTES } from "./seoRoutes.mjs";

const CANONICAL_RE = /<link rel="canonical" href="([^"]*)"/g;
const JSON_LD_RE = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;

/** out/ 안의 파일 경로 → 사이트 경로. index.html 이 아니면 null. */
export function pathFromOutputFile(relativePath) {
  const normalized = String(relativePath).replace(/\\/g, "/");
  if (normalized === "index.html") return "/";
  if (!normalized.endsWith("/index.html")) return null;
  return `/${normalized.slice(0, -"index.html".length)}`;
}

/** 빌드 산출물 중 검사할 페이지인지 (오류 안내·데이터 없음 안내 경로는 제외). */
export function shouldAuditPage(pagePath) {
  if (!pagePath) return false;
  const segment = pagePath.split("/")[1] ?? "";
  if (segment === "404" || segment.startsWith("_")) return false; // 404, _not-found 등
  if (pagePath.includes("_empty")) return false;
  return true;
}

export function canonicalHrefs(html) {
  const hrefs = [];
  for (const match of String(html).matchAll(CANONICAL_RE)) hrefs.push(match[1]);
  return hrefs;
}

/** JSON-LD 블록을 파싱한다. 깨진 JSON은 errors에 남긴다. */
export function jsonLdBlocks(html) {
  const blocks = [];
  const errors = [];
  for (const match of String(html).matchAll(JSON_LD_RE)) {
    const raw = match[1].replace(/\\u003c/g, "<");
    try {
      blocks.push(JSON.parse(raw));
    } catch (error) {
      errors.push(String(error?.message ?? error));
    }
  }
  return { blocks, errors };
}

/** 한 HTML 파일의 canonical·JSON-LD 검사. problems가 비면 통과. */
export function auditHtml({ path, html, siteUrl }) {
  const problems = [];
  if (!path) return problems;

  const hrefs = canonicalHrefs(html);
  const expected = `${siteUrl}${path}`;
  if (hrefs.length === 0) {
    problems.push(`${path}: canonical 없음`);
  } else if (hrefs.length > 1) {
    problems.push(`${path}: canonical ${hrefs.length}개 (하나여야 함)`);
  } else if (hrefs[0] !== expected) {
    problems.push(`${path}: canonical=${hrefs[0]} (기대 ${expected})`);
  }

  const { blocks, errors } = jsonLdBlocks(html);
  for (const message of errors) problems.push(`${path}: JSON-LD 파싱 실패 — ${message}`);
  if (blocks.length === 0) problems.push(`${path}: JSON-LD 없음`);

  for (const [index, block] of blocks.entries()) {
    if (!block || block["@context"] !== "https://schema.org") {
      problems.push(`${path}: JSON-LD #${index + 1} @context 누락`);
    }
    const nodes = Array.isArray(block?.["@graph"]) ? block["@graph"] : [block];
    if (nodes.length === 0) problems.push(`${path}: JSON-LD #${index + 1} 노드 없음`);
    for (const node of nodes) {
      if (!node || typeof node["@type"] !== "string") {
        problems.push(`${path}: JSON-LD #${index + 1} @type 없는 노드`);
        break;
      }
    }
  }

  return problems;
}

/** sitemap.xml — loc은 절대 주소이고 사이트 경로 형식(꼬리 슬래시)이어야 한다. */
export function auditSitemap(xml, siteUrl) {
  const problems = [];
  const locs = [...String(xml).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  if (locs.length === 0) problems.push("sitemap.xml: URL 없음");
  if (locs.length > 50000) problems.push(`sitemap.xml: URL ${locs.length}개 (상한 50000 초과)`);
  if (new Set(locs).size !== locs.length) problems.push("sitemap.xml: 중복 loc");
  for (const loc of locs) {
    if (!loc.startsWith(`${siteUrl}/`)) {
      problems.push(`sitemap.xml: 사이트 밖 주소 ${loc}`);
      break;
    }
    if (!loc.endsWith("/")) {
      problems.push(`sitemap.xml: 꼬리 슬래시 없음 ${loc}`);
      break;
    }
  }
  return problems;
}

export function sitemapPaths(xml) {
  return [...String(xml).matchAll(/<loc>([^<]*)<\/loc>/g)]
    .map((m) => m[1])
    .map((loc) => {
      try {
        return decodeURIComponent(new URL(loc).pathname);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** robots.txt — sitemap 주소와 주요 AI 크롤러 허용이 있어야 한다. */
export const REQUIRED_ROBOTS_AGENTS = [
  "GPTBot",
  "ClaudeBot",
  "PerplexityBot",
  "Google-Extended",
];

export function auditRobots(txt, siteUrl) {
  const problems = [];
  const text = String(txt);
  if (!text.includes(`Sitemap: ${siteUrl}/sitemap.xml`)) {
    problems.push("robots.txt: Sitemap 줄 없음");
  }
  for (const agent of REQUIRED_ROBOTS_AGENTS) {
    if (!new RegExp(`^User-agent: ${agent}$`, "m").test(text)) {
      problems.push(`robots.txt: ${agent} 규칙 없음`);
    }
  }
  if (!/^User-agent: \*\n(?:.*\n)*?Allow: \//m.test(text)) {
    problems.push("robots.txt: 전체 허용(User-agent: *) 없음");
  }
  return problems;
}

/** llms.txt — 사이트 이름·목적·sitemap·주요 경로가 모두 들어 있어야 한다. */
export function auditLlms(txt, { siteUrl, siteTitle }) {
  const problems = [];
  const text = String(txt);
  if (!text.startsWith(`# ${siteTitle}`)) problems.push("llms.txt: H1 사이트 이름 없음");
  if (!text.includes(`${siteUrl}/sitemap.xml`)) problems.push("llms.txt: sitemap 주소 없음");
  if (!text.includes(`${siteUrl}/`)) problems.push("llms.txt: 사이트 주소 없음");
  for (const route of STATIC_SITEMAP_ROUTES) {
    const url = `${siteUrl}${route}`;
    const ok = text.includes(url) || text.includes(`\`${route}\``);
    if (!ok) problems.push(`llms.txt: ${route} 안내 없음`);
  }
  return problems;
}
