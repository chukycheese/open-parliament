import test from "node:test";
import assert from "node:assert/strict";

import {
  cleanCommitteeText,
  cleanDistrictText,
  formatCommitteeText,
} from "./memberDisplay.mjs";

test("cleanCommitteeText: 빈 값과 공백·구분자만 있으면 null로 정리한다", () => {
  assert.equal(cleanCommitteeText(null), null);
  assert.equal(cleanCommitteeText(undefined), null);
  assert.equal(cleanCommitteeText(""), null);
  assert.equal(cleanCommitteeText("   "), null);
  assert.equal(cleanCommitteeText(" , , "), null);
});

test("cleanCommitteeText: 실제 위원회 목록은 여백을 정리해 보존한다", () => {
  assert.equal(cleanCommitteeText("법제사법위원회"), "법제사법위원회");
  assert.equal(
    cleanCommitteeText(" 국회운영위원회 ,  법제사법위원회 "),
    "국회운영위원회, 법제사법위원회",
  );
});

test("formatCommitteeText: 비어 있으면 정보 없음을 돌려준다", () => {
  assert.equal(formatCommitteeText(null), "정보 없음");
  assert.equal(formatCommitteeText(""), "정보 없음");
  assert.equal(formatCommitteeText("   "), "정보 없음");
  assert.equal(formatCommitteeText("보건복지위원회"), "보건복지위원회");
  assert.equal(formatCommitteeText(undefined, "미정"), "미정");
});

test("cleanDistrictText: 공백만 있는 지역구는 null로 처리한다", () => {
  assert.equal(cleanDistrictText(null), null);
  assert.equal(cleanDistrictText(""), null);
  assert.equal(cleanDistrictText("   "), null);
  assert.equal(cleanDistrictText(" 비례대표 "), "비례대표");
  assert.equal(cleanDistrictText("충남 아산시을"), "충남 아산시을");
});
