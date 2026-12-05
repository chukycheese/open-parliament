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

// ---------------------------------------------------------------------------
// 회귀: 실제 데이터에서 확인된 오분류 (2026-12-05, 세미나·법안 제목 실측)
// 한국어에는 단어 경계가 없어 짧은 키워드가 다른 단어 안에서 걸린다.
// 수정 전에는 아래 3건이 모두 실패한다.
// ---------------------------------------------------------------------------

test("회귀: '어민'이 '더불어민주당' 안에서 걸리지 않는다", () => {
  const topics = ids("더불어민주당 전국소상공인위원회 8월 활동보고회");
  assert.ok(!topics.includes("agri-fishery"), topics.join(","));
  assert.ok(topics.includes("economy-industry"), topics.join(","));
});

test("회귀: '의사'가 '의사결정' 안에서 걸리지 않는다", () => {
  const topics = ids("후견 등 의사결정지원기본법 제정 심포지엄");
  assert.ok(!topics.includes("health"), topics.join(","));
});

test("회귀: 맥락의 '환경'이 환경·기후로 분류되지 않는다", () => {
  const topics = ids("인공지능 환경에서의 아동·청소년 권리 보장 토론회");
  assert.ok(!topics.includes("environment"), topics.join(","));
  assert.ok(topics.includes("ai-digital"), topics.join(","));
});

test("회귀: 합성어 안의 조각이 다른 주제를 부르지 않는다", () => {
  const cases = [
    // 환경 키워드가 '근무환경·교육환경·생태계'에 걸리던 것
    ["간호조무사 근로환경 개선을 위한 국회 토론회", "environment", false],
    ["학교 교육환경 개선 어디서부터 시작할 것인가", "environment", false],
    ["반도체 생태계 노동조건 실태조사 결과 발표", "environment", false],
    ["경제도약기의 자본시장 생태계 진단과 전망", "environment", false],
    // '구조'가 '구조적·지배구조'에 걸리던 것
    ["상법 개정 이후 한국 기업지배구조의 과제", "safety", false],
    ["구조적 불평등과 혐오에 맞서는 인권의 최전선", "safety", false],
    // '재정'이 '재정비', '주식'이 '주식회사', '전세'가 '전세계'에 걸리던 것
    ["통합돌봄 체계에서 양로시설의 기능 재정비 및 명칭 개정", "finance-tax", false],
    ["대한전자 주식회사 설립에 관한 법률안", "finance-tax", false],
    ["전세계 인공지능 규제 동향", "housing", false],
    // '양식'이 문서 양식에, '노후'가 노후화에 걸리던 것
    ["표준 문서 양식 개선 방안", "agri-fishery", false],
    ["노후화된 산업단지 정비 방안", "welfare-pension", false],
    // '문화'가 기업 문화확산에 걸리던 것
    ["대·중소기업 상생협력 문화확산을 위한 국회 토론회", "culture-sports", false],
    // '안보'가 산업안보·식량안보에, '투자'가 일반 투자에 걸리던 것
    ["산업안보가 된 디스플레이, ai로 이끄는 초격차", "foreign-security", false],
    ["식량안보와 농업정책 방향", "foreign-security", false],
    ["r&d 투자 유치 활성화 방안", "finance-tax", false],
    // '국제'가 국제학술세미나에 걸리던 것
    ["독립운동가 최재형 순국 106주년 기념 국제학술세미나", "foreign-security", false],
    // '도로'가 '정도로'에, '전력'이 국방 조달 용어에, '가족'이 부처 이름에 걸리던 것
    ["어느 정도로 독립성이 보장되는가", "transport", false],
    ["전력지원체계 사업의 추진 방향", "energy", false],
    ["성평등가족부 업무보고", "childcare", false],
    ["성평등가족부 업무보고", "rights-justice", false],
    ["헌법재판소 결정의 재해석", "safety", false],
    // '표현'·'명문화'·'자립도시'·부처 이름이 일반 용법에 걸리던 것
    ["알코올음료라는 표현이 있는데", "rights-justice", false],
    ["아예 명문화시키면 안 되는 건가요", "culture-sports", false],
    ["재생에너지자립도시 조성 특별법", "welfare-pension", false],
    ["재생에너지자립도시 조성 특별법", "energy", true],
    ["승인권은 산업통상부에 있습니다", "rights-justice", false],
    ["농림축산식품해양수산위원회 소속 의원입니다", "environment", false],
    ["중국에 가서도 마음대로 접속했습니다", "foreign-security", false],
  ];
  for (const [text, topic, expected] of cases) {
    const topics = ids(text);
    assert.equal(topics.includes(topic), expected, `${text} → ${topics.join(",")}`);
  }
});

test("회귀: 라틴 문자 키워드는 단어 경계에서만 걸린다", () => {
  // 'ai'가 fair·air 안에서, 'cop'가 copy 안에서 걸리지 않는다
  assert.ok(!ids("fair trade 정책 토론회").includes("ai-digital"));
  assert.ok(!ids("copy & paste 저작권").includes("environment"));
  // 반대로 진짜 AI는 계속 잡힌다
  assert.ok(ids("AI 시대의 노동").includes("ai-digital"));
  assert.ok(ids("AI시대 국가혁신체계").includes("ai-digital"));
});

test("수정 뒤에도 대표적인 참양성은 그대로 잡힌다", () => {
  const cases = [
    ["청년 주거 지원 정책 토론회", "housing"],
    ["산업재해 예방과 노동자 건강", "labor"],
    ["저출생 대응과 보육 지원", "childcare"],
    ["기후위기와 탄소중립 간담회", "environment"],
    ["환경부 탄소중립 정책 점검", "environment"],
    ["한미동맹과 북한 핵 위협", "foreign-security"],
    ["국가안보 전략과 국방예산", "foreign-security"],
    ["공공의료 확충과 필수의료", "health"],
    ["초등 돌봄과 늘봄학교", "education"],
    ["금융 세제 개편과 상속세", "finance-tax"],
    ["철도·도로 SOC 확충", "transport"],
    ["수산업·어촌 소득 지원", "agri-fishery"],
    ["문화예술인 저작권 보호", "culture-sports"],
    ["기초연금과 노인 돌봄", "welfare-pension"],
    ["재생에너지와 전력망", "energy"],
    ["지진·화재 재난 대응 체계", "safety"],
    ["장애인 차별 금지와 인권", "rights-justice"],
    ["반도체·AI 데이터센터 투자", "ai-digital"],
    ["소상공인·자영업 지원", "economy-industry"],
  ];
  for (const [text, topic] of cases) {
    const topics = ids(text);
    assert.ok(topics.includes(topic), `${text} → ${topics.join(",")}`);
  }
});
