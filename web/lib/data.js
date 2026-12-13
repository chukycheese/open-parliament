import fs from "node:fs";
import path from "node:path";
import {
  CHUNK_SIZE,
  STATIC_BILL_LIMIT,
  buildPartyLookup,
  resolveProposerParty,
  selectStaticBillIds,
  toIndexEntry,
} from "./billPartition.mjs";
import { buildFilterOptions } from "./billFilter.mjs";
import { buildMemberProposalsReverseMap, getTodayKst } from "./billOpinion.mjs";
import { kstDate } from "./kstTime.mjs";
import { buildOngoingNoticeItems } from "./notices.mjs";
import { hydrateBillRelations } from "./billRelations.mjs";
import { findPetitionsForBill, todayKstIso } from "./petitions.mjs";
import { buildSecretVotesFeed } from "./secretVotes.mjs";

const DATA_FILE = path.join(process.cwd(), "data", "bills.json");

let __billsCache = null; // 빌드 중에는 같은 JSON을 페이지마다 다시 파싱하지 않는다
let __billMapCache = null;
const CACHE_BILLS = process.env.NEXT_PHASE === "phase-production-build";

export function getAllBills() {
  if (CACHE_BILLS && __billsCache) return __billsCache;
  if (!fs.existsSync(DATA_FILE)) return [];
  const raw = fs.readFileSync(DATA_FILE, "utf8");
  const bills = JSON.parse(raw);
  const sorted = bills.sort((a, b) => (b.propose_date || "").localeCompare(a.propose_date || ""));
  if (CACHE_BILLS) __billsCache = sorted;
  return sorted;
}

export function getBillMap() {
  if (CACHE_BILLS && __billMapCache) return __billMapCache;
  const map = new Map(getAllBills().map((bill) => [bill.bill_id, bill]));
  if (CACHE_BILLS) __billMapCache = map;
  return map;
}

export function getBill(id) {
  return getBillMap().get(id) ?? null;
}

export function getExportMeta() {
  return readJson("export-meta.json");
}

export function getMeta(bills, exportMetaOverride = undefined) {
  const exportMeta =
    exportMetaOverride === undefined ? getExportMeta() : exportMetaOverride;
  const fallbackUpdated = bills.reduce(
    (latest, bill) => (bill.created_at > latest ? bill.created_at : latest),
    "",
  );
  const fallbackProposeDate = bills.reduce(
    (latest, bill) => ((bill.propose_date || "") > latest ? bill.propose_date : latest),
    "",
  );
  const latestCreatedAt = exportMeta?.latest_created_at || fallbackUpdated || null;
  const latestProposeDate = exportMeta?.latest_propose_date || fallbackProposeDate || null;
  return {
    count: bills.length,
    // latest_created_at·created_at은 SQLite UTC 타임스탬프다. 앞 10자를 그대로 자르면
    // UTC 15:00 이후 값이 KST 기준 하루 전으로 보인다(예: 2026-12-11 22:17 UTC =
    // 2026-12-12 07:17 KST). 화면에 쓰는 날짜는 KST로 옮긴다.
    updated: kstDate(latestCreatedAt),
    latestCreatedAt,
    // latest_propose_date는 국회가 공표한 발의일(이미 KST 달력 날짜)이라 변환하지 않는다.
    latestProposeDate: latestProposeDate ? latestProposeDate.slice(0, 10) : null,
    exportedAt: exportMeta?.exported_at || null,
    isRepoSnapshot: exportMeta ? Boolean(exportMeta.is_repo_snapshot) : true,
    pendingCount: typeof exportMeta?.pending_count === "number" ? exportMeta.pending_count : null,
    blockedCount: typeof exportMeta?.blocked_count === "number" ? exportMeta.blocked_count : null,
    totalBacklogCount:
      typeof exportMeta?.total_backlog_count === "number" ? exportMeta.total_backlog_count : null,
  };
}

// 빌드 중에는 같은 파일을 페이지마다 다시 파싱하지 않는다 (321개 의원 페이지 ×
// 1MB 세미나 JSON이면 빌드 시간이 그대로 늘어난다). 개발 모드에서는 캐시하지 않는다.
const __jsonCache = new Map();

