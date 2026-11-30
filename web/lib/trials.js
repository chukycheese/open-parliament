import fs from "node:fs";
import path from "node:path";

const DATA_FILE = path.join(process.cwd(), "data", "trials.json");

export function getTrialsData() {
  if (!fs.existsSync(DATA_FILE)) {
    return { updated_at: null, baseline: null, note: "", cases: [] };
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

export function getTrials() {
  return getTrialsData().cases ?? [];
}

/** 의원 이름으로 해당 의원의 사건을 찾는다(이름 기준 매칭). */
export function getTrialsByMemberName(name) {
  if (!name) return [];
  return getTrials().filter((trial) => trial.member === name);
}

export function getTrialStats(cases) {
  const byGroup = new Map();
  for (const trial of cases) {
    byGroup.set(trial.status_group, (byGroup.get(trial.status_group) ?? 0) + 1);
  }
  const seatLostMembers = new Set(
    cases.filter((trial) => trial.seat_lost).map((trial) => trial.member),
  );
  return {
    total: cases.length,
    members: new Set(cases.map((trial) => trial.member)).size,
    byGroup,
    seatLost: seatLostMembers.size,
  };
}
