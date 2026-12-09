export const STALE_THRESHOLD_HOURS = 48;

function parseTimestamp(value) {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59+09:00`);
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed.replace(" ", "T")}Z`);
  }
  return new Date(trimmed);
}

/**
 * Determine whether dataset update metadata is stale relative to `now`.
 * YYYY-MM-DD dates are interpreted as end-of-day KST (23:59:59+09:00) so a
 * bill batch updated yesterday does not false-positive before 48h have elapsed.
 */
export function checkDataStaleness(
  updated,
  now = new Date(),
  thresholdHours = STALE_THRESHOLD_HOURS,
) {
  const parsed = parseTimestamp(updated);
  if (!parsed) {
    return { isStale: false, ageHours: null, ageDays: null };
  }

  const updatedMs = parsed.getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();

  if (Number.isNaN(updatedMs) || Number.isNaN(nowMs)) {
    return { isStale: false, ageHours: null, ageDays: null };
  }

  const ageHours = Math.max(0, (nowMs - updatedMs) / 3_600_000);
  const ageDays = Math.floor(ageHours / 24);
  return {
    isStale: ageHours >= thresholdHours,
    ageHours,
    ageDays,
  };
}

/**
 * Split snapshot provenance, pipeline staleness (>48h), and summary backlog.
 * Pass `now = null` during SSR/static render to evaluate deterministic metadata
 * without reading wall-clock time.
 */
export function evaluateFreshness(
  meta,
  now = new Date(),
  thresholdHours = STALE_THRESHOLD_HOURS,
) {
  if (!meta || typeof meta !== "object") {
    return {
      isSnapshot: false,
      isPipelineDelayed: false,
      ageHours: null,
      ageDays: null,
      hasBacklog: false,
      pendingCount: 0,
      blockedCount: 0,
      latestProposeDate: null,
      updated: null,
      exportedAt: null,
      bannerKind: null,
    };
  }

  const updated =
    meta.updated ||
    (typeof meta.latestCreatedAt === "string" ? meta.latestCreatedAt.slice(0, 10) : null) ||
    null;
  const latestProposeDate = meta.latestProposeDate || null;
  const blockedCount =
    typeof meta.blockedCount === "number" && meta.blockedCount > 0 ? meta.blockedCount : 0;

  if (meta.isRepoSnapshot) {
    return {
      isSnapshot: true,
      isPipelineDelayed: false,
      ageHours: null,
      ageDays: null,
      hasBacklog: false,
      pendingCount: 0,
      blockedCount,
      latestProposeDate,
      updated,
      exportedAt: meta.exportedAt || null,
      bannerKind: "snapshot",
    };
  }

  const referenceTime = meta.exportedAt || meta.latestCreatedAt || updated;
  const staleness =
    now === null
      ? { isStale: false, ageHours: null, ageDays: null }
      : checkDataStaleness(referenceTime, now, thresholdHours);

  const isPipelineDelayed = Boolean(staleness.isStale);
  const pendingCount =
    typeof meta.pendingCount === "number" && meta.pendingCount > 0 ? meta.pendingCount : 0;
  const hasBacklog = pendingCount > 0;

  let bannerKind = null;
  if (isPipelineDelayed) {
    bannerKind = "pipeline-delay";
  } else if (hasBacklog) {
    bannerKind = "backlog";
  }

  return {
    isSnapshot: false,
    isPipelineDelayed,
    ageHours: staleness.ageHours,
    ageDays: staleness.ageDays,
    hasBacklog,
    pendingCount,
    blockedCount,
    latestProposeDate,
    updated,
    exportedAt: meta.exportedAt || null,
    bannerKind,
  };
}
