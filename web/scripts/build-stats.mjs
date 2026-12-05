#!/usr/bin/env node
/**
 * /stats 페이지 사전 집계 (이슈 #2)
 *
 * 입력
 *   data/bills.json                 법안 목록 (export_json.py 산출물)
 *   data/votes.json                 본회의 표결 목록 (없을 수 있음)
 *   data/members.json               의원 목록 + 표결 집계 (없을 수 있음)
 *   public/data/votes/{id}.json     표결별 의원 명단 (없을 수 있음)
 *
 * 출력
 *   data/stats.json                 상임위 처리율·월별 추이·당론 이탈표·표결 참여율 집계
 *
 * 집계는 빌드 시점에 끝내고 브라우저에는 결과만 넘긴다. 파이프라인 산출물이
 * 없어도 빌드가 깨지지 않도록 모든 입력은 선택적으로 읽고, 없는 묶음은
 * available:false 로 표시한다.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { emptyStatusCounts, PROC_STATUS_GROUPS, procStatusGroup } from "../lib/billStatus.mjs";
import { buildVoteParticipation } from "../lib/voteParticipation.mjs";
import { buildProposerStats } from "../lib/proposerKind.mjs";
import { buildSessionStats } from "../lib/sessions.mjs";
import { buildAttendanceStats } from "../lib/attendance.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = path.join(WEB_DIR, "data");
const VOTE_DIR = path.join(WEB_DIR, "public", "data", "votes");
const BILLS_FILE = path.join(DATA_DIR, "bills.json");
const VOTES_FILE = path.join(DATA_DIR, "votes.json");
const MEMBERS_FILE = path.join(DATA_DIR, "members.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const ATTENDANCE_FILE = path.join(DATA_DIR, "attendance.json");
const OUT_FILE = path.join(DATA_DIR, "stats.json");

const START_MONTH = "2024-06"; // 22대 국회 개원
const CAST = new Set(["찬성", "반대", "기권"]);
const UNASSIGNED = "미회부";
const UNKNOWN_PARTY = "정당 미상";
const MIN_ROSTER = 30; // 명단이 이보다 적으면 부분 수집으로 보고 랭킹에서 제외
const TOP_VOTES = 20; // 랭킹에 담을 표결 수
const MAX_DEFECTORS_SHOWN = 8; // 정당별로 카드에 이름을 적을 이탈 의원 수

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function monthOf(value) {
  if (!value) return null;
  const m = String(value).slice(0, 7);
  return /^\d{4}-\d{2}$/.test(m) ? m : null;
}

function monthRange(start, end) {
  const months = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

function currentMonthKst() {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 「위원회」 접미사를 뗀 짧은 상임위 이름. 특별위원회는 '특별'까지만 남긴다. */
function shortCommittee(name) {
  const trimmed = String(name).replace(/\s*위원회\s*$/, "").trim();
  return trimmed || String(name);
}

/** proc_result → 5분류 키(passed / alternative / rejected / withdrawn / pending). */
function classifyResult(result) {
  return procStatusGroup(result).key;
}

function buildCommittees(bills) {
  const byCommittee = new Map();
  for (const bill of bills) {
    const raw = (bill.committee || "").trim();
    const isUnassigned = !raw || raw === "소관 미정";
    const key = isUnassigned ? UNASSIGNED : raw;
    const row =
      byCommittee.get(key) ??
      {
        full: isUnassigned ? null : raw,
        name: isUnassigned ? UNASSIGNED : shortCommittee(raw),
        unassigned: isUnassigned,
        total: 0,
        ...emptyStatusCounts(),
      };
    row.total += 1;
    row[classifyResult(bill.proc_result)] += 1;
    byCommittee.set(key, row);
  }

  const rows = [...byCommittee.values()].map((row) => {
    // 처리 완료 = 결과가 난 법안 전부(가결·대안반영·폐기·부결·철회). 계류만 미처리.
    const processed = row.total - row.pending;
    return {
      ...row,
      processed,
      rate: row.total ? Math.round((processed / row.total) * 1000) / 10 : 0,
    };
  });
  // 미회부는 항상 마지막, 나머지는 발의 건수 내림차순
  rows.sort((a, b) => {
    if (a.unassigned !== b.unassigned) return a.unassigned ? 1 : -1;
    return b.total - a.total || a.name.localeCompare(b.name, "ko");
  });

  const totals = rows.reduce(
    (acc, row) => {
      acc.total += row.total;
      acc.processed += row.processed;
      for (const group of PROC_STATUS_GROUPS) acc[group.key] += row[group.key];
      return acc;
    },
    { total: 0, processed: 0, ...emptyStatusCounts() },
  );
  totals.rate = totals.total
    ? Math.round((totals.processed / totals.total) * 1000) / 10
    : 0;
  return { rows, totals };
}

