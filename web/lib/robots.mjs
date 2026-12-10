/**
 * robots.txt 생성 규칙 (이슈 #125).
 *
 * 공개 기록 사이트라 숨길 경로가 없다. `User-agent: *` 로 이미 전부 허용이지만,
 * 검색엔진과 AI 크롤러를 이름으로 한 번 더 적어 둔다 — 운영자가 무엇을 허용했는지
 * robots.txt 만 읽어도 알 수 있고, 일부 크롤러는 자기 이름의 그룹을 먼저 찾는다.
 */
import { SITE_URL } from "./seo.mjs";

export const SEARCH_CRAWLERS = ["Googlebot", "Yeti", "Daumoa"];

export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "cohere-ai",
];

function group(agents) {
  return agents
    .map((agent) => `User-agent: ${agent}\nAllow: /`)
    .join("\n\n");
}

export function buildRobotsTxt(siteUrl = SITE_URL) {
  return (
    `# 국회 장부 — 검색엔진과 AI 크롤러의 수집을 모두 허용한다.\n` +
    `# 사이트 안내: ${siteUrl}/llms.txt\n\n` +
    `User-agent: *\nAllow: /\n\n` +
    `# 검색엔진\n${group(SEARCH_CRAWLERS)}\n\n` +
    `# AI 크롤러 (학습·검색·답변)\n${group(AI_CRAWLERS)}\n\n` +
    `Sitemap: ${siteUrl}/sitemap.xml\n`
  );
}
