#!/usr/bin/env node
/**
 * 모법(법률)별 개정안 묶음 산출 — `/laws/` 허브 (이슈 #156).
 *
 * 입력
 *   data/bills.json   법안 목록 (필수)
 *   data/members.json 의원 목록 (선택 — 대표발의자 정당 표시)
 *   data/votes.json   본회의 표결 (선택 — 정적 상세 페이지가 있는 법안 판별)
 *
 * 출력
 *   data/laws-index.json         빌드 서버가 읽는 요약(개정안 본문 제외)
 *   public/data/laws-index.json  같은 사본 — 허브 검색·필터용
 *   public/data/laws/<key>.json  법률별 개정안 목록 (개정안 2건 이상인 법률만)
 *
 * 키는 `lawKey()`가 만드는 14자리 36진수다. 한글 법률명을 주소·파일명에 그대로
 * 쓰지 않으면서, 같은 이름은 빌드마다 같은 키가 나온다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPartyLookup, selectStaticBillIds } from "../lib/billPartition.mjs";
import { buildLawGroups, buildLawIndex } from "../lib/laws.mjs";
import { kstDate } from "../lib/kstTime.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const PUBLIC_DATA_DIR = path.join(WEB_DIR, "public", "data");
const LAWS_DIR = path.join(PUBLIC_DATA_DIR, "laws");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function main() {
  const rawBills = readJson(path.join(DATA_DIR, "bills.json"), []);
  if (!Array.isArray(rawBills) || rawBills.length === 0) {
    console.error("[laws] data/bills.json 이 비어 있습니다. 법안 데이터를 먼저 내려받아야 합니다.");
    process.exit(1);
  }
  const bills = [...rawBills].sort((a, b) =>
    (b.propose_date || "").localeCompare(a.propose_date || ""),
  );
  const members = readJson(path.join(DATA_DIR, "members.json"), []);
  const votes = readJson(path.join(DATA_DIR, "votes.json"), []);
  const exportMeta = readJson(path.join(DATA_DIR, "export-meta.json"), null);

  const staticIds = selectStaticBillIds(bills, votes);
  const partyLookup = buildPartyLookup(members);
  const { groups, stats } = buildLawGroups(bills, { staticIds, partyLookup });

  const asOf = bills.reduce(
    (latest, bill) => ((bill.propose_date || "") > latest ? bill.propose_date : latest),
    "",
  );
  const updated =
    kstDate(exportMeta?.latest_created_at) ||
    kstDate(
      bills.reduce((latest, bill) => (bill.created_at > latest ? bill.created_at : latest), ""),
    );

  const index = buildLawIndex(groups, { asOf: asOf || null, updated });
  const serialized = `${JSON.stringify(index)}\n`;

  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "laws-index.json"), serialized);
  fs.writeFileSync(path.join(PUBLIC_DATA_DIR, "laws-index.json"), serialized);

  fs.rmSync(LAWS_DIR, { recursive: true, force: true });
  fs.mkdirSync(LAWS_DIR, { recursive: true });

  let detailCount = 0;
  let detailBytes = 0;
  for (const group of groups) {
    if (group.total < 2) continue;
    const detail = {
      key: group.key,
      name: group.name,
      total: group.total,
      pending: group.pending,
      processed: group.processed,
      counts: group.counts,
      latest_date: group.latest_date,
      as_of: index.as_of,
      bills: group.bills,
    };
    const body = `${JSON.stringify(detail)}\n`;
    fs.writeFileSync(path.join(LAWS_DIR, `${group.key}.json`), body);
    detailCount += 1;
    detailBytes += Buffer.byteLength(body);
  }

  const indexKb = (Buffer.byteLength(serialized) / 1024).toFixed(0);
  console.log(
    `[laws] 모법 ${stats.law_count}개 · 개정안 ${stats.bill_count}건 (계류 ${stats.pending} / 처리 ${stats.processed}) · ` +
      `묶음 ${detailCount}개 파일 ${(detailBytes / 1024).toFixed(0)}KB · 색인 ${indexKb}KB`,
  );
}

main();
