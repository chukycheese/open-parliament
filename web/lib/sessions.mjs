/**
 * 회기(정기회·임시회) 활동량 집계 (이슈 #23)
 *
 * 입력
 *   sessions.json  export_json.py가 만든 회기·본회의 일정·상임위 전체회의 일정
 *   bills          bills.json (발의일·처리일·처리결과)
 *
 * 집계 원칙
 *   - 개회일수 = 회기 시작일~종료일의 달력 일수(포함). 회기 중 매일 회의가 열린
 *     것은 아니므로 "회의일수"와 구분해 부른다.
 *   - 본회의 일수 = 그 회기의 본회의 일정 날짜(중복 제거) 수.
 *   - 상임위 일수 = 그 회기의 위원회 '전체회의' 일정 날짜 수(소위·공청회 제외).
 *   - 법안 발의는 발의일, 처리는 처리일이 회기 기간에 든 것으로 귀속한다.
 *     회기 사이 휴회일·개원 전에 발의된 법안은 어느 회기에도 넣지 않고 `outside`로 센다.
 */
import { emptyStatusCounts, procStatusGroup } from "./billStatus.mjs";

const round1 = (value) => Math.round(value * 10) / 10;

const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** 두 날짜(포함) 사이의 일수. 잘못된 값이면 null. */
export function daysBetween(bg, ed) {
  if (!isDate(bg) || !isDate(ed)) return null;
  const start = Date.parse(`${bg}T00:00:00Z`);
  const end = Date.parse(`${ed}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 86400000) + 1;
}

/** 회기 종류 표시. 근거가 추정(rule)이면 화면에서 알 수 있게 표시한다. */
export function kindLabel(kind, kindSource) {
  if (!kind) return "구분 미상";
  if (kindSource === "rule") return `${kind}(추정)`;
  return kind;
}

function countDistinct(values) {
  return new Set(values.filter(Boolean)).size;
}

/**
 * @param {{sessions?:Array, plenary?:Array, committee?:Array, generated_at?:string}} data
 * @param {Array<object>} bills
 */
export function buildSessionStats(data, bills = []) {
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const plenary = Array.isArray(data?.plenary) ? data.plenary : [];
  const committee = Array.isArray(data?.committee) ? data.committee : [];
  const list = Array.isArray(bills) ? bills : [];

  if (!sessions.length) {
    return {
      available: false,
      reason:
        "회기 데이터가 아직 없습니다. fetch_sessions.py 수집과 export_json.py 실행 후 채워집니다.",
      generated_at: data?.generated_at ?? null,
      sessions: [],
      years: [],
      totals: null,
      latest: null,
      outside: { proposed: 0, processed: 0 },
    };
  }

  const bySession = new Map(
    sessions.map((s) => [
      s.no,
      {
        no: s.no,
        label: s.label ?? `제${s.no}회`,
        kind: s.kind ?? null,
        kindSource: s.kind_source ?? null,
        bg: s.bg ?? null,
        ed: s.ed ?? null,
        days: daysBetween(s.bg, s.ed),
        plenaryDates: [],
        committeeDates: [],
        committees: new Map(),
        meetings: { plenary: 0, committee: 0 },
        bills: { proposed: 0, ...emptyStatusCounts() },
        processed: 0,
      },
    ]),
  );

  for (const meeting of plenary) {
    const row = bySession.get(meeting.session);
    if (!row) continue;
    row.meetings.plenary += 1;
    if (isDate(meeting.date)) row.plenaryDates.push(meeting.date);
  }
  for (const meeting of committee) {
    const row = bySession.get(meeting.session);
    if (!row) continue;
    row.meetings.committee += 1;
    if (isDate(meeting.date)) row.committeeDates.push(meeting.date);
    const name = meeting.committee || "위원회 미상";
    const bucket = row.committees.get(name) ?? { name, meetings: 0, dates: [] };
    bucket.meetings += 1;
    if (isDate(meeting.date)) bucket.dates.push(meeting.date);
    row.committees.set(name, bucket);
  }

  // 발의일 → 회기 찾기 (회기 수가 적어 선형 탐색으로 충분하다)
  const ranges = sessions
    .filter((s) => isDate(s.bg) && isDate(s.ed))
    .map((s) => ({ no: s.no, bg: s.bg, ed: s.ed }));

  const findSession = (date) => {
    if (!isDate(date)) return null;
    for (const range of ranges) {
      if (date >= range.bg && date <= range.ed) return range.no;
    }
    return null;
  };

  let outsideProposed = 0;
  let outsideProcessed = 0;
  for (const bill of list) {
    const proposedIn = findSession(bill.propose_date);
    if (proposedIn != null && bySession.has(proposedIn)) {
      bySession.get(proposedIn).bills.proposed += 1;
    } else {
      outsideProposed += 1;
    }

    const group = procStatusGroup(bill.proc_result);
    if (group.key === "pending") {
      // 계류는 처리일이 없으므로 발의한 회기에 남긴다 (회기별 '계류 N건' 표기용)
      if (proposedIn != null && bySession.has(proposedIn)) {
        bySession.get(proposedIn).bills.pending += 1;
      }
      continue;
    }
    const processedIn = findSession(bill.proc_dt);
    if (processedIn != null && bySession.has(processedIn)) {
      const row = bySession.get(processedIn);
      row.bills[group.key] += 1;
      row.processed += 1;
    } else {
      outsideProcessed += 1;
    }
  }

  const rows = [...bySession.values()]
    .map((row) => {
      const committees = [...row.committees.values()]
        .map((c) => ({
          name: c.name,
          meetings: c.meetings,
          days: countDistinct(c.dates),
        }))
        .sort((a, b) => b.meetings - a.meetings || a.name.localeCompare(b.name, "ko"));
      const processed = row.bills.passed + row.bills.alternative + row.bills.rejected + row.bills.withdrawn;
      return {
        no: row.no,
        label: row.label,
        kind: row.kind,
        kindLabel: kindLabel(row.kind, row.kindSource),
        kindSource: row.kindSource,
        bg: row.bg,
        ed: row.ed,
        days: row.days,
        plenaryDays: countDistinct(row.plenaryDates),
        plenaryMeetings: row.meetings.plenary,
        committeeDays: countDistinct(row.committeeDates),
        committeeMeetings: row.meetings.committee,
        committeeCount: committees.length,
        committees,
        bills: { ...row.bills, processed },
        proposed: row.bills.proposed,
        passed: row.bills.passed,
        alternative: row.bills.alternative,
        rejected: row.bills.rejected,
        withdrawn: row.bills.withdrawn,
        pending: row.bills.pending,
        processed,
        processingRate: row.bills.proposed
          ? round1((processed / row.bills.proposed) * 100)
          : null,
      };
    })
    .sort((a, b) => b.no - a.no);

  const yearMap = new Map();
  for (const row of rows) {
    const year = isDate(row.bg) ? row.bg.slice(0, 4) : "미상";
    const bucket =
      yearMap.get(year) ??
      {
        year,
        sessions: 0,
        days: 0,
        plenaryDays: 0,
        committeeDays: 0,
        proposed: 0,
        processed: 0,
      };
    bucket.sessions += 1;
    bucket.days += row.days ?? 0;
    bucket.plenaryDays += row.plenaryDays;
    bucket.committeeDays += row.committeeDays;
    bucket.proposed += row.proposed;
    bucket.processed += row.processed;
    yearMap.set(year, bucket);
  }
  const years = [...yearMap.values()].sort((a, b) => String(a.year).localeCompare(String(b.year)));

  const totals = rows.reduce(
    (acc, row) => ({
      sessions: acc.sessions + 1,
      days: acc.days + (row.days ?? 0),
      plenaryDays: acc.plenaryDays + row.plenaryDays,
      plenaryMeetings: acc.plenaryMeetings + row.plenaryMeetings,
      committeeDays: acc.committeeDays + row.committeeDays,
      committeeMeetings: acc.committeeMeetings + row.committeeMeetings,
      proposed: acc.proposed + row.proposed,
      processed: acc.processed + row.processed,
    }),
    {
      sessions: 0,
      days: 0,
      plenaryDays: 0,
      plenaryMeetings: 0,
      committeeDays: 0,
      committeeMeetings: 0,
      proposed: 0,
      processed: 0,
    },
  );

  return {
    available: true,
    reason: null,
    generated_at: data?.generated_at ?? null,
    age: data?.age ?? 22,
    sessions: rows,
    years,
    totals,
    latest: rows[0] ?? null,
    outside: { proposed: outsideProposed, processed: outsideProcessed },
    notes: {
      days: "개회일수는 회기 시작일부터 종료일까지의 달력 일수입니다. 회기 중 실제 회의가 열린 날과는 다릅니다.",
      committee: "상임위 일수는 위원회 전체회의 일정 날짜를 센 것이고, 소위원회·공청회는 포함하지 않습니다.",
      bills:
        "법안은 발의일이 회기 기간에 든 것으로 발의 건수를, 처리일이 회기 기간에 든 것으로 처리 건수를 셉니다. 휴회일·개원 전 발의분은 어느 회기에도 넣지 않습니다.",
    },
  };
}
