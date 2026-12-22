import { billBucket, decodeCompactBillIndex } from "./billPartition.mjs";

let indexPromise = null;
let liteIndexPromise = null;
let membersIndexPromise = null;
let votesIndexPromise = null;
let budgetIndexPromise = null;
let alternativesPromise = null;
let ongoingNoticesPromise = null;
let billPetitionsPromise = null;
let petitionsIndexPromise = null;
let lawsIndexPromise = null;
const bucketPromises = new Map();

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`데이터를 불러오지 못했습니다 (${response.status})`);
  }
  return response.json();
}

export function loadBillsIndex() {
  if (!indexPromise) {
    indexPromise = fetchJson("/data/bills-index.json")
      .then((data) => decodeCompactBillIndex(data))
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

export function loadBillsIndexLite() {
  if (indexPromise) return indexPromise;
  if (!liteIndexPromise) {
    liteIndexPromise = fetchJson("/data/bills-index-lite.json")
      .then((data) => decodeCompactBillIndex(data))
      .catch(() => {
        liteIndexPromise = null;
        return loadBillsIndex();
      });
  }
  return liteIndexPromise;
}

export function loadMembersIndex() {
  if (!membersIndexPromise) {
    membersIndexPromise = fetchJson("/data/members-index.json").catch(() => {
      membersIndexPromise = null;
      return [];
    });
  }
  return membersIndexPromise;
}

export function loadVotesIndex() {
  if (!votesIndexPromise) {
    votesIndexPromise = fetchJson("/data/votes-index.json").catch(() => {
      votesIndexPromise = null;
      return [];
    });
  }
  return votesIndexPromise;
}

export function loadBudgetIndex() {
  if (!budgetIndexPromise) {
    budgetIndexPromise = fetchJson("/data/budget-index.json").catch(() => {
      budgetIndexPromise = null;
      return [];
    });
  }
  return budgetIndexPromise;
}

/**
 * 위원회 대안 ↔ 대안반영폐기 연결 (이슈 #80). 없으면 null로 두고 상세는 그대로 보여 준다.
 */
export function loadBillAlternatives() {
  if (!alternativesPromise) {
    alternativesPromise = fetchJson("/data/bill-alternatives.json").catch(() => {
      alternativesPromise = null;
      return null;
    });
  }
  return alternativesPromise;
}

/**
 * 진행 중인 입법예고 경량 인덱스 (이슈 #118). 없으면 빈 객체로 대체한다.
 */
export function loadOngoingNotices() {
  if (!ongoingNoticesPromise) {
    ongoingNoticesPromise = fetchJson("/data/ongoing-notices.json").catch(() => {
      ongoingNoticesPromise = null;
      return { as_of: null, by_bill_id: {} };
    });
  }
  return ongoingNoticesPromise;
}

/** 법안-청원 연결 인덱스 (이슈 #104). 없거나 비어 있으면 null을 돌려준다. */
export function loadBillPetitions() {
  if (!billPetitionsPromise) {
    billPetitionsPromise = fetchJson("/data/bill-petitions.json").catch(() => {
      billPetitionsPromise = null;
      return null;
    });
  }
  return billPetitionsPromise;
}

/** 전체 검색용 국민동의청원 인덱스 (이슈 #104). */
export function loadPetitionsIndex() {
  if (!petitionsIndexPromise) {
    petitionsIndexPromise = fetchJson("/data/petitions-index.json").catch(() => {
      petitionsIndexPromise = null;
      return [];
    });
  }
  return petitionsIndexPromise;
}

/** 전체 검색용 법률별 개정안 인덱스 (이슈 #156, CKCZ-256). */
export function loadLawsIndex() {
  if (!lawsIndexPromise) {
    lawsIndexPromise = fetchJson("/data/laws-index.json")
      .then((data) => (Array.isArray(data?.laws) ? data.laws : Array.isArray(data) ? data : []))
      .catch(() => {
        lawsIndexPromise = null;
        return [];
      });
  }
  return lawsIndexPromise;
}

export async function loadBillDetail(billId) {
  if (!billId) return null;
  const bucketIdx = billBucket(billId);
  if (!bucketPromises.has(bucketIdx)) {
    const promise = fetchJson(`/data/bills/buckets/${bucketIdx}.json`).catch((err) => {
      bucketPromises.delete(bucketIdx);
      throw err;
    });
    bucketPromises.set(bucketIdx, promise);
  }
  const bucket = await bucketPromises.get(bucketIdx);
  return bucket?.[billId] ?? null;
}
