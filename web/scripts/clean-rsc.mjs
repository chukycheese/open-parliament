#!/usr/bin/env node
/**
 * Next.js 정적 export가 만드는 RSC 페이로드(.txt)를 제거한다.
 *
 * App Router 정적 export는 페이지 1개당 index.html 외에
 *   - index.txt
 *   - __next._full.txt
 *   - __next._tree.txt
 *   - __next.<route>.__PAGE__.txt
 * 를 함께 만든다. 내부 이동을 일반 <a>로 바꾸면 이 파일들이 런타임에
 * 요청되지 않으므로, 배포 파일 수를 줄이려고 지운다.
 *
 * public/에 둔 robots.txt 같은 정적 파일은 KEEP 목록으로 보존한다.
 */
import { readdir, rm, stat } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT_DIR = fileURLToPath(new URL("../out/", import.meta.url));
const DEFAULT_KEEP = [
  "robots.txt",
  "sitemap.txt",
  "llms.txt",
  "ads.txt",
  "security.txt",
  "humans.txt",
];
// KEEP_RSC 환경변수로 추가 보존 파일 지정 (쉼표 구분)
const extraKeep = (process.env.KEEP_RSC || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const KEEP = new Set([...DEFAULT_KEEP, ...extraKeep]);

async function walk(dir) {
  let removed = 0;
  let bytes = 0;

  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);

    if (entry.isDirectory()) {
      const inner = await walk(full);
      removed += inner.removed;
      bytes += inner.bytes;
      continue;
    }

    if (extname(entry.name) !== ".txt" || KEEP.has(basename(entry.name))) continue;

    bytes += (await stat(full)).size;
    await rm(full);
    removed += 1;
  }

  return { removed, bytes };
}

try {
  await stat(OUT_DIR);
} catch {
  console.error(`out/ 디렉터리가 없습니다: ${OUT_DIR}`);
  console.error("먼저 `next build`를 실행하세요.");
  process.exit(1);
}

const started = Date.now();
const { removed, bytes } = await walk(OUT_DIR);
const elapsed = Date.now() - started;

if (removed === 0) {
  console.log("제거할 RSC .txt 파일이 없습니다.");
} else {
  console.log(
    `RSC .txt 제거: ${removed.toLocaleString()}개 (${(bytes / 1024 / 1024).toFixed(1)}MB) / ${elapsed}ms`,
  );
}
