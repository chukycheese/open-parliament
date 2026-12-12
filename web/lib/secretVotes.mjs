import fs from "node:fs";
import path from "node:path";

/**
 * 무기명·주요 표결 (이슈 #132)
 *
 * 국회 열린국회정보 Open API(nojepdqqaweusdfbi)는 본회의 무기명 투표(탄핵소추안 등)에
 * 의원별 찬반을 제공하지 않는다. 그래서 votes.json 파이프라인에는 잡히지 않고,
 * 집계·경과만 `web/data/secret-votes.json` 정적 파일로 손수 관리한다.
 * 이 모듈은 그 파일의 스키마 검증과 화면 표기 문자열을 만든다.
 */

export const SECRET_VOTES_FILE = path.join(
  process.cwd(),
  "data",
  "secret-votes.json",
);

export const SECRET_VOTES_FALLBACK_NOTE =
  "무기명 투표는 의원별 찬반이 공개되지 않아 집계로만 기록합니다.";

/** 집계 항목 — 표시 순서와 라벨, 기존 vote-chip 색상 클래스. */
export const TALLY_FIELDS = [
  { key: "yes", label: "찬성", className: "vote-yes" },
  { key: "no", label: "반대", className: "vote-no" },
  { key: "abstain", label: "기권", className: "vote-abstain" },
  { key: "invalid", label: "무효", className: "vote-invalid" },
];

const COUNT_KEYS = ["total_members", "voted", "yes", "no", "abstain", "invalid"];

const REQUIRED_TEXT_FIELDS = ["id", "title", "date", "vote_type", "result"];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/;

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

function toCount(value) {
  if (value == null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) return null;
  return num;
}

/**
 * "2026-12-10" → "2026.12.10" (formatDate와 같은 표기, 시각은 버린다).
 *
 * 이 파일의 날짜는 손으로 적은 KST 값이다(국회 표결이 열린 한국 시각).
 * UTC 타임스탬프가 아니므로 lib/kstTime.mjs로 옮기지 않는다.
 */
export function formatSecretVoteDate(value) {
  const text = cleanText(value);
  if (!text) return null;
  const [year, month, day] = text.slice(0, 10).split("-");
  if (!year || !month || !day) return text;
  return `${year}.${month}.${day}`;
}

/** "2026-12-10 18:01" → "2026.12.10 18:01" (declared_at도 이미 KST 시각) */
export function formatSecretVoteTimestamp(value) {
  const text = cleanText(value);
  if (!text) return null;
  const date = formatSecretVoteDate(text);
  const time = text.slice(11).trim();
  return time ? `${date} ${time}` : date;
}

function formatCount(value) {
  return typeof value === "number" ? value.toLocaleString("ko-KR") : "–";
}

/** 집계 요약: "찬성 169 · 반대 4 · 기권 3 · 무효 4" */
export function formatVoteBreakdown(counts) {
  const normalized = normalizeCounts(counts);
  return TALLY_FIELDS.map(
    (field) => `${field.label} ${formatCount(normalized[field.key])}`,
  ).join(" · ");
}

/** 참석 현황: "투표 180 / 재적 299" */
export function formatVoteParticipation(counts) {
  const normalized = normalizeCounts(counts);
  return `투표 ${formatCount(normalized.voted)} / 재적 ${formatCount(normalized.total_members)}`;
}

/** 카드에 뿌릴 chip 목록 (찬성·반대·기권·무효). */
export function buildTallyChips(counts) {
  const normalized = normalizeCounts(counts);
  return TALLY_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    className: field.className,
    value: normalized[field.key],
  }));
}

export function normalizeCounts(counts) {
  const source = counts && typeof counts === "object" ? counts : {};
  const normalized = {};
  for (const key of COUNT_KEYS) normalized[key] = toCount(source[key]);
  return normalized;
}

