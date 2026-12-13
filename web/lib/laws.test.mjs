import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LAW_SORT_VALUES,
  LAW_STATUS_OPTIONS,
  buildLawGroups,
  buildLawIndex,
  filterAndSortLaws,
  lawBillsSearchHref,
  lawEntryHref,
  lawHref,
  lawKey,
  lawStatusShares,
} from "./laws.mjs";
import { buildBillRelationsIndex } from "./billRelations.mjs";

const BILLS = [
  {
    bill_id: "PRC_TAX_1",
    bill_name: "조세특례제한법 일부개정법률안",
    propose_date: "2026-12-10",
    proposer: "김의원",
    proposer_party: "가나당",
    proc_result: null,
    committee: "기획재정위원회",
  },
  {
    bill_id: "PRC_TAX_2",
    bill_name: "조세특례제한법 일부개정법률안(정부)",
    propose_date: "2026-11-20",
    proposer: "정부",
    proc_result: "원안가결",
    proc_dt: "2026-12-01",
    committee: "기획재정위원회",
  },
  {
    bill_id: "PRC_TAX_3",
    bill_name: "조세특례제한법 전부개정법률안",
    propose_date: "2026-11-01",
    proposer: "박의원",
    proc_result: "대안반영폐기",
    committee: "기획재정위원회",
  },
  {
    bill_id: "PRC_ELEC_1",
    bill_name: "공직선거법 일부개정법률안",
    propose_date: "2026-12-05",
    proposer: "이의원",
    proc_result: "철회",
    committee: "정치개혁특별위원회",
  },
  {
    bill_id: "PRC_ELECT_2",
    bill_name: "공직선거법 일부개정법률안",
    propose_date: "2026-12-06",
    proposer: "최의원",
    proc_result: null,
    committee: "정치개혁특별위원회",
  },
  {
    // 개정 접미사가 없는 제정법안 — 모법 묶음에서 빠진다.
    bill_id: "PRC_NEW_1",
    bill_name: "기후적응기본법안",
    propose_date: "2026-12-07",
    proposer: "정부",
    proc_result: null,
  },
  {
    bill_id: "PRC_SINGLE_1",
    bill_name: "주택법 일부개정법률안",
    propose_date: "2026-12-08",
    proposer: "한의원",
    proc_result: "부결",
    committee: "국토교통위원회",
  },
];

describe("lawKey", () => {
  it("같은 이름은 같은 키, 다른 이름은 다른 키", () => {
    assert.equal(lawKey("조세특례제한법"), lawKey("조세특례제한법"));
    assert.equal(lawKey("  조세특례제한법 "), lawKey("조세특례제한법"));
    assert.notEqual(lawKey("조세특례제한법"), lawKey("공직선거법"));
    assert.match(lawKey("조세특례제한법"), /^[0-9a-z]{14}$/);
    assert.equal(lawKey(null), lawKey(""));
  });
});

describe("buildLawGroups", () => {
  const { groups, stats } = buildLawGroups(BILLS, { staticIds: new Set(["PRC_TAX_1"]) });
  const tax = groups.find((group) => group.name === "조세특례제한법");
  const election = groups.find((group) => group.name === "공직선거법");

  it("개정안만 모법별로 묶고 제정법안은 뺀다", () => {
    assert.equal(groups.length, 3);
    assert.equal(stats.law_count, 3);
    assert.equal(stats.bill_count, 6);
    assert.equal(stats.multi_law_count, 2);
    assert.equal(stats.single_law_count, 1);
    assert.ok(!groups.some((group) => group.name === "기후적응기본법"));
  });

  it("법률 안 개정안은 최근 발의순으로 정렬한다", () => {
    assert.deepEqual(
      tax.bills.map((bill) => bill.bill_id),
      ["PRC_TAX_1", "PRC_TAX_2", "PRC_TAX_3"],
    );
    assert.equal(tax.latest.bill_id, "PRC_TAX_1");
    assert.equal(tax.latest_date, "2026-12-10");
  });

  it("계류·처리 건수와 상태 분포를 센다", () => {
    assert.equal(tax.total, 3);
    assert.equal(tax.pending, 1);
    assert.equal(tax.processed, 2);
    assert.equal(tax.counts.passed, 1);
    assert.equal(tax.counts.alternative, 1);
    assert.equal(tax.counts.pending, 1);
    assert.equal(election.total, 2);
    assert.equal(election.counts.withdrawn, 1);
    assert.equal(election.counts.pending, 1);
  });

  it("목록은 개정안이 많은 법률부터 정렬한다", () => {
    assert.deepEqual(
      groups.map((group) => group.name),
      ["조세특례제한법", "공직선거법", "주택법"],
    );
  });

  it("정적 상세 페이지가 있는 법안만 s=1 로 표시한다", () => {
    assert.equal(tax.bills[0].s, 1);
    assert.equal(tax.bills[1].s, 0);
  });

  it("법안 관계 인덱스(#155)의 같은 법률 건수와 맞는다", () => {
    const relations = buildBillRelationsIndex(BILLS);
    const taxRel = relations.by_bill.PRC_TAX_1;
    assert.equal(taxRel.same_law_total, tax.total - 1);
    const electionRel = relations.by_bill.PRC_ELEC_1;
    assert.equal(electionRel.same_law_total, election.total - 1);
  });

  it("법안이 없으면 빈 결과를 돌려준다", () => {
    const empty = buildLawGroups([]);
    assert.deepEqual(empty.groups, []);
    assert.equal(empty.stats.law_count, 0);
    assert.equal(empty.stats.bill_count, 0);
  });
});

