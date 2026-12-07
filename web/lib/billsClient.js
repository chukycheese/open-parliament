import { decodeCompactBillIndex } from "./billPartition.mjs";

let indexPromise = null;
let membersIndexPromise = null;
let votesIndexPromise = null;
let chunkMapPromise = null;
let alternativesPromise = null;
const chunkPromises = new Map();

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

export function loadBillChunkMap() {
  if (!chunkMapPromise) {
    chunkMapPromise = fetchJson("/data/bills/chunk-map.json").catch((err) => {
      chunkMapPromise = null;
      throw err;
    });
  }
  return chunkMapPromise;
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
  const chunkMap = await loadBillChunkMap();
  const chunkIdx = chunkMap?.[billId];
  if (chunkIdx === undefined || chunkIdx === null) {
    return null;
  }
  if (!chunkPromises.has(chunkIdx)) {
    const promise = fetchJson(`/data/bills/chunks/${chunkIdx}.json`).catch((err) => {
      chunkPromises.delete(chunkIdx);
      throw err;
    });
    chunkPromises.set(chunkIdx, promise);
  }
  const chunk = await chunkPromises.get(chunkIdx);
  return chunk?.[billId] ?? null;
}
