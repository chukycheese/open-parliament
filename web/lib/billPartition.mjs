export const STATIC_BILL_LIMIT = 2000;
export const CHUNK_SIZE = 500;
export const BUCKET_COUNT = 64;

/**
 * Compute a deterministic [0, bucketCount) bucket index for a bill_id (FNV-1a 32-bit).
 */
export function billBucket(billId, bucketCount = BUCKET_COUNT) {
  const safeCount = Math.max(1, Number(bucketCount) || BUCKET_COUNT);
  const str = billId == null ? "" : String(billId);
  if (!str) return 0;
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % safeCount;
}

/**
 * Select bill IDs that receive pre-rendered static detail pages (/bills/[id]/):
 * all bills linked to plenary votes plus the newest `limit` bills.
 */
export function selectStaticBillIds(bills, votes = [], limit = STATIC_BILL_LIMIT) {
  const ids = new Set();
  for (const vote of votes ?? []) {
    if (vote?.bill_id) ids.add(vote.bill_id);
    if (vote?.alt_bill_id) ids.add(vote.alt_bill_id);
  }
  const safeLimit = Math.max(0, limit);
  for (let i = 0; i < Math.min(safeLimit, bills.length); i += 1) {
    if (bills[i]?.bill_id) ids.add(bills[i].bill_id);
  }
  return ids;
}

/**
 * Build a Map of member Korean name (`hg_nm`) to party name (`poly_nm`).
 */
export function buildPartyLookup(members = []) {
  const map = new Map();
  for (const member of members ?? []) {
    if (member?.hg_nm && member?.poly_nm && !map.has(member.hg_nm)) {
      map.set(member.hg_nm, member.poly_nm);
    }
  }
  return map;
}

/**
 * Resolve lead proposer party from explicit bill field or member lookup.
 */
export function resolveProposerParty(bill, partyLookup = null) {
  if (bill?.proposer_party) return bill.proposer_party;
  if (!partyLookup || !bill?.proposer) return null;
  const match = String(bill.proposer)
    .trim()
    .match(/^([가-힣]{2,6}?)(?:\s*의원|[ㆍ·])/);
  if (!match) return null;
  return partyLookup.get(match[1]) ?? null;
}

/**
 * Project a full bill record into a compact index entry for list, search, bookmarks, and CSV export.
 */
export function toIndexEntry(bill, chunkIndex, isStatic, partyLookup = null) {
  return {
    bill_id: bill.bill_id,
    bill_no: bill.bill_no ?? null,
    bill_name: bill.bill_name ?? "",
    proposer: bill.proposer ?? "",
    proposer_party: resolveProposerParty(bill, partyLookup),
    proposer_kind: bill.proposer_kind ?? null,
    committee: bill.committee ?? null,
    propose_date: bill.propose_date ?? "",
    proc_result: bill.proc_result ?? null,
    proc_dt: bill.proc_dt ?? null,
    one_line_summary: bill.one_line_summary ?? "",
    tags: Array.isArray(bill.tags) ? bill.tags : [],
    detail_link: bill.detail_link ?? null,
    c: chunkIndex,
    s: isStatic ? 1 : 0,
  };
}

const HTTPS_DETAIL_PREFIX = "https://likms.assembly.go.kr/bill/billDetail.do?billId=";
const HTTP_DETAIL_PREFIX = "http://likms.assembly.go.kr/bill/billDetail.do?billId=";
const AGE_SUFFIX = "&ageFrom=22&ageTo=22";

function encodeDetailLink(link, billId) {
  if (!link) return 0;
  if (billId) {
    if (link === `${HTTPS_DETAIL_PREFIX}${billId}`) return 1;
    if (link === `${HTTP_DETAIL_PREFIX}${billId}`) return 2;
    if (link === `${HTTP_DETAIL_PREFIX}${billId}${AGE_SUFFIX}`) return 3;
    if (link === `${HTTPS_DETAIL_PREFIX}${billId}${AGE_SUFFIX}`) return 4;
  }
  return link;
}

function decodeDetailLink(codeOrUrl, billId) {
  if (codeOrUrl === 0 || codeOrUrl == null || codeOrUrl === "") return null;
  if (codeOrUrl === 1) return `${HTTPS_DETAIL_PREFIX}${billId}`;
  if (codeOrUrl === 2) return `${HTTP_DETAIL_PREFIX}${billId}`;
  if (codeOrUrl === 3) return `${HTTP_DETAIL_PREFIX}${billId}${AGE_SUFFIX}`;
  if (codeOrUrl === 4) return `${HTTPS_DETAIL_PREFIX}${billId}${AGE_SUFFIX}`;
  return String(codeOrUrl);
}

