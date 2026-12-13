import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { searchEntities } from "./globalSearch.mjs";

const FIXTURES = {
  bills: [
    {
      bill_id: "B1",
      bill_name: "반도체산업 경쟁력 강화 특별법안",
      one_line_summary: "반도체 클러스터 세제 지원",
      proposer: "홍길동의원 등 10인",
      committee: "산업통상자원중소벤처기업위원회",
      tags: ["#반도체", "#산업"],
    },
    {
      bill_id: "B2",
      bill_name: "인공지능 기본법",
      one_line_summary: "AI 거버넌스 수립",
      proposer: "김철수의원 등 12인",
      committee: "과학기술정보방송통신위원회",
      tags: ["#AI"],
    },
  ],
  members: [
    { mona_cd: "M1", hg_nm: "홍길동", poly_nm: "더불어민주당", orig_nm: "서울 강남구갑" },
    { mona_cd: "M2", hg_nm: "김영희", poly_nm: "국민의힘", orig_nm: "경기 용인시갑 반도체" },
  ],
  votes: [
    { bill_id: "V1", bill_name: "반도체 특별법 대안", proc_result: "원안가결" },
    { bill_id: "V2", bill_name: "민생회복지원금 특별조치법", proc_result: "수정가결" },
  ],
  budgets: [
    {
      bill_id: "BG1",
      bill_name: "2026년도 예산안",
      kind: "본예산",
      budget_year: 2026,
      plenary_result: "수정가결",
    },
    {
      bill_id: "BG2",
      bill_name: "2025년도 반도체기금운용계획안",
      kind: "기금",
      budget_year: 2025,
      plenary_result: "원안가결",
    },
  ],
};

describe("globalSearch helpers", () => {
  it("returns empty grouped results for blank queries", () => {
    assert.deepEqual(searchEntities("   ", FIXTURES), {
      bills: [],
      members: [],
      votes: [],
      budgets: [],
      total: 0,
    });
  });

  it("matches across bills, members, votes, and budgets case-insensitively", () => {
    const res = searchEntities("반도체", FIXTURES);
    assert.equal(res.bills.length, 1);
    assert.equal(res.bills[0].bill_id, "B1");
    assert.equal(res.members.length, 1);
    assert.equal(res.members[0].mona_cd, "M2");
    assert.equal(res.votes.length, 1);
    assert.equal(res.votes[0].bill_id, "V1");
    assert.equal(res.budgets.length, 1);
    assert.equal(res.budgets[0].bill_id, "BG2");
    assert.equal(res.total, 4);

    const budgetByYear = searchEntities("2026", FIXTURES);
    assert.equal(budgetByYear.budgets.length, 1);
    assert.equal(budgetByYear.budgets[0].bill_id, "BG1");

    const aiRes = searchEntities("ai", FIXTURES);
    assert.equal(aiRes.bills[0].bill_id, "B2");

    const spacedProposerRes = searchEntities("홍길동 의원", FIXTURES);
    assert.equal(spacedProposerRes.bills.length, 1);
    assert.equal(spacedProposerRes.bills[0].bill_id, "B1");
  });

  it("enforces limitPerGroup cap", () => {
    const manyBills = Array.from({ length: 10 }, (_, i) => ({
      bill_id: `B${i}`,
      bill_name: `테스트 법안 ${i}`,
    }));
    const res = searchEntities("테스트", { bills: manyBills }, 3);
    assert.equal(res.bills.length, 3);
  });
});
