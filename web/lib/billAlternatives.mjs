/**
 * 위원회 대안 법안 ↔ 대안반영폐기 법안 연결 (이슈 #80).
 *
 * `web/data/bill-alternatives.json`(fetch_bill_alternatives.py / export_json.py 산출물)은
 * 두 색인을 담는다.
 * - substitutes[alt_bill_id]  : 대안 법안. reflected[] 에 반영된 원안 목록
 * - by_original[original_id]  : 원안 → 반영된 대안 요약
 *
 * 여기 함수는 모두 순수 함수라 정적 빌드(서버 컴포넌트)와 동적 상세(클라이언트)에서
 * 같은 규칙으로 링크·문구를 만든다.
 */

const LIKMS_DETAIL = "https://likms.assembly.go.kr/bill/billDetail.do?billId=";

/** 국회 의안정보시스템 원문 링크. */
export function likmsDetailLink(billId) {
  return billId ? `${LIKMS_DETAIL}${billId}&ageFrom=22&ageTo=22` : null;
}

/**
 * 원안 법안이 반영된 대안 요약을 돌려준다 (없으면 null).
 * @param {object|null} payload bill-alternatives.json
 * @param {string|null} billId 원안 법안 ID
 */
export function getReflectedInto(payload, billId) {
  if (!payload || !billId) return null;
  return payload.by_original?.[billId] ?? null;
}

/** 대안 법안에 반영된 원안 목록을 돌려준다 (대안이 아니면 빈 배열). */
export function getReflectedBills(payload, billId) {
  if (!payload || !billId) return [];
  const entry = payload.substitutes?.[billId];
  return Array.isArray(entry?.reflected) ? entry.reflected : [];
}

/** 대안 법안 자신의 요약 (대안이 아니면 null). */
export function getSubstitute(payload, billId) {
  if (!payload || !billId) return null;
  return payload.substitutes?.[billId] ?? null;
}

/**
 * 연결된 법안의 링크를 정한다.
 * 우리 사이트에 정적 페이지가 있으면 그리로, 데이터에는 있으나 정적 페이지가 없으면
 * 동적 뷰어로, 데이터에 없으면 국회 의안정보시스템 원문으로 보낸다.
 *
 * @param {string|null} billId 대상 법안 ID
 * @param {string|null} detailLink 국회 원문 링크(bill-alternatives.json의 detail_link)
 * @param {{staticIds?: Set<string>|null, knownIds?: {has: Function}|null}} options
 * @returns {{href: string, internal: boolean}}
 */
export function resolveAlternativeLink(billId, detailLink, options = {}) {
  const { staticIds = null, knownIds = null } = options;
  if (billId) {
    if (staticIds?.has?.(billId)) {
      return { href: `/bills/${billId}/`, internal: true };
    }
    if (knownIds?.has?.(billId)) {
      return { href: `/bills/view/?id=${encodeURIComponent(billId)}`, internal: true };
    }
  }
  return { href: detailLink || "https://likms.assembly.go.kr/bill/main.do", internal: false };
}

/**
 * 의원 발의 카드에 붙일 `↳ 반영 대안` 정보를 만든다.
 * 반영된 대안이 없으면 null — 카드에 줄을 추가하지 않는다.
 */
export function alternativeForProposal(payload, billId, options = {}) {
  const entry = getReflectedInto(payload, billId);
  if (!entry) return null;
  const { href, internal } = resolveAlternativeLink(
    entry.alt_bill_id,
    entry.detail_link,
    options,
  );
  return {
    bill_id: entry.alt_bill_id,
    bill_no: entry.alt_bill_no ?? null,
    name: entry.alt_display_name || entry.alt_bill_name || "대안 법안",
    committee: entry.committee ?? null,
    decision_date: entry.decision_date ?? null,
    href,
    internal,
  };
}

/**
 * 법안 상세에 표시할 연결 묶음을 만든다.
 * - 원안이면 `reflectedIn` (그 법안이 반영된 대안)
 * - 대안이면 `reflected` (이 대안에 반영된 원안 목록)
 * 둘 다 없으면 null.
 */
export function alternativeContext(payload, billId, options = {}) {
  const reflectedInEntry = getReflectedInto(payload, billId);
  const substitute = getSubstitute(payload, billId);
  const reflected = (substitute?.reflected ?? []).map((row) => {
    const link = resolveAlternativeLink(row.bill_id, likmsDetailLink(row.bill_id), options);
    return { ...row, href: link.href, internal: link.internal };
  });

  let reflectedIn = null;
  if (reflectedInEntry) {
    const link = resolveAlternativeLink(
      reflectedInEntry.alt_bill_id,
      reflectedInEntry.detail_link,
      options,
    );
    reflectedIn = { ...reflectedInEntry, href: link.href, internal: link.internal };
  }

  if (!reflectedIn && reflected.length === 0) return null;
  return {
    reflectedIn,
    substitute: substitute
      ? {
          bill_id: substitute.bill_id,
          bill_no: substitute.bill_no ?? null,
          name: substitute.display_name || substitute.bill_name || "대안 법안",
          committee: substitute.committee ?? null,
          decision_date: substitute.decision_date ?? null,
        }
      : null,
    reflected,
  };
}
