import assert from "node:assert/strict";
import test from "node:test";
import {
  countProposalOutcomes,
  enrichMemberProposal,
  rankMemberTopics,
  selectKeyProposals,
  selectTopicBills,
} from "./memberBills.mjs";

const bill = (id, procResult = null, proposeDate = "2026-06-01", summary = "요약") => ({
  bill_id: id,
  bill_name: `법안 ${id}`,
  propose_date: proposeDate,
  proc_result: procResult,
  proc_dt: procResult ? "2026-10-01" : null,
  one_line_summary: summary,
});

test("selectKeyProposals: 가결 우선, 다음 대안반영, 계류·철회·폐기 제외 및 상한 적용", () => {
  const bills = [
    bill("B1", "대안반영폐기", "2026-01-01"),
    bill("B2", "원안가결", "2026-02-01"),
    bill("B3", "수정가결", "2026-03-01"),
    bill("B4", "수정안반영폐기", "2026-04-01"),
    bill("B5", "대안반영폐기", "2026-05-01"),
    bill("B6", "대안반영폐기", "2026-06-01"),
    bill("B7", null, "2026-11-01"),
    bill("B8", "철회", "2026-11-05"),
    bill("B9", "폐기", "2026-11-10"),
  ];
  const selected = selectKeyProposals(bills, 5);
  assert.deepEqual(
    selected.map((b) => b.bill_id),
    ["B3", "B2", "B6", "B5", "B4"],
  );
  assert.deepEqual(countProposalOutcomes(bills), { passed: 2, alternative: 4 });
});

test("selectTopicBills: 상태·요약 유무·최신순으로 최대 3건 선별", () => {
  const bills = [
    { ...bill("T1", null, "2026-11-01", ""), proc_dt: null },
    { ...bill("T2", null, "2026-10-01", "요약 있음"), proc_dt: null },
    { ...bill("T3", "대안반영폐기", "2026-05-01", "대안 요약"), proc_dt: "2026-09-01" },
    { ...bill("T4", "원안가결", "2026-04-01", "가결 요약"), proc_dt: "2026-08-01" },
  ];
  assert.deepEqual(
    selectTopicBills(bills, 3).map((b) => b.bill_id),
    ["T4", "T3", "T2"],
  );
});

test("enrichMemberProposal: 정적/동적 내부 경로와 외부 detail_link 폴백을 정확히 나눈다", () => {
  const billMap = new Map([
    [
      "STATIC_1",
      {
        bill_id: "STATIC_1",
        bill_name: "정적 법안",
        propose_date: "2026-11-20",
        proc_result: "원안가결",
        proc_dt: "2026-12-01",
        one_line_summary: "분석 요약",
      },
    ],
    [
      "VIEW_2",
      {
        bill_id: "VIEW_2",
        bill_name: "동적 법안",
        propose_date: "2025-05-01",
        proc_result: null,
        proc_dt: null,
        one_line_summary: "동적 요약",
      },
    ],
  ]);
  const staticIds = new Set(["STATIC_1"]);

  const p1 = enrichMemberProposal({ bill_id: "STATIC_1", bill_name: "정적 법안" }, billMap, staticIds);
  assert.equal(p1.href, "/bills/STATIC_1/");
  assert.equal(p1.isInternal, true);
  assert.equal(p1.one_line_summary, "분석 요약");

  const p2 = enrichMemberProposal({ bill_id: "VIEW_2", bill_name: "동적 법안" }, billMap, staticIds);
  assert.equal(p2.href, "/bills/view/?id=VIEW_2");
  assert.equal(p2.isInternal, true);
  assert.equal(p2.one_line_summary, "동적 요약");

  const p3 = enrichMemberProposal(
    {
      bill_id: "EXT_3",
      bill_name: "미요약 의안",
      detail_link: "https://likms.assembly.go.kr/bill/billDetail.do?billId=EXT_3",
    },
    billMap,
    staticIds,
  );
  assert.equal(p3.href, "https://likms.assembly.go.kr/bill/billDetail.do?billId=EXT_3");
  assert.equal(p3.isInternal, false);

  const p4 = enrichMemberProposal({ bill_id: "NO_LINK", bill_name: "링크 없음" }, billMap, staticIds);
  assert.equal(p4.href, null);
  assert.equal(p4.isInternal, false);
});

test("rankMemberTopics: 3축 합산 비중 순으로 정렬하고 topTopics에서 기타(other)를 제외한다", () => {
  const { main, rest, topTopics } = rankMemberTopics(
    {
      proposals: { total: 10, by_topic: { labor: 5, health: 3, other: 2 } },
      seminars: { total: 4, by_topic: { health: 2, "ai-digital": 1, education: 1 } },
      speeches: {
        tagged_chars: 1000,
        by_topic: {
          other: { n: 20, chars: 700 },
          labor: { n: 4, chars: 200 },
          "ai-digital": { n: 2, chars: 100 },
        },
      },
    },
    { limit: 3, topLimit: 3 },
  );

  // score: other = 20+0+70 = 90 (topTopics/main에서는 제외됨),
  //        health = 30+50+0 = 80, labor = 50+0+20 = 70, ai-digital = 0+25+10 = 35, education = 25
  assert.deepEqual(
    main.map((r) => r.id),
    ["health", "labor", "ai-digital"],
  );
  assert.deepEqual(
    topTopics.map((r) => r.id),
    ["health", "labor", "ai-digital"],
  );
  assert.deepEqual(
    rest.map((r) => r.id),
    ["other", "education"],
  );
});