function buildMonthly(bills, months) {
  const index = new Map(months.map((month, i) => [month, i]));
  const emptySeries = () => ({
    proposed: months.map(() => 0),
    processed: months.map(() => 0),
  });
  const overall = emptySeries();
  const parties = new Map();

  for (const bill of bills) {
    const proposedMonth = monthOf(bill.propose_date);
    const processedMonth = monthOf(bill.proc_dt);
    const party = bill.proposer_party || UNKNOWN_PARTY;
    if (!parties.has(party)) parties.set(party, { ...emptySeries(), total: 0 });
    const partySeries = parties.get(party);
    if (proposedMonth && index.has(proposedMonth)) {
      overall.proposed[index.get(proposedMonth)] += 1;
      partySeries.proposed[index.get(proposedMonth)] += 1;
      partySeries.total += 1;
    }
    if (processedMonth && index.has(processedMonth)) {
      overall.processed[index.get(processedMonth)] += 1;
      partySeries.processed[index.get(processedMonth)] += 1;
    }
  }

  const partyRows = [...parties.entries()]
    .filter(([, s]) => s.total > 0)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([name, series]) => ({ name, ...series }));

  return {
    months,
    overall,
    parties: partyRows,
    hasParty: partyRows.some((p) => p.name !== UNKNOWN_PARTY),
    unknownParty: partyRows.find((p) => p.name === UNKNOWN_PARTY)?.total ?? 0,
  };
}

/** 표결 1건의 정당 다수 의견과 이탈표 (voteMajority.js의 규칙과 같다: 최다 득표가 유일할 때만 다수). */
function summarizeVoteDefections(roster) {
  const parties = {};
  for (const member of roster) {
    const party = member.poly_nm || "무소속";
    const bucket =
      parties[party] ?? (parties[party] = { 찬성: 0, 반대: 0, 기권: 0, 불참: 0, members: [] });
    if (CAST.has(member.result_vote)) bucket[member.result_vote] += 1;
    else bucket.불참 += 1;
    bucket.members.push(member);
  }

  const rows = [];
  for (const [name, bucket] of Object.entries(parties)) {
    const ranked = [
      ["찬성", bucket.찬성],
      ["반대", bucket.반대],
      ["기권", bucket.기권],
    ].sort((a, b) => b[1] - a[1]);
    const tie = ranked[1][1] === ranked[0][1];
    const majority = ranked[0][1] > 0 && !tie ? ranked[0][0] : null;
    const defectors = majority
      ? bucket.members
          .filter((m) => CAST.has(m.result_vote) && m.result_vote !== majority)
          .map((m) => ({ name: m.hg_nm, choice: m.result_vote }))
      : [];
    rows.push({
      name,
      members: bucket.members.length,
      yes: bucket.찬성,
      no: bucket.반대,
      abstain: bucket.기권,
      absent: bucket.불참,
      majority,
      defectorCount: defectors.length,
      defectors: defectors.slice(0, MAX_DEFECTORS_SHOWN),
      defectorsHidden: Math.max(0, defectors.length - MAX_DEFECTORS_SHOWN),
    });
  }
  rows.sort((a, b) => b.members - a.members || a.name.localeCompare(b.name, "ko"));

  const byChoice = { 찬성: 0, 반대: 0, 기권: 0 };
  // 이탈표를 선택별로 다시 센다 (카드에 적는 이름 수 상한과 무관하게 전체 기준)
  for (const member of roster) {
    if (!CAST.has(member.result_vote)) continue;
    const partyRow = rows.find((r) => r.name === (member.poly_nm || "무소속"));
    if (!partyRow || !partyRow.majority) continue;
    if (member.result_vote !== partyRow.majority) byChoice[member.result_vote] += 1;
  }

  const total = byChoice.찬성 + byChoice.반대 + byChoice.기권;
  // 여야 모두 이탈: 10명 이상 정당 두 곳 이상에서 2명 이상 이탈
  const bigPartyDefections = rows.filter((r) => r.members >= 10 && r.defectorCount >= 2).length;
  return { total, byChoice, bothSides: bigPartyDefections >= 2, parties: rows };
}

