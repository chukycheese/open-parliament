import { formatProposer } from "./format.js";

/**
 * Case-insensitive client-side search across bills, members, plenary votes, budget items, laws, and petitions.
 */
export function searchEntities(
  query,
  { bills = [], members = [], votes = [], budgets = [], laws = [], petitions = [] } = {},
  limitPerGroup = 5,
) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) {
    return {
      bills: [],
      members: [],
      votes: [],
      budgets: [],
      laws: [],
      petitions: [],
      total: 0,
    };
  }
  const compactNeedle = needle.replace(/\s+/g, "");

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

  const matchedLaws = [];
  for (const law of laws ?? []) {
    const name = String(law?.name ?? "").toLowerCase();
    if (!name) continue;
    if (
      name.includes(needle) ||
      (compactNeedle && name.replace(/\s+/g, "").includes(compactNeedle))
    ) {
      matchedLaws.push(law);
      if (matchedLaws.length >= limitPerGroup) break;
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

  const matchedPetitions = [];
  for (const p of petitions ?? []) {
    const haystack = [p?.title, p?.committee, p?.realm, p?.result_label]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (haystack.includes(needle)) {
      matchedPetitions.push(p);
      if (matchedPetitions.length >= limitPerGroup) break;
    }
  }

  return {
    bills: matchedBills,
    members: matchedMembers,
    votes: matchedVotes,
    budgets: matchedBudgets,
    laws: matchedLaws,
    petitions: matchedPetitions,
    total:
      matchedBills.length +
      matchedMembers.length +
      matchedVotes.length +
      matchedBudgets.length +
      matchedLaws.length +
      matchedPetitions.length,
  };
}
