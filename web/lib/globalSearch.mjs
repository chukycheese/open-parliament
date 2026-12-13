import { formatProposer } from "./format.js";

/**
 * Case-insensitive client-side search across bills, members, plenary votes, and budget items.
 */
export function searchEntities(
  query,
  { bills = [], members = [], votes = [], budgets = [] } = {},
  limitPerGroup = 5,
) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) {
    return { bills: [], members: [], votes: [], budgets: [], total: 0 };
  }

  const matchedMembers = [];
  for (const m of members ?? []) {
    const haystack = `${m?.hg_nm ?? ""} ${m?.poly_nm ?? ""} ${m?.orig_nm ?? ""}`.toLowerCase();
    if (haystack.includes(needle)) {
      matchedMembers.push(m);
      if (matchedMembers.length >= limitPerGroup) break;
    }
  }

  const matchedBills = [];
  for (const b of bills ?? []) {
    const haystack = [
      b?.bill_name,
      b?.one_line_summary,
      b?.proposer,
      formatProposer(b?.proposer),
      b?.committee,
      ...(Array.isArray(b?.tags) ? b.tags : []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (haystack.includes(needle)) {
      matchedBills.push(b);
      if (matchedBills.length >= limitPerGroup) break;
    }
  }

  const matchedVotes = [];
  for (const v of votes ?? []) {
    const haystack = `${v?.bill_name ?? ""} ${v?.proc_result ?? ""}`.toLowerCase();
    if (haystack.includes(needle)) {
      matchedVotes.push(v);
      if (matchedVotes.length >= limitPerGroup) break;
    }
  }

  const matchedBudgets = [];
  for (const bg of budgets ?? []) {
    const haystack = [
      bg?.bill_name,
      bg?.kind,
      bg?.budget_year != null ? String(bg.budget_year) : null,
      bg?.plenary_result,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (haystack.includes(needle)) {
      matchedBudgets.push(bg);
      if (matchedBudgets.length >= limitPerGroup) break;
    }
  }

  return {
    bills: matchedBills,
    members: matchedMembers,
    votes: matchedVotes,
    budgets: matchedBudgets,
    total:
      matchedBills.length +
      matchedMembers.length +
      matchedVotes.length +
      matchedBudgets.length,
  };
}
