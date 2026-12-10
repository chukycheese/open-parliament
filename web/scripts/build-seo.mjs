#!/usr/bin/env node
/**
 * Generate static SEO artifacts (`out/sitemap.xml` and `out/robots.txt`) after `next build`.
 *
 * sitemap에 싣는 경로는 next 빌드가 실제로 만드는 페이지와 같은 기준이어야 한다.
 * 법안 상세는 `selectStaticBillIds` 결과 중 `data/bills.json` 에 있는 법안만 페이지가
 * 생기므로(표결에만 등장하고 법안 데이터에는 없는 id는 404), 여기서도 같은 기준으로
 * 거른다 — 안 그러면 sitemap이 404를 가리킨다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATIC_BILL_LIMIT, selectStaticBillIds } from "../lib/billPartition.mjs";
import { buildRobotsTxt } from "../lib/robots.mjs";
import { SITE_URL } from "../lib/seo.mjs";
import { STATIC_SITEMAP_ROUTES } from "../lib/seoRoutes.mjs";

const MAX_SITEMAP_URLS = 50000;

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const OUT_DIR = path.join(WEB_DIR, "out");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function validDate(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

/**
 * sitemap.xml 에 실을 `{ path, lastmod }` 목록.
 * 항목 순서: 정적 화면 → 법안 상세 → 표결 → 의원 → 청원 (중복 경로는 첫 것만).
 */
export function sitemapEntries({
  bills = [],
  votes = [],
  members = [],
  petitions = [],
  limit = STATIC_BILL_LIMIT,
} = {}) {
  const sortedBills = [...(bills ?? [])].sort((a, b) =>
    (b?.propose_date || "").localeCompare(a?.propose_date || ""),
  );
  const billById = new Map(sortedBills.filter(Boolean).map((bill) => [bill.bill_id, bill]));
  const staticIds = selectStaticBillIds(sortedBills, votes ?? [], limit);

  const seen = new Set();
  const entries = [];

  function add(path, lastmod = null) {
    if (entries.length >= MAX_SITEMAP_URLS) return;
    if (seen.has(path)) return;
    seen.add(path);
    entries.push({ path, lastmod: validDate(lastmod) });
  }

  const latestBillDate = sortedBills.reduce(
    (latest, b) => ((b?.propose_date || "") > latest ? b.propose_date : latest),
    "",
  );

  for (const route of STATIC_SITEMAP_ROUTES) add(route, latestBillDate);

  for (const billId of staticIds) {
    const bill = billById.get(billId);
    if (!bill) continue; // 표결에만 있고 법안 데이터에 없는 id → 상세 페이지 없음
    add(`/bills/${encodeURIComponent(billId)}/`, bill.proc_dt || bill.propose_date || null);
  }

  for (const vote of votes ?? []) {
    if (vote?.bill_id) {
      add(`/votes/${encodeURIComponent(vote.bill_id)}/`, vote.proc_dt || null);
    }
  }

  for (const member of members ?? []) {
    if (member?.mona_cd) {
      add(`/members/${encodeURIComponent(member.mona_cd)}/`);
    }
  }

  for (const pet of petitions ?? []) {
    if (pet?.petit_id) {
      add(
        `/petitions/${encodeURIComponent(pet.petit_id)}/`,
        pet.result_date || pet.ended_date || pet.agree_begin_date || null,
      );
    }
  }

  return entries;
}

export function buildSitemapXml(entries) {
  const xmlRows = entries
    .map(({ path, lastmod }) => {
      const modTag = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(`${SITE_URL}${path}`)}</loc>${modTag}\n  </url>`;
    })
    .join("\n");

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${xmlRows}\n` +
    `</urlset>\n`
  );
}

function main() {
  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  const rawPetitions = readJson(path.join(DATA_DIR, "petitions.json"), null);
  const entries = sitemapEntries({
    bills: readJson(path.join(DATA_DIR, "bills.json"), []),
    votes: readJson(path.join(DATA_DIR, "votes.json"), []),
    members: readJson(path.join(DATA_DIR, "members.json"), []),
    petitions: Array.isArray(rawPetitions?.petitions) ? rawPetitions.petitions : [],
  });

  fs.writeFileSync(path.join(OUT_DIR, "sitemap.xml"), buildSitemapXml(entries), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "robots.txt"), buildRobotsTxt(SITE_URL), "utf8");
  console.log(`[seo] out/sitemap.xml (${entries.length} URLs) + out/robots.txt`);
}

// 직접 실행(`node scripts/build-seo.mjs`)할 때만 파일을 쓴다.
// import 해서 sitemapEntries를 테스트할 때는 아무 것도 하지 않는다.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
