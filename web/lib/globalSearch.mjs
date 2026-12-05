/**
 * Case-insensitive client-side search across bills, members, and plenary votes.
 */
export function searchEntities(
  query,
  { bills = [], members = [], votes = [] } = {},
  limitPerGroup = 5,
) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) {
    return { bills: [], members: [], votes: [], total: 0 };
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

  return {
    bills: matchedBills,
    members: matchedMembers,
    votes: matchedVotes,
    total: matchedBills.length + matchedMembers.length + matchedVotes.length,
  };
}
