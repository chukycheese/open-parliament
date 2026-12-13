#!/usr/bin/env node
/**
 * 대용량 법안 대응 인덱스 및 상세 청크 생성 (CKCZ-88)
 *
 * 입력
 *   data/bills.json
 *   data/votes.json (선택)
 *   data/bill-alternatives.json (선택)
 *
 * 출력
 *   public/data/bills-index.json          목록·검색·필터·북마크·CSV용 경량 인덱스
 *   public/data/bills/buckets/<0..63>.json FNV-1a 해시 버킷별 상세 법안 맵 (대안 연결 alt 내장)
 *   public/data/bill-alternatives.json    위원회 대안 연결 색인(참고용 사본, 이슈 #80)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUCKET_COUNT,
  STATIC_BILL_LIMIT,
  billBucket,
  buildPartyLookup,
  encodeCompactBillIndex,
  encodeLiteBillIndex,
  selectStaticBillIds,
  toIndexEntry,
} from "../lib/billPartition.mjs";
import { alternativeContext } from "../lib/billAlternatives.mjs";
import {
  buildBillOpinionContext,
  buildMemberProposalsReverseMap,
  buildOngoingNoticesIndex,
} from "../lib/billOpinion.mjs";
import { buildBillPetitionsIndex } from "../lib/petitions.mjs";
import { buildBillRelationsIndex, hydrateBillRelations } from "../lib/billRelations.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const PUBLIC_DATA_DIR = path.join(WEB_DIR, "public", "data");
const BILLS_DIR = path.join(PUBLIC_DATA_DIR, "bills");
const CHUNKS_DIR = path.join(BILLS_DIR, "chunks");
const BUCKETS_DIR = path.join(BILLS_DIR, "buckets");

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
  const alternatives = readJson(path.join(DATA_DIR, "bill-alternatives.json"), null);
  const noticesPayload = readJson(path.join(DATA_DIR, "legislative-notices.json"), null);
  const committeeContactsPayload = readJson(path.join(DATA_DIR, "committee-contacts.json"), null);
  const memberContactsPayload = readJson(path.join(DATA_DIR, "member-contacts.json"), null);
  const memberProposals = readJson(path.join(DATA_DIR, "member-proposals.json"), null);
  const memberProposalsReverse = buildMemberProposalsReverseMap(memberProposals);
  const voteMap = new Map(votes.filter((v) => v?.bill_id).map((v) => [v.bill_id, v]));
  const partyLookup = buildPartyLookup(members);
  const staticIds = selectStaticBillIds(bills, votes, STATIC_BILL_LIMIT);
  const knownIds = new Set(bills.map((b) => b.bill_id));
  const relationsIndex = buildBillRelationsIndex(bills, { staticIds, partyLookup });

  fs.rmSync(CHUNKS_DIR, { recursive: true, force: true });
  fs.rmSync(BUCKETS_DIR, { recursive: true, force: true });
  fs.rmSync(path.join(BILLS_DIR, "chunk-map.json"), { force: true });
  fs.mkdirSync(BUCKETS_DIR, { recursive: true });

  const buckets = Array.from({ length: BUCKET_COUNT }, () => ({}));
  const indexEntries = [];

  for (const bill of bills) {
    const bucketIdx = billBucket(bill.bill_id);
    const alt = alternativeContext(alternatives, bill.bill_id, {
      staticIds,
      knownIds,
    });
    const opinion = buildBillOpinionContext(bill, {
      noticesPayload,
      committeeContactsPayload,
      memberContactsPayload,
      members,
      memberProposalsReverse,
      votes: voteMap,
      alternative: alt,
    });
    const relations = hydrateBillRelations(relationsIndex, bill.bill_id);
    const entry = {
      ...bill,
      opinion,
      ...(alt ? { alt } : {}),
      ...(relations ? { relations } : {}),
    };
    buckets[bucketIdx][bill.bill_id] = entry;
    indexEntries.push(
      toIndexEntry(bill, bucketIdx, staticIds.has(bill.bill_id), partyLookup),
    );
  }

  for (let idx = 0; idx < BUCKET_COUNT; idx += 1) {
    fs.writeFileSync(
      path.join(BUCKETS_DIR, `${idx}.json`),
      `${JSON.stringify(buckets[idx])}\n`,
    );
  }
  const indexPath = path.join(PUBLIC_DATA_DIR, "bills-index.json");
  const compactIndex = encodeCompactBillIndex(indexEntries);
  fs.writeFileSync(indexPath, `${JSON.stringify(compactIndex)}\n`);

  const liteIndexPath = path.join(PUBLIC_DATA_DIR, "bills-index-lite.json");
  const liteIndex = encodeLiteBillIndex(indexEntries);
  fs.writeFileSync(liteIndexPath, `${JSON.stringify(liteIndex)}\n`);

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

  const rawBudget = readJson(path.join(DATA_DIR, "budget.json"), null);
  const budgetItems = Array.isArray(rawBudget?.items) ? rawBudget.items : [];
  const compactBudgets = budgetItems
    .filter((b) => b?.bill_id || b?.bill_name)
    .map((b) => ({
      bill_id: b.bill_id ?? null,
      bill_no: b.bill_no ?? null,
      bill_name: b.bill_name ?? "",
      kind: b.kind ?? null,
      budget_year: b.budget_year ?? null,
      plenary_result: b.plenary_result ?? null,
      plenary_dt: b.plenary_dt ?? null,
    }));
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, "budget-index.json"),
    `${JSON.stringify(compactBudgets)}\n`,
  );

  const indexKb = (fs.statSync(indexPath).size / 1024).toFixed(0);
  const liteKb = (fs.statSync(liteIndexPath).size / 1024).toFixed(0);
  const staticCount = indexEntries.filter((entry) => entry.s === 1).length;
  // 위원회 대안 연결은 export_json.py가 별도로 쓰지만, DB 없이 빌드하는 폴백에서도
  // 동적 상세(/bills/view/)가 읽을 수 있도록 데이터 폴더 사본을 정적 폴더로 복사한다.
  const alternativesSrc = path.join(DATA_DIR, "bill-alternatives.json");
  if (fs.existsSync(alternativesSrc)) {
    fs.copyFileSync(alternativesSrc, path.join(PUBLIC_DATA_DIR, "bill-alternatives.json"));
  }

  const rawPetitions = readJson(path.join(DATA_DIR, "petitions.json"), null);
  const petitionList = Array.isArray(rawPetitions?.petitions) ? rawPetitions.petitions : [];
  const billPetitions = {
    as_of_date: rawPetitions?.as_of_date ?? null,
    by_bill: buildBillPetitionsIndex(petitionList),
  };
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, "bill-petitions.json"),
    `${JSON.stringify(billPetitions)}\n`,
  );
  const petitionsIndex = petitionList.map((p) => ({
    petit_id: p.petit_id,
    title: p.title,
    stage: p.stage,
    is_ongoing: Boolean(p.is_ongoing),
    agree_count: p.agree_count ?? 0,
    agree_end_date: p.agree_end_date ?? null,
    committee: p.committee ?? null,
    realm: p.realm ?? null,
    result_label: p.result_label ?? null,
  }));
  fs.writeFileSync(
    path.join(PUBLIC_DATA_DIR, "petitions-index.json"),
    `${JSON.stringify(petitionsIndex)}\n`,
  );

  const ongoingNotices = buildOngoingNoticesIndex(noticesPayload);
  const ongoingNoticesPath = path.join(PUBLIC_DATA_DIR, "ongoing-notices.json");
  fs.writeFileSync(ongoingNoticesPath, `${JSON.stringify(ongoingNotices)}\n`);
  const ongoingCount = Object.keys(ongoingNotices.by_bill_id).length;

  const relationsPath = path.join(DATA_DIR, "bill-relations.json");
  fs.writeFileSync(relationsPath, `${JSON.stringify(relationsIndex)}\n`);

  console.log(
    `bills-index(v2/v3): ${bills.length}건 (정적 ${staticCount}건 / 버킷 ${BUCKET_COUNT}개) · full ${indexKb}KB / lite ${liteKb}KB · votes-index ${compactVotes.length}건 · budget-index ${compactBudgets.length}건 · petitions ${petitionList.length}건 · ongoing-notices ${ongoingCount}건 · relations ${relationsIndex.stats.with_relations}건(모법묶음 ${relationsIndex.stats.same_law_groups}, 유사 ${relationsIndex.stats.similar_edges}, 패키지 ${relationsIndex.stats.package_groups})`,
  );
}

main();
