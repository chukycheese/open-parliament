/**
 * 본회의·상임위 출석률 (이슈 #25)
 *
 * 입력은 export_json.py가 만든 attendance.json이다. 출결 자료는 API가 아니라
 * 국회 정보공개포털의 파일(본회의 xlsx·위원회 pdf)이라 회기·월이 끝난 뒤
 * 1~2개월 늦게 올라온다. 그래서 화면에는 항상 기준 회기·월과 공개일을 적는다.
 *
 * 표결 참여율(이슈 #24)과 섞지 않는다.
 *   - 표결 참여율: 본회의 **표결 명단**에 오른 건 중 찬성·반대·기권 비율
 *   - 출석률: 회의 **출결부**의 회의일수 중 출석 일수 비율
 *   두 지표는 모집단도, 출처도, 갱신 주기도 다르다.
 */

export const MIN_ATTENDANCE_MEETINGS = 10;
export const TOP_N = 10;

const round1 = (value) => Math.round(value * 10) / 10;

export function rateOf(attended, meetings) {
  return meetings > 0 ? round1((attended / meetings) * 100) : null;
}

function emptyBucket() {
  return { meetings: 0, attended: 0, absent: 0, leave: 0, trip: 0, absent_note: 0, scopes: 0 };
}

function withRate(bucket) {
  const base = { ...emptyBucket(), ...(bucket ?? {}) };
  return { ...base, rate: rateOf(base.attended, base.meetings) };
}

/** 의원 1명의 출석 집계 (없으면 null). */
export function memberAttendance(data, monaCd) {
  if (!data || !monaCd) return null;
  const plenary = data.plenary?.members?.[monaCd];
  const committee = data.committee?.members?.[monaCd];
  if (!plenary && !committee) return null;
  return {
    plenary: plenary ? withRate(plenary) : null,
    committee: committee ? withRate(committee) : null,
  };
}

function summarizeKind(kind, minMeetings, topN) {
  const membersBucket = kind.members ?? {};
  const rows = Object.entries(membersBucket).map(([id, bucket]) => ({ id, ...withRate(bucket) }));
  const overallMeetings = rows.reduce((sum, row) => sum + row.meetings, 0);
  const overallAttended = rows.reduce((sum, row) => sum + row.attended, 0);
  return {
    files: kind.files ?? 0,
    firstPeriod: kind.first_period ?? null,
    latestPeriod: kind.latest_period ?? null,
    latestPublished: kind.latest_published ?? null,
    covered: rows.length,
    meetings: overallMeetings,
    attended: overallAttended,
    overallRate: rateOf(overallAttended, overallMeetings),
    ambiguous: kind.ambiguous ?? [],
    unmatched: kind.unmatched ?? [],
    rows,
    minMeetings,
    topN,
  };
}

/**
 * @param {object} data attendance.json
 * @param {Array<object>} members members.json (이름·정당·재직 상태)
 * @param {{minMeetings?:number, topN?:number}} options
 */
export function buildAttendanceStats(data, members = [], options = {}) {
  const plenaryRaw = data?.plenary;
  const committeeRaw = data?.committee;
  if (!plenaryRaw && !committeeRaw) {
    return {
      available: false,
      reason:
        "출결 자료가 아직 없습니다. fetch_attendance.py 수집과 export_json.py 실행 후 채워집니다.",
      plenary: null,
      committee: null,
      rows: [],
      notes: [],
    };
  }

  const minMeetings = Number(options.minMeetings ?? MIN_ATTENDANCE_MEETINGS);
  const topN = Number(options.topN ?? TOP_N);
  const plenary = plenaryRaw ? summarizeKind(plenaryRaw, minMeetings, topN) : null;
  const committee = committeeRaw ? summarizeKind(committeeRaw, minMeetings, topN) : null;

  const list = Array.isArray(members) ? members : [];
  const byId = new Map(list.map((m) => [m.mona_cd, m]));
  const rows = [];
  let missing = 0;
  for (const m of list) {
    const att = memberAttendance(data, m.mona_cd);
    if (!att) {
      missing += 1;
      continue;
    }
    rows.push({
      id: m.mona_cd,
      name: m.hg_nm || "",
      party: m.poly_nm || "정당 미상",
      status: m.status || "재직",
      plenary: att.plenary,
      committee: att.committee,
    });
  }

  const rank = (key, direction) => {
    if (!rows.length) return [];
    const covered = rows.filter((row) => (row[key]?.meetings ?? 0) >= minMeetings);
    const sorted = [...covered].sort((a, b) => {
      const ra = a[key]?.rate ?? 0;
      const rb = b[key]?.rate ?? 0;
      const diff = direction === "asc" ? ra - rb : rb - ra;
      return diff || (b[key]?.meetings ?? 0) - (a[key]?.meetings ?? 0) ||
        (a.name || "").localeCompare(b.name || "", "ko");
    });
    return sorted.slice(0, topN).map((row) => ({
      id: row.id,
      name: row.name,
      party: row.party,
      meetings: row[key].meetings,
      attended: row[key].attended,
      absent: row[key].absent,
      rate: row[key].rate,
    }));
  };

  for (const kind of [plenary, committee]) {
    if (!kind) continue;
    const key = kind === plenary ? "plenary" : "committee";
    kind.top = rank(key, "desc");
    kind.bottom = rank(key, "asc");
    // 순위에서 뺀 의원 = 회의일수가 기준(minMeetings)보다 적은 의원
    kind.thin = rows.filter((row) => (row[key]?.meetings ?? 0) < minMeetings).length;
  }

  return {
    available: true,
    reason: null,
    generatedAt: data?.generated_at ?? null,
    source: data?.source ?? null,
    minMeetings,
    memberCount: list.length,
    coveredCount: rows.length,
    missing,
    plenary,
    committee,
    rows,
    notes: [
      "출석률 = 출석 ÷ 회의일수입니다. 청가·출장·결석신고서는 출석이 아니지만 무단 결석과 구분해 함께 표시합니다.",
      "본회의는 회기별 출결현황(xlsx), 상임위·특위는 월별 출결현황(pdf)을 의원별로 합산했습니다. 자료는 회기·월이 끝난 뒤 1~2개월 늦게 공개됩니다.",
      "표결 참여율과 다른 지표입니다. 표결 참여율은 본회의 표결 명단(찬성·반대·기권·불참), 출석률은 회의 출결부(출석·결석·청가·출장)를 셉니다. 두 값을 더하거나 평균 내지 마세요.",
      "상임위 출석률에는 특별위원회가 포함되고 소위원회는 빠집니다. 위원회를 옮긴 의원은 위원회별 회의일수를 그대로 더합니다.",
      "이름이 같은 의원(동명이인)은 출결 자료에 구분 정보가 없어 집계에서 뺐습니다.",
    ],
    comparisonNote:
      "표결 참여율은 본회의 표결 명단, 출석률은 회의 출결부 기준입니다. 모집단과 갱신 시점이 다릅니다.",
  };
}
