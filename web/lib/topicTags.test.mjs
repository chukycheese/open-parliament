import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_TOPICS,
  OTHER_TOPIC,
  TOPIC_ORDER,
  classifyTopics,
  countTopics,
  taggingCoverage,
} from "./topicTags.mjs";

const ids = (text, options) => classifyTopics(text, options);

test("대표 키워드로 주제를 찾는다", () => {
  assert.ok(ids("AI 데이터센터 투자 활성화 토론회").includes("ai-digital"));
  assert.ok(ids("청년 주거 지원 정책 토론회").includes("housing"));
  assert.ok(ids("산업재해 예방과 노동자 건강").includes("labor"));
  assert.ok(ids("저출생 대응과 보육 지원").includes("childcare"));
  assert.ok(ids("기후위기와 탄소중립 간담회").includes("environment"));
  assert.ok(ids("한미동맹과 북한 핵 위협").includes("foreign-security"));
});

test("한 제목에 여러 주제가 붙는다", () => {
  const topics = ids("플랫폼 노동자와 AI 알고리즘 관리");
  assert.ok(topics.includes("labor"));
  assert.ok(topics.includes("ai-digital"));
  assert.ok(topics.length <= MAX_TOPICS);
});

test("주제는 최대 3개까지만 붙는다", () => {
  const text =
    "AI 데이터센터와 주택 임대, 산업재해, 의료 보건, 교육, 기후 에너지, 금융 세제, 재난 안전, 외교 안보, 인권, 교통, 농업, 문화 정책";
  assert.equal(ids(text).length, MAX_TOPICS);
});

test("분류할 수 없으면 기타 하나만 남긴다", () => {
  assert.deepEqual(ids("보이지 않는 투표함의 위험!"), [OTHER_TOPIC.id]);
  assert.deepEqual(ids(""), [OTHER_TOPIC.id]);
  assert.deepEqual(ids(null), [OTHER_TOPIC.id]);
});

test("적중 키워드가 많은 주제가 먼저 온다", () => {
  const topics = ids("의료 보건 병원 환자 간호 진료 체계와 노동자");
  assert.equal(topics[0], "health");
  assert.ok(topics.includes("labor"));
});

test("건수 집계는 기타도 포함한다", () => {
  const counts = countTopics([
    { topics: ["health"] },
    { topics: ["health", "labor"] },
    { topics: [OTHER_TOPIC.id] },
  ]);
  assert.equal(counts.health, 2);
  assert.equal(counts.labor, 1);
  assert.equal(counts.other, 1);
  assert.equal(Object.keys(counts).length, TOPIC_ORDER.length);
});

test("커버리지: 태깅·미분류를 센다", () => {
  const coverage = taggingCoverage([
    { topics: ["health"] },
    { topics: [] },
    { topics: [OTHER_TOPIC.id] },
    {},
  ]);
  assert.deepEqual(coverage, { total: 4, tagged: 1, untagged: 3 });
});

test("빈 목록 커버리지", () => {
  assert.deepEqual(taggingCoverage([]), { total: 0, tagged: 0, untagged: 0 });
});
