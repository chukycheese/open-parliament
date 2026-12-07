import assert from "node:assert/strict";
import test from "node:test";

import {
  alternativeContext,
  alternativeForProposal,
  getReflectedBills,
  getReflectedInto,
  getSubstitute,
  likmsDetailLink,
  resolveAlternativeLink,
} from "./billAlternatives.mjs";

const DETAIL_ALT = "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_ALT1&ageFrom=22&ageTo=22";

const payload = {
  substitutes: {
    PRC_ALT1: {
      bill_id: "PRC_ALT1",
      bill_no: "DD21244",
      bill_name: "부패방지법 일부개정법률안(대안)(정무위원장)",
      display_name: "부패방지법 일부개정법률안(대안)",
      committee: "정무위원회",
      decision_date: "2026-12-03",
      detail_link: DETAIL_ALT,
      reflected: [
        {
          bill_id: "PRC_ORIG1",
          bill_no: "2220798",
          bill_name: "부패방지법 일부개정법률안(조정훈의원 등 10인)",
          propose_date: "2026-08-26",
        },
      ],
    },
  },
  by_original: {
    PRC_ORIG1: {
      alt_bill_id: "PRC_ALT1",
      alt_bill_no: "DD21244",
      alt_bill_name: "부패방지법 일부개정법률안(대안)(정무위원장)",
      alt_display_name: "부패방지법 일부개정법률안(대안)",
      committee: "정무위원회",
      decision_date: "2026-12-03",
      detail_link: DETAIL_ALT,
    },
  },
};

test("getReflectedInto reads the original→substitute index", () => {
  assert.equal(getReflectedInto(payload, "PRC_ORIG1").alt_bill_no, "DD21244");
  assert.equal(getReflectedInto(payload, "PRC_ALT1"), null);
  assert.equal(getReflectedInto(null, "PRC_ORIG1"), null);
});

test("getReflectedBills reads the substitute→original list", () => {
  assert.equal(getReflectedBills(payload, "PRC_ALT1").length, 1);
  assert.deepEqual(getReflectedBills(payload, "PRC_ORIG1"), []);
  assert.deepEqual(getReflectedBills(null, "PRC_ALT1"), []);
});

test("getSubstitute returns the substitute entry only", () => {
  assert.equal(getSubstitute(payload, "PRC_ALT1").bill_no, "DD21244");
  assert.equal(getSubstitute(payload, "PRC_ORIG1"), null);
});

test("resolveAlternativeLink prefers static page, then dynamic viewer, then likms", () => {
  assert.deepEqual(
    resolveAlternativeLink("PRC_ALT1", DETAIL_ALT, {
      staticIds: new Set(["PRC_ALT1"]),
      knownIds: new Map(),
    }),
    { href: "/bills/PRC_ALT1/", internal: true },
  );
  assert.deepEqual(
    resolveAlternativeLink("PRC_ALT1", DETAIL_ALT, {
      staticIds: new Set(),
      knownIds: new Map([["PRC_ALT1", 0]]),
    }),
    { href: "/bills/view/?id=PRC_ALT1", internal: true },
  );
  assert.deepEqual(
    resolveAlternativeLink("PRC_ALT1", DETAIL_ALT, {
      staticIds: new Set(),
      knownIds: new Map(),
    }),
    { href: DETAIL_ALT, internal: false },
  );
  assert.equal(resolveAlternativeLink(null, null).href.includes("likms"), true);
});

test("likmsDetailLink builds the 22대 detail URL", () => {
  assert.equal(
    likmsDetailLink("PRC_X"),
    "https://likms.assembly.go.kr/bill/billDetail.do?billId=PRC_X&ageFrom=22&ageTo=22",
  );
  assert.equal(likmsDetailLink(null), null);
});

test("alternativeForProposal links the member card to the substitute", () => {
  const alt = alternativeForProposal(payload, "PRC_ORIG1", {
    staticIds: new Set(["PRC_ALT1"]),
    knownIds: new Map([["PRC_ALT1", 0]]),
  });
  assert.equal(alt.name, "부패방지법 일부개정법률안(대안)");
  assert.equal(alt.bill_no, "DD21244");
  assert.equal(alt.href, "/bills/PRC_ALT1/");
  assert.equal(alt.internal, true);
  assert.equal(alternativeForProposal(payload, "PRC_ALT1", {}), null);
});

test("alternativeContext gives an original bill its reflected substitute", () => {
  const ctx = alternativeContext(payload, "PRC_ORIG1", {
    staticIds: new Set(["PRC_ALT1"]),
    knownIds: new Map(),
  });
  assert.equal(ctx.reflectedIn.alt_bill_no, "DD21244");
  assert.equal(ctx.reflectedIn.href, "/bills/PRC_ALT1/");
  assert.deepEqual(ctx.reflected, []);
});

test("alternativeContext lists the bills reflected into a substitute", () => {
  const ctx = alternativeContext(payload, "PRC_ALT1", {
    staticIds: new Set(["PRC_ORIG1"]),
    knownIds: new Map(),
  });
  assert.equal(ctx.reflectedIn, null);
  assert.equal(ctx.substitute.bill_no, "DD21244");
  assert.equal(ctx.reflected.length, 1);
  assert.equal(ctx.reflected[0].href, "/bills/PRC_ORIG1/");
  assert.equal(ctx.reflected[0].internal, true);
});

test("alternativeContext is null when the bill has no connection", () => {
  assert.equal(alternativeContext(payload, "PRC_OTHER", {}), null);
  assert.equal(alternativeContext(null, "PRC_OTHER", {}), null);
});
