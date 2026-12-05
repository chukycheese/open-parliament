import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, normalizeDateText } from "./format.js";

test("formatDate: ISO → 점 표기", () => {
  assert.equal(formatDate("2026-11-27"), "2026.11.27");
  assert.equal(formatDate("2025-11"), "2025-11"); // 일자 없음 → 원본 유지
});

test("normalizeDateText: 날짜만 바꾸고 나머지는 그대로", () => {
  assert.equal(normalizeDateText("2026-11-27 공소청 송치"), "2026.11.27 공소청 송치");
  assert.equal(normalizeDateText("벌금 80만 원 확정(2025-11)"), "벌금 80만 원 확정(2025.11)");
  assert.equal(normalizeDateText("본인 불기소(2024-10-10)"), "본인 불기소(2024.10.10)");
});

test("normalizeDateText: 이미 점 표기인 날짜는 그대로", () => {
  assert.equal(normalizeDateText("2024.10.10 기소"), "2024.10.10 기소");
});

test("normalizeDateText: 날짜가 아닌 하이픈은 건드리지 않는다", () => {
  assert.equal(normalizeDateText("1심-2심 계류"), "1심-2심 계류");
  assert.equal(normalizeDateText("2026-13-40"), "2026.13.40"); // 형식만 같으면 치환(실데이터 없음)
  assert.equal(normalizeDateText("2026-1-5"), "2026-1-5"); // 자릿수가 다르면 그대로
});

test("normalizeDateText: 빈 값", () => {
  assert.equal(normalizeDateText(null), null);
  assert.equal(normalizeDateText(""), "");
  assert.equal(normalizeDateText(undefined), undefined);
});

test("normalizeDateText: 한 문장에 여러 날짜", () => {
  assert.equal(
    normalizeDateText("2024-09-27 불송치 · 2025-02-07 1심"),
    "2024.09.27 불송치 · 2025.02.07 1심",
  );
});