/**
 * Encode `toIndexEntry` objects into compact v2 dictionary + tuple rows for smaller JSON payloads.
 */
export function encodeCompactBillIndex(entries = []) {
  const dictIndex = (list, map, val) => {
    if (val == null || val === "") return -1;
    let idx = map.get(val);
    if (idx === undefined) {
      idx = list.length;
      list.push(val);
      map.set(val, idx);
    }
    return idx;
  };

  const committees = [];
  const committeeMap = new Map();
  const parties = [];
  const partyMap = new Map();
  const kinds = [];
  const kindMap = new Map();
  const results = [];
  const resultMap = new Map();

  const rows = (entries ?? []).map((e) => [
    e.bill_id,
    e.bill_no ?? null,
    e.bill_name ?? "",
    e.proposer ?? "",
    dictIndex(parties, partyMap, e.proposer_party),
    dictIndex(kinds, kindMap, e.proposer_kind),
    dictIndex(committees, committeeMap, e.committee),
    e.propose_date ?? "",
    dictIndex(results, resultMap, e.proc_result),
    e.proc_dt ?? null,
    e.one_line_summary ?? "",
    Array.isArray(e.tags) ? e.tags : [],
    encodeDetailLink(e.detail_link, e.bill_id),
    e.c ?? 0,
    e.s ? 1 : 0,
  ]);

  return {
    v: 2,
    committees,
    parties,
    kinds,
    results,
    rows,
  };
}

/**
 * Encode `toIndexEntry` objects into lightweight v3 index without `one_line_summary`/`tags`
 * (~3.5x smaller wire payload for instant search/filter startup).
 */
export function encodeLiteBillIndex(entries = []) {
  const full = encodeCompactBillIndex(entries);
  return {
    v: 3,
    committees: full.committees,
    parties: full.parties,
    kinds: full.kinds,
    results: full.results,
    rows: full.rows.map((r) => [
      r[0],
      r[1],
      r[2],
      r[3],
      r[4],
      r[5],
      r[6],
      r[7],
      r[8],
      r[9],
      r[12],
      r[13],
      r[14],
    ]),
  };
}

/**
 * Decode compact v2/v3 payload (or pass through legacy v1 array) into bill index entries.
 */
export function decodeCompactBillIndex(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || (payload.v !== 2 && payload.v !== 3) || !Array.isArray(payload.rows)) {
    return [];
  }

  const committees = Array.isArray(payload.committees) ? payload.committees : [];
  const parties = Array.isArray(payload.parties) ? payload.parties : [];
  const kinds = Array.isArray(payload.kinds) ? payload.kinds : [];
  const results = Array.isArray(payload.results) ? payload.results : [];

  const at = (list, idx) => (typeof idx === "number" && idx >= 0 ? list[idx] ?? null : null);

  if (payload.v === 3) {
    return payload.rows.map((r) => {
      const billId = r[0];
      return {
        bill_id: billId,
        bill_no: r[1] ?? null,
        bill_name: r[2] ?? "",
        proposer: r[3] ?? "",
        proposer_party: at(parties, r[4]),
        proposer_kind: at(kinds, r[5]),
        committee: at(committees, r[6]),
        propose_date: r[7] ?? "",
        proc_result: at(results, r[8]),
        proc_dt: r[9] ?? null,
        one_line_summary: "",
        tags: [],
        detail_link: decodeDetailLink(r[10], billId),
        c: r[11] ?? 0,
        s: r[12] ? 1 : 0,
        lite: true,
      };
    });
  }

  return payload.rows.map((r) => {
    const billId = r[0];
    return {
      bill_id: billId,
      bill_no: r[1] ?? null,
      bill_name: r[2] ?? "",
      proposer: r[3] ?? "",
      proposer_party: at(parties, r[4]),
      proposer_kind: at(kinds, r[5]),
      committee: at(committees, r[6]),
      propose_date: r[7] ?? "",
      proc_result: at(results, r[8]),
      proc_dt: r[9] ?? null,
      one_line_summary: r[10] ?? "",
      tags: Array.isArray(r[11]) ? r[11] : [],
      detail_link: decodeDetailLink(r[12], billId),
      c: r[13] ?? 0,
      s: r[14] ? 1 : 0,
    };
  });
}

/**
 * Resolve the detail page URL for a bill (static path or client-side viewer).
 */
export function billHref(bill) {
  if (bill?.s === 1 || bill?.s === true) {
    return `/bills/${bill.bill_id}/`;
  }
  return `/bills/view/?id=${encodeURIComponent(bill?.bill_id ?? "")}`;
}
