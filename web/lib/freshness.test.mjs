import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkDataStaleness, STALE_THRESHOLD_HOURS } from "./freshness.mjs";

describe("freshness helpers", () => {
  it("treats recent YYYY-MM-DD updates within 48h as fresh", () => {
    const now = new Date("2026-12-04T12:00:00+09:00");
    const res = checkDataStaleness("2026-12-03", now);
    assert.equal(STALE_THRESHOLD_HOURS, 48);
    assert.equal(res.isStale, false);
    assert.equal(res.ageDays, 0);
  });

  it("flags updates at or beyond 48 hours as stale", () => {
    const now = new Date("2026-12-04T12:00:00+09:00");
    const res = checkDataStaleness("2026-12-01", now);
    assert.equal(res.isStale, true);
    assert.equal(res.ageDays, 2);
  });

  it("supports ISO timestamps and future clocks safely", () => {
    const now = new Date("2026-12-04T12:00:00Z");
    assert.equal(checkDataStaleness("2026-12-02T11:59:59Z", now).isStale, true);
    const futureRes = checkDataStaleness("2026-12-05T12:00:00Z", now);
    assert.equal(futureRes.isStale, false);
    assert.equal(futureRes.ageHours, 0);
  });

  it("returns safe non-stale defaults for missing or invalid input", () => {
    assert.deepEqual(checkDataStaleness(null), {
      isStale: false,
      ageHours: null,
      ageDays: null,
    });
    assert.deepEqual(checkDataStaleness("not-a-date"), {
      isStale: false,
      ageHours: null,
      ageDays: null,
    });
  });
});
