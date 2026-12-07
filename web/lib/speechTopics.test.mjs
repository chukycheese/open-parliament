import assert from 'node:assert/strict';
import test from 'node:test';
import { OTHER_TOPIC, TOPIC_ORDER } from './topicTags.mjs';
import { SPEECH_TAG_MIN_CHARS, aggregateSpeechTopics } from './speechTopics.mjs';

const speech = (mona_cd, body, chars) => ({ mona_cd, body, chars: chars ?? body.length });
const long = ' '.repeat(0) + '위원님 말씀대로 산업재해 예방과 노동자 안전을 위한 대책이 필요합니다. 현장의 목소리를 반영해 주시기 바랍니다.';

test('50자 미만 발언은 태깅하지 않고 진행·단문으로 센다', () => {
  assert.equal(SPEECH_TAG_MIN_CHARS, 50);
  const short = speech('A', '예, 위원님.', 8);
  const result = aggregateSpeechTopics([short]);
  assert.equal(result.coverage.short, 1);
  assert.equal(result.coverage.tagged, 0);
  assert.equal(result.members.A.tagged, 0);
  assert.equal(result.members.A.short, 1);
});

test('정확히 50자면 태깅한다', () => {
  const body49 = '가'.repeat(49);
  const body50 = '산업재해 예방과 노동자 안전 대책 마련을 위한 현장의 목소리를 듣습니다 ' + '가'.repeat(50);
  const result = aggregateSpeechTopics([speech('A', body49), speech('A', body50)]);
  assert.equal(result.members.A.short, 1);
  assert.equal(result.members.A.tagged, 1);
});

test('주제별 건수와 글자 수를 함께 센다', () => {
  const body = long;
  const result = aggregateSpeechTopics([speech('A', body)]);
  const bucket = result.members.A.by_topic.labor;
  assert.equal(bucket.n, 1);
  assert.equal(bucket.chars, body.length);
  assert.equal(result.members.A.tagged_chars, body.length);
});

test('한 발언이 여러 주제에 걸리면 각 주제에 함께 센다', () => {
  const body = '산업재해를 겪은 노동자의 보상과 의료비 부담을 겪는 환자의 치료비 지원을 함께 논의하는 제도를 마련해야 합니다. 현장의 목소리를 충분히 반영해 주시기 바랍니다.';
  const result = aggregateSpeechTopics([speech('A', body)]);
  assert.ok(result.members.A.by_topic.labor.n >= 1);
  assert.ok(result.members.A.by_topic.health.n >= 1);
  // 합계가 태깅 글자 수를 넘을 수 있다(주제 중복). 화면 문구가 이 사실을 밝힌다.
  const sum = TOPIC_ORDER.reduce((acc, id) => acc + result.members.A.by_topic[id].chars, 0);
  assert.ok(sum >= result.members.A.tagged_chars);
});

test('미분류 발언은 기타로 세고 비율 분모에서 뺀다', () => {
  const body = '가나다라마바사아자차카타파하'.repeat(4);
  const result = aggregateSpeechTopics([speech('A', body)]);
  assert.equal(result.members.A.other, 1);
  assert.equal(result.members.A.tagged, 0);
  assert.equal(result.members.A.by_topic[OTHER_TOPIC.id].n, 0);
});

test('비의원(mona_cd 없음) 발언은 집계에서 뺀다', () => {
  const result = aggregateSpeechTopics([{ mona_cd: null, body: long, chars: long.length }]);
  assert.equal(result.coverage.total, 0);
  assert.deepEqual(result.members, {});
});

test('의원별로 나누어 세고 의원 수를 낸다', () => {
  const result = aggregateSpeechTopics([speech('A', long), speech('B', long), speech('B', '짧음', 2)]);
  assert.equal(result.coverage.speakers, 2);
  assert.equal(result.members.A.total, 1);
  assert.equal(result.members.B.total, 2);
  assert.equal(result.members.B.short, 1);
  assert.equal(result.coverage.total, 3);
});

test('빈 입력', () => {
  const result = aggregateSpeechTopics([]);
  assert.equal(result.coverage.total, 0);
  assert.equal(result.coverage.speakers, 0);
  assert.deepEqual(result.members, {});
});

test('저장된 주제(topics)가 있으면 본문을 다시 분류하지 않고 그대로 쓴다', () => {
  // 수집 단계(speech_topics.py)가 주제를 저장하고 본문을 지운 뒤의 내보내기를 재현한다.
  const rows = [
    { mona_cd: 'A', chars: 120, body: '', topics: ['labor'] },
    { mona_cd: 'A', chars: 80, body: '', topics: [] },
  ];
  const result = aggregateSpeechTopics(rows);
  assert.equal(result.members.A.tagged, 1);
  assert.equal(result.members.A.by_topic.labor.n, 1);
  assert.equal(result.members.A.by_topic.labor.chars, 120);
  // 빈 topics는 '기타'(미분류)로 센다 — 본문 없이 저장된 값만 신뢰한다.
  assert.equal(result.members.A.other, 1);
  assert.equal(result.coverage.tagged, 1);
});

test('topics가 없으면 예전처럼 본문에서 분류한다', () => {
  const result = aggregateSpeechTopics([{ mona_cd: 'B', chars: long.length, body: long }]);
  assert.equal(result.members.B.tagged, 1);
  assert.equal(result.members.B.other, 0);
});
