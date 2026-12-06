import assert from "node:assert/strict";
import test from "node:test";
import { normalizeParty, partyColor } from "./parties.js";

test("normalizeParty: 비례 위성정당을 본정당으로 정규화한다", () => {
  assert.equal(normalizeParty("국민의미래"), "국민의힘");
  assert.equal(normalizeParty(" 더불어민주연합 "), "더불어민주당");
  assert.equal(normalizeParty("국민의힘"), "국민의힘");
  assert.equal(normalizeParty("더불어민주당"), "더불어민주당");
  assert.equal(normalizeParty("조국혁신당"), "조국혁신당");
  assert.equal(normalizeParty(""), "");
  assert.equal(normalizeParty(null), null);
});

test("partyColor: 위성정당에도 본정당 상징색을 적용한다", () => {
  assert.equal(partyColor("국민의미래"), "#E61E2B");
  assert.equal(partyColor("더불어민주연합"), "#004EA2");
  assert.equal(partyColor("조국혁신당"), "#0073CF");
  assert.equal(partyColor("알수없는정당"), "#6B7280");
  assert.equal(partyColor(null), "#6B7280");
});
