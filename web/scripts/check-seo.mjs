#!/usr/bin/env node
/**
 * 빌드 뒤 out/ 검사 — canonical·JSON-LD·sitemap·robots.txt·llms.txt (이슈 #125).
 * `npm run build` 마지막 단계에서 실행되며, 문제가 있으면 빌드를 실패시킨다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_TITLE, SITE_URL } from "../lib/seo.mjs";
import {
  auditHtml,
  auditLlms,
  auditRobots,
  auditSitemap,
  pathFromOutputFile,
  shouldAuditPage,
  sitemapPaths,
} from "../lib/seoAudit.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = path.join(WEB_DIR, "out");

function walk(dir, base = "") {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = base ? `${base}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(absolute, relative));
    else files.push(relative);
  }
  return files;
}

function main() {
  if (!fs.existsSync(OUT_DIR)) {
    console.error("[seo-check] out/ 이 없습니다. `next build` 뒤에 실행해야 합니다.");
    process.exit(1);
  }

  const problems = [];
  const files = walk(OUT_DIR);
  const htmlFiles = files.filter((file) => file.endsWith(".html"));
  const emittedPaths = new Set();

  let checked = 0;
  for (const file of htmlFiles) {
    const pagePath = pathFromOutputFile(file);
    if (!shouldAuditPage(pagePath)) continue;
    emittedPaths.add(pagePath);
    const html = fs.readFileSync(path.join(OUT_DIR, file), "utf8");
    problems.push(...auditHtml({ path: pagePath, html, siteUrl: SITE_URL }));
    checked += 1;
  }
  if (checked === 0) problems.push("[seo-check] 검사할 HTML 페이지가 없습니다");

  const sitemapFile = path.join(OUT_DIR, "sitemap.xml");
  if (!fs.existsSync(sitemapFile)) {
    problems.push("sitemap.xml 없음");
  } else {
    const xml = fs.readFileSync(sitemapFile, "utf8");
    problems.push(...auditSitemap(xml, SITE_URL));
    const missing = sitemapPaths(xml).filter((pagePath) => !emittedPaths.has(pagePath));
    for (const pagePath of missing.slice(0, 5)) {
      problems.push(`sitemap.xml: ${pagePath} 에 해당하는 HTML 없음`);
    }
    if (missing.length > 5) {
      problems.push(`sitemap.xml: HTML 없는 URL ${missing.length - 5}건 더 있음`);
    }
  }

  const robotsFile = path.join(OUT_DIR, "robots.txt");
  if (!fs.existsSync(robotsFile)) problems.push("robots.txt 없음");
  else problems.push(...auditRobots(fs.readFileSync(robotsFile, "utf8"), SITE_URL));

  const llmsFile = path.join(OUT_DIR, "llms.txt");
  if (!fs.existsSync(llmsFile)) problems.push("llms.txt 없음");
  else {
    problems.push(
      ...auditLlms(fs.readFileSync(llmsFile, "utf8"), { siteUrl: SITE_URL, siteTitle: SITE_TITLE }),
    );
  }

  if (problems.length > 0) {
    console.error(`[seo-check] 문제 ${problems.length}건`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`[seo-check] HTML ${checked}쪽 canonical·JSON-LD, sitemap·robots.txt·llms.txt 통과`);
}

main();
