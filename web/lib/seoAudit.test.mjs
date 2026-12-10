import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { SITE_URL } from "./seo.mjs";
import { STATIC_SITEMAP_ROUTES } from "./seoRoutes.mjs";
import { buildRobotsTxt } from "./robots.mjs";
import {
  auditHtml,
  auditLlms,
  auditRobots,
  auditSitemap,
  canonicalHrefs,
  jsonLdBlocks,
  pathFromOutputFile,
  shouldAuditPage,
} from "./seoAudit.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const llmsTxt = fs.readFileSync(path.join(WEB_DIR, "public/llms.txt"), "utf8");

function html({ canonical, jsonLd = { "@context": "https://schema.org", "@type": "WebPage" } } = {}) {
  const canonicalTag = canonical ? `<link rel="canonical" href="${canonical}"/>` : "";
  const jsonLdTag = jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
    : "";
  return `<html><head>${canonicalTag}</head><body>${jsonLdTag}</body></html>`;
}

describe("seoAudit — 산출물 경로", () => {
  it("index.html을 사이트 경로로 바꾼다", () => {
    assert.equal(pathFromOutputFile("index.html"), "/");
    assert.equal(pathFromOutputFile("bills/index.html"), "/bills/");
    assert.equal(pathFromOutputFile("bills/PRC_X/index.html"), "/bills/PRC_X/");
    assert.equal(pathFromOutputFile("404.html"), null);
  });

  it("404와 데이터 없음 안내 경로는 검사에서 뺀다", () => {
    assert.equal(shouldAuditPage("/bills/"), true);
    assert.equal(shouldAuditPage("/404/"), false);
    assert.equal(shouldAuditPage("/_not-found/"), false);
    assert.equal(shouldAuditPage("/bills/_empty/"), false);
    assert.equal(shouldAuditPage(null), false);
  });
});

describe("seoAudit — HTML", () => {
  it("canonical이 사이트 절대 주소로 하나 있으면 통과", () => {
    const problems = auditHtml({
      path: "/bills/",
      html: html({ canonical: `${SITE_URL}/bills/` }),
      siteUrl: SITE_URL,
    });
    assert.deepEqual(problems, []);
  });

  it("canonical이 없거나·두 개거나·주소가 다르면 잡아낸다", () => {
    const missing = auditHtml({ path: "/bills/", html: html(), siteUrl: SITE_URL });
    assert.ok(missing.some((p) => p.includes("canonical 없음")));

    const relative = auditHtml({
      path: "/bills/",
      html: html({ canonical: "/bills/" }),
      siteUrl: SITE_URL,
    });
    assert.ok(relative.some((p) => p.includes("canonical=/bills/")));

    const twice = auditHtml({
      path: "/bills/",
      html: `${html({ canonical: `${SITE_URL}/bills/` })}${html({ canonical: `${SITE_URL}/bills/` })}`,
      siteUrl: SITE_URL,
    });
    assert.ok(twice.some((p) => p.includes("canonical 2개")));
  });

  it("JSON-LD가 없거나 깨졌거나 @context가 빠지면 잡아낸다", () => {
    const none = auditHtml({
      path: "/bills/",
      html: html({ canonical: `${SITE_URL}/bills/`, jsonLd: null }),
      siteUrl: SITE_URL,
    });
    assert.ok(none.some((p) => p.includes("JSON-LD 없음")));

    const broken = auditHtml({
      path: "/bills/",
      html: `<link rel="canonical" href="${SITE_URL}/bills/"/><script type="application/ld+json">{oops</script>`,
      siteUrl: SITE_URL,
    });
    assert.ok(broken.some((p) => p.includes("JSON-LD 파싱 실패")));

    const noContext = auditHtml({
      path: "/bills/",
      html: html({ canonical: `${SITE_URL}/bills/`, jsonLd: { "@type": "WebPage" } }),
      siteUrl: SITE_URL,
    });
    assert.ok(noContext.some((p) => p.includes("@context 누락")));
  });

  it("이스케이프된 JSON-LD(<)도 파싱한다", () => {
    const page = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"a\\u003cb"}</script>`;
    const { blocks, errors } = jsonLdBlocks(page);
    assert.deepEqual(errors, []);
    assert.equal(blocks[0].name, "a<b");
  });

  it("canonical 태그를 href 순서대로 읽는다", () => {
    assert.deepEqual(canonicalHrefs(html({ canonical: `${SITE_URL}/` })), [`${SITE_URL}/`]);
  });
});

describe("seoAudit — sitemap.xml", () => {
  const sitemap = (paths) =>
    `<?xml version="1.0" encoding="UTF-8"?><urlset>${paths
      .map((p) => `<url><loc>${SITE_URL}${p}</loc></url>`)
      .join("")}</urlset>`;

  it("절대 주소·꼬리 슬래시·중복 없음이면 통과", () => {
    assert.deepEqual(auditSitemap(sitemap(["/", "/bills/"]), SITE_URL), []);
  });

  it("꼬리 슬래시가 없으면 잡아낸다", () => {
    const problems = auditSitemap(sitemap(["/bills"]), SITE_URL);
    assert.ok(problems.some((p) => p.includes("꼬리 슬래시")));
  });

  it("사이트 밖 주소와 중복 loc을 잡아낸다", () => {
    const outside = auditSitemap(`<urlset><url><loc>https://example.com/x/</loc></url></urlset>`, SITE_URL);
    assert.ok(outside.some((p) => p.includes("사이트 밖")));

    const twice = auditSitemap(sitemap(["/bills/", "/bills/"]), SITE_URL);
    assert.ok(twice.some((p) => p.includes("중복")));
  });
});

