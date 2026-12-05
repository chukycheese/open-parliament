/**
 * 본회의 표결 참여율·불참률 (이슈 #24)
 *
 * 입력은 export_json.py가 만든 members.json의 의원별 표결 집계
 * (`vote_counts` · `vote_total`)이다. 표결 명단(member_votes)의 모든 행이
 * 찬성·반대·기권·불참 중 하나이므로,
 *
 *   참여 = 찬성 + 반대 + 기권,  불참 = 불참
 *   참여율 = 참여 / (참여 + 불참)
 *
 * 로 계산한다. 불참은 API가 직접 주는 값이라 출석부를 따로 볼 필요가 없다.
 *
 * 주의 — 분모는 '수집된 본회의 표결 집합'이다. 이슈 #22부터 정부 제안·위원장
 * 대안 표결까지 의안별 표결현황 API에서 수집하지만, 표결이 없었던 의안과
 * 수집 전 표결은 빠질 수 있다. 여기서 나온 비율은 전체 본회의가 아니라 표본
 * 안에서의 비율이며, 화면은 항상 표본 표결 건수를 함께 보여 준다.
 */

export const CAST_VOTES = Object.freeze(["찬성", "반대", "기권"]);

/** 비율·랭킹을 보여 줄 최소 대상 표결 수. 이보다 적으면 표본 부족으로 본다. */
export const MIN_MEMBER_SAMPLE = 20;

/** 표본(수집된 표결) 자체가 이보다 적으면 화면에 low_coverage 안내를 띄운다. */
export const LOW_COVERAGE_VOTES = 20;

/** 랭킹에 담을 인원 수 */
export const TOP_N = 10;

const round1 = (value) => Math.round(value * 10) / 10;

export function rateOf(cast, total) {
  return total > 0 ? round1((cast / total) * 100) : null;
}

/**
 * 의원 1명의 표결 참여 집계.
 * `vote_participation`이 이미 있으면(새 export) 그대로 쓰고, 없으면
 * `vote_counts`/`vote_total`에서 계산한다 — 예전 산출물도 그대로 동작한다.
 *
 * @returns {{total:number, cast:number, absent:number, rate:number|null}|null}
 */
export function participationOf(member) {
  if (!member) return null;
  const saved = member.vote_participation;
  if (saved && Number.isFinite(saved.total)) {
    return {
      total: saved.total,
      cast: saved.cast ?? 0,
      absent: saved.absent ?? 0,
      rate: saved.rate ?? rateOf(saved.cast ?? 0, saved.total),
    };
  }
  const counts = member.vote_counts;
  if (!counts || typeof counts !== "object") return null;
  const cast = CAST_VOTES.reduce((sum, key) => sum + Number(counts[key] ?? 0), 0);
  const absent = Number(counts["불참"] ?? 0);
  const total = Number.isFinite(member.vote_total)
    ? member.vote_total
    : cast + absent;
  if (!total) {
    return { total: 0, cast: 0, absent: 0, rate: null };
  }
  return { total, cast, absent, rate: rateOf(cast, total) };
}

/** 표본이 모자라 비율을 단정하지 않는 의원인지 */
export function isThinSample(participation, minSample = MIN_MEMBER_SAMPLE) {
  return !participation || participation.total < minSample;
}

const byKoreanName = (a, b) => (a.name || "").localeCompare(b.name || "", "ko");

/**
 * 의원 목록 → /stats·의원 화면용 참여율 집계.
 *
 * @param {Array<object>} members members.json 배열
 * @param {{sampleVotes?:number, minSample?:number, topN?:number}} options
 *   sampleVotes: 수집된 표결 건수(votes.json 길이). 화면에 표본으로 표시한다.
 */
