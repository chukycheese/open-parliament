import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  decorateEvents,
  dominantTopic,
  formatKoreanDate,
  mergedTopicRows,
  normalizeToday,
  pastGroups,
  profileSummary,
  share,
  toTopicRows,
  upcomingGroups,
  weekdayLabel,
} from "./seminars.mjs";

const event = (date, time, title = "행사") => ({
  id: `${date}-${time}-${title}`,
  date,
  time,
  title,
});

test("날짜 더하기 — 월 경계를 넘는다", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("요일·한국어 날짜 표기", () => {
  assert.equal(weekdayLabel("2026-12-06"), "일");
  assert.equal(formatKoreanDate("2026-12-06"), "12월 6일");
});

test("빌드 기준일은 한국 시간", () => {
  // 2026-12-05T16:00Z = 2026-12-06 01:00 KST
  assert.equal(normalizeToday(new Date("2026-12-05T16:00:00Z")), "2026-12-06");
  assert.equal(normalizeToday(new Date("2026-12-06T14:59:00Z")), "2026-12-06");
});

test("이번 주 그룹: 오늘부터 7일, 시간순 정렬", () => {
  const events = [
    event("2026-12-08", "10:00"),
    event("2026-12-06", "14:00"),
    event("2026-12-06", "09:00"),
    event("2026-12-13", "10:00"), // 8일째 → 제외
    event("2026-12-05", "10:00"), // 지난 날 → 제외
  ];
  const groups = upcomingGroups(events, "2026-12-06", 7);
  assert.deepEqual(
    groups.map((group) => group.date),
    ["2026-12-06", "2026-12-08"],
  );
  assert.deepEqual(
    groups[0].events.map((item) => item.time),
    ["09:00", "14:00"],
  );
  assert.equal(groups[0].label, "오늘");
  assert.equal(groups[1].label, "");
});

test("지난 행사: 지난 4주, 최근 날짜부터", () => {
  const events = [
    event("2026-12-05", "10:00"),
    event("2026-11-10", "10:00"),
    event("2026-11-01", "10:00"), // 5주 전 → 제외
    event("2026-12-06", "10:00"), // 오늘 → 제외
  ];
  const groups = pastGroups(events, "2026-12-06", 4);
  assert.deepEqual(
    groups.map((group) => group.date),
    ["2026-12-05", "2026-11-10"],
  );
});

test("이벤트가 없으면 빈 그룹", () => {
  assert.deepEqual(upcomingGroups([], "2026-12-06"), []);
  assert.deepEqual(pastGroups([], "2026-12-06"), []);
});

test("주제 붙이기 — 원본을 바꾸지 않는다", () => {
  const raw = [{ date: "2026-12-06", title: "AI 반도체 산업 전략" }];
  const decorated = decorateEvents(raw);
  assert.ok(decorated[0].topics.includes("ai-digital"));
  assert.equal(raw[0].topics, undefined);
});

test("주제 표: 큰 순서, 기타는 마지막", () => {
  const rows = toTopicRows({ health: 1, labor: 3, other: 5 });
  assert.deepEqual(
    rows.map((row) => row.id),
    ["labor", "health", "other"],
  );
});

test("최다 주제 — 동률이면 고정 순서", () => {
  assert.equal(dominantTopic({ health: 2, housing: 2 }).id, "housing");
  assert.equal(dominantTopic({}), null);
});

test("표본 부족이면 비율 요약 대신 안내", () => {
  const summary = profileSummary({ proposals: { health: 2 }, seminars: { total: 1 }, proposalTotal: 2 });
  assert.equal(summary.kind, "small-sample");
  assert.match(summary.text, /표본이 부족/);
});

test("세미나가 없으면 그 사실을 요약에 쓴다", () => {
  const summary = profileSummary({
    proposals: { health: 9 },
    seminars: { total: 0, by_topic: {} },
    proposalTotal: 9,
  });
  assert.equal(summary.kind, "no-seminar");
  assert.match(summary.text, /주최 세미나는 수집 기간에 없습니다/);
});

test("비교 요약은 건수만 말한다 (평가어 없음)", () => {
  const summary = profileSummary({
    proposals: { health: 7, labor: 2 },
    seminars: { total: 3, by_topic: { labor: 2, health: 1 } },
    proposalTotal: 9,
  });
  assert.equal(summary.kind, "summary");
  assert.match(summary.text, /대표발의는 「의료·보건」 7건/);
  assert.match(summary.text, /주최 세미나는 「노동」 2건/);
  for (const banned of ["관심", "역량", "성실", "우수", "미흡"]) {
    assert.ok(!summary.text.includes(banned), banned);
  }
});

test("발언 축 표본이 충분하면 3축 통합 요약에 발언 최다 주제를 함께 쓴다", () => {
  const summary = profileSummary({
    proposals: { health: 7, labor: 2 },
    seminars: { total: 3, by_topic: { labor: 2, health: 1 } },
    speeches: {
      tagged: 12,
      by_topic: {
        labor: { n: 8, chars: 4200 },
        health: { n: 4, chars: 1500 },
      },
    },
    proposalTotal: 9,
  });
  assert.equal(summary.kind, "summary");
  assert.match(summary.text, /대표발의는 「의료·보건」 7건/);
  assert.match(summary.text, /주최 세미나는 「노동」 2건/);
  assert.match(summary.text, /회의록 발언은 「노동」 8건/);
  for (const banned of ["관심", "역량", "성실", "우수", "미흡"]) {
    assert.ok(!summary.text.includes(banned), banned);
  }

  const noSem = profileSummary({
    proposals: { health: 9 },
    seminars: { total: 0, by_topic: {} },
    speeches: {
      tagged: 10,
      by_topic: { "ai-digital": { n: 6, chars: 2000 } },
    },
    proposalTotal: 9,
  });
  assert.equal(noSem.kind, "no-seminar");
  assert.match(noSem.text, /회의록 발언은 「AI·디지털」 6건/);
  assert.match(noSem.text, /주최 세미나는 수집 기간에 없습니다/);
});

test("발언 축 표본이 부족하면 2축 요약만 유지한다", () => {
  const summary = profileSummary({
    proposals: { health: 7 },
    seminars: { total: 2, by_topic: { labor: 2 } },
    speeches: {
      tagged: 5,
      by_topic: { "ai-digital": { n: 5, chars: 3000 } },
    },
    proposalTotal: 7,
  });
  assert.equal(summary.kind, "summary");
  assert.ok(!summary.text.includes("회의록 발언은"));
});

test("비율 계산", () => {
  assert.equal(share(1, 3), 33.3);
  assert.equal(share(0, 0), null);
});

test("주제별 표는 세미나·법안이 모두 0인 주제를 뺀다", () => {
  const rows = mergedTopicRows({
    seminars: { by_topic: { health: 2, other: 1 } },
    proposals: { by_topic: { health: 4, labor: 1 } },
  });
  assert.deepEqual(
    rows.map((row) => [row.id, row.seminars, row.proposals]),
    [
      ["health", 2, 4],
      ["labor", 0, 1],
      ["other", 1, 0],
    ],
  );
});
