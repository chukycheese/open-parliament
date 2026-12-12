import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatKstDate,
  formatKstDateTime,
  hasTime,
  isDateOnly,
  isNaiveTimestamp,
  isOffsetTimestamp,
  kstDate,
  kstDateTime,
  kstParts,
  parseTimestamp,
  todayKst,
} from "./kstTime.mjs";

describe("kstTime: 날짜만 있는 값은 건드리지 않는다", () => {
  it("발의일·표결일 같은 KST 달력 날짜는 그대로", () => {
    assert.equal(kstDate("2026-11-23"), "2026-11-23");
    assert.equal(kstDate("2026-12-10"), "2026-12-10");
    assert.equal(formatKstDate("2026-11-23"), "2026.11.23");
    assert.equal(formatKstDateTime("2026-11-23"), "2026.11.23 00:00");
  });

  it("날짜만 있는 값은 UTC로 해석하지 않는다 (하루 밀림 방지)", () => {
    // 날짜만 있는 값을 UTC 00:00으로 보고 +9h 하면 같은 날 09:00이라 안 밀리지만,
    // end-of-day로 보는 구현은 다음 날로 넘어갈 수 있다. 여기서는 '그 날짜'를 보장한다.
    assert.equal(kstDate("2026-01-01"), "2026-01-01");
    assert.equal(kstDate("2026-12-31"), "2026-12-31");
  });

  it("형식이 깨진 날짜는 null", () => {
    assert.equal(kstDate("2026-13-40"), null);
    assert.equal(kstDate("2026-02-30"), null);
    assert.equal(kstDate("2025-11"), null);
    assert.equal(kstDate(""), null);
    assert.equal(kstDate(null), null);
    assert.equal(kstDate(undefined), null);
  });
});

describe("kstTime: UTC 타임스탬프 → KST (자정 경계)", () => {
  it("SQLite UTC 15:00 직전은 같은 날, 15:00부터 다음 날", () => {
    assert.equal(kstDate("2026-11-25 14:59:59"), "2026-11-25");
    assert.equal(kstDate("2026-11-25 15:00:00"), "2026-11-26");
    assert.equal(kstDate("2026-11-25 15:03:02"), "2026-11-26");
    assert.equal(kstDateTime("2026-11-25 15:03:02"), "2026-11-26 00:03");
  });

  it("연말 경계에서도 해가 넘어간다", () => {
    assert.equal(kstDate("2026-12-31 15:00:00"), "2027-01-01");
    assert.equal(kstDate("2026-12-31 14:59:59"), "2026-12-31");
  });

  it("ISO Z 표기 (exported_at·generated_at)", () => {
    assert.equal(kstDate("2026-11-25T15:03:02Z"), "2026-11-26");
    assert.equal(formatKstDate("2026-12-05T16:47:50Z"), "2026.12.06");
    assert.equal(formatKstDateTime("2026-12-11T22:20:37Z"), "2026.12.12 07:20");
  });

  it("+00:00 오프셋과 소수점 초 (petitions.generated_at)", () => {
    assert.equal(kstDate("2026-12-09T13:15:50.400498+00:00"), "2026-12-09");
    assert.equal(kstDateTime("2026-12-09T13:15:50.400498+00:00"), "2026-12-09 22:15");
    assert.equal(kstDate("2026-12-09T15:00:00.000+00:00"), "2026-12-10");
  });

  it("Date 객체와 epoch ms도 같게 다룬다", () => {
    assert.equal(kstDate(new Date("2026-11-25T15:00:00Z")), "2026-11-26");
    assert.equal(kstDate(Date.parse("2026-11-25T15:00:00Z")), "2026-11-26");
  });

  it("라이브 스냅샷의 실제 값 (2026-12-11 22:17:51 UTC)", () => {
    // 실제 export-meta.json / 홈 화면 meta 값. UTC로 자르면 12-11, KST로는 12-12.
    assert.equal(kstDate("2026-12-11 22:17:51"), "2026-12-12");
    assert.equal(kstDate("2026-12-11T22:20:37Z"), "2026-12-12");
  });
});

describe("kstTime: 값 분류", () => {
  it("날짜만 / 오프셋 없는 타임스탬프 / 오프셋 타임스탬프를 구분한다", () => {
    assert.equal(isDateOnly("2026-12-11"), true);
    assert.equal(isDateOnly("2026-12-11 22:17:51"), false);
    assert.equal(isNaiveTimestamp("2026-12-11 22:17:51"), true);
    assert.equal(isNaiveTimestamp("2026-12-11T22:17:51"), true);
    assert.equal(isNaiveTimestamp("2026-12-11T22:17:51Z"), false);
    assert.equal(isOffsetTimestamp("2026-12-11T22:17:51Z"), true);
    assert.equal(isOffsetTimestamp("2026-12-11T22:17:51+09:00"), true);
    assert.equal(hasTime("2026-12-11"), false);
    assert.equal(hasTime("2026-12-11 22:17:51"), true);
    assert.equal(hasTime(new Date()), true);
  });
});

describe("kstTime: 표시 형식", () => {
  it("해석할 수 없는 문자열은 원본 유지, 빈 값은 -", () => {
    assert.equal(formatKstDate("2025-11"), "2025-11"); // formatDate와 같은 태도
    assert.equal(formatKstDate("메모"), "메모");
    assert.equal(formatKstDate(null), "-");
    assert.equal(formatKstDate(""), "-");
    assert.equal(formatKstDateTime(null), "-");
  });

  it("kstParts는 KST 구성요소를 준다", () => {
    assert.deepEqual(kstParts("2026-11-25 15:03:02"), {
      year: 2026,
      month: 11,
      day: 26,
      hour: 0,
      minute: 3,
      second: 2,
    });
    assert.equal(kstParts("nope"), null);
  });
});

describe("kstTime: 오늘(KST)", () => {
  it("UTC 저녁은 KST로 다음 날", () => {
    assert.equal(todayKst(new Date("2026-12-11T14:59:00Z")), "2026-12-11");
    assert.equal(todayKst(new Date("2026-12-11T15:00:00Z")), "2026-12-12");
    assert.equal(todayKst(new Date("2026-12-12T00:30:00+09:00")), "2026-12-12");
  });

  it("해석할 수 없는 입력은 null", () => {
    assert.equal(todayKst(new Date("nope")), null);
  });
});

describe("kstTime: 신선도 계산용 parseTimestamp", () => {
  it("날짜만 있는 값은 그날 KST 끝으로 본다", () => {
    const parsed = parseTimestamp("2026-12-11");
    assert.equal(parsed.toISOString(), "2026-12-11T14:59:59.000Z"); // = 23:59:59+09:00
  });

  it("오프셋 없는 타임스탬프는 UTC로 본다", () => {
    assert.equal(
      parseTimestamp("2026-12-11 22:17:51").toISOString(),
      "2026-12-11T22:17:51.000Z",
    );
  });

  it("해석할 수 없으면 null", () => {
    assert.equal(parseTimestamp("nope"), null);
    assert.equal(parseTimestamp(""), null);
  });
});
