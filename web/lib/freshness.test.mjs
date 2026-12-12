import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  checkDataStaleness,
  evaluateFreshness,
  STALE_THRESHOLD_HOURS,
} from "./freshness.mjs";
import { getMeta } from "./data.js";
import { inspectExportMeta } from "../scripts/check-export-meta.mjs";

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

  it("supports ISO and SQLite UTC timestamps and future clocks safely", () => {
    const now = new Date("2026-12-04T12:00:00Z");
    assert.equal(checkDataStaleness("2026-12-02T11:59:59Z", now).isStale, true);
    assert.equal(checkDataStaleness("2026-12-02 11:59:59", now).isStale, true);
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

  it("suppresses stale alarm on repo snapshot builds", () => {
    const now = new Date("2026-12-09T09:00:00+09:00");
    const res = evaluateFreshness(
      {
        isRepoSnapshot: true,
        exportedAt: "2026-11-25T15:03:02Z",
        latestCreatedAt: "2026-11-25 15:03:02",
        latestProposeDate: "2026-11-23",
        updated: "2026-11-25",
        pendingCount: null,
      },
      now,
    );
    assert.equal(res.isSnapshot, true);
    assert.equal(res.isPipelineDelayed, false);
    assert.equal(res.bannerKind, "snapshot");
  });

  it("distinguishes fresh export with no new bills from pipeline delay", () => {
    const now = new Date("2026-12-09T09:00:00+09:00");
    const res = evaluateFreshness(
      {
        isRepoSnapshot: false,
        exportedAt: "2026-12-08T17:10:00Z",
        latestCreatedAt: "2026-12-04 12:00:00",
        latestProposeDate: "2026-12-04",
        updated: "2026-12-04",
        pendingCount: 0,
      },
      now,
    );
    assert.equal(res.isSnapshot, false);
    assert.equal(res.isPipelineDelayed, false);
    assert.equal(res.hasBacklog, false);
    assert.equal(res.bannerKind, null);
  });

  it("shows summary backlog info without stale alarm when export is fresh and pending > 0", () => {
    const now = new Date("2026-12-09T09:00:00+09:00");
    const res = evaluateFreshness(
      {
        isRepoSnapshot: false,
        exportedAt: "2026-12-08T17:10:00Z",
        latestCreatedAt: "2026-12-08 15:00:00",
        latestProposeDate: "2026-12-04",
        updated: "2026-12-08",
        pendingCount: 880,
        blockedCount: 12,
      },
      now,
    );
    assert.equal(res.isPipelineDelayed, false);
    assert.equal(res.hasBacklog, true);
    assert.equal(res.pendingCount, 880);
    assert.equal(res.blockedCount, 12);
    assert.equal(res.bannerKind, "backlog");
  });

  it("flags pipeline delay warning when export is older than 48h", () => {
    const now = new Date("2026-12-09T09:00:00+09:00");
    const res = evaluateFreshness(
      {
        isRepoSnapshot: false,
        exportedAt: "2026-12-06T00:00:00Z",
        latestCreatedAt: "2026-12-05 15:00:00",
        latestProposeDate: "2026-12-04",
        pendingCount: 25,
      },
      now,
    );
    assert.equal(res.isPipelineDelayed, true);
    assert.equal(res.ageDays, 3);
    assert.equal(res.hasBacklog, true);
    assert.equal(res.bannerKind, "pipeline-delay");
  });

  it("evaluates deterministic SSR state when now is null", () => {
    assert.equal(
      evaluateFreshness({ isRepoSnapshot: true, updated: "2026-11-25" }, null)
        .bannerKind,
      "snapshot",
    );
    assert.equal(
      evaluateFreshness(
        { isRepoSnapshot: false, exportedAt: "2026-12-01T00:00:00Z", pendingCount: 10 },
        null,
      ).bannerKind,
      "backlog",
    );
    assert.equal(
      evaluateFreshness(
        { isRepoSnapshot: false, exportedAt: "2026-12-01T00:00:00Z", pendingCount: 0 },
        null,
      ).bannerKind,
      null,
    );
  });

  it("builds meta from export-meta.json and falls back safely to bills", () => {
    const bills = [
      { propose_date: "2026-12-01", created_at: "2026-12-02 10:00:00" },
      { propose_date: "2026-12-04", created_at: "2026-12-08 15:03:02" },
    ];
    const fromExport = getMeta(bills, {
      is_repo_snapshot: false,
      exported_at: "2026-12-09T00:00:00Z",
      latest_created_at: "2026-12-08 15:03:02",
      latest_propose_date: "2026-12-04",
      pending_count: 42,
      blocked_count: 3,
      total_backlog_count: 23054,
    });
    assert.equal(fromExport.count, 2);
    // latest_created_at은 SQLite UTC 2026-12-08 15:03:02 = KST 2026-12-09 00:03:02
    assert.equal(fromExport.updated, "2026-12-09");
    assert.equal(fromExport.latestCreatedAt, "2026-12-08 15:03:02");
    assert.equal(fromExport.latestProposeDate, "2026-12-04");
    assert.equal(fromExport.isRepoSnapshot, false);
    assert.equal(fromExport.pendingCount, 42);
    assert.equal(fromExport.blockedCount, 3);
    assert.equal(fromExport.totalBacklogCount, 23054);

    const fallback = getMeta(bills, null);
    assert.equal(fallback.isRepoSnapshot, true);
    assert.equal(fallback.updated, "2026-12-09"); // created_at UTC 15:03 → KST 다음 날
    assert.equal(fallback.latestProposeDate, "2026-12-04");
    assert.equal(fallback.pendingCount, null);
  });

  it("keeps the KST calendar date when the UTC timestamp is before 15:00", () => {
    const bills = [
      { propose_date: "2026-12-01", created_at: "2026-12-08 14:59:59" },
      { propose_date: "2026-12-04", created_at: "2026-12-08 15:00:00" },
    ];
    const before = getMeta([bills[0]], {
      is_repo_snapshot: false,
      latest_created_at: "2026-12-08 14:59:59",
      latest_propose_date: "2026-12-01",
    });
    assert.equal(before.updated, "2026-12-08");

    const atBoundary = getMeta([bills[1]], {
      is_repo_snapshot: false,
      latest_created_at: "2026-12-08 15:00:00",
      latest_propose_date: "2026-12-04",
    });
    assert.equal(atBoundary.updated, "2026-12-09");
  });

  it("uses the KST date for the snapshot banner despite the raw UTC latest_created_at", () => {
    // 저장소 스냅샷 export-meta.json의 실제 값 (2026-11-25 15:03:02 UTC = 11-26 KST)
    const meta = getMeta([], {
      is_repo_snapshot: true,
      exported_at: "2026-11-25T15:03:02Z",
      latest_created_at: "2026-11-25 15:03:02",
      latest_propose_date: "2026-11-23",
    });
    assert.equal(meta.updated, "2026-11-26");
    const freshness = evaluateFreshness(meta, null);
    assert.equal(freshness.updated, "2026-11-26");
    assert.equal(freshness.bannerKind, "snapshot");
  });

  it("warns in prebuild on repo snapshot or missing export-meta without failing", () => {
    const missing = inspectExportMeta(null);
    assert.equal(missing.level, "warn");
    assert.match(missing.message, /export:data/);

    const snap = inspectExportMeta({ is_repo_snapshot: true, latest_created_at: "2026-11-25 15:03:02" });
    assert.equal(snap.level, "warn");
    assert.match(snap.message, /export:data/);

    const real = inspectExportMeta({
      is_repo_snapshot: false,
      exported_at: "2026-12-09T00:00:00Z",
      latest_propose_date: "2026-12-08",
      pending_count: 0,
      blocked_count: 0,
    });
    assert.equal(real.level, "info");
  });
});
