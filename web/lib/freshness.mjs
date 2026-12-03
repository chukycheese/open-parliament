export const STALE_THRESHOLD_HOURS = 48;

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
  if (!updated || typeof updated !== "string") {
    return { isStale: false, ageHours: null, ageDays: null };
  }

  const trimmed = updated.trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T23:59:59+09:00`)
    : new Date(trimmed);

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
