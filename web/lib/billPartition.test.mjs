import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BUCKET_COUNT,
  billBucket,
  billHref,
  buildPartyLookup,
  decodeCompactBillIndex,
  encodeCompactBillIndex,
  encodeLiteBillIndex,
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

  it("round-trips compact v2 index encoding and preserves v1 array compatibility", () => {
    const entries = [
      {
        bill_id: "PRC_1",
        bill_no: "2200001",
        bill_name: "법안 A",
        proposer: "홍길동의원 등 10인",
        proposer_party: "더불어민주당",
        proposer_kind: "의원",
        committee: "법제사법위원회",
        propose_date: "2026-11-15",
        proc_result: "원안가결",
        proc_dt: "2026-11-20",
        one_line_summary: "요약 A",
        tags: ["#A", "#테스트"],
        detail_link: "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_1",
        c: 0,
        s: 1,
      },
      {
        bill_id: "PRC_2",
        bill_no: null,
        bill_name: "법안 B",
        proposer: "정부",
        proposer_party: null,
        proposer_kind: "정부",
        committee: null,
        propose_date: "2026-11-10",
        proc_result: null,
        proc_dt: null,
        one_line_summary: "요약 B",
        tags: [],
        detail_link: "http://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_2&ageFrom=22&ageTo=22",
        c: 1,
        s: 0,
      },
      {
        bill_id: "PRC_3",
        bill_no: "2200003",
        bill_name: "법안 C",
        proposer: "위원장",
        proposer_party: null,
        proposer_kind: "위원장",
        committee: "법제사법위원회",
        propose_date: "2026-11-05",
        proc_result: "대안반영폐기",
        proc_dt: "2026-11-18",
        one_line_summary: "요약 C",
        tags: ["#C"],
        detail_link: "https://custom.example.com/bill/3",
        c: 2,
        s: 1,
      },
    ];

    const encoded = encodeCompactBillIndex(entries);
    assert.equal(encoded.v, 2);
    assert.deepEqual(encoded.committees, ["법제사법위원회"]);
    assert.deepEqual(encoded.parties, ["더불어민주당"]);
    assert.equal(encoded.rows[0][12], 1);
    assert.equal(encoded.rows[1][12], 3);
    assert.equal(encoded.rows[2][12], "https://custom.example.com/bill/3");

    const decoded = decodeCompactBillIndex(encoded);
    assert.deepEqual(decoded, entries);

    const encodedLite = encodeLiteBillIndex(entries);
    assert.equal(encodedLite.v, 3);
    const decodedLite = decodeCompactBillIndex(encodedLite);
    assert.equal(decodedLite.length, 3);
    assert.equal(decodedLite[0].bill_id, "PRC_1");
    assert.equal(decodedLite[0].one_line_summary, "");
    assert.deepEqual(decodedLite[0].tags, []);
    assert.equal(decodedLite[0].detail_link, entries[0].detail_link);
    assert.equal(decodedLite[0].lite, true);

    const legacyV1 = [{ bill_id: "LEGACY_1", bill_name: "레거시" }];
    assert.equal(decodeCompactBillIndex(legacyV1), legacyV1);
  });

  it("builds static or client-viewer hrefs from static flag", () => {
    assert.equal(billHref({ bill_id: "PRC_1", s: 1 }), "/bills/PRC_1/");
    assert.equal(billHref({ bill_id: "PRC_1", s: true }), "/bills/PRC_1/");
    assert.equal(
      billHref({ bill_id: "PRC_2/A", s: 0 }),
      "/bills/view/?id=PRC_2%2FA",
    );
  });

  it("assigns deterministic hash buckets in [0, BUCKET_COUNT) with safe empty fallback", () => {
    assert.equal(billBucket(""), 0);
    assert.equal(billBucket(null), 0);
    const id = "PRC_P2O6M0M9I0I7H1I6G2G2F4N5N8L6M5";
    const bucket = billBucket(id);
    assert.equal(Number.isInteger(bucket), true);
    assert.equal(bucket >= 0 && bucket < BUCKET_COUNT, true);
    assert.equal(billBucket(id), bucket);
  });
});
