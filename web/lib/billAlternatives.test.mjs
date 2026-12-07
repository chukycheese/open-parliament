import assert from "node:assert/strict";
import test from "node:test";
import {
  likmsBillUrl,
  resolveBillAlternativeRelation,
  resolveMergedIntoSummary,
} from "./billAlternatives.mjs";
import { enrichMemberProposal } from "./memberBills.mjs";

const SAMPLE_ALTERNATIVES = {
  alt_count: 1,
  merged_count: 2,
  alternatives: {
    ALT_STATIC: {
      bill_id: "ALT_STATIC",
      bill_no: "2221620",
      bill_name: "국민연금법 일부개정법률안(대안)",
      proposer: "보건복지위원장",
      propose_dt: "2026-09-29",
      proc_dt: "2026-10-01",
      proc_result: "원안가결",
      merged_bills: [
        {
          bill_id: "M_DYNAMIC",
          bill_no: "2221250",
          bill_name: "국민연금법 일부개정법률안",
          proposer: "김교흥의원 등 10인",
          propose_dt: "2026-09-09",
        },
        {
          bill_id: "M_UNINDEXED",
          bill_no: "2220999",
          bill_name: "국민연금법 일부개정법률안",
          proposer: "홍길동의원 등 10인",
          propose_dt: "2026-08-01",
        },
      ],
    },
  },
  merged_to_alt: {
    M_DYNAMIC: "ALT_STATIC",
    M_UNINDEXED: "ALT_STATIC",
  },
};

test("resolveBillAlternativeRelation: 대안 법안 -> 반영된 대안반영폐기 목록과 링크 해석", () => {
  const billMap = new Map([
    ["ALT_STATIC", { bill_id: "ALT_STATIC" }],
    ["M_DYNAMIC", { bill_id: "M_DYNAMIC" }],
  ]);
  const staticBillIds = new Set(["ALT_STATIC"]);

  const rel = resolveBillAlternativeRelation("ALT_STATIC", SAMPLE_ALTERNATIVES, {
    billMap,
    staticBillIds,
  });

  assert.equal(rel.type, "alternative");
  assert.equal(rel.merged_count, 2);
  assert.deepEqual(
    rel.merged_bills.map((b) => [b.bill_id, b.href, b.isInternal]),
    [
      ["M_DYNAMIC", "/bills/view/?id=M_DYNAMIC", true],
      ["M_UNINDEXED", likmsBillUrl("M_UNINDEXED"), false],
    ],
  );
});

test("resolveBillAlternativeRelation & enrichMemberProposal: 대안반영폐기 -> 소속 대안 연결", () => {
  const billMap = new Map([
    ["ALT_STATIC", { bill_id: "ALT_STATIC", bill_name: "국민연금법 일부개정법률안(대안)" }],
    [
      "M_DYNAMIC",
      {
        bill_id: "M_DYNAMIC",
        bill_name: "국민연금법 일부개정법률안",
        propose_date: "2026-09-09",
        proc_result: "대안반영폐기",
        one_line_summary: "기초연금·국민연금 연계 조정",
      },
    ],
  ]);
  const staticBillIds = new Set(["ALT_STATIC"]);

  const rel = resolveBillAlternativeRelation("M_DYNAMIC", SAMPLE_ALTERNATIVES, {
    billMap,
    staticBillIds,
  });
  assert.equal(rel.type, "merged_into");
  assert.equal(rel.alternative.bill_id, "ALT_STATIC");
  assert.equal(rel.alternative.href, "/bills/ALT_STATIC/");
  assert.equal(rel.alternative.isInternal, true);
  assert.equal(rel.alternative.proc_result, "원안가결");

  const summary = resolveMergedIntoSummary("M_DYNAMIC", SAMPLE_ALTERNATIVES, {
    billMap,
    staticBillIds,
  });
  assert.equal(summary.bill_name, "국민연금법 일부개정법률안(대안)");

  const enriched = enrichMemberProposal(
    { bill_id: "M_DYNAMIC" },
    billMap,
    staticBillIds,
    SAMPLE_ALTERNATIVES,
  );
  assert.equal(enriched.merged_into.href, "/bills/ALT_STATIC/");
  assert.equal(enriched.merged_into.proc_result, "원안가결");

  assert.equal(
    resolveBillAlternativeRelation("UNKNOWN_BILL", SAMPLE_ALTERNATIVES, { billMap }),
    null,
  );
});
