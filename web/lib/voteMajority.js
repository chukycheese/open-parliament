// Shared party-majority rule used by both the server page (aggregate table)
// and the client VoteRoster (differs highlighting). Single source of truth.
export function computeMajority(roster) {
  const parties = {};
  for (const m of roster) {
    const p = (parties[m.poly_nm] ??= { 찬성: 0, 반대: 0, 기권: 0 });
    if (m.result_vote === "찬성" || m.result_vote === "반대" || m.result_vote === "기권") {
      p[m.result_vote] += 1;
    }
  }
  const majority = {};
  for (const [party, counts] of Object.entries(parties)) {
    const participating = [
      ["찬성", counts["찬성"]],
      ["반대", counts["반대"]],
      ["기권", counts["기권"]],
    ];
    participating.sort((a, b) => b[1] - a[1]);
    const [top, topN] = participating[0];
    const tie = participating[1][1] === topN;
    majority[party] = topN > 0 && !tie ? top : null;
  }
  return majority;
}
