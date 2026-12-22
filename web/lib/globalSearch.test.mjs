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
  laws: [
    {
      key: "law-semi",
      name: "반도체산업 경쟁력 강화 및 지원에 관한 특별법",
      total: 4,
      pending: 3,
      processed: 1,
      latest_date: "2026-03-01",
    },
    {
      key: "law-ai",
      name: "인공지능 발전과 신뢰 기반 조성 등에 관한 기본법",
      total: 2,
      pending: 2,
      processed: 0,
      latest_date: "2026-02-15",
    },
    {
      key: "law-tax",
      name: "조세특례제한법",
      total: 12,
      pending: 10,
      processed: 2,
      latest_date: "2026-04-01",
    },
  ],
  petitions: [
    {
      petit_id: "PET1",
      title: "반도체 클러스터 전력망 확충 촉구 청원",
      stage: "동의진행",
      is_ongoing: true,
      agree_count: 15200,
      committee: "산업통상자원중소벤처기업위원회",
      realm: "산업/통상",
      result_label: null,
    },
    {
      petit_id: "PET2",
      title: "AI 딥페이크 처벌 강화 요청",
      stage: "위원회 회부",
      is_ongoing: false,
      agree_count: 52000,
      committee: "법제사법위원회",
      realm: "사법/법무",
      result_label: "본회의 불부의",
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
      laws: [],
      petitions: [],
      total: 0,
    });
  });

  it("matches across bills, members, votes, budgets, laws, and petitions case-insensitively", () => {
    const res = searchEntities("반도체", FIXTURES);
    assert.equal(res.bills.length, 1);
    assert.equal(res.bills[0].bill_id, "B1");
    assert.equal(res.members.length, 1);
    assert.equal(res.members[0].mona_cd, "M2");
    assert.equal(res.votes.length, 1);
    assert.equal(res.votes[0].bill_id, "V1");
    assert.equal(res.budgets.length, 1);
    assert.equal(res.budgets[0].bill_id, "BG2");
    assert.equal(res.laws.length, 1);
    assert.equal(res.laws[0].key, "law-semi");
    assert.equal(res.petitions.length, 1);
    assert.equal(res.petitions[0].petit_id, "PET1");
    assert.equal(res.total, 6);

    const budgetByYear = searchEntities("2026", FIXTURES);
    assert.equal(budgetByYear.budgets.length, 1);
    assert.equal(budgetByYear.budgets[0].bill_id, "BG1");

    const aiRes = searchEntities("ai", FIXTURES);
    assert.equal(aiRes.bills[0].bill_id, "B2");
    assert.equal(aiRes.petitions.length, 1);
    assert.equal(aiRes.petitions[0].petit_id, "PET2");

    const spacedProposerRes = searchEntities("홍길동 의원", FIXTURES);
    assert.equal(spacedProposerRes.bills.length, 1);
    assert.equal(spacedProposerRes.bills[0].bill_id, "B1");
  });

  it("matches laws ignoring whitespace and enforces limitPerGroup", () => {
    const spacedLaw = searchEntities("조세 특례", FIXTURES);
    assert.equal(spacedLaw.laws.length, 1);
    assert.equal(spacedLaw.laws[0].key, "law-tax");

    const manyLaws = Array.from({ length: 8 }, (_, i) => ({
      key: `L${i}`,
      name: `테스트 관련법 ${i}`,
      total: i + 1,
    }));
    const limitedLaws = searchEntities("테스트", { laws: manyLaws }, 3);
    assert.equal(limitedLaws.laws.length, 3);
  });

  it("matches petitions by committee, realm, or result_label and enforces limitPerGroup", () => {
    const byCommittee = searchEntities("법제사법위원회", FIXTURES);
    assert.equal(byCommittee.petitions.length, 1);
    assert.equal(byCommittee.petitions[0].petit_id, "PET2");

    const byRealm = searchEntities("산업/통상", FIXTURES);
    assert.equal(byRealm.petitions.length, 1);
    assert.equal(byRealm.petitions[0].petit_id, "PET1");

    const byResult = searchEntities("불부의", FIXTURES);
    assert.equal(byResult.petitions.length, 1);
    assert.equal(byResult.petitions[0].petit_id, "PET2");

    const manyPetitions = Array.from({ length: 8 }, (_, i) => ({
      petit_id: `P${i}`,
      title: `테스트 청원 ${i}`,
    }));
    const limitedPetitions = searchEntities("테스트", { petitions: manyPetitions }, 4);
    assert.equal(limitedPetitions.petitions.length, 4);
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
