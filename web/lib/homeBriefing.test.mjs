import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildHomeBriefing,
  resolveDistrictMemberBriefings,
  selectRecentCommitteeMoves,
  selectRecentVotes,
  selectUrgentNotices,
  selectUrgentPetitions,
  serializeMemberBriefings,
} from "./homeBriefing.mjs";

describe("homeBriefing helpers", () => {
  it("selects top 5 ongoing legislative notices sorted by D-day ascending", () => {
    const bills = [
      { bill_id: "B1", bill_no: "22001", bill_name: "가장 급한 법안", proposer: "홍길동의원", committee: "법제사법위원회", propose_date: "2026-12-01" },
      { bill_id: "B2", bill_no: "22002", bill_name: "내일 마감 법안", proposer: "김철수의원", committee: "행정안전위원회", propose_date: "2026-12-02" },
      { bill_id: "B3", bill_no: "22003", bill_name: "사흘 뒤 법안", proposer: "이영희의원", committee: "보건복지위원회", propose_date: "2026-12-03" },
      { bill_id: "B4", bill_no: "22004", bill_name: "이미 종료 법안", proposer: "박민수의원", committee: "기획재정위원회", propose_date: "2026-11-20" },
      { bill_id: "B5", bill_no: "22005", bill_name: "닷새 뒤 법안", proposer: "최지우의원", committee: "산업통상자원중소벤처기업위원회", propose_date: "2026-12-04" },
      { bill_id: "B6", bill_no: "22006", bill_name: "일주일 뒤 법안", proposer: "정우성의원", committee: "국토교통위원회", propose_date: "2026-12-05" },
      { bill_id: "B7", bill_no: "22007", bill_name: "여드레 뒤 법안", proposer: "한지민의원", committee: "교육위원회", propose_date: "2026-12-06" },
    ];
    const legislativeNotices = {
      as_of: "2026-12-09",
      counts: { ongoing: 7 },
      by_bill_id: {
        B6: { bill_id: "B6", status: "ongoing", start_date: "2026-12-06", end_date: "2026-12-16" },
        B2: { bill_id: "B2", status: "ongoing", start_date: "2026-12-01", end_date: "2026-12-10" },
        B4: { bill_id: "B4", status: "ongoing", start_date: "2026-11-25", end_date: "2026-12-08" },
        B1: { bill_id: "B1", status: "ongoing", start_date: "2026-11-30", end_date: "2026-12-09" },
        B7: { bill_id: "B7", status: "ongoing", start_date: "2026-12-07", end_date: "2026-12-17" },
        B5: { bill_id: "B5", status: "ongoing", start_date: "2026-12-04", end_date: "2026-12-14" },
        B3: { bill_id: "B3", status: "ongoing", start_date: "2026-12-03", end_date: "2026-12-12" },
      },
    };

    const res = selectUrgentNotices({
      bills,
      legislativeNotices,
      staticBillIds: new Set(["B1", "B3"]),
      referenceDate: "2026-12-09",
    });

    assert.equal(res.items.length, 5);
    assert.deepEqual(
      res.items.map((x) => [x.bill_id, x.dDayLabel, x.href]),
      [
        ["B1", "오늘 마감", "/bills/B1/"],
        ["B2", "D-1", "/bills/view/?id=B2"],
        ["B3", "D-3", "/bills/B3/"],
        ["B5", "D-5", "/bills/view/?id=B5"],
        ["B6", "D-7", "/bills/view/?id=B6"],
      ],
    );
    assert.equal(res.matchedOngoingCount, 6);
    assert.equal(res.totalOngoingCount, 7);
  });

  it("selects top 5 urgent ongoing petitions with remaining agrees", () => {
    const petitionsData = {
      as_of_date: "2026-12-09",
      petitions: [
        { petit_id: "P_DONE", title: "만료 청원", stage: "성립 전", is_ongoing: true, agree_count: 1000, agree_end_date: "2026-12-08" },
        { petit_id: "P1", title: "오늘 마감 청원", stage: "성립 전", is_ongoing: true, agree_count: 32000, agree_end_date: "2026-12-09" },
        { petit_id: "P2", title: "내일 마감 청원", stage: "성립 전", is_ongoing: true, agree_count: 10000, agree_end_date: "2026-12-10" },
        { petit_id: "P3", title: "모레 마감 청원", stage: "성립 전", is_ongoing: true, agree_count: 55000, agree_end_date: "2026-12-11" },
      ],
    };

    const res = selectUrgentPetitions({ petitionsData, referenceDate: "2026-12-09" });
    assert.equal(res.items.length, 3);
    assert.equal(res.totalOngoingCount, 3);
    assert.equal(res.items[0].petit_id, "P1");
    assert.equal(res.items[0].remainingDaysLabel, "오늘 마감");
    assert.equal(res.items[0].remainingAgrees, 18000);
    assert.equal(res.items[2].remainingAgrees, 0);
    // 브라우저가 접속 시각(KST)으로 다시 판정할 수 있도록 원천 필드를 남긴다.
    assert.equal(res.candidates.length, 3);
    assert.equal(res.candidates[0].is_ongoing, true);
    assert.equal(res.candidates[0].agree_end_date, "2026-12-09");
  });

  it("브리핑 목록은 화면 개수보다 여유 있게 후보를 실어 보낸다 (브라우저 재계산용)", () => {
    const billDocs = Array.from({ length: 9 }, (_, i) => ({
      bill_id: `B${i}`,
      bill_no: `2200${i}`,
      bill_name: `후보 법안 ${i}`,
      proposer: "홍길동의원",
      committee: "법제사법위원회",
      propose_date: "2026-12-01",
    }));
    const by_bill_id = {};
    billDocs.forEach((bill, i) => {
      by_bill_id[bill.bill_id] = {
        bill_id: bill.bill_id,
        status: "ongoing",
        start_date: "2026-12-01",
        end_date: `2026-12-${String(10 + i).padStart(2, "0")}`,
      };
    });

    const res = selectUrgentNotices({
      bills: billDocs,
      legislativeNotices: { as_of: "2026-12-09", counts: { ongoing: 9 }, by_bill_id },
      referenceDate: "2026-12-09",
      limit: 5,
    });

    assert.equal(res.items.length, 5);
    assert.equal(res.candidates.length, 9);
    assert.equal(res.candidates[0].status, "ongoing");
    assert.equal(res.candidates[0].end_date, "2026-12-10");
  });

  it("selects recent plenary votes and committee moves", () => {
    const votes = [
      { bill_id: "V1", bill_name: "예전 표결", proc_dt: "2026-11-01", proc_result: "원안가결", yes_cnt: 180, no_cnt: 10, abstain_cnt: 5, absent_cnt: 100 },
      { bill_id: "V2", bill_name: "최신 표결", proc_dt: "2026-12-05", proc_result: "수정가결", yes_cnt: 195, no_cnt: 50, abstain_cnt: 12, absent_cnt: 40 },
    ];
    const recentVotes = selectRecentVotes({ votes });
    assert.equal(recentVotes.items[0].bill_id, "V2");
    assert.equal(recentVotes.items[0].href, "/votes/V2/");

    const bills = [
      { bill_id: "B_PASS", bill_name: "상임위 통과 법안", committee: "환경노동위원회", cmt_proc_dt: "2026-12-06", cmt_proc_result: "수정가결" },
      { bill_id: "B_WITHDRAW", bill_name: "철회된 법안", committee: "기획재정위원회", cmt_proc_dt: "2026-12-08", cmt_proc_result: "철회", proc_result: "철회" },
      { bill_id: "B_ORIG", bill_name: "원안", committee: "보건복지위원회", cmt_proc_dt: "2026-12-07", cmt_proc_result: "대안반영폐기", proc_result: "대안반영폐기" },
    ];
    const billAlternatives = {
      substitutes: {
        ALT_1: {
          bill_id: "ALT_1",
          display_name: "국민건강보험법 일부개정법률안(대안)",
          committee: "보건복지위원회",
          decision_date: "2026-12-07",
          detail_link: "https://likms.assembly.go.kr/bill/billDetail.do?billId=ALT_1",
          reflected: [{ bill_id: "B_ORIG" }, { bill_id: "B_ORIG2" }],
        },
      },
    };
    const moves = selectRecentCommitteeMoves({
      bills,
      billAlternatives,
      staticBillIds: new Set(["B_PASS"]),
    });
    assert.deepEqual(
      moves.map((m) => [m.bill_id, m.statusLabel, m.reflectedCount, m.internal]),
      [
        ["ALT_1", "위원회 대안", 2, false],
        ["B_PASS", "위원회 수정가결", 0, true],
      ],
    );
  });

  it("serializes active-299 member briefings and resolves saved district safely", () => {
    const members = [
      {
        mona_cd: "M1",
        hg_nm: "김국회",
        poly_nm: "더불어민주당",
        orig_nm: "서울 종로구",
        cmits: "법제사법위원회",
        status: "재직",
        propose_counts: { 대표발의: 14, 공동발의: 88 },
        proposal_outcomes: { passed: 2, alternative: 3 },
        vote_participation: { total: 40, cast: 38, absent: 2, rate: 95.0 },
        attendance: { plenary: { meetings: 20, attended: 19, rate: 95.0 }, committee: { meetings: 10, attended: 10, rate: 100.0 } },
      },
      {
        mona_cd: "M2",
        hg_nm: "박이탈",
        poly_nm: "국민의힘",
        orig_nm: "부산 해운대구갑",
        status: "이탈",
      },
    ];

    const serialized = serializeMemberBriefings(members);
    assert.equal(serialized.length, 1);
    assert.equal(serialized[0].id, "M1");
    assert.equal(serialized[0].passedBills, 5);
    assert.equal(serialized[0].voteRate, 95.0);
    assert.equal(serialized[0].plenaryRate, 95.0);

    const matched = resolveDistrictMemberBriefings(
      { sido: "서울", district: "서울 종로구", label: "서울 종로구", members: ["김국회"] },
      serialized,
    );
    assert.equal(matched.length, 1);
    assert.equal(matched[0].name, "김국회");

    const fallbackMatched = resolveDistrictMemberBriefings(
      { sido: "서울", district: "서울특별시 종로구", label: "종로구", members: ["김국회"] },
      serialized,
    );
    assert.equal(fallbackMatched.length, 1);

    const briefing = buildHomeBriefing({
      bills: [],
      votes: [],
      members,
    });
    assert.equal(briefing.memberBriefings.length, 1);
    assert.deepEqual(briefing.urgentNotices.items, []);
    assert.deepEqual(briefing.urgentPetitions.items, []);
    assert.deepEqual(briefing.recentVotes.items, []);
    assert.deepEqual(briefing.recentCommitteeMoves, []);
  });
});
