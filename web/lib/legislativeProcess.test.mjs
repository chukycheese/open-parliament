import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PROC_STATUS_GROUPS } from "./billStatus.mjs";
import {
  PROCESS_BRANCHES,
  PROCESS_EXITS,
  PROCESS_STAGES,
  diagramStatusKeys,
  statusLabelOf,
  statusToneOf,
} from "./legislativeProcess.mjs";

describe("입법 절차 다이어그램 모델", () => {
  it("lists the five stages in legislative order", () => {
    assert.deepEqual(
      PROCESS_STAGES.map((stage) => stage.step),
      [1, 2, 3, 4, 5],
    );
    assert.deepEqual(
      PROCESS_STAGES.map((stage) => stage.title),
      [
        "발의·접수",
        "소관 상임위 심사",
        "법사위 체계·자구 심사",
        "본회의 심의·표결",
        "정부 이송·공포",
      ],
    );
    for (const stage of PROCESS_STAGES) {
      assert.ok(stage.detail.length > 0, stage.id);
    }
  });

  it("mentions the proposer rule, the 15-day promulgation and 재의요구", () => {
    const text = PROCESS_STAGES.map((stage) => `${stage.title} ${stage.detail}`).join(" ");
    assert.match(text, /10인/);
    assert.match(text, /15일/);
    assert.match(text, /재의요구/);
  });

  it("hangs every branch off an existing stage", () => {
    const stageIds = new Set(PROCESS_STAGES.map((stage) => stage.id));
    for (const branch of PROCESS_BRANCHES) {
      assert.ok(stageIds.has(branch.after), branch.id);
      assert.ok(branch.items.length >= 2, branch.id);
    }
    assert.deepEqual(
      PROCESS_BRANCHES.map((branch) => branch.after),
      ["committee", "plenary"],
    );
  });

  it("shows the committee and plenary fork outcomes from the issue", () => {
    const labels = PROCESS_BRANCHES.flatMap((branch) =>
      branch.items.map((item) => item.label),
    ).join(" ");
    assert.match(labels, /대안반영폐기/);
    assert.match(labels, /수정안반영폐기/);
    assert.match(labels, /폐기/);
    assert.match(labels, /원안가결/);
    assert.match(labels, /수정가결/);
    assert.match(labels, /부결/);
  });

  it("covers 중간 이탈 with 철회 and 임기만료폐기", () => {
    const labels = PROCESS_EXITS.items.map((item) => item.label);
    assert.deepEqual(labels, ["철회", "임기만료폐기"]);
    assert.ok(PROCESS_EXITS.title.length > 0);
  });

  it("every branch key matches one of the five status groups", () => {
    const known = new Set(PROC_STATUS_GROUPS.map((group) => group.key));
    for (const key of diagramStatusKeys()) {
      assert.ok(known.has(key), key);
    }
    assert.deepEqual(diagramStatusKeys(), [
      "alternative",
      "passed",
      "pending",
      "rejected",
      "withdrawn",
    ]);
  });

  it("resolves status labels and tones for the diagram ink", () => {
    assert.equal(statusLabelOf("alternative"), "대안반영");
    assert.equal(statusToneOf("alternative"), "status-alternative");
    assert.equal(statusLabelOf("nope"), "nope");
    assert.equal(statusToneOf("nope"), "status-pending");
  });
});