describe("seoAudit — robots.txt", () => {
  it("생성한 robots.txt는 검사를 통과한다", () => {
    assert.deepEqual(auditRobots(buildRobotsTxt(), SITE_URL), []);
  });

  it("AI 크롤러 규칙이 빠지면 잡아낸다", () => {
    const txt = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
    const problems = auditRobots(txt, SITE_URL);
    assert.ok(problems.some((p) => p.includes("GPTBot")));
    assert.ok(problems.some((p) => p.includes("ClaudeBot")));
    assert.ok(problems.some((p) => p.includes("PerplexityBot")));
    assert.ok(problems.some((p) => p.includes("Google-Extended")));
  });

  it("Sitemap 줄이 없으면 잡아낸다", () => {
    const problems = auditRobots(buildRobotsTxt().replace(/^Sitemap:.*$/m, ""), SITE_URL);
    assert.ok(problems.some((p) => p.includes("Sitemap")));
  });
});

describe("seoAudit — llms.txt", () => {
  it("public/llms.txt가 사이트 이름·목적·모든 주요 경로를 담는다", () => {
    assert.deepEqual(auditLlms(llmsTxt, { siteUrl: SITE_URL, siteTitle: "국회 장부" }), []);
  });

  it("목적 문장과 sitemap 주소가 들어 있다", () => {
    assert.ok(llmsTxt.includes("국회의원이 무엇을 했고 무엇에 투표했는지"));
    assert.ok(llmsTxt.includes(`${SITE_URL}/sitemap.xml`));
    assert.ok(!llmsTxt.includes("국회 법안 브리프"));
  });

  it("경로가 빠지면 잡아낸다", () => {
    const problems = auditLlms(llmsTxt.replace(`${SITE_URL}/budget/`, ""), {
      siteUrl: SITE_URL,
      siteTitle: "국회 장부",
    });
    assert.ok(problems.some((p) => p.includes("/budget/")));
  });

  it("사이트 경로 목록이 sitemap 정적 경로와 같다", () => {
    for (const route of STATIC_SITEMAP_ROUTES) {
      assert.ok(llmsTxt.includes(`${SITE_URL}${route}`) || llmsTxt.includes(`\`${route}\``), route);
    }
  });
});
