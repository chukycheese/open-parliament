#!/usr/bin/env node
/**
 * 정적 RSS 2.0 피드 (out/feed.xml) 생성 — 이슈 #4
 *
 * `next build`(output: "export")가 끝난 뒤 실행해 out/feed.xml 을 만든다.
 * route handler 대신 post-build 스크립트를 쓰는 이유: 정적 export에서
 * out/ 에 파일이 실제로 떨어지는 것을 빌드 스크립트 한 줄로 보장한다.
 *
 * 입력
 *   data/bills.json   법안 목록 (필수)
 *   data/votes.json   본회의 표결 목록 (없을 수 있음 → 법안만으로 폴백)
 *
 * 출력
 *   out/feed.xml      최근 50건, 날짜 내림차순 (법안 + 표결 혼합)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const OUT_DIR = path.join(WEB_DIR, "out");
const OUT_FILE = path.join(OUT_DIR, "feed.xml");

const SITE_URL = "https://open-parliament.inkstone.workers.dev";
const CHANNEL_TITLE = "OpenParliament — 국회 법안 브리프";
const CHANNEL_DESC =
  "22대 국회에 새로 발의된 법안과 본회의 표결을 요약해 전하는 의정 모니터링 브리프입니다.";
const MAX_ITEMS = 50;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** XML 특수문자 이스케이프 (& < > " ') — & 를 가장 먼저 바꾼다. */
export function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * "YYYY-MM-DD" / "YYYY-MM-DD HH:MM:SS" 를 KST(+0900) Date 구성요소로 바꾼다.
 * 실패하면 null.
 */
function parseKst(value) {
  const m = String(value ?? "").match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (!m) return null;
  return {
    y: Number(m[1]),
    mo: Number(m[2]),
    d: Number(m[3]),
    h: Number(m[4] ?? 0),
    mi: Number(m[5] ?? 0),
    s: Number(m[6] ?? 0),
  };
}

function rfc822(kst) {
  if (!kst) return null;
  const weekday = new Date(Date.UTC(kst.y, kst.mo - 1, kst.d)).getUTCDay();
  const p = (n) => String(n).padStart(2, "0");
  return `${DAYS[weekday]}, ${p(kst.d)} ${MONTHS[kst.mo - 1]} ${kst.y} ${p(kst.h)}:${p(
    kst.mi,
  )}:${p(kst.s)} +0900`;
}

/** 정렬용 키: KST 시각을 epoch(ms)로. 날짜만 있으면 그날 00:00 KST. */
function sortKey(kst) {
  if (!kst) return -Infinity;
  return Date.UTC(kst.y, kst.mo - 1, kst.d, kst.h - 9, kst.mi, kst.s);
}

function n(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function buildItems(bills, votes) {
  const items = [];

  for (const bill of bills) {
    if (!bill?.bill_id || !bill?.bill_name) continue;
    const kst = parseKst(bill.propose_date);
    items.push({
      key: sortKey(kst),
      pubDate: rfc822(kst),
      title: `[법안] ${bill.bill_name}`,
      link: `${SITE_URL}/bills/${bill.bill_id}/`,
      description: bill.one_line_summary || "",
      category: bill.committee || "",
    });
  }

  for (const vote of votes) {
    if (!vote?.bill_id || !vote?.bill_name) continue;
    const kst = parseKst(vote.proc_dt);
    items.push({
      key: sortKey(kst),
      pubDate: rfc822(kst),
      title: `[표결] ${vote.bill_name}`,
      link: `${SITE_URL}/votes/${vote.bill_id}/`,
      description: `찬성 ${n(vote.yes_cnt)} · 반대 ${n(vote.no_cnt)} · 기권 ${n(
        vote.abstain_cnt,
      )} · 불참 ${n(vote.absent_cnt)}`,
      category: "",
    });
  }

  return items
    .filter((item) => item.pubDate)
    .sort((a, b) => b.key - a.key || a.title.localeCompare(b.title, "ko"))
    .slice(0, MAX_ITEMS);
}

function lastBuildDate(bills, votes, now = new Date()) {
  let latest = null;
  for (const row of [...bills, ...votes]) {
    const kst = parseKst(row?.created_at);
    if (!kst) continue;
    if (!latest || sortKey(kst) > sortKey(latest)) latest = kst;
  }
  if (latest) return rfc822(latest);
  // created_at 이 하나도 없으면 "지금"(KST)으로 채운다.
  const kstNow = new Date(now.getTime() + 9 * 3600 * 1000);
  return rfc822({
    y: kstNow.getUTCFullYear(),
    mo: kstNow.getUTCMonth() + 1,
    d: kstNow.getUTCDate(),
    h: kstNow.getUTCHours(),
    mi: kstNow.getUTCMinutes(),
    s: kstNow.getUTCSeconds(),
  });
}

function buildXml(items, buildDate) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(CHANNEL_TITLE)}</title>`,
    `    <link>${escapeXml(SITE_URL)}</link>`,
    `    <description>${escapeXml(CHANNEL_DESC)}</description>`,
    "    <language>ko</language>",
    `    <lastBuildDate>${escapeXml(buildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(`${SITE_URL}/feed.xml`)}" rel="self" type="application/rss+xml"/>`,
  ];

  for (const item of items) {
    lines.push("    <item>");
    lines.push(`      <title>${escapeXml(item.title)}</title>`);
    lines.push(`      <link>${escapeXml(item.link)}</link>`);
    lines.push(`      <guid isPermaLink="true">${escapeXml(item.link)}</guid>`);
    lines.push(`      <description>${escapeXml(item.description)}</description>`);
    lines.push(`      <pubDate>${escapeXml(item.pubDate)}</pubDate>`);
    if (item.category) lines.push(`      <category>${escapeXml(item.category)}</category>`);
    lines.push("    </item>");
  }

  lines.push("  </channel>", "</rss>", "");
  return lines.join("\n");
}

export function buildFeedXml(bills, votes, now = new Date()) {
  const voteList = Array.isArray(votes) ? votes : [];
  const items = buildItems(bills, voteList);
  const buildDate = lastBuildDate(bills, voteList, now);
  return { xml: buildXml(items, buildDate), items, voteList };
}

function main() {
  const bills = readJson(path.join(DATA_DIR, "bills.json"), []) ?? [];
  const votes = readJson(path.join(DATA_DIR, "votes.json"), null);

  if (!Array.isArray(bills) || bills.length === 0) {
    console.error("[feed] data/bills.json 이 없거나 비었습니다. 피드를 만들 수 없습니다.");
    process.exit(1);
  }

  const { xml, items, voteList } = buildFeedXml(bills, votes);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, xml, "utf8");

  console.log(
    `[feed] ${path.relative(WEB_DIR, OUT_FILE)} — ${items.length}건 (법안 ${
      items.filter((i) => i.title.startsWith("[법안]")).length
    } / 표결 ${items.filter((i) => i.title.startsWith("[표결]")).length}` +
      `${voteList.length === 0 ? ", votes.json 없음 → 법안만" : ""})`,
  );
}

// 직접 실행(`node scripts/build-feed.mjs`)할 때만 파일을 쓴다.
// import 해서 escapeXml/빌더를 테스트할 때는 아무 것도 하지 않는다.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
