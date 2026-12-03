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
 * Project a full bill record into a compact index entry for list, search, bookmarks, and CSV export.
 */
export function toIndexEntry(bill, chunkIndex, isStatic) {
  return {
    bill_id: bill.bill_id,
    bill_no: bill.bill_no ?? null,
    bill_name: bill.bill_name ?? "",
    proposer: bill.proposer ?? "",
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
