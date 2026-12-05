import test from "node:test";
import assert from "node:assert/strict";

import { buildAttendanceStats, memberAttendance, rateOf } from "./attendance.mjs";

const DATA = {
  generated_at: "2026-12-05T12:00:00+00:00",
  plenary: {
    files: 23,
    first_period: "제415회",
    latest_period: "제438회",
    latest_published: "2026-08-31",
    members: {
      M1: { meetings: 100, attended: 90, absent: 5, leave: 3, trip: 2, absent_note: 0, scopes: 23 },
      M2: { meetings: 100, attended: 100, absent: 0, leave: 0, trip: 0, absent_note: 0, scopes: 23 },
      M3: { meetings: 5, attended: 5, absent: 0, leave: 0, trip: 0, absent_note: 0, scopes: 2 },
    },
    ambiguous: ["박지원"],
    unmatched: [],
  },
  committee: {
    files: 54,
    first_period: "2024-06",
    latest_period: "2026-10",
    latest_published: "2026-11-11",
    members: {
      M1: { meetings: 50, attended: 40, absent: 4, leave: 4, trip: 2, absent_note: 0, scopes: 10 },
      M2: { meetings: 50, attended: 45, absent: 5, leave: 0, trip: 0, absent_note: 0, scopes: 10 },
    },
    ambiguous: [],
    unmatched: [],
  },
};

const MEMBERS = [
  { mona_cd: "M1", hg_nm: "가나다", poly_nm: "가당", status: "재직" },
  { mona_cd: "M2", hg_nm: "라마바", poly_nm: "나당", status: "재직" },
  { mona_cd: "M3", hg_nm: "사아자", poly_nm: "가당", status: "재직" },
  { mona_cd: "M4", hg_nm: "차카타", poly_nm: "다당", status: "재직" },
];

test("rateOf: 회의일수 0이면 null", () => {
  assert.equal(rateOf(0, 0), null);
  assert.equal(rateOf(90, 100), 90);
  assert.equal(rateOf(1, 3), 33.3);
});

test("memberAttendance: 두 지표를 따로 돌려준다", () => {
  const att = memberAttendance(DATA, "M1");
  assert.equal(att.plenary.rate, 90);
  assert.equal(att.plenary.leave, 3);
  assert.equal(att.committee.rate, 80);
  assert.equal(memberAttendance(DATA, "M4"), null);
});

test("buildAttendanceStats: 전체 출석률은 표 수 합계 기준", () => {
  const stats = buildAttendanceStats(DATA, MEMBERS);
  assert.equal(stats.available, true);
  assert.equal(stats.plenary.overallRate, 95.1); // 195/205
  assert.equal(stats.plenary.meetings, 205);
  assert.equal(stats.committee.overallRate, 85); // 85/100
  assert.equal(stats.plenary.latestPeriod, "제438회");
  assert.equal(stats.plenary.latestPublished, "2026-08-31");
  assert.equal(stats.coveredCount, 3);
  assert.equal(stats.missing, 1);
});

test("buildAttendanceStats: 표본이 적은 의원은 순위에서 뺀다", () => {
  const stats = buildAttendanceStats(DATA, MEMBERS, { minMeetings: 10, topN: 5 });
  assert.deepEqual(stats.plenary.top.map((r) => r.id), ["M2", "M1"]);
  assert.deepEqual(stats.plenary.bottom.map((r) => r.id), ["M1", "M2"]);
  // M3는 5회뿐이라 제외
  assert.equal(stats.plenary.thin, 1);
});

test("buildAttendanceStats: 의원 행에는 두 지표가 함께 온다", () => {
  const stats = buildAttendanceStats(DATA, MEMBERS);
  const m1 = stats.rows.find((r) => r.id === "M1");
  assert.equal(m1.plenary.rate, 90);
  assert.equal(m1.committee.rate, 80);
  const m3 = stats.rows.find((r) => r.id === "M3");
  assert.equal(m3.committee, null);
});

test("buildAttendanceStats: 안내 문구에 표결 참여율과 다르다는 설명이 있다", () => {
  const stats = buildAttendanceStats(DATA, MEMBERS);
  assert.ok(stats.notes.some((note) => note.includes("표결 참여율")));
  assert.ok(stats.comparisonNote.includes("출석률"));
});

test("buildAttendanceStats: 자료 없음", () => {
  const stats = buildAttendanceStats(null, MEMBERS);
  assert.equal(stats.available, false);
  assert.deepEqual(stats.rows, []);
});
