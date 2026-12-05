import test from "node:test";
import assert from "node:assert/strict";

import {
  PROPOSER_KINDS,
  UNKNOWN_KIND,
  buildKindOptions,
  buildProposerStats,
  kindLabel,
  kindOf,
} from "./proposerKind.mjs";

const bill = (proposer_kind, proc_result = null) => ({
  bill_name: "테스트법 일부개정법률안",
  proposer_kind,
  proc_result,
});

test("kindOf: 세 구분만 인정하고 나머지는 미상", () => {
  assert.equal(kindOf(bill("의원")), "의원");
  assert.equal(kindOf(bill("정부")), "정부");
  assert.equal(kindOf(bill("위원장")), "위원장");
  assert.equal(kindOf(bill(null)), UNKNOWN_KIND);
  assert.equal(kindOf(bill("")), UNKNOWN_KIND);
  assert.equal(kindOf(bill("대통령")), UNKNOWN_KIND);
  assert.equal(kindOf(undefined), UNKNOWN_KIND);
  // 공백이 섞여도 정규화한다
  assert.equal(kindOf(bill(" 정부 ")), "정부");
});

test("kindLabel: 화면 문구", () => {
  assert.equal(kindLabel("정부"), "정부 제안");
  assert.equal(kindLabel("위원장"), "위원장 대안");
  assert.equal(kindLabel("의원"), "의원 발의");
  assert.equal(kindLabel(UNKNOWN_KIND), "발의 주체 미상");
});

test("buildKindOptions: 있는 구분만, 미상은 마지막", () => {
  const bills = [bill("위원장"), bill("의원"), bill(null), bill("정부")];
  assert.deepEqual(buildKindOptions(bills), ["전체", ...PROPOSER_KINDS, UNKNOWN_KIND]);
  assert.deepEqual(buildKindOptions([bill("의원"), bill("의원")]), ["전체", "의원"]);
  assert.deepEqual(buildKindOptions([]), ["전체"]);
});

test("buildProposerStats: 구분별 건수와 처리율", () => {
  const bills = [
    bill("의원", "원안가결"),
    bill("의원", "대안반영폐기"),
    bill("의원", null),
    bill("정부", "수정가결"),
    bill("정부", "폐기"),
    bill("위원장", "원안가결"),
    bill(null, "철회"),
  ];
  const stats = buildProposerStats(bills);
  assert.equal(stats.available, true);
  assert.equal(stats.sampleBills, 7);
  assert.equal(stats.unknownCount, 1);

  const rows = Object.fromEntries(stats.rows.map((row) => [row.kind, row]));
  assert.deepEqual(stats.rows.map((row) => row.kind), ["의원", "정부", "위원장", UNKNOWN_KIND]);

  assert.equal(rows["의원"].total, 3);
  assert.equal(rows["의원"].passed, 1);
  assert.equal(rows["의원"].passedTotal, 2);
  assert.equal(rows["의원"].alternative, 1);
  assert.equal(rows["의원"].pending, 1);
  assert.equal(rows["의원"].processed, 2);
  assert.equal(rows["의원"].rate, 66.7);
  assert.equal(rows["의원"].passedRate, 66.7); // 가결 + 대안반영 = 2/3

  assert.equal(rows["정부"].total, 2);
  assert.equal(rows["정부"].passed, 1);
  assert.equal(rows["정부"].rejected, 1);
  assert.equal(rows["정부"].rate, 100);

  assert.equal(rows["위원장"].total, 1);
  assert.equal(rows["위원장"].passedRate, 100);

  assert.equal(rows[UNKNOWN_KIND].withdrawn, 1);
  assert.equal(rows[UNKNOWN_KIND].rate, 100);

  assert.equal(stats.totals.total, 7);
  assert.equal(stats.totals.pending, 1);
  assert.equal(stats.totals.processed, 6);
  assert.equal(stats.totals.rate, 85.7);
  assert.equal(stats.totals.passedTotal, 4);
  assert.deepEqual(stats.knownKinds, ["의원", "정부", "위원장"]);
});

test("buildProposerStats: 필드가 하나도 없으면 available=false", () => {
  const stats = buildProposerStats([bill(null), bill(undefined)]);
  assert.equal(stats.available, false);
  assert.equal(stats.unknownCount, 2);
  assert.deepEqual(stats.rows.map((row) => row.kind), [UNKNOWN_KIND]);
});

test("buildProposerStats: 빈 목록", () => {
  const stats = buildProposerStats([]);
  assert.equal(stats.available, false);
  assert.equal(stats.totals.total, 0);
  assert.equal(stats.totals.rate, null);
  assert.deepEqual(stats.rows, []);
});
