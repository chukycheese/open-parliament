#!/usr/bin/env node
/**
 * 대용량 법안 대응 인덱스 및 상세 청크 생성 (CKCZ-88)
 *
 * 입력
 *   data/bills.json
 *   data/votes.json (선택)
 *
 * 출력
 *   public/data/bills-index.json       목록·검색·필터·북마크·CSV용 경량 인덱스
 *   public/data/bills/chunk-map.json   bill_id -> chunk 번호 맵
 *   public/data/bills/chunks/<n>.json  500건 단위 상세 법안 맵
 *   public/data/bill-alternatives.json 위원회 대안 연결 색인(있을 때만 복사, 이슈 #80)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CHUNK_SIZE,
  STATIC_BILL_LIMIT,
  buildPartyLookup,
  encodeCompactBillIndex,
  selectStaticBillIds,
  toIndexEntry,
} from "../lib/billPartition.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const PUBLIC_DATA_DIR = path.join(WEB_DIR, "public", "data");
const BILLS_DIR = path.join(PUBLIC_DATA_DIR, "bills");
const CHUNKS_DIR = path.join(BILLS_DIR, "chunks");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function main() {
  const rawBills = readJson(path.join(DATA_DIR, "bills.json"), []);
  const bills = [...rawBills].sort((a, b) =>
    (b.propose_date || "").localeCompare(a.propose_date || ""),
  );
  const votes = readJson(path.join(DATA_DIR, "votes.json"), []);
  const members = readJson(path.join(DATA_DIR, "members.json"), []);
  const partyLookup = buildPartyLookup(members);
  const staticIds = selectStaticBillIds(bills, votes, STATIC_BILL_LIMIT);

  fs.rmSync(CHUNKS_DIR, { recursive: true, force: true });
  fs.mkdirSync(CHUNKS_DIR, { recursive: true });

  const chunkMap = {};
  const indexEntries = [];
  let chunkCount = 0;

  for (let start = 0; start < bills.length; start += CHUNK_SIZE) {
    const chunkIndex = Math.floor(start / CHUNK_SIZE);
    const slice = bills.slice(start, start + CHUNK_SIZE);
    const chunkPayload = {};
    for (const bill of slice) {
      chunkPayload[bill.bill_id] = bill;
      chunkMap[bill.bill_id] = chunkIndex;
      indexEntries.push(
        toIndexEntry(bill, chunkIndex, staticIds.has(bill.bill_id), partyLookup),
      );
    }
    fs.writeFileSync(
      path.join(CHUNKS_DIR, `${chunkIndex}.json`),
      `${JSON.stringify(chunkPayload)}\n`,
    );
    chunkCount += 1;
  }

  fs.writeFileSync(
    path.join(BILLS_DIR, "chunk-map.json"),
    `${JSON.stringify(chunkMap)}\n`,
  );
  const indexPath = path.join(PUBLIC_DATA_DIR, "bills-index.json");
  const compactIndex = encodeCompactBillIndex(indexEntries);
  fs.writeFileSync(indexPath, `${JSON.stringify(compactIndex)}\n`);

  const votesIndexPath = path.join(PUBLIC_DATA_DIR, "votes-index.json");
  const compactVotes = votes
    .filter((v) => v?.bill_id)
    .map((v) => ({
      bill_id: v.bill_id,
      bill_no: v.bill_no ?? null,
      bill_name: v.bill_name ?? "",
      proc_dt: v.proc_dt ?? null,
      proc_result: v.proc_result ?? null,
      yes_cnt: v.yes_cnt ?? 0,
      no_cnt: v.no_cnt ?? 0,
      abstain_cnt: v.abstain_cnt ?? 0,
      absent_cnt: v.absent_cnt ?? 0,
    }));
  fs.writeFileSync(votesIndexPath, `${JSON.stringify(compactVotes)}\n`);

  const indexKb = (fs.statSync(indexPath).size / 1024).toFixed(0);
  const staticCount = indexEntries.filter((entry) => entry.s === 1).length;
  // 위원회 대안 연결은 export_json.py가 별도로 쓰지만, DB 없이 빌드하는 폴백에서도
  // 동적 상세(/bills/view/)가 읽을 수 있도록 데이터 폴더 사본을 정적 폴더로 복사한다.
  const alternativesSrc = path.join(DATA_DIR, "bill-alternatives.json");
  if (fs.existsSync(alternativesSrc)) {
    fs.copyFileSync(alternativesSrc, path.join(PUBLIC_DATA_DIR, "bill-alternatives.json"));
  }
  console.log(
    `bills-index(v2): ${bills.length}건 (정적 ${staticCount}건 / 청크 ${chunkCount}개) · ${indexKb}KB · votes-index ${compactVotes.length}건`,
  );
}

main();
