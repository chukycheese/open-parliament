/**
 * 모법(법률)별 개정안 묶음 — `/laws/` 허브의 순수 계산 로직 (이슈 #156).
 *
 * 법안 상세의 '같은 법률' 관계(#155 `lib/billRelations.mjs`)와 **같은 규칙**으로
 * 모법 이름을 뽑는다(`extractBaseLawName`). 그래서 법안 상세에서 "같은 법률 N건"으로
 * 보이던 묶음과 이 허브의 "○○법 개정안 N+1건"이 어긋나지 않는다.
 *
 * 개정 접미사가 없는 제정법안·특별법안은 모법이 없으므로 이 허브에서 빠진다.
 * (예: "○○특별법안"은 스스로가 모법이지 개정안이 아니다.)
 */
import { billHref, resolveProposerParty } from "./billPartition.mjs";
import { extractBaseLawName } from "./billRelations.mjs";
import { emptyStatusCounts, procStatusGroup, PROC_STATUS_GROUPS } from "./billStatus.mjs";

/** 목록 필터: 계류가 남아 있는 법률만 / 처리가 끝난 법률만. */
export const LAW_STATUS_OPTIONS = ["전체", "계류 있음", "모두 처리"];

/** 목록 정렬. 기본은 개정안이 많이 몰린 법률부터. */
export const LAW_SORT_OPTIONS = [
  { value: "count_desc", label: "개정안 많은 순" },
  { value: "latest_desc", label: "최근 발의순" },
  { value: "name_asc", label: "법률 이름순" },
];

export const LAW_SORT_VALUES = LAW_SORT_OPTIONS.map((option) => option.value);

/**
 * 법률 이름 → URL·파일 키. 32비트 해시 두 개를 이어 붙여 14자리 36진수로 만든다.
 * 한글 법률명을 주소에 그대로 쓰지 않으려는 것이고, 같은 이름은 언제나 같은 키다.
 */
export function lawKey(name) {
  const text = String(name ?? "").replace(/\s+/g, " ").trim();
  let h1 = 2166136261;
  let h2 = 0x811c9dc5 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 16777619);
    h2 = Math.imul(h2 ^ code, 2246822519);
  }
  const a = (h1 >>> 0).toString(36).padStart(7, "0");
  const b = (h2 >>> 0).toString(36).padStart(7, "0");
  return `${a}${b}`;
}

/** 법률 허브에서 특정 법률을 펼친 링크. */
export function lawHref(key) {
  return key ? `/laws/?law=${encodeURIComponent(key)}` : "/laws/";
}

/** 법률 이름으로 전체 법안 검색을 여는 링크 (묶음 밖 다른 법안까지 볼 때). */
export function lawBillsSearchHref(name) {
  const query = String(name ?? "").trim();
  return query ? `/bills/?q=${encodeURIComponent(query)}` : "/bills/";
}

function toBillEntry(bill, { staticIds, partyLookup }) {
  return {
    bill_id: bill.bill_id,
    bill_no: bill.bill_no ?? null,
    bill_name: bill.bill_name ?? "",
    propose_date: bill.propose_date ?? "",
    proposer: bill.proposer ?? "",
    proposer_party: resolveProposerParty(bill, partyLookup),
    proc_result: bill.proc_result ?? null,
    proc_dt: bill.proc_dt ?? null,
    committee: bill.committee ?? null,
    s: staticIds?.has?.(bill.bill_id) ? 1 : 0,
  };
}

function compareNewestFirst(a, b) {
  return (
    (b.propose_date || "").localeCompare(a.propose_date || "") ||
    (a.bill_id || "").localeCompare(b.bill_id || "")
  );
}

/**
 * 법안 목록 → 모법별 묶음.
 *
 * @returns {{groups: Array, stats: Object}}
 *   groups: [{ key, name, total, pending, processed, counts, latest_date, latest, bills }]
 *   stats:  { law_count, bill_count, pending, processed, multi_law_count, single_law_count }
 */
