import { billHref } from "./billPartition.mjs";

const LIKMS_DETAIL_BASE =
  "https://likms.assembly.go.kr/bill/bi/bill/detail/billDetail.do?billId=";

export function likmsBillUrl(billId) {
  if (!billId) return null;
  return `${LIKMS_DETAIL_BASE}${encodeURIComponent(billId)}`;
}

function hasBill(billMap, billId) {
  if (!billMap || !billId) return false;
  if (typeof billMap.has === "function") return billMap.has(billId);
  return Object.prototype.hasOwnProperty.call(billMap, billId);
}

function hasStaticBill(staticBillIds, billId) {
  if (!staticBillIds || !billId) return false;
  if (typeof staticBillIds.has === "function") return staticBillIds.has(billId);
  if (Array.isArray(staticBillIds)) return staticBillIds.includes(billId);
  return Boolean(staticBillIds[billId]);
}

/**
 * bill-alternatives 대상 의안 ID를 내부 페이지(/bills/[id]/ 또는 /bills/view/?id=...)
 * 또는 국회 의안정보시스템 원문 URL로 해석한다.
 */
export function resolveBillHref(
  billId,
  { billMap = null, staticBillIds = null } = {},
) {
  if (!billId) return { href: null, isInternal: false };
  if (hasBill(billMap, billId)) {
    return {
      href: billHref({
        bill_id: billId,
        s: hasStaticBill(staticBillIds, billId),
      }),
      isInternal: true,
    };
  }
  return {
    href: likmsBillUrl(billId),
    isInternal: false,
  };
}

/**
 * 특정 법안 ID에 대해 위원회 (대안) <-> 대안반영폐기 양방향 관계를 반환한다.
 * - 대안 법안: { type: "alternative", merged_count, merged_bills: [...] }
 * - 대안반영폐기 법안: { type: "merged_into", alternative: { ... } }
 */
export function resolveBillAlternativeRelation(
  billId,
  alternativesData,
  options = {},
) {
  if (!billId || !alternativesData) return null;
  const alternatives = alternativesData.alternatives;
  const mergedToAlt = alternativesData.merged_to_alt;
  if (!alternatives) return null;

  const altEntry = alternatives[billId];
  if (altEntry && Array.isArray(altEntry.merged_bills) && altEntry.merged_bills.length > 0) {
    const mergedBills = altEntry.merged_bills.map((item) => {
      const link = resolveBillHref(item.bill_id, options);
      return {
        bill_id: item.bill_id,
        bill_no: item.bill_no || "",
        bill_name: item.bill_name || "",
        proposer: item.proposer || "",
        propose_dt: item.propose_dt || "",
        href: link.href,
        isInternal: link.isInternal,
      };
    });
    return {
      type: "alternative",
      merged_count: mergedBills.length,
      merged_bills: mergedBills,
    };
  }

  const parentAltId = mergedToAlt?.[billId];
  if (!parentAltId) return null;
  const parentAlt = alternatives[parentAltId];
  if (!parentAlt) return null;

  const link = resolveBillHref(parentAlt.bill_id, options);
  return {
    type: "merged_into",
    alternative: {
      bill_id: parentAlt.bill_id,
      bill_no: parentAlt.bill_no || "",
      bill_name: parentAlt.bill_name || "",
      proposer: parentAlt.proposer || "",
      propose_dt: parentAlt.propose_dt || "",
      proc_dt: parentAlt.proc_dt || "",
      proc_result: parentAlt.proc_result || "",
      merged_count: Array.isArray(parentAlt.merged_bills)
        ? parentAlt.merged_bills.length
        : 0,
      href: link.href,
      isInternal: link.isInternal,
    },
  };
}

/**
 * 의원 대표발의 카드 등에서 사용할 '대안반영폐기 -> 반영 대안' 요약 정보만 반환한다.
 */
export function resolveMergedIntoSummary(
  billId,
  alternativesData,
  options = {},
) {
  const relation = resolveBillAlternativeRelation(billId, alternativesData, options);
  if (!relation || relation.type !== "merged_into") return null;
  return relation.alternative;
}
