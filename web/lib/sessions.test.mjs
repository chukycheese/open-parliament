import test from "node:test";
import assert from "node:assert/strict";

import { buildSessionStats, daysBetween, kindLabel } from "./sessions.mjs";

const DATA = {
  generated_at: "2026-12-05T12:00:00+00:00",
  age: 22,
  sessions: [
    { no: 438, label: "제438회", kind: "임시회", kind_source: "schedule", bg: "2026-08-02", ed: "2026-08-31" },
    { no: 439, label: "제439회", kind: "정기회", kind_source: "schedule", bg: "2026-09-01", ed: "2026-12-09" },
    { no: 440, label: "제440회", kind: null, kind_source: null, bg: "2027-01-05", ed: "2027-01-20" },
  ],
  plenary: [
    { session: 438, cha: "1", date: "2026-08-20", title: "본회의" },
    { session: 438, cha: "2", date: "2026-08-26", title: "본회의" },
    { session: 439, cha: "1", date: "2026-09-01", title: "본회의" },
    { session: 439, cha: "2", date: "2026-09-01", title: "본회의" }, // 같은 날 두 차례
    { session: 439, cha: "3", date: "2026-10-02", title: "본회의" },
    { session: 999, cha: "1", date: "2026-10-03", title: "알 수 없는 회기" },
  ],
  committee: [
    { session: 439, date: "2026-09-02", committee: "법제사법위원회", degree: "1" },
    { session: 439, date: "2026-09-02", committee: "정무위원회", degree: "1" },
    { session: 439, date: "2026-09-16", committee: "법제사법위원회", degree: "2" },
    { session: 439, date: "2026-09-23", committee: "법제사법위원회", degree: "3" },
    { session: 438, date: "2026-08-10", committee: "교육위원회", degree: "1" },
  ],
};

const BILLS = [
  // 439회 발의 → 439회 처리(가결)
  { propose_date: "2026-09-05", proc_dt: "2026-10-02", proc_result: "원안가결" },
  // 439회 발의 → 계류
  { propose_date: "2026-11-01", proc_dt: null, proc_result: null },
  // 439회 발의 → 440회 처리? 440회 기간 밖(2027-02)은 outside 처리
  { propose_date: "2026-09-20", proc_dt: "2027-02-01", proc_result: "수정가결" },
  // 438회 발의 → 438회 대안반영
  { propose_date: "2026-08-05", proc_dt: "2026-08-30", proc_result: "대안반영폐기" },
  // 회기 밖(개원 전) 발의
  { propose_date: "2026-05-31", proc_dt: null, proc_result: null },
  // 발의일 없음
  { propose_date: null, proc_dt: null, proc_result: null },
];

test("daysBetween: 포함 일수", () => {
  assert.equal(daysBetween("2026-09-01", "2026-09-01"), 1);
  assert.equal(daysBetween("2026-09-01", "2026-09-10"), 10);
  assert.equal(daysBetween("2026-09-10", "2026-09-01"), null);
  assert.equal(daysBetween("2026.09.01", "2026-09-10"), null);
  assert.equal(daysBetween(null, "2026-09-10"), null);
});

test("kindLabel: 추정 표시", () => {
  assert.equal(kindLabel("정기회", "schedule"), "정기회");
  assert.equal(kindLabel("정기회", "rule"), "정기회(추정)");
  assert.equal(kindLabel(null, null), "구분 미상");
});

test("buildSessionStats: 회기별 일수·회의·법안", () => {
  const stats = buildSessionStats(DATA, BILLS);
  assert.equal(stats.available, true);
  assert.equal(stats.sessions.length, 3);

  const by = Object.fromEntries(stats.sessions.map((s) => [s.no, s]));

  // 439회: 9/1~12/9 = 100일
  assert.equal(by[439].days, 100);
  assert.equal(by[439].plenaryMeetings, 3);
  assert.equal(by[439].plenaryDays, 2); // 9/1 두 차례는 하루
  assert.equal(by[439].committeeMeetings, 4);
  assert.equal(by[439].committeeDays, 3); // 9/2, 9/16, 9/23
  assert.equal(by[439].committeeCount, 2);
  assert.equal(by[439].committees[0].name, "법제사법위원회");
  assert.equal(by[439].committees[0].meetings, 3);
  assert.equal(by[439].committees[0].days, 3);

  // 439회 발의 3건(9/5, 11/1, 9/20), 그중 10/2 처리 1건 · 계류 1건(11/1)
  assert.equal(by[439].proposed, 3);
  assert.equal(by[439].pending, 1);
  assert.equal(by[439].passed, 1);
  assert.equal(by[439].processed, 1);
  assert.equal(by[439].processingRate, 33.3);

  // 438회: 8/2~8/31 = 30일, 발의 1건 → 대안반영 1건
  assert.equal(by[438].days, 30);
  assert.equal(by[438].proposed, 1);
  assert.equal(by[438].alternative, 1);
  assert.equal(by[438].pending, 0);
  assert.equal(by[438].processed, 1);
  assert.equal(by[438].processingRate, 100);

  // 440회: 일정 없음, 구분 미상
  assert.equal(by[440].days, 16);
  assert.equal(by[440].plenaryDays, 0);
  assert.equal(by[440].committeeDays, 0);
  assert.equal(by[440].proposed, 0);
  assert.equal(by[440].kindLabel, "구분 미상");

  // 목록은 최신 회기부터
  assert.deepEqual(stats.sessions.map((s) => s.no), [440, 439, 438]);
});

test("buildSessionStats: 회기 밖 법안과 미지 회기 일정은 따로 센다", () => {
  const stats = buildSessionStats(DATA, BILLS);
  assert.equal(stats.outside.proposed, 2); // 2026-05-31 + 발의일 없음
  assert.equal(stats.outside.processed, 1); // 2027-02-01 처리
  assert.equal(stats.totals.plenaryMeetings, 5); // 999회 일정은 제외
  assert.equal(stats.totals.committeeMeetings, 5);
});

test("buildSessionStats: 연도별 합계", () => {
  const stats = buildSessionStats(DATA, BILLS);
  assert.deepEqual(stats.years.map((y) => y.year), ["2026", "2027"]);
  const y2026 = stats.years[0];
  assert.equal(y2026.sessions, 2);
  assert.equal(y2026.plenaryDays, 4);
  assert.equal(y2026.proposed, 4);
  assert.equal(stats.latest.no, 440);
});

test("buildSessionStats: 데이터 없음", () => {
  const stats = buildSessionStats({}, []);
  assert.equal(stats.available, false);
  assert.deepEqual(stats.sessions, []);
  assert.equal(stats.totals, null);
});
