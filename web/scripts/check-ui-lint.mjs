#!/usr/bin/env node
/**
 * UI 표기 린트 CLI — 소스 정적 검사(--source-only) 및 빌드 산출물(out/) 화면 검사.
 *
 * `npm run lint:ui` (CI) 및 `npm run build` 마지막 단계에서 실행된다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathFromOutputFile, shouldAuditPage } from "../lib/seoAudit.mjs";
import { auditHtmlUi, auditSourceFile } from "../lib/uiLint.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = path.join(WEB_DIR, "out");
const SOURCE_DIRS = ["app", "components", "lib"];

function walk(dir, base = "") {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = base ? `${base}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(absolute, relative));
    else files.push(relative);
  }
  return files;
}

function collectSourceFiles() {
  const files = [];
  for (const dir of SOURCE_DIRS) {
    const root = path.join(WEB_DIR, dir);
    for (const rel of walk(root)) {
      const fullRel = `${dir}/${rel}`;
      if (!/\.(js|mjs)$/.test(fullRel)) continue;
      if (fullRel.endsWith(".test.mjs")) continue;
      if (fullRel === "lib/uiLint.mjs") continue;
      files.push(fullRel);
    }
  }
  return files.sort();
}

function main() {
  const sourceOnly = process.argv.includes("--source-only");
  const problems = [];

  const sourceFiles = collectSourceFiles();
  for (const rel of sourceFiles) {
    const content = fs.readFileSync(path.join(WEB_DIR, rel), "utf8");
    problems.push(...auditSourceFile({ file: rel, content }));
  }

  let htmlChecked = 0;
  if (!sourceOnly) {
    if (!fs.existsSync(OUT_DIR)) {
      console.error("[ui-lint] out/ 이 없습니다. `next build` 뒤에 실행하거나 `--source-only`를 사용하세요.");
      process.exit(1);
    }
    for (const file of walk(OUT_DIR)) {
      if (!file.endsWith(".html")) continue;
      const pagePath = pathFromOutputFile(file);
      if (!shouldAuditPage(pagePath)) continue;
      const html = fs.readFileSync(path.join(OUT_DIR, file), "utf8");
      problems.push(...auditHtmlUi({ path: pagePath, html }));
      htmlChecked += 1;
    }
    if (htmlChecked === 0) {
      problems.push("[ui-lint] 검사할 HTML 페이지가 없습니다");
    }
  }

  if (problems.length > 0) {
    const maxShown = 30;
    console.error(`[ui-lint] 문제 ${problems.length}건`);
    for (const problem of problems.slice(0, maxShown)) {
      console.error(`  - ${problem}`);
    }
    if (problems.length > maxShown) {
      console.error(`  ... 외 ${problems.length - maxShown}건`);
    }
    process.exit(1);
  }

  if (sourceOnly) {
    console.log(`[ui-lint] 소스 ${sourceFiles.length}개 통과`);
  } else {
    console.log(`[ui-lint] 소스 ${sourceFiles.length}개 · HTML ${htmlChecked}쪽 통과`);
  }
}

main();
