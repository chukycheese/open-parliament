import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildFilterOptions,
  classifyProcStatus,
  filterAndSortBills,
  UNASSIGNED_COMMITTEE,
  UNKNOWN_PARTY,
} from "./billFilter.mjs";

const SAMPLE_BILLS = [
  {
    bill_id: "B1",
    bill_name: "인공지능 기본법 일부개정법률안",
    proposer: "홍길동의원 등 10인",
    proposer_party: "더불어민주당",
    committee: "과학기술정보방송통신위원회",
    propose_date: "2026-10-01",
    proc_result: "원안가결",
    proc_dt: "2026-11-20",
    one_line_summary: "AI 안전성 강화",
    tags: ["#AI"],
  },
  {
    bill_id: "B2",
    bill_name: "조세특례제한법 일부개정법률안",
    proposer: "김철수의원 등 12인",
    proposer_party: "국민의힘",
    committee: "기획재정위원회",
    propose_date: "2026-11-10",
    proc_result: null,
    proc_dt: null,
    one_line_summary: "반도체 세액공제 연장",
    tags: ["#세제"],
  },
  {
    bill_id: "B3",
    bill_name: "노동조합법 개정안",
    proposer: "이영희의원 등 10인",
    proposer_party: "조국혁신당",
    committee: null,
    propose_date: "2026-09-15",
    proc_result: "대안반영폐기",
    proc_dt: "2026-11-25",
    one_line_summary: "노사 교섭 절차 개선",
    tags: ["#노동"],
  },
  {
    bill_id: "B4",
    bill_name: "정부 제출 예산부수법안",
    proposer: "정부",
    proposer_party: null,
    committee: "기획재정위원회",
    propose_date: "2026-11-01",
    proc_result: "철회",
    proc_dt: "2026-11-05",
    one_line_summary: "세입 세출 정비",
    tags: ["#예산"],
  },
];

describe("billFilter helpers", () => {
  it("classifies proc_result into status buckets", () => {
    assert.equal(classifyProcStatus(null), "계류");
    assert.equal(classifyProcStatus("원안가결"), "가결");
    assert.equal(classifyProcStatus("수정가결"), "가결");
    assert.equal(classifyProcStatus("대안반영폐기"), "폐기·부결");
    assert.equal(classifyProcStatus("철회"), "폐기·부결");
  });

  it("extracts sorted filter options including unassigned/unknown fallbacks", () => {
    const opts = buildFilterOptions(SAMPLE_BILLS);
    assert.equal(opts.committees[0], "전체");
    assert.ok(opts.committees.includes("기획재정위원회"));
    assert.equal(opts.committees.at(-1), UNASSIGNED_COMMITTEE);
    assert.equal(opts.parties[0], "전체");
    assert.ok(opts.parties.includes("국민의힘"));
    assert.equal(opts.parties.at(-1), UNKNOWN_PARTY);
  });

  it("filters by committee, party, procStatus, proposer, and query", () => {
    const res = filterAndSortBills(SAMPLE_BILLS, {
      committee: "기획재정위원회",
      party: "국민의힘",
      procStatus: "계류",
      query: "세액공제",
    });
    assert.deepEqual(
      res.map((b) => b.bill_id),
      ["B2"],
    );

    const unassigned = filterAndSortBills(SAMPLE_BILLS, {
      committee: UNASSIGNED_COMMITTEE,
    });
    assert.deepEqual(
      unassigned.map((b) => b.bill_id),
      ["B3"],
    );

    const discarded = filterAndSortBills(SAMPLE_BILLS, {
      procStatus: "폐기·부결",
    });
    assert.deepEqual(
      discarded.map((b) => b.bill_id),
      ["B4", "B3"],
    );
  });

  it("sorts by propose_desc, propose_asc, and proc_desc cleanly", () => {
    assert.deepEqual(
      filterAndSortBills(SAMPLE_BILLS, { sortBy: "propose_desc" }).map((b) => b.bill_id),
      ["B2", "B4", "B1", "B3"],
    );
    assert.deepEqual(
      filterAndSortBills(SAMPLE_BILLS, { sortBy: "propose_asc" }).map((b) => b.bill_id),
      ["B3", "B1", "B4", "B2"],
    );
    assert.deepEqual(
      filterAndSortBills(SAMPLE_BILLS, { sortBy: "proc_desc" }).map((b) => b.bill_id),
      ["B3", "B1", "B4", "B2"],
    );
  });
});
