export const STATIC_BILL_LIMIT = 2000;
export const CHUNK_SIZE = 500;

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

/**
 * Resolve the detail page URL for a bill (static path or client-side viewer).
 */
export function billHref(bill) {
  if (bill?.s === 1 || bill?.s === true) {
    return `/bills/${bill.bill_id}/`;
  }
  return `/bills/view/?id=${encodeURIComponent(bill?.bill_id ?? "")}`;
}