function buildPartyLine(votes) {
  if (!votes) {
    return {
      available: false,
      reason: "votes.json이 아직 없습니다. 표결 데이터 수집·내보내기 후 다시 빌드하면 채워집니다.",
      voteTotal: 0,
      rosterTotal: 0,
      ranking: [],
      bothSidesCount: 0,
    };
  }
  if (!fs.existsSync(VOTE_DIR)) {
    return {
      available: false,
      reason:
        "표결별 의원 명단(public/data/votes)이 아직 없습니다. export_json.py를 실행한 뒤 다시 빌드하면 채워집니다.",
      voteTotal: votes.length,
      rosterTotal: 0,
      ranking: [],
      bothSidesCount: 0,
    };
  }

  const files = new Set(
    fs.readdirSync(VOTE_DIR).filter((name) => name.endsWith(".json")).map((name) => name),
  );
  const ranking = [];
  let rosterTotal = 0;
  let skipped = 0;

  for (const vote of votes) {
    const file = path.join(VOTE_DIR, `${vote.bill_id}.json`);
    if (!files.has(`${vote.bill_id}.json`)) {
      skipped += 1;
      continue;
    }
    const data = readJson(file);
    const roster = Array.isArray(data?.roster) ? data.roster : [];
    if (roster.length < MIN_ROSTER) {
      skipped += 1;
      continue;
    }
    rosterTotal += 1;
    const summary = summarizeVoteDefections(roster);
    if (summary.total === 0) continue;
    ranking.push({
      bill_id: vote.bill_id,
      bill_name: vote.bill_name,
      proc_dt: vote.proc_dt,
      proc_result: vote.proc_result,
      total: summary.total,
      byChoice: summary.byChoice,
      bothSides: summary.bothSides,
      parties: summary.parties,
    });
  }

  ranking.sort(
    (a, b) =>
      b.total - a.total ||
      (b.byChoice.반대 + b.byChoice.기권) - (a.byChoice.반대 + a.byChoice.기권) ||
      String(b.proc_dt || "").localeCompare(String(a.proc_dt || "")),
  );

  return {
    available: rosterTotal > 0,
    reason:
      rosterTotal > 0
        ? null
        : "표결 명단 파일에서 유효한 명단을 찾지 못했습니다. 다음 파이프라인 실행 후 채워집니다.",
    voteTotal: votes.length,
    rosterTotal,
    skipped,
    defectionVoteCount: ranking.length,
    ranking: ranking.slice(0, TOP_VOTES),
    bothSidesCount: ranking.filter((v) => v.bothSides).length,
  };
}

function main() {
  const bills = readJson(BILLS_FILE, []);
  const votes = readJson(VOTES_FILE, null);
  const members = readJson(MEMBERS_FILE, []);

  const latestPropose = bills.reduce(
    (latest, bill) => (monthOf(bill.propose_date) > latest ? monthOf(bill.propose_date) : latest),
    START_MONTH,
  );
  const endMonth = [latestPropose, currentMonthKst()].sort().at(-1);
  const months = monthRange(START_MONTH, endMonth);

  const committees = buildCommittees(bills);
  const withCommittee = bills.filter((b) => (b.committee || "").trim()).length;
  const withResult = bills.filter((b) => b.proc_result).length;

  const stats = {
    generated_at: new Date().toISOString(),
    bills: {
      total: bills.length,
      with_committee: withCommittee,
      with_result: withResult,
      result_coverage: bills.length
        ? Math.round((withResult / bills.length) * 1000) / 10
        : 0,
    },
    committees,
    // 처리결과가 절반 미만이면 처리율을 '미집계'로 보여 준다 (0% 오해 방지)
    low_coverage: bills.length > 0 && withResult / bills.length < 0.5,
    monthly: buildMonthly(bills, months),
    // 발의 주체(의원/정부/위원장)별 분포 (이슈 #22)
    proposers: buildProposerStats(bills),
    // 회기별 활동량 (이슈 #23) — sessions.json이 없으면 available:false
    sessions: buildSessionStats(readJson(SESSIONS_FILE, null), bills),
    // 출석률 (이슈 #25) — attendance.json이 없으면 available:false
    attendance: buildAttendanceStats(
      readJson(ATTENDANCE_FILE, null),
      Array.isArray(members) ? members : [],
    ),
    party_line: buildPartyLine(votes),
    // 본회의 표결 참여율 (이슈 #24) — 분모는 '수집된 표결 집합'이다.
    vote_participation: buildVoteParticipation(members, {
      sampleVotes: Array.isArray(votes) ? votes.length : 0,
    }),
  };

  fs.writeFileSync(OUT_FILE, `${JSON.stringify(stats)}\n`);
  const kb = (fs.statSync(OUT_FILE).size / 1024).toFixed(0);
  console.log(
    `stats.json: 법안 ${stats.bills.total}건(처리결과 ${withResult}건) · 상임위 ${committees.rows.length}개 · ` +
      PROC_STATUS_GROUPS.map((g) => `${g.label} ${committees.totals[g.key]}`).join(" · ") +
      ` · 출석률 ${stats.attendance.available ? stats.attendance.plenary?.overallRate ?? "—" : "미수집"}% · 월 ${months.length}개 · 회기 ${stats.sessions.available ? stats.sessions.totals.sessions : 0}개 · 발의 주체 ${stats.proposers.rows
        .map((row) => `${row.kind} ${row.total}`)
        .join("/")} · 표결 명단 ${stats.party_line.rosterTotal}건 · ` +
      `표결 참여율 표본 ${stats.vote_participation.sampleVotes}건(의원 ${stats.vote_participation.memberTotal}명, ` +
      `전체 ${stats.vote_participation.overall.rate ?? "—"}%) · ${kb}KB`,
  );
}

main();