describe("buildLawIndex + filterAndSortLaws", () => {
  const { groups } = buildLawGroups(BILLS);
  const index = buildLawIndex(groups, { asOf: "2026-12-10" });

  it("요약에는 개정안 본문을 싣지 않는다", () => {
    assert.equal(index.as_of, "2026-12-10");
    assert.equal(index.laws.length, 3);
    assert.equal(index.stats.bill_count, 6);
    assert.ok(!("bills" in index.laws[0]));
    assert.equal(index.laws[0].name, "조세특례제한법");
  });

  it("이름 검색은 띄어쓰기를 무시한다", () => {
    const rows = filterAndSortLaws(index.laws, { q: "조세 특례" });
    assert.deepEqual(rows.map((law) => law.name), ["조세특례제한법"]);
  });

  it("계류 여부로 거른다", () => {
    const pending = filterAndSortLaws(index.laws, { status: "계류 있음" });
    assert.deepEqual(pending.map((law) => law.name), ["조세특례제한법", "공직선거법"]);
    const done = filterAndSortLaws(index.laws, { status: "모두 처리" });
    assert.deepEqual(done.map((law) => law.name), ["주택법"]);
  });

  it("정렬 세 가지를 지원한다", () => {
    assert.deepEqual(LAW_SORT_VALUES, ["count_desc", "latest_desc", "name_asc"]);
    const latest = filterAndSortLaws(index.laws, { sort: "latest_desc" });
    assert.equal(latest[0].name, "조세특례제한법");
    const byName = filterAndSortLaws(index.laws, { sort: "name_asc" });
    assert.deepEqual(byName.map((law) => law.name), [
      "공직선거법",
      "조세특례제한법",
      "주택법",
    ]);
  });

  it("필터 이름은 화면 표기와 같다", () => {
    assert.deepEqual(LAW_STATUS_OPTIONS, ["전체", "계류 있음", "모두 처리"]);
  });
});

describe("링크와 분포", () => {
  const { groups } = buildLawGroups(BILLS);
  const tax = groups.find((group) => group.name === "조세특례제한법");
  const single = groups.find((group) => group.name === "주택법");

  it("2건 이상은 허브에서 펼치고, 1건은 법안으로 보낸다", () => {
    assert.equal(lawEntryHref(tax), `/laws/?law=${encodeURIComponent(tax.key)}`);
    assert.equal(lawEntryHref(single), "/bills/view/?id=PRC_SINGLE_1");
    assert.equal(lawEntryHref(null), "/laws/");
  });

  it("법률 이름으로 전체 법안 검색 링크를 만든다", () => {
    assert.equal(
      lawBillsSearchHref("조세특례제한법"),
      `/bills/?q=${encodeURIComponent("조세특례제한법")}`,
    );
    assert.equal(lawBillsSearchHref(""), "/bills/");
    assert.equal(lawHref("abc"), "/laws/?law=abc");
  });

  it("상태 분포 비율은 0건 구간을 빼고 100%가 된다", () => {
    const shares = lawStatusShares(tax);
    assert.deepEqual(shares.map((segment) => segment.key), ["passed", "alternative", "pending"]);
    const sum = shares.reduce((acc, segment) => acc + segment.pct, 0);
    assert.ok(Math.abs(sum - 100) < 1e-9);
    assert.deepEqual(lawStatusShares({ total: 0, counts: {} }), []);
  });
});
