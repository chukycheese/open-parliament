import { billBucket, decodeCompactBillIndex } from "./billPartition.mjs";

let indexPromise = null;
let liteIndexPromise = null;
let membersIndexPromise = null;
let votesIndexPromise = null;
let budgetIndexPromise = null;
let alternativesPromise = null;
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
