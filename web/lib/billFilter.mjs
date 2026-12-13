import { classifyProcStatus, PROC_STATUS_OPTIONS } from "./billStatus.mjs";
import { formatProposer } from "./format.js";
import { buildKindOptions, kindOf } from "./proposerKind.mjs";

// 처리 상태 5분류(가결·대안반영·폐기·부결·철회·계류)는 billStatus.mjs가 정의한다.
export { classifyProcStatus, PROC_STATUS_OPTIONS };

export const SORT_OPTIONS = [
  { value: "propose_desc", label: "최신 발의일순" },
  { value: "propose_asc", label: "오래된 발의일순" },
  { value: "proc_desc", label: "최근 처리일순" },
];

export const UNASSIGNED_COMMITTEE = "소관 미정";
export const UNKNOWN_PARTY = "기타·미분류";

/**
 * Build sorted unique option arrays for committee, party, and proposer dropdowns.
 */
export function buildFilterOptions(bills = []) {
  const proposerSet = new Set();
  const committeeSet = new Set();
  const partySet = new Set();
  let hasUnassignedCommittee = false;
  let hasUnknownParty = false;

  for (const bill of bills ?? []) {
    if (bill?.proposer) proposerSet.add(bill.proposer);
    const committee = (bill?.committee || "").trim();
    if (!committee || committee === UNASSIGNED_COMMITTEE) {
      hasUnassignedCommittee = true;
    } else {
      committeeSet.add(committee);
    }
    const party = (bill?.proposer_party || "").trim();
    if (!party) {
      hasUnknownParty = true;
    } else {
      partySet.add(party);
    }
  }

  const sortKo = (arr) => [...arr].sort((a, b) => a.localeCompare(b, "ko"));
  const committees = ["전체", ...sortKo(committeeSet)];
  if (hasUnassignedCommittee) committees.push(UNASSIGNED_COMMITTEE);

  const parties = ["전체", ...sortKo(partySet)];
  if (hasUnknownParty) parties.push(UNKNOWN_PARTY);

  return {
    proposers: ["전체", ...sortKo(proposerSet)],
    committees,
    parties,
    // 발의 주체(의원/정부/위원장) — 이슈 #22. 없는 구분은 목록에 넣지 않는다.
    kinds: buildKindOptions(bills),
  };
}

/**
 * Filter and sort bill index entries without mutating the source array.
 */
export function filterAndSortBills(
  bills = [],
  {
    query = "",
    proposer = "전체",
    committee = "전체",
    party = "전체",
    procStatus = "전체",
    proposerKind = "전체",
    sortBy = "propose_desc",
  } = {},
) {
  const needle = String(query || "").trim().toLowerCase();

  const filtered = (bills ?? []).filter((bill) => {
    if (
      proposer !== "전체" &&
      bill.proposer !== proposer &&
      formatProposer(bill.proposer) !== formatProposer(proposer)
    ) {
      return false;
    }

    if (proposerKind !== "전체" && kindOf(bill) !== proposerKind) return false;

    if (committee !== "전체") {
      const billCommittee = (bill.committee || "").trim();
      if (committee === UNASSIGNED_COMMITTEE) {
        if (billCommittee && billCommittee !== UNASSIGNED_COMMITTEE) return false;
      } else if (billCommittee !== committee) {
        return false;
      }
    }

    if (party !== "전체") {
      const billParty = (bill.proposer_party || "").trim();
      if (party === UNKNOWN_PARTY) {
        if (billParty) return false;
      } else if (billParty !== party) {
        return false;
      }
    }

    if (procStatus !== "전체" && classifyProcStatus(bill.proc_result) !== procStatus) {
      return false;
    }

    if (!needle) return true;
    const haystack = [
      bill.bill_name,
      bill.one_line_summary,
      bill.proposer,
      formatProposer(bill.proposer),
      bill.proposer_party,
      bill.proposer_kind,
      bill.committee,
      ...(bill.tags ?? []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });

  if (sortBy === "propose_asc") {
    return filtered.sort((a, b) =>
      (a.propose_date || "").localeCompare(b.propose_date || ""),
    );
  }

  if (sortBy === "proc_desc") {
    return filtered.sort((a, b) => {
      const aHas = Boolean(a.proc_dt);
      const bHas = Boolean(b.proc_dt);
      if (aHas !== bHas) return bHas ? 1 : -1;
      return (
        (b.proc_dt || "").localeCompare(a.proc_dt || "") ||
        (b.propose_date || "").localeCompare(a.propose_date || "")
      );
    });
  }

  return filtered.sort((a, b) =>
    (b.propose_date || "").localeCompare(a.propose_date || ""),
  );
}
