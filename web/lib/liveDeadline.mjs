/**
 * 접속 시각(KST) 기준 상대 마감 라벨 재계산 (이슈: 상대 마감 라벨 KST 동적 계산).
 *
 * 정적 빌드는 `오늘`을 빌드 시점(데이터 기준일)으로 잡아 `오늘 마감`·`D-3`·`3일 남음`
 * 같은 상대 라벨을 HTML에 박아 둔다. 파이프라인이 하루 늦게 돌거나 사용자가 빌드
 * 다음 날 접속하면, 마감이 이미 지난 항목이 계속 `오늘 마감`으로 보이고
 * `지금 의견을 낼 수 있는 곳` 목록에도 남는다.
 *
 * 그래서 마운트 뒤에는 브라우저의 KST 오늘 날짜로 다시 판정한다.
 * 첫 렌더(서버 HTML + 하이드레이션)에서는 이 모듈을 쓰지 않는다 —
 * `useKstToday()`가 null인 동안은 서버가 만든 값을 그대로 그리고, 마운트 뒤에만
 * 여기서 계산한 값으로 갈아 끼운다. 그래서 하이드레이션 불일치가 없다.
 *
 * 판정 규칙은 새로 만들지 않고 기존 헬퍼를 그대로 쓴다.
 *   - 입법예고: `partitionNoticesByDate` (진행 중 / 기간 종료, D-day 라벨)
 *   - 청원: `partitionPetitions` (decoratePetition → 남은 일수·남은 동의 수·결과 표시)
 */
import { partitionNoticesByDate } from "./notices.mjs";
import { partitionPetitions } from "./petitions.mjs";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 목록을 실어 보낼 때 화면 개수(limit) 위로 더 실어 두는 후보 수.
 * 빌드 뒤 날짜가 바뀌어 마감이 지난 항목이 빠져도 빈자리를 채울 수 있다.
 */
export const DEADLINE_CANDIDATE_BUFFER = 20;

/** `YYYY-MM-DD` 형식의 KST 날짜 문자열인지. */
export function isKstDateString(value) {
  return typeof value === "string" && ISO_DATE_RE.test(value);
}

function panelItems(panel) {
  if (Array.isArray(panel?.items)) return panel.items;
  return [];
}

function panelTotal(panel) {
  const total = Number(panel?.totalOngoingCount);
  return Number.isFinite(total) && total >= 0 ? total : panelItems(panel).length;
}

/**
 * 패널이 들고 있는 후보 목록.
 * 브리핑은 표시 개수(limit)보다 여유 있게 후보를 실어 보내므로(candidates),
 * 마감이 지난 항목을 빼도 다음 후보로 목록을 채울 수 있다.
 */
export function panelCandidates(panel) {
  if (Array.isArray(panel?.candidates) && panel.candidates.length > 0) {
    return panel.candidates;
  }
  return panelItems(panel);
}

/**
 * 진행 중 입법예고 패널을 `today`(KST) 기준으로 다시 판정한다.
 * @returns {{items: Array, droppedCount: number}} droppedCount = 이번에 기간이 지나 빠진 건수
 */
export function liveNoticePanel(panel, today, limit = 5) {
  const max = Math.max(0, Number(limit) || 0);
  const fallback = {
    items: panelItems(panel).slice(0, max),
    droppedCount: 0,
    totalOngoingCount: panelTotal(panel),
  };
  const source = panelCandidates(panel);
  if (!isKstDateString(today) || source.length === 0) return fallback;

  const { ongoing, ended } = partitionNoticesByDate(source, today);
  return {
    items: ongoing.slice(0, max),
    droppedCount: ended.length,
    totalOngoingCount: panelTotal(panel),
  };
}

/**
 * 진행 중 국민동의청원 패널을 `today`(KST) 기준으로 다시 판정한다.
 * @returns {{items: Array, droppedCount: number}}
 */
export function livePetitionPanel(panel, today, limit = 5) {
  const max = Math.max(0, Number(limit) || 0);
  const fallback = {
    items: panelItems(panel).slice(0, max),
    droppedCount: 0,
    totalOngoingCount: panelTotal(panel),
  };
  const source = panelCandidates(panel);
  if (!isKstDateString(today) || source.length === 0) return fallback;

  const { ongoing, ended } = partitionPetitions(source, {
    today,
    sortBy: "deadline_asc",
  });
  return {
    items: ongoing.slice(0, max),
    droppedCount: ended.length,
    totalOngoingCount: panelTotal(panel),
  };
}

/** 화면 하단 안내 문구용: `기간이 지난 N건 제외 · 기준일 YYYY.MM.DD (KST)`. */
export function liveDeadlineNote(droppedCount, today) {
  const parts = [];
  if (Number(droppedCount) > 0) {
    parts.push(`기간이 지난 ${Number(droppedCount).toLocaleString("ko-KR")}건 제외`);
  }
  if (isKstDateString(today)) {
    parts.push(`기준일 ${today.replace(/-/g, ".")} (KST)`);
  }
  return parts.join(" · ");
}
