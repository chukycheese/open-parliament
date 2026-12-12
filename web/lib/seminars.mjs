/**
 * 세미나·토론회 화면용 순수 함수 (빌드 시점에만 실행).
 *
 * - 날짜 그룹: "이번 주"(오늘부터 7일) / "지난 행사"(지난 4주)
 * - 주제 분류는 topicTags.mjs 하나만 쓴다 (세미나 제목·법안 제목 동일 기준).
 * - 점수·평가 없이 건수만 다룬다.
 */
import { classifyTopics, TOPICS, TOPIC_ORDER, OTHER_TOPIC, topicLabel } from "./topicTags.mjs";
import { todayKst } from "./kstTime.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 빌드 시점의 "오늘"을 한국 시간(Asia/Seoul) 기준 YYYY-MM-DD로 돌려준다.
 * CI 러너는 UTC라 그대로 쓰면 하루가 어긋난다 (구현은 lib/kstTime.mjs 하나만 둔다).
 */
export function normalizeToday(now = new Date()) {
  return todayKst(now);
}

export function toISODate(value) {
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value ?? "").slice(0, 10);
}

export function addDays(isoDate, days) {
  const [y, m, d] = toISODate(isoDate).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function weekdayLabel(isoDate) {
  const [y, m, d] = toISODate(isoDate).split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function formatKoreanDate(isoDate) {
  const [y, m, d] = toISODate(isoDate).split("-").map(Number);
  return `${m}월 ${d}일`;
}

/** 이벤트에 주제를 붙인다. 원본 객체는 건드리지 않는다. */
export function decorateEvents(events) {
  return (events ?? []).map((event) => ({
    ...event,
    topics: classifyTopics(event.title),
  }));
}

function groupByDate(events) {
  const groups = new Map();
  for (const event of events) {
    const key = toISODate(event.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  }
  return groups;
}

/**
 * 오늘부터 days일 안의 행사를 날짜별로 묶는다.
 * @returns {{date:string, weekday:string, label:string, events:object[]}[]}
 */
export function upcomingGroups(events, todayISO, days = 7) {
  const start = toISODate(todayISO);
  const end = addDays(start, days - 1);
  const inRange = (events ?? []).filter((event) => {
    const date = toISODate(event.date);
    return date >= start && date <= end;
  });
  const groups = groupByDate(inRange);
  return [...groups.keys()].sort().map((date) => ({
    date,
    weekday: weekdayLabel(date),
    label: date === start ? "오늘" : date === addDays(start, 1) ? "내일" : "",
    events: groups.get(date),
  }));
}

/** 오늘 이전 weeks주 동안의 행사를 최근 날짜부터 묶는다. */
export function pastGroups(events, todayISO, weeks = 4) {
  const start = toISODate(todayISO);
  const from = addDays(start, -7 * weeks);
  const inRange = (events ?? []).filter((event) => {
    const date = toISODate(event.date);
    return date < start && date >= from;
  });
  const groups = groupByDate(inRange);
  return [...groups.keys()]
    .sort()
    .reverse()
    .map((date) => ({
      date,
      weekday: weekdayLabel(date),
      label: "",
      events: groups.get(date),
    }));
}

/** 주제별 건수 객체를 고정 순서 배열로 바꾼다 (기타는 항상 마지막). */
export function toTopicRows(byTopic, { limit = null, dropEmpty = true } = {}) {
  const rows = TOPIC_ORDER.map((id) => ({ id, label: topicLabel(id), count: byTopic?.[id] ?? 0 }));
  const filtered = dropEmpty ? rows.filter((row) => row.count > 0) : rows;
  const main = filtered.filter((row) => row.id !== OTHER_TOPIC.id);
  const other = filtered.filter((row) => row.id === OTHER_TOPIC.id);
  const ordered = [...main.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)), ...other];
  return limit ? ordered.slice(0, limit) : ordered;
}

/** 최다 주제 하나(건수가 같으면 TOPIC_ORDER 우선). 없으면 null. */
export function dominantTopic(byTopic) {
  let best = null;
  for (const id of TOPIC_ORDER) {
    const count = byTopic?.[id] ?? 0;
    if (count <= 0) continue;
    if (!best || count > best.count) best = { id, count };
  }
  return best;
}

export const PROPOSAL_SAMPLE_MIN = 5;

/**
 * 발언 축의 표본 기준 — 태깅된 발언이 이보다 적으면 비율 대신 건수만 보여 준다.
 * 50자 기준으로 의원당 태깅 발언 중앙값이 15건이었다(2026-12-06 시뮬레이이션).
 * 10건 미만은 글자 수 가중 비율이 한두 발언에 좌우되므로 비율을 내지 않는다.
 */
export const SPEECH_SAMPLE_MIN = 10;

/** 발언 축 최다 주제 하나(글자 수 우선, 동률이면 건수·TOPICS 순서). 미분류(other)는 다른 주제가 없을 때만. */
export function dominantSpeechTopic(speeches) {
  const byTopic = speeches?.by_topic;
  if (!byTopic) return null;
  let best = null;
  for (const topic of TOPICS) {
    const entry = byTopic[topic.id];
    const chars = entry?.chars ?? 0;
    const n = entry?.n ?? 0;
    if (chars <= 0 && n <= 0) continue;
    if (!best || chars > best.chars || (chars === best.chars && n > best.n)) {
      best = { id: topic.id, n, chars };
    }
  }
  if (best) return best;
  const other = byTopic[OTHER_TOPIC.id];
  if (other && ((other.chars ?? 0) > 0 || (other.n ?? 0) > 0)) {
    return { id: OTHER_TOPIC.id, n: other.n ?? 0, chars: other.chars ?? 0 };
  }
  return null;
}

/**
 * 의원 상세의 한 줄 요약. 판단어 없이 건수만 나열한다.
 * 표본이 부족하면 요약 대신 안내 문구를 돌려준다.
 * speeches가 주어지고 태깅 발언이 SPEECH_SAMPLE_MIN 이상이면 발언 축도 함께 적는다.
 */
export function profileSummary({ proposals, seminars, speeches = null, proposalTotal }) {
  if (!proposalTotal || proposalTotal < PROPOSAL_SAMPLE_MIN) {
    return {
      kind: "small-sample",
      text: `대표발의 ${proposalTotal ?? 0}건으로 표본이 부족해 비율 요약은 생략합니다.`,
    };
  }
  const topProposal = dominantTopic(proposals);
  const speechEligible = speeches && (speeches.tagged ?? 0) >= SPEECH_SAMPLE_MIN;
  const topSpeech = speechEligible ? dominantSpeechTopic(speeches) : null;

  if (!seminars?.total) {
    if (topSpeech) {
      return {
        kind: "no-seminar",
        text: `대표발의는 「${topicLabel(topProposal?.id ?? OTHER_TOPIC.id)}」 ${topProposal?.count ?? 0}건, 회의록 발언은 「${topicLabel(topSpeech.id)}」 ${topSpeech.n}건이 가장 많고, 주최 세미나는 수집 기간에 없습니다.`,
      };
    }
    return {
      kind: "no-seminar",
      text: `대표발의 주제는 「${topicLabel(topProposal?.id ?? OTHER_TOPIC.id)}」이 가장 많고, 주최 세미나는 수집 기간에 없습니다.`,
    };
  }

  const topSeminar = dominantTopic(seminars.by_topic ?? seminars);
  if (topSpeech) {
    return {
      kind: "summary",
      text: `대표발의는 「${topicLabel(topProposal.id)}」 ${topProposal.count}건, 주최 세미나는 「${topicLabel(topSeminar.id)}」 ${topSeminar.count}건, 회의록 발언은 「${topicLabel(topSpeech.id)}」 ${topSpeech.n}건이 가장 많습니다.`,
    };
  }
  return {
    kind: "summary",
    text: `대표발의는 「${topicLabel(topProposal.id)}」 ${topProposal.count}건, 주최 세미나는 「${topicLabel(topSeminar.id)}」 ${topSeminar.count}건이 가장 많습니다.`,
  };
}

/** 비율(%) — 분모가 0이면 null. */
export function share(count, total) {
  if (!total) return null;
  return Math.round((count / total) * 1000) / 10;
}

/** 주제별 표에 쓸 행: 세미나·대표발의 건수를 나란히 (둘 다 0인 주제는 제외). */
export function mergedTopicRows(member) {
  const seminarTopics = member?.seminars?.by_topic ?? {};
  const proposalTopics = member?.proposals?.by_topic ?? {};
  return TOPIC_ORDER.map((id) => ({
    id,
    label: topicLabel(id),
    seminars: seminarTopics[id] ?? 0,
    proposals: proposalTopics[id] ?? 0,
  }))
    .filter((row) => row.seminars > 0 || row.proposals > 0)
    .sort(
      (a, b) =>
        b.seminars + b.proposals - (a.seminars + a.proposals) ||
        TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id),
    );
}
