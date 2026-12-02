/**
 * 의원별 수사·재판 배지 요약 — 서버 컴포넌트와 클라이언트 컴포넌트가 함께 쓴다.
 * lib/trials.js는 fs를 읽으므로 클라이언트에서 import할 수 없어, 순수 함수만 이 파일에 둔다.
 */

const TONE_PRIORITY = {
  "의원직 상실": 0,
  유죄확정: 1,
  재판중: 2,
  수사중: 3,
  "무죄·불기소": 4,
};

/** 한 의원의 사건 목록 → { count, worst: { effectiveGroup, ... } } (사건이 없으면 null). */
export function trialSummaryFor(trials) {
  if (!trials?.length) return null;
  // 의원직을 잃은 사건은 배지에서도 '의원직 상실'로 보여 준다.
  const effective = trials.map((trial) => ({
    ...trial,
    effectiveGroup: trial.seat_lost ? "의원직 상실" : trial.status_group,
  }));
  effective.sort(
    (a, b) => (TONE_PRIORITY[a.effectiveGroup] ?? 9) - (TONE_PRIORITY[b.effectiveGroup] ?? 9),
  );
  return { count: trials.length, worst: effective[0] };
}

/**
 * getTrials() 결과 → { [hg_nm]: { count, group } }
 * 클라이언트 props로 넘길 수 있게 Map이 아닌 일반 객체로 만든다.
 */
export function summarizeTrialsByMember(trials) {
  const byMember = new Map();
  for (const trial of trials) {
    if (!trial.member) continue;
    if (!byMember.has(trial.member)) byMember.set(trial.member, []);
    byMember.get(trial.member).push(trial);
  }
  const summary = {};
  for (const [name, list] of byMember) {
    const info = trialSummaryFor(list);
    if (info) summary[name] = { count: info.count, group: info.worst.effectiveGroup };
  }
  return summary;
}