export function buildLawGroups(bills, { staticIds = null, partyLookup = null } = {}) {
  const byName = new Map();
  let billCount = 0;

  for (const bill of bills ?? []) {
    if (!bill?.bill_id) continue;
    const name = extractBaseLawName(bill.bill_name);
    if (!name) continue;

    billCount += 1;
    let group = byName.get(name);
    if (!group) {
      group = { name, counts: emptyStatusCounts(), total: 0, bills: [] };
      byName.set(name, group);
    }
    group.counts[procStatusGroup(bill.proc_result).key] += 1;
    group.total += 1;
    group.bills.push(toBillEntry(bill, { staticIds, partyLookup }));
  }

  const usedKeys = new Set();
  const groups = [];
  for (const group of byName.values()) {
    group.bills.sort(compareNewestFirst);

    let key = lawKey(group.name);
    // 32비트 해시 두 개라 실제로 겹치기 어렵지만, 겹치면 파일이 덮어써지므로
    // 결정적으로 다른 키를 찾아 둔다.
    if (usedKeys.has(key)) {
      let suffix = 2;
      while (usedKeys.has(`${key}-${suffix}`)) suffix += 1;
      key = `${key}-${suffix}`;
    }
    usedKeys.add(key);

    const latest = group.bills[0] ?? null;
    groups.push({
      key,
      name: group.name,
      total: group.total,
      pending: group.counts.pending,
      processed: group.total - group.counts.pending,
      counts: group.counts,
      latest_date: latest?.propose_date ?? "",
      latest: latest
        ? {
            bill_id: latest.bill_id,
            bill_name: latest.bill_name,
            propose_date: latest.propose_date,
            proc_result: latest.proc_result,
            s: latest.s,
          }
        : null,
      bills: group.bills,
    });
  }

  groups.sort(
    (a, b) =>
      b.total - a.total ||
      (b.latest_date || "").localeCompare(a.latest_date || "") ||
      a.name.localeCompare(b.name, "ko"),
  );

  const pending = groups.reduce((sum, group) => sum + group.pending, 0);
  const stats = {
    law_count: groups.length,
    bill_count: billCount,
    pending,
    processed: billCount - pending,
    multi_law_count: groups.filter((group) => group.total >= 2).length,
    single_law_count: groups.filter((group) => group.total === 1).length,
  };

  return { groups, stats };
}

/**
 * 묶음 → 허브 목록·검색에 쓰는 요약(개정안 본문 제외).
 * 1건짜리 법률도 목록에는 남기고, 화면은 개정안 페이지로 바로 보낸다.
 */
export function toLawSummary(group) {
  return {
    key: group.key,
    name: group.name,
    total: group.total,
    pending: group.pending,
    processed: group.processed,
    counts: group.counts,
    latest_date: group.latest_date,
    latest: group.latest,
  };
}

export function buildLawIndex(groups, { asOf = null, updated = null } = {}) {
  const laws = (groups ?? []).map(toLawSummary);
  const billCount = laws.reduce((sum, law) => sum + law.total, 0);
  const pending = laws.reduce((sum, law) => sum + law.pending, 0);
  return {
    as_of: asOf,
    updated,
    stats: {
      law_count: laws.length,
      bill_count: billCount,
      pending,
      processed: billCount - pending,
      multi_law_count: laws.filter((law) => law.total >= 2).length,
      single_law_count: laws.filter((law) => law.total === 1).length,
    },
    laws,
  };
}

/** 검색어 비교용 — 공백과 대소문자를 무시한다("조세 특례" = "조세특례"). */
function normalizeQuery(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, "");
}

/**
 * 허브 목록의 검색·필터·정렬 (클라이언트).
 * `laws`는 toLawSummary 결과 배열.
 */
export function filterAndSortLaws(laws, { q = "", status = "전체", sort = "count_desc" } = {}) {
  const needle = normalizeQuery(q);

  let rows = (laws ?? []).filter((law) => {
    if (status === "계류 있음" && !(law.pending > 0)) return false;
    if (status === "모두 처리" && law.pending > 0) return false;
    if (!needle) return true;
    return normalizeQuery(law.name).includes(needle);
  });

  const comparators = {
    count_desc: (a, b) =>
      b.total - a.total ||
      (b.latest_date || "").localeCompare(a.latest_date || "") ||
      a.name.localeCompare(b.name, "ko"),
    latest_desc: (a, b) =>
      (b.latest_date || "").localeCompare(a.latest_date || "") ||
      b.total - a.total ||
      a.name.localeCompare(b.name, "ko"),
    name_asc: (a, b) => a.name.localeCompare(b.name, "ko"),
  };

  rows = [...rows].sort(comparators[sort] ?? comparators.count_desc);
  return rows;
}

/** 처리 상태 분포 비율(%) — 막대 너비. 0건이면 빈 배열. */
export function lawStatusShares(law) {
  const total = Number(law?.total) || 0;
  if (!total) return [];
  return PROC_STATUS_GROUPS.map((group) => {
    const value = Number(law?.counts?.[group.key]) || 0;
    return {
      key: group.key,
      label: group.label,
      value,
      pct: (value / total) * 100,
    };
  }).filter((segment) => segment.value > 0);
}

/** 화면 링크 — 개정안 1건이면 그 법안으로, 2건 이상이면 허브에서 펼친다. */
export function lawEntryHref(law) {
  if (!law) return "/laws/";
  if (law.total === 1 && law.latest?.bill_id) {
    return billHref({ bill_id: law.latest.bill_id, s: law.latest.s });
  }
  return lawHref(law.key);
}
