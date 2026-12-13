import test from "node:test";
import assert from "node:assert/strict";
import { formatBillNameProposer, formatDate, formatProposer, normalizeDateText } from "./format.js";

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

test("formatProposer: 의원 이름과 '의원' 사이에 공백을 넣는다", () => {
  assert.equal(formatProposer("김석기의원 등 11인"), "김석기 의원 등 11인");
  assert.equal(formatProposer("김건의원 등 10인"), "김건 의원 등 10인");
  assert.equal(formatProposer("홍길동의원"), "홍길동 의원");
  assert.equal(formatProposer("엄태영의원 등 10인 외 1인"), "엄태영 의원 등 10인 외 1인");
  assert.equal(formatProposer("박홍근ㆍ이헌승의원 등 21인"), "박홍근ㆍ이헌승 의원 등 21인");
  assert.equal(formatProposer("안도걸의원ㆍ황운하의원 등 10인"), "안도걸 의원ㆍ황운하 의원 등 10인");
  assert.equal(
    formatProposer("황운하의원ㆍ전용기의원ㆍ한창민의원 등 16인"),
    "황운하 의원ㆍ전용기 의원ㆍ한창민 의원 등 16인",
  );
  assert.equal(formatProposer("김남근의원실"), "김남근 의원실");
});

test("formatProposer: 이미 공백이 있거나 비인명·기관명은 그대로 둔다", () => {
  assert.equal(formatProposer("김석기 의원 등 11인"), "김석기 의원 등 11인");
  assert.equal(formatProposer("정부"), "정부");
  assert.equal(formatProposer("국토교통위원장"), "국토교통위원장");
  assert.equal(formatProposer("국회의원"), "국회의원");
  assert.equal(formatProposer("현역의원"), "현역의원");
  assert.equal(formatProposer("재적의원"), "재적의원");
  assert.equal(formatProposer("치과의원"), "치과의원");
  assert.equal(formatProposer("한의원"), "한의원");
  assert.equal(formatProposer("병의원"), "병의원");
  assert.equal(formatProposer("구의회의원"), "구의회의원");
  assert.equal(formatProposer("대표발의의원"), "대표발의의원");
  assert.equal(formatProposer(null), null);
  assert.equal(formatProposer(""), "");
});

test("formatBillNameProposer: 대안 원안 괄호 안 발의자만 띄어쓴다", () => {
  assert.equal(
    formatBillNameProposer("국민건강보험법 일부개정법률안(이만희의원 등 11인)"),
    "국민건강보험법 일부개정법률안(이만희 의원 등 11인)",
  );
  assert.equal(
    formatBillNameProposer("특례법안(조인철의원ㆍ최형두의원 등 10인)"),
    "특례법안(조인철 의원ㆍ최형두 의원 등 10인)",
  );
  assert.equal(
    formatBillNameProposer("의료법 일부개정법률안(치과의원 개설 기준)"),
    "의료법 일부개정법률안(치과의원 개설 기준)",
  );
});
