import fs from "node:fs";
import path from "node:path";
import {
  appealStageLabel,
  isSeatLossPending,
  seatLossStanding,
  successionFor,
} from "./trialConstants";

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

/* ─────────────────────────────────────────────────────────────
   의원직 상실 위기 — 선고 후 확정 대기
   ───────────────────────────────────────────────────────────── */

/** 같은 의원의 사건을 한 카드로 묶는다. */
export function groupTrialsByMember(cases) {
  const groups = new Map();
  for (const trial of cases) {
    if (!groups.has(trial.member)) {
      groups.set(trial.member, {
        member: trial.member,
        party: trial.party,
        district: trial.district,
        cases: [],
      });
    }
    const group = groups.get(trial.member);
    group.cases.push(trial);
    if (!group.party) group.party = trial.party;
    if (!group.district) group.district = trial.district;
  }
  return Array.from(groups.values());
}

const SENTENCE_EVENT_LABELS = ["1심", "2심", "3심"];

/** events[]에서 심급별 선고만 뽑아 타임라인으로 만든다. */
export function getSentenceTimeline(trial) {
  return (trial.events ?? [])
    .filter((event) => SENTENCE_EVENT_LABELS.includes(event.label))
    .map((event) => ({
      level: event.label === "3심" ? "3심(대법원)" : event.label,
      date: event.date,
      detail: event.detail,
    }));
}

function latestSentenceDate(trial) {
  const dates = getSentenceTimeline(trial).map((item) => item.date ?? "");
  return dates.sort().at(-1) ?? "";
}

/** 섹션 카드에 그대로 넘길 사건 요약. */
export function decorateSeatLossRiskCase(trial) {
  return {
    id: trial.id,
    member: trial.member,
    party: trial.party,
    district: trial.district,
    member_id: trial.member_id ?? null,
    category: trial.category,
    charges: trial.charges,
    summary: trial.summary,
    sentence: trial.sentence,
    sentence_level: trial.sentence_level,
    sentence_kind: trial.sentence_kind,
    sentence_fine_krw: trial.sentence_fine_krw,
    appeal_status: trial.appeal_status,
    status_detail: trial.status_detail,
    seat_loss_note: trial.seat_loss_note ?? null,
    unknowns: trial.unknowns ?? [],
    sources: trial.sources ?? [],
    as_of: trial.as_of ?? null,
    timeline: getSentenceTimeline(trial),
    stage: appealStageLabel(trial),
    standing: seatLossStanding(trial),
  };
}

/**
 * 「확정 대기」 의원 카드 묶음과 집계(정당 분포·상실 확정 인원).
 * 카드에는 같은 의원의 사건이 모두 담기고, 최근 선고 순으로 정렬한다.
 */
export function getSeatLossOverview(cases) {
  const pendingCases = cases.filter(isSeatLossPending);
  const groups = groupTrialsByMember(pendingCases).map((group) => ({
    member: group.member,
    party: group.party,
    district: group.district,
    member_id: group.cases.find((trial) => trial.member_id)?.member_id ?? null,
    succession: successionFor(group.district),
    cases: group.cases
      .map((trial) => decorateSeatLossRiskCase(trial))
      .sort(
        (a, b) =>
          (b.timeline.at(-1)?.date ?? "").localeCompare(
            a.timeline.at(-1)?.date ?? "",
          ) || a.id.localeCompare(b.id),
      ),
    latest_sentence_date: group.cases
      .map(latestSentenceDate)
      .sort()
      .at(-1) ?? "",
  }));

  groups.sort(
    (a, b) =>
      b.latest_sentence_date.localeCompare(a.latest_sentence_date) ||
      a.member.localeCompare(b.member, "ko"),
  );

  const partyCounts = Array.from(
    groups.reduce((counts, group) => {
      if (!group.party) return counts;
      counts.set(group.party, (counts.get(group.party) ?? 0) + 1);
      return counts;
    }, new Map()),
  )
    .map(([party, count]) => ({ party, count }))
    .sort((a, b) => b.count - a.count || a.party.localeCompare(b.party, "ko"));

  const lostMembers = new Set(
    cases.filter((trial) => trial.seat_lost).map((trial) => trial.member),
  );

  return {
    pendingGroups: groups,
    pendingMemberCount: groups.length,
    pendingCaseCount: pendingCases.length,
    partyCounts,
    lostCount: lostMembers.size,
  };
}
