import test from "node:test";
import assert from "node:assert/strict";

import {
  STAGES,
  filterItems,
  highlights,
  itemTitle,
  progress,
  shortDate,
  sortItems,
  stageStates,
  summarize,
  voteHref,
  voteParts,
  yearLabel,
} from "./budget.mjs";

const budgetItem = {
  key: "2221032",
  bill_no: "2221032",
  bill_name: "2027년도 예산안(정부)",
  kind: "본예산",
  fiscal_year: 2027,
  propose_dt: "2026-09-03",
  judge_submit_dt: "2026-11-04",
  judge_present_dt: "2026-11-04",
  judge_resolve_dt: null,
  plenary_present_dt: "2026-12-02",
  plenary_resolve_dt: "2026-12-02",
  proc_result: "수정가결",
  votes: { yes: 181, no: 34, abstain: 36, total: 251 },
  vote_bill_id: null,
  link_url: "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_D2R6",
};

const settlement = {
  key: "2219079",
  bill_name: "2025회계연도 결산(정부)",
  kind: "결산",
  fiscal_year: 2025,
  propose_dt: "2026-05-29",
  judge_submit_dt: "2026-08-24",
  judge_present_dt: "2026-08-24",
  judge_resolve_dt: "2026-12-02",
  plenary_resolve_dt: "2026-12-02",
  votes: { yes: 242, no: 0, abstain: 3, total: 245 },
};

const oldFund = {
  key: "2217954",
  bill_name: "2026년도 임금채권보장기금운용계획변경안(정부)",
  kind: "기금",
  fiscal_year: 2026,
  propose_dt: "2026-03-31",
  judge_submit_dt: "2026-04-07",
  judge_present_dt: "2026-04-07",
  judge_resolve_dt: "2026-04-10",
  plenary_resolve_dt: "2026-04-10",
  votes: { yes: 222, no: 5, abstain: 5, total: 232 },
};

test("단계 상태: 뒤 단계가 처리됐는데 날짜가 비면 missing", () => {
  const states = stageStates(budgetItem);
  assert.equal(states.length, STAGES.length);
  assert.deepEqual(
    states.map((stage) => stage.state),
    ["done", "done", "done", "missing", "done"],
  );
  assert.equal(states[3].date, null);
});

test("단계 상태: 첫 단계만 있으면 나머지는 upcoming", () => {
  const states = stageStates({ propose_dt: "2026-09-03" });
  assert.deepEqual(
    states.map((stage) => stage.state),
    ["done", "upcoming", "upcoming", "upcoming", "upcoming"],
  );
});

test("진행도", () => {
  assert.deepEqual(progress(budgetItem), { done: 4, total: 5, complete: false });
  assert.deepEqual(progress(settlement), { done: 5, total: 5, complete: true });
});

test("제목·회계연도 표기", () => {
  assert.equal(itemTitle("2027년도 예산안(정부)"), "2027년도 예산안");
  assert.equal(itemTitle("2025회계연도 결산(정부)"), "2025회계연도 결산");
  assert.equal(itemTitle("2027년도 임대형 민자사업(BTL) 한도액안(정부)"), "2027년도 임대형 민자사업(BTL) 한도액안");
  assert.equal(yearLabel(budgetItem), "2027 회계연도");
  assert.equal(yearLabel({ fiscal_year: null }), "회계연도 미상");
});

test("표결 수 백분율과 링크", () => {
  const parts = voteParts(budgetItem.votes);
  assert.equal(parts.total, 251);
  assert.ok(Math.abs(parts.pct.yes - (181 / 251) * 100) < 1e-9);
  assert.equal(voteParts({}).total, 0);
  assert.equal(voteHref(budgetItem), null);
  assert.equal(voteHref({ vote_bill_id: "PRC_V" }), "/votes/PRC_V/");
});

test("날짜 표기", () => {
  assert.equal(shortDate("2026-12-02"), "2026.12.02");
  assert.equal(shortDate("2026-12"), "2026.12");
  assert.equal(shortDate(null), null);
});

test("필터: 회계연도·구분", () => {
  const items = [budgetItem, settlement, oldFund];
  assert.equal(filterItems(items, {}).length, 3);
  assert.deepEqual(filterItems(items, { kind: "결산" }), [settlement]);
  assert.deepEqual(filterItems(items, { year: 2027 }), [budgetItem]);
  assert.deepEqual(filterItems(items, { year: 2026, kind: "기금" }), [oldFund]);
  assert.equal(filterItems(items, { year: "전체", kind: "전체" }).length, 3);
});

test("정렬: 의결일 → 제안일 → 구분", () => {
  const sorted = sortItems([oldFund, budgetItem, settlement]);
  assert.equal(sorted[0].key, "2221032"); // 본예산이 결산보다 먼저 (같은 의결일)
  assert.equal(sorted[1].key, "2219079");
  assert.equal(sorted[2].key, "2217954");
});

test("하이라이트: 가장 최근 의결일 묶음만", () => {
  const picked = highlights([oldFund, budgetItem, settlement], 6);
  assert.deepEqual(picked.map((item) => item.key), ["2221032", "2219079"]);
  assert.deepEqual(highlights([], 6), []);
  assert.deepEqual(highlights([{ key: "x", plenary_resolve_dt: null }]), []);
  assert.equal(highlights([budgetItem, settlement], 1).length, 1);
});

test("요약", () => {
  const stats = summarize([budgetItem, settlement, oldFund]);
  assert.equal(stats.total, 3);
  assert.equal(stats.resolved, 3);
  assert.equal(stats.withVotes, 3);
  assert.deepEqual(stats.years, [2027, 2026, 2025]);
  assert.equal(stats.byKind["기금"], 1);
});
