import assert from "node:assert/strict";
import test from "node:test";
import {
  AGREE_GOAL,
  RESULT_PENDING_LABEL,
  agreeProgressPct,
  buildBillPetitionsIndex,
  decoratePetition,
  extractCommitteeOptions,
  filterPetitions,
  findPetitionsForBill,
  matchPetitionBillsStrict,
  partitionPetitions,
  remainingAgrees,
  remainingDays,
  resolveResultDisplay,
} from "./petitions.mjs";

test("remainingAgrees calculates max(0, 50000 - agreeCount) and stops when ended", () => {
  assert.equal(remainingAgrees(12000), 38000);
  assert.equal(remainingAgrees(50000), 0);
  assert.equal(remainingAgrees(55184), 0);
  assert.equal(agreeProgressPct(25000), 50);
  assert.equal(agreeProgressPct(60000), 100);

  const ended = decoratePetition(
    {
      petit_id: "P_END",
      title: "만료 청원",
      agree_count: 1500,
      agree_end_date: "2026-12-06",
      is_ongoing: false,
      result_label: null,
    },
    "2026-12-09",
  );
  assert.equal(ended.ended, true);
  assert.equal(ended.remainingAgrees, null);
  assert.equal(ended.daysLeft, null);
  assert.equal(ended.remainingDaysLabel, "기간 종료");
  assert.equal(ended.resultDisplay.label, RESULT_PENDING_LABEL);
});

test("expired ongoing petition by date switches to 기간 종료 and 결과 확인 중", () => {
  const expired = decoratePetition(
    {
      petit_id: "P_EXP",
      title: "마감일 경과 청원",
      agree_count: 32000,
      agree_end_date: "2026-12-08",
      is_ongoing: true,
      stage: "성립 전",
      result_label: null,
    },
    "2026-12-09",
  );
  assert.equal(expired.ended, true);
  assert.equal(expired.remainingAgrees, null);
  assert.equal(expired.resultDisplay.label, RESULT_PENDING_LABEL);
});

test("remainingDays & partitionPetitions default sort is 마감 임박순", () => {
  assert.equal(remainingDays("2026-12-12", "2026-12-09"), 3);
  assert.equal(remainingDays("2026-12-09", "2026-12-09"), 0);

  const { ongoing, ended } = partitionPetitions(
    [
      {
        petit_id: "P_LATE",
        title: "늦은 마감",
        agree_count: 40000,
        agree_end_date: "2026-12-25",
        stage: "성립 전",
        is_ongoing: true,
      },
      {
        petit_id: "P_SOON",
        title: "임박 마감",
        agree_count: 1200,
        agree_end_date: "2026-12-12",
        stage: "성립 전",
        is_ongoing: true,
      },
      {
        petit_id: "P_DONE",
        title: "종료 청원",
        agree_count: 50000,
        agree_end_date: "2026-12-01",
        ended_date: "2026-12-01",
        stage: "성립 후",
        is_ongoing: false,
        result_label: "본회의불부의",
        result_date: "2026-12-05",
      },
    ],
    { today: "2026-12-09" },
  );

  assert.deepEqual(
    ongoing.map((p) => p.petit_id),
    ["P_SOON", "P_LATE"],
  );
  assert.equal(ongoing[0].remainingAgrees, AGREE_GOAL - 1200);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].resultDisplay.label, "본회의불부의");
  assert.equal(ended[0].resultDisplay.date, "2026-12-05");
});

test("filterPetitions filters by stage, committee, and query", () => {
  const sample = [
    { petit_id: "1", title: "의료법 청원", stage: "성립 전", committee: null, realm: "보건의료" },
    { petit_id: "2", title: "교육청원", stage: "성립 후", committee: "교육위원회", realm: "교육" },
  ];
  assert.deepEqual(extractCommitteeOptions(sample), ["전체", "교육위원회"]);
  assert.equal(filterPetitions(sample, { stage: "성립 후" }).length, 1);
  assert.equal(filterPetitions(sample, { committee: "교육위원회" }).length, 1);
  assert.equal(filterPetitions(sample, { query: "의료" }).length, 1);
});

test("matchPetitionBillsStrict links only on explicit bill_no or exact bill_name without fuzzy guess", () => {
  const bills = [
    { bill_id: "B1", bill_no: "2222676", bill_name: "평등에 관한 법률안", proposer: "박주민의원 등 12인" },
    { bill_id: "B2", bill_no: "2222542", bill_name: "공직선거법 일부개정법률안", proposer: "김미애의원 등 37인" },
    { bill_id: "B3", bill_no: "2222983", bill_name: "공직선거법 일부개정법률안", proposer: "임미애의원 등 10인" },
  ];

  const byNo = matchPetitionBillsStrict(
    "「공직선거법 일부개정법률안」(의안번호 제2222542호) 철회를 촉구합니다.",
    bills,
  );
  assert.equal(byNo.length, 1);
  assert.equal(byNo[0].bill_id, "B2");
  assert.equal(byNo[0].match_type, "bill_no");
  assert.ok(byNo[0].evidence_snippet.includes("2222542"));

  const byName = matchPetitionBillsStrict("「평등에 관한 법률안」 반대 청원", bills);
  assert.equal(byName.length, 1);
  assert.equal(byName[0].bill_id, "B1");
  assert.equal(byName[0].match_type, "bill_name");

  const ambiguous = matchPetitionBillsStrict("「공직선거법 일부개정법률안」을 철회하라", bills);
  assert.equal(ambiguous.length, 0);

  const fuzzy = matchPetitionBillsStrict("차별금지법 평등법 반대 청원", bills);
  assert.equal(fuzzy.length, 0);
});

test("findPetitionsForBill indexes linked petitions and keeps active first", () => {
  const petitions = [
    {
      petit_id: "P1",
      title: "종료된 관련 청원",
      stage: "성립 전",
      is_ongoing: false,
      agree_count: 1000,
      ended_date: "2026-12-01",
      result_label: "동의만료폐기",
      linked_bills: [
        {
          bill_id: "B1",
          bill_no: "2222676",
          bill_name: "평등에 관한 법률안",
          match_type: "bill_no",
          matched_text: "의안번호 2222676",
          evidence_snippet: "…(의안번호 2222676)에 반대…",
        },
      ],
    },
    {
      petit_id: "P2",
      title: "진행 중 관련 청원",
      stage: "성립 전",
      is_ongoing: true,
      agree_count: 42000,
      agree_end_date: "2026-12-20",
      linked_bills: [
        {
          bill_id: "B1",
          bill_no: "2222676",
          bill_name: "평등에 관한 법률안",
          match_type: "bill_name",
          matched_text: "평등에 관한 법률안",
          evidence_snippet: "…「평등에 관한 법률안」 반대…",
        },
      ],
    },
  ];
  const idx = buildBillPetitionsIndex(petitions);
  assert.equal(idx.B1.length, 2);
  const forB1 = findPetitionsForBill(petitions, "B1", "2026-12-09");
  assert.deepEqual(
    forB1.map((p) => p.petit_id),
    ["P2", "P1"],
  );
  assert.equal(forB1[0].remainingAgrees, 8000);
  assert.equal(resolveResultDisplay(forB1[1], true).label, "동의만료폐기");
});
