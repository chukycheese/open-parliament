/**
 * UI 표기 린트 순수 로직 — 소스 정적 검사 + 빌드된 HTML 검사.
 *
 * - 소스 검사: JSX에서 `formatProposer()` 없이 `.proposer`를 직접 출력하거나
 *   `${...}의원`처럼 공백 없이 붙이거나, UTC 타임스탬프에 `formatDate()`를 쓰는 실수 차단
 * - HTML 검사: `<script>`/`<style>`을 제외한 화면 텍스트에서 `undefined`/`NaN`/`[object Object]`,
 *   빈 구분자(`· ·`), 구조화 영역(배지·타임라인·메타) 내 미띄어쓰기·ISO 날짜 노출 차단
 */
import { formatProposer } from "./format.js";

const RAW_PROPOSER_JSX_RE =
  /\{([^{}]*\b[A-Za-z_$][\w$]*\.proposer(?:\s*\|\|[^{}]*)?)\}/g;
const UNSPACED_TEMPLATE_RE = /\$\{[^}]+\}(?:의원실|의원)(?![가-힣])/;
const FORMAT_DATE_UTC_RE =
  /\bformatDate\([^)]*\b(?:created_at|latest_created_at|exported_at|generated_at|updated_at|latestCreatedAt|exportedAt)\b/;

const SCRIPT_STYLE_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi;
const HTML_TAG_RE = /<[^>]+>/g;
const BROKEN_VALUE_RE =
  /(?:\[object Object\]|(?<![A-Za-z0-9_-])(?:undefined|NaN)(?![A-Za-z0-9_-]))/;
const EMPTY_DOT_SEP_RE = /·\s+·/;
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/;

const STRUCTURED_ELEMENT_RE =
  /<(span|strong|li|p|div|a|dd|ul)\b[^>]*class="[^"]*(?:badge|timeline-detail|notice-card-meta|home-item-foot|opinion-channel-name|alternative-list)[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi;

const ENTITY_MAP = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&nbsp;": " ",
  "&middot;": "·",
};

export function decodeBasicEntities(text) {
  return String(text ?? "").replace(
    /&(?:amp|lt|gt|quot|#39|#x27|nbsp|middot);/g,
    (m) => ENTITY_MAP[m] ?? m,
  );
}

export function stripNonVisibleHtml(html) {
  return String(html ?? "").replace(SCRIPT_STYLE_RE, " ");
}

function visibleTextFromHtmlFragment(fragment) {
  return decodeBasicEntities(String(fragment ?? "").replace(HTML_TAG_RE, " "));
}

/**
 * 웹 소스 파일 1개에 대해 UI 표기 규약 위반을 검사한다.
 */
export function auditSourceFile({ file, content }) {
  const problems = [];
  const lines = String(content ?? "").split(/\r?\n/);
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (trimmed.includes("ui-lint-ignore")) continue;

    if (inBlockComment) {
      if (trimmed.includes("*/")) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith("/*")) {
      if (!trimmed.includes("*/")) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;

    // 1) JSX에서 .proposer 직접 출력 시 formatProposer() 누락 검사
    if (!rawLine.includes("formatProposer(")) {
      RAW_PROPOSER_JSX_RE.lastIndex = 0;
      let match;
      while ((match = RAW_PROPOSER_JSX_RE.exec(rawLine)) !== null) {
        const expr = match[1];
        if (/[?&]|===|!==|\.proposer\./.test(expr)) continue;
        const before = rawLine.slice(0, match.index);
        if (/=\s*$/.test(before)) continue; // prop 전달(예: value={...}) 제외
        problems.push(
          `${file}:${i + 1}: .proposer를 formatProposer() 없이 직접 출력함 — ${trimmed}`,
        );
      }
    }

    // 2) 템플릿 리터럴에서 `${name}의원` 공백 누락 검사
    if (UNSPACED_TEMPLATE_RE.test(rawLine)) {
      problems.push(
        `${file}:${i + 1}: 템플릿 문자열에서 이름과 '의원' 사이 띄어쓰기 누락 — ${trimmed}`,
      );
    }

    // 3) UTC 타임스탬프를 formatDate()에 직접 넘기는 오용 검사
    if (FORMAT_DATE_UTC_RE.test(rawLine)) {
      problems.push(
        `${file}:${i + 1}: UTC 타임스탬프는 formatDate() 대신 formatKstDate()를 사용하세요 — ${trimmed}`,
      );
    }
  }

  return problems;
}

/**
 * 빌드된 HTML 페이지 1쪽의 화면 표시(스크립트/스타일 제외)를 검사한다.
 */
export function auditHtmlUi({ path, html }) {
  const problems = [];
  const label = path || "(unknown)";
  const body = stripNonVisibleHtml(html);
  const visible = visibleTextFromHtmlFragment(body);

  const broken = BROKEN_VALUE_RE.exec(visible);
  if (broken) {
    const snippet = visible
      .slice(Math.max(0, broken.index - 20), broken.index + broken[0].length + 20)
      .replace(/\s+/g, " ")
      .trim();
    problems.push(`${label}: 화면에 깨진 값(${broken[0]}) 노출 — ${snippet}`);
  }

  const dotSep = EMPTY_DOT_SEP_RE.exec(visible);
  if (dotSep) {
    const snippet = visible
      .slice(Math.max(0, dotSep.index - 20), dotSep.index + dotSep[0].length + 20)
      .replace(/\s+/g, " ")
      .trim();
    problems.push(`${label}: 구분자 중복('· ·') 노출 — ${snippet}`);
  }

  STRUCTURED_ELEMENT_RE.lastIndex = 0;
  let match;
  while ((match = STRUCTURED_ELEMENT_RE.exec(body)) !== null) {
    const stxt = visibleTextFromHtmlFragment(match[2]).replace(/\s+/g, " ").trim();
    if (!stxt) continue;

    if (formatProposer(stxt) !== stxt) {
      problems.push(`${label}: 발의자 이름·의원 띄어쓰기 누락 — ${stxt.slice(0, 80)}`);
    }
    if (ISO_DATE_RE.test(stxt)) {
      problems.push(`${label}: 구조화 영역에 ISO 날짜 노출 — ${stxt.slice(0, 80)}`);
    }
  }

  return problems;
}
