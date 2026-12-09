#!/usr/bin/env node
/**
 * Generate static SEO artifacts (`out/sitemap.xml` and `out/robots.txt`) after `next build`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATIC_BILL_LIMIT, selectStaticBillIds } from "../lib/billPartition.mjs";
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

function escapeXml(value) {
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

function main() {
  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  const rawBills = readJson(path.join(DATA_DIR, "bills.json"), []);
  const bills = [...rawBills].sort((a, b) =>
    (b.propose_date || "").localeCompare(a.propose_date || ""),
  );
  const votes = readJson(path.join(DATA_DIR, "votes.json"), []);
  const members = readJson(path.join(DATA_DIR, "members.json"), []);
  const staticIds = selectStaticBillIds(bills, votes, STATIC_BILL_LIMIT);

  const seen = new Set();
  const entries = [];

  function addUrl(urlPath, lastmod = null) {
    if (entries.length >= MAX_SITEMAP_URLS) return;
    const loc = `${SITE_URL}${urlPath}`;
    if (seen.has(loc)) return;
    seen.add(loc);
    entries.push({ loc, lastmod: validDate(lastmod) });
  }

  const latestBillDate = bills.reduce(
    (latest, b) => ((b?.propose_date || "") > latest ? b.propose_date : latest),
    "",
  );

  for (const route of STATIC_SITEMAP_ROUTES) {
    addUrl(route, latestBillDate);
  }

  const billById = new Map(bills.map((b) => [b.bill_id, b]));
  for (const billId of staticIds) {
    const bill = billById.get(billId);
    addUrl(
      `/bills/${encodeURIComponent(billId)}/`,
      bill?.proc_dt || bill?.propose_date || null,
    );
  }

  for (const vote of votes) {
    if (vote?.bill_id) {
      addUrl(`/votes/${encodeURIComponent(vote.bill_id)}/`, vote.proc_dt || null);
    }
  }

  for (const member of members) {
    if (member?.mona_cd) {
      addUrl(`/members/${encodeURIComponent(member.mona_cd)}/`);
    }
  }

  const rawPetitions = readJson(path.join(DATA_DIR, "petitions.json"), null);
  const petitions = Array.isArray(rawPetitions?.petitions) ? rawPetitions.petitions : [];
  for (const pet of petitions) {
    if (pet?.petit_id) {
      addUrl(
        `/petitions/${encodeURIComponent(pet.petit_id)}/`,
        pet.result_date || pet.ended_date || pet.agree_begin_date || null,
      );
    }
  }

  const xmlRows = entries
    .map(({ loc, lastmod }) => {
      const modTag = lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(loc)}</loc>${modTag}\n  </url>`;
    })
    .join("\n");

  const sitemapXml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${xmlRows}\n` +
    `</urlset>\n`;

  const robotsTxt =
    `User-agent: *\n` +
    `Allow: /\n\n` +
    `Sitemap: ${SITE_URL}/sitemap.xml\n`;

  fs.writeFileSync(path.join(OUT_DIR, "sitemap.xml"), sitemapXml, "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "robots.txt"), robotsTxt, "utf8");
  console.log(`[seo] out/sitemap.xml (${entries.length} URLs) + out/robots.txt`);
}

main();