export function buildVoteParticipation(members, options = {}) {
  const list = Array.isArray(members) ? members : [];
  const sampleVotes = Number(options.sampleVotes ?? 0);
  const minSample = Number(options.minSample ?? MIN_MEMBER_SAMPLE);
  const topN = Number(options.topN ?? TOP_N);

  const active = list.filter((m) => !m.status || m.status === "재직");
  const membersMap = {};
  const rows = [];
  let missing = 0;

  for (const member of list) {
    const participation = participationOf(member);
    if (!participation) {
      missing += 1;
      continue;
    }
    membersMap[member.mona_cd] = participation;
    if (!active.includes(member)) continue;
    if (!participation.total) continue;
    rows.push({
      id: member.mona_cd,
      name: member.hg_nm || "",
      party: member.poly_nm || "정당 미상",
      district: member.orig_nm || "",
      ...participation,
    });
  }

  if (!rows.length) {
    return {
      available: false,
      reason:
        "표결 명단이 아직 없습니다. fetch_votes.py로 표결을 수집하고 export_json.py를 실행하면 채워집니다.",
      sampleVotes,
      memberCount: list.length,
      memberTotal: 0,
      minSample,
      lowCoverage: true,
      overall: { cast: 0, absent: 0, total: 0, rate: null },
      members: membersMap,
      parties: [],
      absentTop: [],
      presentTop: [],
      presentFull: [],
      presentFullCount: 0,
      thinSample: 0,
      missing,
    };
  }

  // 전체 합계 (의원별 비율의 평균이 아니라 표 수 합계 기준)
  const overallCast = rows.reduce((sum, row) => sum + row.cast, 0);
  const overallAbsent = rows.reduce((sum, row) => sum + row.absent, 0);
  const overallTotal = overallCast + overallAbsent;

  // 정당별 — 표 수 합계 기준 가중 평균
  const partyMap = new Map();
  for (const row of rows) {
    if (!partyMap.has(row.party)) {
      partyMap.set(row.party, { name: row.party, members: 0, cast: 0, absent: 0, total: 0 });
    }
    const bucket = partyMap.get(row.party);
    bucket.members += 1;
    bucket.cast += row.cast;
    bucket.absent += row.absent;
    bucket.total += row.total;
  }
  const parties = [...partyMap.values()]
    .map((bucket) => ({ ...bucket, rate: rateOf(bucket.cast, bucket.total) }))
    .sort((a, b) => b.members - a.members || a.name.localeCompare(b.name, "ko"));

  const ranked = rows.filter((row) => row.total >= minSample);
  // 불참 상위는 불참이 한 번이라도 있는 의원만 — 0건을 늘어놓으면 랭킹이 무의미해진다
  const absentTop = ranked
    .filter((row) => row.absent > 0)
    .sort(
      (a, b) =>
        b.absent - a.absent ||
        (b.total || 0) - (a.total || 0) ||
        byKoreanName(a, b),
    )
    .slice(0, topN);
  const presentFull = ranked.filter((row) => row.absent === 0);
  const presentTop = [...ranked]
    .sort((a, b) => b.total - a.total || byKoreanName(a, b))
    .slice(0, topN);

  return {
    available: true,
    reason: null,
    sampleVotes,
    memberCount: list.length,
    memberTotal: rows.length,
    minSample,
    lowCoverage: sampleVotes > 0 && sampleVotes < LOW_COVERAGE_VOTES,
    overall: {
      cast: overallCast,
      absent: overallAbsent,
      total: overallTotal,
      rate: rateOf(overallCast, overallTotal),
    },
    members: membersMap,
    parties,
    absentTop,
    presentTop,
    // 불참 0건으로 표본 전체에 참여한 의원 (이름 칩으로 보여 준다)
    presentFull: presentFull
      .map((row) => ({ id: row.id, name: row.name, party: row.party, total: row.total }))
      .sort((a, b) => b.total - a.total || byKoreanName(a, b)),
    presentFullCount: presentFull.length,
    thinSample: rows.length - ranked.length,
    missing,
  };
}

/** 화면·문서에서 쓰는 표본 설명 문구 (분모가 무엇인지 항상 밝힌다) */
export function sampleNote(participation) {
  if (!participation || !participation.available) {
    return "수집된 본회의 표결이 없어 참여율을 계산하지 못했습니다.";
  }
  return (
    `수집된 본회의 표결 ${participation.sampleVotes}건을 기준으로 계산했습니다. ` +
    "출석부 전체가 아니라 표결에 이름이 오른 기록만 세며, 정부 제출·위원장 대안 법안의 표결도 함께 포함합니다. " +
    "정당이 집단으로 불참한 표결도 그대로 포함합니다."
  );
}
