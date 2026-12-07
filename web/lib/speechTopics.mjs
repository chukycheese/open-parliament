/**
 * 의원 발언(회의록) 주제 집계 — 내보내기·빌드 단계에서만 실행한다.
 *
 * 발언 원문에는 원칙적으로 손대지 않는다: 이 모듈은 본문에서 주제를 뽑아 **건수와 글자 수만**
 * 남기고 본문은 돌려주지 않는다(배포 산출물에 원문을 넣지 않는 규칙, tests/test_speeches.py).
 *
 * ## 50자 기준 (상수 SPEECH_TAG_MIN_CHARS)
 *
 * 40회의·의원 발언 10,572건으로 재 본 결과(2026-12-06, 오분류 수정 **후** 분류기):
 *
 * | 최소 글자 | 태깅 발언 | 남는 글자 | 미분류 | 의원≥10명 |
 * |---|---|---|---|---|
 * | 0 | 10,572 | 100% | 69.6% | 136 |
 * | 30 | 5,986 | 94.6% | 51.2% | 121 |
 * | 50 | 4,523 | 90.1% | 41.8% | 110 |
 * | 100 | 2,842 | 80.7% | 28.3% | 90 |
 *
 * (수정 전 분류기로는 50자에서 미분류 36.8%였고, 짧은 키워드가 다른 단어 안에서 걸리던
 * 오분류를 걷어내면서 41.8%로 올랐다. 정확도를 위한 맞바꿈이다.)
 *
 * 50자 미만은 "예, 위원님", 호명, 진행 멘트 같은 단문이 대부분이라 키워드가 우연히 걸리기
 * 쉽다. 그래서 태깅하지 않고 '진행·단문'으로 따로 세며, 50자 이상만 태깅한다. 30자로 낮추면
 * 글자는 4.5%p 더 남지만 미분류가 9.4%p 늘고, 100자로 올리면 비율을 낼 수 있는 의원이
 * 110명→90명으로 줄어든다. 이 값은 화면 문구와 함께 바뀌어야 하므로 상수로 둔다.
 *
 * ## 비율은 글자 수 가중
 *
 * 발언 1건의 길이가 50자에서 수천 자까지 달라 건수 비율은 짧은 발언에 휘둘린다. 주제별
 * 비중은 **태깅된 발언의 글자 수**를 분모로 낸다(차트 막대도 같은 기준).
 */
import { OTHER_TOPIC, TOPIC_ORDER, classifyTopics } from "./topicTags.mjs";

export const SPEECH_TAG_MIN_CHARS = 50;

function emptyTopicBucket() {
  return Object.fromEntries(TOPIC_ORDER.map((id) => [id, { n: 0, chars: 0 }]));
}

function newMemberBucket() {
  return {
    total: 0,
    short: 0,
    short_chars: 0,
    tagged: 0,
    tagged_chars: 0,
    other: 0,
    other_chars: 0,
    by_topic: emptyTopicBucket(),
  };
}

/**
 * 발언 목록을 의원별 주제 분포로 집계한다.
 * `speech.topics`가 있으면 그것을 쓴다 — 수집 단계(`speech_topics.py`)가 DB의
 * 발언 본문을 미리 분류해 `speech_topics` 테이블에 저장해 두고, 본문을 지운 뒤의
 * 내보내기는 그 값을 그대로 집계한다(분류 기준은 같은 `topicTags.mjs`).
 *
 * @param {{mona_cd?:string, chars?:number, body?:string, topics?:string[]}[]} speeches
 * @param {{minChars?:number, maxTopics?:number}} [options]
 */
export function aggregateSpeechTopics(speeches, options = {}) {
  const minChars = options.minChars ?? SPEECH_TAG_MIN_CHARS;
  const maxTopics = options.maxTopics;
  const coverage = {
    total: 0,
    short: 0,
    short_chars: 0,
    tagged: 0,
    tagged_chars: 0,
    other: 0,
    other_chars: 0,
    speakers: 0,
  };
  const members = {};

  for (const speech of speeches ?? []) {
    const monaCd = speech?.mona_cd;
    if (!monaCd) continue; // 비의원(장관·전문위원·증인 등)은 집계하지 않는다
    const body = String(speech.body ?? "");
    const chars = Number.isFinite(speech.chars) ? speech.chars : body.length;
    if (!members[monaCd]) members[monaCd] = newMemberBucket();
    const bucket = members[monaCd];

    bucket.total += 1;
    coverage.total += 1;

    if (chars < minChars) {
      bucket.short += 1;
      bucket.short_chars += chars;
      coverage.short += 1;
      coverage.short_chars += chars;
      continue;
    }

    const topics = Array.isArray(speech.topics)
      ? (speech.topics.length ? speech.topics : [OTHER_TOPIC.id])
      : classifyTokensSafe(body, maxTopics);
    if (topics.length === 1 && topics[0] === OTHER_TOPIC.id) {
      bucket.other += 1;
      bucket.other_chars += chars;
      coverage.other += 1;
      coverage.other_chars += chars;
      continue;
    }

    bucket.tagged += 1;
    bucket.tagged_chars += chars;
    coverage.tagged += 1;
    coverage.tagged_chars += chars;
    for (const id of topics) {
      if (!bucket.by_topic[id]) continue;
      bucket.by_topic[id].n += 1;
      bucket.by_topic[id].chars += chars;
    }
  }

  coverage.speakers = Object.keys(members).length;
  return { min_chars: minChars, coverage, members };
}

function classifyTokensSafe(body, maxTopics) {
  return maxTopics ? classifyTopics(body, { maxTopics }) : classifyTopics(body);
}