/** 개별 항목의 스키마 문제를 모은다 (빈 배열이면 정상). */
export function collectSecretVoteProblems(item, index = 0) {
  const problems = [];
  const where = `items[${index}]`;
  if (!item || typeof item !== "object") {
    return [`${where}: 객체가 아닙니다`];
  }
  for (const field of REQUIRED_TEXT_FIELDS) {
    if (!cleanText(item[field])) problems.push(`${where}.${field} 누락`);
  }
  if (item.date && !DATE_PATTERN.test(String(item.date).trim())) {
    problems.push(`${where}.date 형식이 YYYY-MM-DD가 아닙니다`);
  }
  if (item.declared_at && !TIMESTAMP_PATTERN.test(String(item.declared_at).trim())) {
    problems.push(`${where}.declared_at 형식이 YYYY-MM-DD[ HH:MM]이 아닙니다`);
  }

  const counts = item.counts && typeof item.counts === "object" ? item.counts : null;
  if (!counts) {
    problems.push(`${where}.counts 누락`);
  } else {
    const normalized = normalizeCounts(counts);
    for (const key of COUNT_KEYS) {
      if (normalized[key] === null) {
        problems.push(`${where}.counts.${key}가 0 이상의 정수가 아닙니다`);
      }
    }
    const { total_members: total, voted, yes, no, abstain, invalid } = normalized;
    if (total !== null && voted !== null && voted > total) {
      problems.push(`${where}: 투표(${voted})가 재적(${total})보다 많습니다`);
    }
    if (voted !== null && [yes, no, abstain, invalid].every((v) => v !== null)) {
      const sum = yes + no + abstain + invalid;
      if (sum !== voted) {
        problems.push(`${where}: 찬성+반대+기권+무효(${sum})가 투표(${voted})와 다릅니다`);
      }
    }
  }

  if (item.source_url) {
    const url = String(item.source_url).trim();
    if (!/^https?:\/\//i.test(url)) {
      problems.push(`${where}.source_url이 http(s) 주소가 아닙니다`);
    }
  }
  return problems;
}

/** 파일 전체(또는 항목 배열)의 문제를 모은다 — id 중복 포함. */
export function collectSecretVotesProblems(raw) {
  const items = toItems(raw);
  const problems = [];
  if (!Array.isArray(items)) {
    return ["items가 배열이 아닙니다"];
  }
  const seen = new Set();
  items.forEach((item, index) => {
    problems.push(...collectSecretVoteProblems(item, index));
    const id = cleanText(item?.id);
    if (id) {
      if (seen.has(id)) problems.push(`items[${index}].id 중복: ${id}`);
      seen.add(id);
    }
  });
  return problems;
}

function toItems(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.items)) return raw.items;
  return null;
}

/** 화면용으로 정리한 항목. 필수 값이 없으면 null (그 항목만 건너뛴다). */
export function normalizeSecretVote(item) {
  if (!item || typeof item !== "object") return null;
  const id = cleanText(item.id);
  const title = cleanText(item.title);
  const date = cleanText(item.date);
  if (!id || !title || !date) return null;

  const counts = normalizeCounts(item.counts);
  const declaredAt = cleanText(item.declared_at);

  return {
    id,
    title,
    date,
    dateLabel: formatSecretVoteDate(date),
    declaredAt,
    declaredLabel: declaredAt ? formatSecretVoteTimestamp(declaredAt) : null,
    voteType: cleanText(item.vote_type),
    result: cleanText(item.result),
    quorumNote: cleanText(item.quorum_note),
    counts,
    breakdownLabel: formatVoteBreakdown(counts),
    participationLabel: formatVoteParticipation(counts),
    chips: buildTallyChips(counts),
    partyNotes: cleanText(item.party_notes),
    aftermath: cleanText(item.aftermath),
    sourceLabel: cleanText(item.source_label),
    sourceUrl: cleanText(item.source_url),
  };
}

/** 최신 표결이 위로 (날짜 내림차순, 같은 날은 declared_at 내림차순). */
export function sortSecretVotes(items = []) {
  return [...items].sort((a, b) => {
    const byDate = (b.date ?? "").localeCompare(a.date ?? "");
    if (byDate !== 0) return byDate;
    return (b.declaredAt ?? "").localeCompare(a.declaredAt ?? "");
  });
}

/**
 * 파일 원본 → { updated_at, note, items, problems }.
 * 스키마가 깨진 항목은 화면에서 빼고 problems에 남긴다.
 */
export function buildSecretVotesFeed(raw) {
  const items = toItems(raw) ?? [];
  const normalized = items.map(normalizeSecretVote).filter(Boolean);
  const updatedAt = cleanText(raw?.updated_at);
  return {
    updatedAt,
    updatedLabel: updatedAt ? formatSecretVoteDate(updatedAt) : null,
    note: cleanText(raw?.note) || SECRET_VOTES_FALLBACK_NOTE,
    items: sortSecretVotes(normalized),
    problems: collectSecretVotesProblems(raw),
  };
}

/** 파일을 읽어 피드로 만든다. 파일이 없으면 빈 목록. */
export function loadSecretVotes(filePath = SECRET_VOTES_FILE) {
  if (!fs.existsSync(filePath)) {
    return {
      updatedAt: null,
      updatedLabel: null,
      note: SECRET_VOTES_FALLBACK_NOTE,
      items: [],
      problems: [],
    };
  }
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return buildSecretVotesFeed(raw);
}
