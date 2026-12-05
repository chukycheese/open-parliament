import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  billHref,
  buildPartyLookup,
  resolveProposerParty,
  selectStaticBillIds,
  toIndexEntry,
} from "./billPartition.mjs";

describe("billPartition helpers", () => {
  it("selects voted bills (including older ones and alt_bill_id) plus newest limit without duplicates", () => {
    const bills = [
      { bill_id: "B1" },
      { bill_id: "B2" },
      { bill_id: "B3" },
      { bill_id: "B4" },
    ];
    const votes = [
      { bill_id: "B4" },
      { bill_id: "B2", alt_bill_id: "ALT_1" },
    ];

    const selected = selectStaticBillIds(bills, votes, 2);
    assert.deepEqual(selected, new Set(["B1", "B2", "B4", "ALT_1"]));
  });

  it("projects compact index entries retaining CSV/list fields and stripping heavy detail fields", () => {
    const fullBill = {
      bill_id: "PRC_123",
      bill_no: "2201234",
      bill_name: "테스트 법률안",
      proposer: "홍길동의원 등 10인",
      committee: "법제사법위원회",
      propose_date: "2026-11-15",
      proc_result: "원안가결",
      proc_dt: "2026-11-20",
      proposer_kind: "의원",
      one_line_summary: "핵심 요약 문장",
      tags: ["#테스트", "#입법"],
      detail_link: "https://likms.assembly.go.kr/bill/123",
      key_points: ["항목 1", "항목 2", "항목 3"],
      stakeholder_citizens: "시민 영향 상세",
      stakeholder_industry: "산업 영향 상세",
      issues_and_debates: "쟁점 상세",
      committee_meetings: [{ nm: "소위", dt: "2026-11-18", rslt: "의결" }],
    };

    const partyLookup = buildPartyLookup([{ hg_nm: "홍길동", poly_nm: "더불어민주당" }]);
    const entry = toIndexEntry(fullBill, 3, false, partyLookup);
    assert.deepEqual(entry, {
      bill_id: "PRC_123",
      bill_no: "2201234",
      bill_name: "테스트 법률안",
      proposer: "홍길동의원 등 10인",
      proposer_party: "더불어민주당",
      proposer_kind: "의원",
      committee: "법제사법위원회",
      propose_date: "2026-11-15",
      proc_result: "원안가결",
      proc_dt: "2026-11-20",
      proposer_kind: "의원",
      one_line_summary: "핵심 요약 문장",
      tags: ["#테스트", "#입법"],
      detail_link: "https://likms.assembly.go.kr/bill/123",
      c: 3,
      s: 0,
    });
    assert.equal(
      resolveProposerParty({ proposer: "홍길동ㆍ김철수의원 등 12인" }, partyLookup),
      "더불어민주당",
    );
    assert.equal("key_points" in entry, false);
    assert.equal("stakeholder_citizens" in entry, false);
    assert.equal("committee_meetings" in entry, false);
  });

  it("builds static or client-viewer hrefs from static flag", () => {
    assert.equal(billHref({ bill_id: "PRC_1", s: 1 }), "/bills/PRC_1/");
    assert.equal(billHref({ bill_id: "PRC_1", s: true }), "/bills/PRC_1/");
    assert.equal(
      billHref({ bill_id: "PRC_2/A", s: 0 }),
      "/bills/view/?id=PRC_2%2FA",
    );
  });
});
