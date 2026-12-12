/**
 * 화면 표시용 한국 표준시(KST, Asia/Seoul) 유틸.
 *
 * 데이터에는 성격이 다른 두 종류의 날짜 문자열이 섞여 있다.
 *
 *   1) 이미 KST 달력 날짜인 값  — `YYYY-MM-DD`
 *      국회가 공표하는 발의일·표결일·입법예고 기간·청원 기간, trials.json의 `as_of`,
 *      budget.json의 `data_updated_at`, secret-votes.json의 `updated_at` 등.
 *      이 값은 날짜 자체가 사실이므로 절대 시간대 변환을 하지 않는다.
 *      (예: 발의일 2026-11-23은 KST로도 UTC로도 2026-11-23이다.)
 *
 *   2) UTC 타임스탬프 — `YYYY-MM-DD HH:MM:SS`(SQLite CURRENT_TIMESTAMP, 오프셋 없음),
 *      `2026-12-11T22:20:37Z`, `2026-12-09T13:15:50+00:00` 등.
 *      bills.json·export-meta.json의 `created_at`/`latest_created_at`/`exported_at`,
 *      seminars.json의 `generated_at`처럼 파이프라인이 찍은 시각이다.
 *      UTC 15:00 이후 값은 KST로는 다음 날이므로, 앞 10자를 그대로 자르면
 *      하루가 밀린 날짜가 화면에 나온다 (예: 2026-12-11 22:17:51 UTC =
 *      2026-12-12 07:17 KST).
 *
 * 그래서 화면에 날짜를 쓸 때는 `formatDate()` 대신 이 모듈을 쓴다.
 *   - `formatDate()`  : 날짜만 있는 값 전용 (기존 호출부)
 *   - `formatKstDate()` : 둘 다 받는다. 날짜만 있으면 그대로, 타임스탬프면 KST로 옮긴다.
 *
 * 오프셋 없는 `YYYY-MM-DD HH:MM:SS`는 UTC로 해석한다. 이 저장소에서 그 형식을
 * 쓰는 값은 SQLite `CURRENT_TIMESTAMP`(=UTC)뿐이고, 손으로 적은 KST 값
 * (예: secret-votes.json `declared_at`)은 이 함수를 거치지 않고 그대로 표시한다.
 */

export const KST_TIME_ZONE = "Asia/Seoul";
export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
const OFFSET_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

const pad2 = (value) => String(value).padStart(2, "0");

function toText(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

/** 실제 달력에 있는 날짜인지 (2026-13-40 같은 값 거르기). */
function isRealDate(year, month, day) {
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/** `YYYY-MM-DD` (시각 없음). */
export function isDateOnly(value) {
  return DATE_ONLY_RE.test(toText(value) ?? "");
}

/** 오프셋 없는 `YYYY-MM-DD HH:MM(:SS)`. 이 저장소에서는 UTC 값이다. */
export function isNaiveTimestamp(value) {
  return NAIVE_TIMESTAMP_RE.test(toText(value) ?? "");
}

/** `Z` 또는 `+09:00` 같은 오프셋이 붙은 ISO 타임스탬프. */
export function isOffsetTimestamp(value) {
  return OFFSET_TIMESTAMP_RE.test(toText(value) ?? "");
}

/** 시각이 포함된 값인지 (날짜만 있는 값과 구분). */
export function hasTime(value) {
  return isNaiveTimestamp(value) || isOffsetTimestamp(value) || value instanceof Date;
}

/**
 * KST 기준 오늘 날짜 `YYYY-MM-DD`.
 * 러너가 UTC여도(CI) 사용자 화면과 같은 날짜가 나오도록 시간대를 명시한다.
 */
export function todayKst(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: KST_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
  }
}

/**
 * 값 → KST 달력 구성요소.
 * - 날짜만 있는 값(`YYYY-MM-DD`)은 그 날짜를 KST 날짜로 본다 (변환 없음).
 * - 타임스탬프는 UTC로 해석해 +9시간 옮긴다.
 * - 해석할 수 없으면 null.
 *
 * @returns {{year:number, month:number, day:number, hour:number, minute:number, second:number}|null}
 */
export function kstParts(value) {
  if (value == null || value === "") return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const shifted = new Date(value.getTime() + KST_OFFSET_MS);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
      second: shifted.getUTCSeconds(),
    };
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? kstParts(new Date(value)) : null;
  }

  const text = toText(value);
  if (!text) return null;

  const dateOnly = text.match(DATE_ONLY_RE);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isRealDate(year, month, day)) return null;
    return { year, month, day, hour: 0, minute: 0, second: 0 };
  }

  const naive = text.match(NAIVE_TIMESTAMP_RE);
  if (naive) {
    const [, y, mo, d, h, mi, s] = naive;
    const ms = Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      Number(s ?? 0),
    );
    return Number.isNaN(ms) ? null : kstParts(new Date(ms));
  }

  if (isOffsetTimestamp(text)) {
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : kstParts(parsed);
  }

  return null;
}

/** 값 → KST 날짜 `YYYY-MM-DD` (날짜만 있는 값은 그대로). */
export function kstDate(value) {
  const parts = kstParts(value);
  if (!parts) return null;
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** 값 → KST 일시 `YYYY-MM-DD HH:MM`. */
export function kstDateTime(value) {
  const parts = kstParts(value);
  if (!parts) return null;
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * 화면 표기 `YYYY.MM.DD`. 날짜만 있는 값과 UTC 타임스탬프를 모두 받는다.
 * 해석할 수 없는 문자열은 원본을 그대로 돌려준다(`formatDate`와 같은 태도).
 */
export function formatKstDate(value, fallback = "-") {
  if (value == null || value === "") return fallback;
  const date = kstDate(value);
  if (!date) return typeof value === "string" ? value : fallback;
  return date.replace(/-/g, ".");
}

/** 화면 표기 `YYYY.MM.DD HH:MM`. */
export function formatKstDateTime(value, fallback = "-") {
  if (value == null || value === "") return fallback;
  const stamp = kstDateTime(value);
  return stamp ? stamp.replace(/^(\d{4})-(\d{2})-(\d{2})/, "$1.$2.$3") : fallback;
}

/**
 * 값 → 시각(ms). 신선도 계산용.
 * - 날짜만 있는 값은 그날 **KST 23:59:59**로 본다 (아직 하루가 안 끝난 것으로 계산).
 * - 오프셋 없는 타임스탬프는 UTC.
 * - 해석할 수 없으면 null.
 */
export function parseTimestamp(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? new Date(value) : null;
  }
  const text = toText(value);
  if (!text) return null;

  if (DATE_ONLY_RE.test(text)) {
    const date = kstDate(text);
    if (!date) return null;
    const parsed = new Date(`${date}T23:59:59+09:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (NAIVE_TIMESTAMP_RE.test(text)) {
    const parsed = new Date(`${text.replace(" ", "T")}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