function readJson(file) {
  const p = path.join(process.cwd(), "data", file);
  if (CACHE_BILLS && __jsonCache.has(p)) return __jsonCache.get(p);
  if (!fs.existsSync(p)) return null;
  const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
  if (CACHE_BILLS) __jsonCache.set(p, parsed);
  return parsed;
}

export function getAllMembers() {
  return readJson("members.json") ?? [];
}

export function getMember(id) {
  return readJson(path.join("members", `${id}.json`));
}

export function getAllVotes() {
  return readJson("votes.json") ?? [];
}

/**
 * 무기명·주요 표결 (web/data/secret-votes.json, 이슈 #132).
 * 국회 Open API에 의원별 찬반이 없는 표결이라 파이프라인 산출물이 아닌 정적 파일이다.
 * 스키마가 깨진 항목은 화면에서 빠지고 problems에 남는다 (lib/secretVotes.test.mjs가 검증).
 */
export function getSecretVotesFeed() {
  return buildSecretVotesFeed(readJson("secret-votes.json"));
}

/** /stats 사전 집계 결과 (scripts/build-stats.mjs가 빌드 직전에 만든다). */
export function getStats() {
  return readJson("stats.json");
}

/**
 * output: export는 generateStaticParams가 빈 배열을 돌려주면 빌드를 중단한다.
 * members.json·votes.json은 파이프라인 산출물이라 저장소에 없는 상태로도
 * 빌드가 돌아야 하므로, 비어 있으면 안내 페이지용 경로 하나를 돌려준다.
 */
export function staticParamsOrFallback(params, fallback) {
  return params.length > 0 ? params : [fallback];
}

export function getVote(id) {
  // lazy-load roster: public/data/votes/ (빌드 입력 겸 정적 서빙)
  return readJson(path.join("..", "public", "data", "votes", `${id}.json`));
}

export function getStaticBillIds() {
  return selectStaticBillIds(getAllBills(), getAllVotes(), STATIC_BILL_LIMIT);
}

export function getStaticBills() {
  const staticIds = getStaticBillIds();
  return getAllBills().filter((bill) => staticIds.has(bill.bill_id));
}

export function getBillListPreview(limit = 30) {
  const bills = getAllBills();
  const staticIds = getStaticBillIds();
  const partyLookup = buildPartyLookup(getAllMembers());
  return bills
    .slice(0, Math.max(0, limit))
    .map((bill, idx) =>
      toIndexEntry(
        bill,
        Math.floor(idx / CHUNK_SIZE),
        staticIds.has(bill.bill_id),
        partyLookup,
      ),
    );
}

export function getAllProposers() {
  const unique = new Set(getAllBills().map((bill) => bill.proposer).filter(Boolean));
  return ["전체", ...Array.from(unique).sort((a, b) => a.localeCompare(b, "ko"))];
}

export function getBillFilterOptions() {
  const partyLookup = buildPartyLookup(getAllMembers());
  const bills = getAllBills().map((bill) => ({
    ...bill,
    proposer_party: resolveProposerParty(bill, partyLookup),
  }));
  return buildFilterOptions(bills);
}

/** 의원 주최 세미나·토론회 원본 (export_json.py 산출물). */
export function getSeminarData() {
  return readJson("seminars.json");
}

/** 세미나·대표발의 주제 집계 (scripts/build-topics.mjs 산출물). */
export function getSeminarTopics() {
  return readJson("seminar-topics.json");
}

/** 의원별 대표발의 bill_id 목록 (export_json.py 산출물). */
export function getMemberProposalIds(monaCd) {
  const all = readJson("member-proposals.json");
  return all?.[monaCd] ?? null;
}

/** 위원회 대안 ↔ 대안반영폐기 연결 (fetch_bill_alternatives.py / export_json.py 산출물, 이슈 #80). */
export function getBillAlternatives() {
  return readJson("bill-alternatives.json");
}

