import assert from "node:assert/strict";
import test from "node:test";
import { VOTE_PAGE_SIZE, filterVotes, paginateVotes } from "./voteFilter.mjs";

const sampleVotes = [
  { bill_id: "V1", bill_no: "2200100", bill_name: "인공지능 발전과 신뢰 기반 조성 등에 관한 기본법안", proc_dt: "2024-12-26", proc_result: "수정가결" },
  { bill_id: "V2", bill_no: "2200200", bill_name: "반도체산업 경쟁력 강화 특별법안", proc_dt: "2025-02-01", proc_result: "원안가결" },
  { bill_id: "V3", bill_no: "2200300", bill_name: "소득세법 일부개정법률안", proc_dt: "2025-02-15", proc_result: "부결" },
];

test("filterVotes: 빈 검색어와 단일/복수 토큰 일치를 처리한다", () => {
  assert.equal(filterVotes(sampleVotes, "").length, 3);
  assert.equal(filterVotes(sampleVotes, "   ").length, 3);

  const byTitle = filterVotes(sampleVotes, "인공지능 기본법");
  assert.deepEqual(
    byTitle.map((v) => v.bill_id),
    ["V1"],
  );

  const byBillNo = filterVotes(sampleVotes, "2200200");
  assert.deepEqual(
    byBillNo.map((v) => v.bill_id),
    ["V2"],
  );

  const byResult = filterVotes(sampleVotes, "부결 2025-02");
  assert.deepEqual(
    byResult.map((v) => v.bill_id),
    ["V3"],
  );

  assert.deepEqual(filterVotes(sampleVotes, "존재하지않는키워드"), []);
});

test("paginateVotes: 페이지 범위 클램핑과 빈 배열을 안전하게 처리한다", () => {
  assert.equal(VOTE_PAGE_SIZE, 30);

  const many = Array.from({ length: 65 }, (_, i) => ({ bill_id: `V${i + 1}` }));
  const p1 = paginateVotes(many, 1, 30);
  assert.equal(p1.page, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.items.length, 30);
  assert.equal(p1.items[0].bill_id, "V1");

  const p3 = paginateVotes(many, 99, 30);
  assert.equal(p3.page, 3);
  assert.equal(p3.items.length, 5);
  assert.equal(p3.items[0].bill_id, "V61");

  const p0 = paginateVotes(many, -2, 30);
  assert.equal(p0.page, 1);

  const empty = paginateVotes([], 2, 30);
  assert.deepEqual(empty, { items: [], page: 1, totalPages: 1, total: 0 });
});
