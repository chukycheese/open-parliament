import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PROC_STATUS_GROUPS,
  PROC_STATUS_OPTIONS,
  classifyProcStatus,
  describeProcStatus,
  emptyStatusCounts,
  procStatusGroup,
  procStatusTone,
} from "./billStatus.mjs";

describe("bill status 5분류", () => {
  it("maps every known 국회 proc_result value to its group", () => {
    const cases = {
      원안가결: "가결",
      수정가결: "가결",
      대안반영폐기: "대안반영",
      수정안반영폐기: "대안반영",
      폐기: "폐기·부결",
      부결: "폐기·부결",
      임기만료폐기: "폐기·부결",
      철회: "철회",
    };
    for (const [raw, expected] of Object.entries(cases)) {
      assert.equal(classifyProcStatus(raw), expected, raw);
    }
  });

  it("treats an empty result as 계류", () => {
    assert.equal(classifyProcStatus(null), "계류");
    assert.equal(classifyProcStatus(undefined), "계류");
    assert.equal(classifyProcStatus(""), "계류");
    assert.equal(classifyProcStatus("   "), "계류");
  });

  it("survives spacing and variant spellings", () => {
    assert.equal(classifyProcStatus(" 대안반영폐기 "), "대안반영");
    assert.equal(classifyProcStatus("임기 만료 폐기"), "폐기·부결");
    assert.equal(classifyProcStatus("수정안반영폐기"), "대안반영");
  });

  it("does not fold 대안반영폐기 into 폐기 (이슈 #21 회귀)", () => {
    assert.notEqual(classifyProcStatus("대안반영폐기"), "폐기·부결");
    assert.notEqual(classifyProcStatus("수정안반영폐기"), "폐기·부결");
  });

  it("keeps 철회 separate from 폐기의 집계", () => {
    assert.equal(procStatusGroup("철회").key, "withdrawn");
    assert.equal(procStatusGroup("폐기").key, "rejected");
  });

  it("falls back to 폐기·부결 for an unrecognised non-empty value", () => {
    assert.equal(classifyProcStatus("기타"), "폐기·부결");
  });

  it("exposes the groups in display order with labels and tones", () => {
    assert.deepEqual(
      PROC_STATUS_GROUPS.map((group) => group.label),
      ["가결", "대안반영", "폐기·부결", "철회", "계류"],
    );
    assert.equal(PROC_STATUS_OPTIONS[0], "전체");
    assert.equal(PROC_STATUS_OPTIONS.length, 6);
    for (const group of PROC_STATUS_GROUPS) {
      assert.match(group.tone, /^status-/);
      assert.ok(group.description.length > 0);
    }
  });

  it("returns badge info with the raw result and its tone", () => {
    const badge = describeProcStatus("대안반영폐기");
    assert.equal(badge.label, "대안반영폐기");
    assert.equal(badge.groupLabel, "대안반영");
    assert.equal(badge.tone, "status-alternative");
    assert.equal(badge.isPending, false);

    const pending = describeProcStatus(null);
    assert.equal(pending.label, "계류");
    assert.equal(pending.tone, "status-pending");
    assert.equal(pending.isPending, true);

    assert.equal(procStatusTone("부결"), "status-rejected");
  });

  it("zero-fills every status count", () => {
    assert.deepEqual(emptyStatusCounts(), {
      passed: 0,
      alternative: 0,
      rejected: 0,
      withdrawn: 0,
      pending: 0,
    });
  });
});