/** 의원별 학력·당선 전 경력 (fetch_member_profiles.py / export_json.py 산출물). */
export function getMemberProfiles() {
  return readJson("member-profiles.json");
}

/** 22대 예산·결산 (fetch_budget.py / export_json.export_budget 산출물, 이슈 #81). */
export function getBudgetData() {
  return readJson("budget.json");
}

export function getMemberProfile(monaCd) {
  return getMemberProfiles()?.members?.[monaCd] ?? null;
}

/** 국회입법예고 목록 (fetch_legislative_notices.py 산출물, 이슈 #105). */
export function getLegislativeNotices() {
  return readJson("legislative-notices.json");
}

/** 소관 상임위원회 연락처·홈페이지 (fetch_legislative_notices.py 산출물, 이슈 #105). */
export function getCommitteeContacts() {
  return readJson("committee-contacts.json");
}

/** 확인된 현역 의원실 연락처 (fetch_legislative_notices.py / export_json.py 산출물, 이슈 #105). */
export function getMemberContacts() {
  return readJson("member-contacts.json");
}

/** 선관위 정치후원금센터 국회의원 후원회 정보 (fetch_donations.py 산출물, 이슈 #134). */
export function getMemberDonations() {
  return readJson("member-donations.json");
}

/** 의원 한 명의 후원회 정보. 매칭되지 않은 의원은 null. */
export function getMemberDonation(monaCd) {
  return getMemberDonations()?.members?.[monaCd] ?? null;
}

let __proposalsReverseCache = null;

/** 의원별 대표발의 bill_id 전체 맵 (export_json.py 산출물). */
export function getMemberProposalsMap() {
  return readJson("member-proposals.json");
}

/** 의원별 대표발의 bill_id -> mona_cd 역색인 (빌드 중 캐시). */
export function getMemberProposalsReverseMap() {
  if (CACHE_BILLS && __proposalsReverseCache) return __proposalsReverseCache;
  const reverse = buildMemberProposalsReverseMap(getMemberProposalsMap());
  if (CACHE_BILLS) __proposalsReverseCache = reverse;
  return reverse;
}

/** 국민동의청원 (fetch_petitions.py 산출물, 이슈 #104). */
export function getPetitionsData() {
  return readJson("petitions.json");
}

export function getPetitions() {
  const data = getPetitionsData();
  return Array.isArray(data?.petitions) ? data.petitions : [];
}

export function getPetition(petitId) {
  if (!petitId) return null;
  return getPetitions().find((p) => p?.petit_id === petitId) ?? null;
}

export function getPetitionsForBill(billId) {
  const data = getPetitionsData();
  const petitions = Array.isArray(data?.petitions) ? data.petitions : [];
  const today = data?.as_of_date || todayKstIso();
  return findPetitionsForBill(petitions, billId, today);
}

/** 사전 계산된 법안 간 관계 인접 리스트 (scripts/build-bill-index.mjs 산출물, 이슈 #155). */
export function getBillRelations(billId) {
  if (!billId) return null;
  return hydrateBillRelations(readJson("bill-relations.json"), billId);
}

/**
 * 모법(법률)별 개정안 묶음 요약 (scripts/build-laws.mjs 산출물, 이슈 #156).
 * `/laws/` 허브의 목록·검색은 public/data/laws-index.json 사본을 클라이언트가 읽고,
 * 서버는 빌드 때 이 파일로 첫 화면(요약·상위 법률 카드)을 그린다.
 */
export function getLawIndex() {
  return readJson("laws-index.json");
}

/** 진행 중인 입법예고 슬라이스만 법안 메타데이터와 결합해 반환한다 (이슈 #116). */
export function getOngoingNoticeItems(todayOverride = null) {
  const noticesPayload = getLegislativeNotices();
  if (!noticesPayload) return [];
  const bills = getAllBills();
  const staticIds = getStaticBillIds();
  return buildOngoingNoticeItems(noticesPayload, bills, {
    staticIds,
    today: todayOverride || noticesPayload.as_of || getTodayKst(),
  });
}
