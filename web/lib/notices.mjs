import {
  COMMITTEE_ALIASES,
  PAL_ONGOING_LIST_URL,
  evaluateLegislativeNotice,
  getTodayKst,
  parseIsoDateUtc,
} from "./billOpinion.mjs";
import { billHref } from "./billPartition.mjs";
import { formatProposer } from "./format.js";

export const EMPTY_NOTICES_LABEL = "진행 중인 입법예고 자료가 없습니다";

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

/**
 * 입법예고 남은 일수를 화면 표시용 D-day 라벨로 변환한다.
 */
export function formatNoticeDdayLabel(daysRemaining, ended = false) {
  if (ended) return "기간 종료";
  if (daysRemaining === null || daysRemaining === undefined) return "기간 확인 중";
  if (daysRemaining < 0) return "기간 종료";
  if (daysRemaining === 0) return "D-Day · 오늘 마감";
  return `D-${daysRemaining} · ${daysRemaining}일 남음`;
}

/**
 * 진행 중 입법예고 목록을 마감 임박순(D-day 오름차순)으로 정렬한다.
 * 마감일 미상 항목은 마감일이 확인된 항목 뒤에 배치한다.
 */
export function sortOngoingNotices(notices = []) {
  return [...(notices ?? [])].sort((a, b) => {
    const aHasDays = typeof a?.daysRemaining === "number" && Number.isFinite(a.daysRemaining);
    const bHasDays = typeof b?.daysRemaining === "number" && Number.isFinite(b.daysRemaining);
    if (aHasDays && bHasDays && a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }
    if (aHasDays !== bHasDays) {
      return aHasDays ? -1 : 1;
    }

    const aEnd = a?.end_date || "9999-12-31";
    const bEnd = b?.end_date || "9999-12-31";
    const endCmp = aEnd.localeCompare(bEnd);
    if (endCmp !== 0) return endCmp;

    const aPropose = a?.propose_date || "";
    const bPropose = b?.propose_date || "";
    const proposeCmp = bPropose.localeCompare(aPropose);
    if (proposeCmp !== 0) return proposeCmp;

    return (a?.bill_name || "").localeCompare(b?.bill_name || "", "ko");
  });
}

/**
 * `legislative-notices.json`에서 현재 진행 중인 입법예고 건만 추출하고
 * 법안 메타데이터(`bill_id`, `bill_name`, `proposer`, `committee`, `href`, `s`)와
 * 공식 `pal.assembly.go.kr` 의견 제출 URL을 결합한다.
 * 종료된 수만 건의 이력은 포함하지 않아 클라이언트 번들 비대화를 막는다.
 */
export function buildOngoingNoticeItems(
  noticesPayload,
  bills = [],
  { staticIds = null, today = null } = {},
) {
  if (!noticesPayload || typeof noticesPayload !== "object") return [];
  const byId = noticesPayload.by_bill_id;
  if (!byId || typeof byId !== "object") return [];

  const refDate =
    parseIsoDateUtc(today) !== null
      ? today
      : parseIsoDateUtc(noticesPayload.as_of) !== null
        ? noticesPayload.as_of
        : getTodayKst();

  const billById = new Map();
  const billByNo = new Map();
  for (const bill of bills ?? []) {
    if (!bill?.bill_id) continue;
    billById.set(bill.bill_id, bill);
    const bno = cleanText(bill.bill_no);
    if (bno && !billByNo.has(bno)) {
      billByNo.set(bno, bill);
    }
  }

  const items = [];
  const seenIds = new Set();

  for (const notice of Object.values(byId)) {
    if (!notice || notice.status !== "ongoing") continue;

    const noticeBillId = cleanText(notice.bill_id);
    const noticeBillNo = cleanText(notice.bill_no);
    const bill =
      (noticeBillId ? billById.get(noticeBillId) : null) ??
      (noticeBillNo ? billByNo.get(noticeBillNo) : null);

    if (!bill?.bill_id || !cleanText(bill.bill_name)) continue;
    if (seenIds.has(bill.bill_id)) continue;

    const evaluated = evaluateLegislativeNotice(notice, bill, refDate);
    if (evaluated.state !== "ongoing") continue;

    seenIds.add(bill.bill_id);
    const isStatic = staticIds instanceof Set ? staticIds.has(bill.bill_id) : Boolean(bill.s);

    items.push({
      bill_id: bill.bill_id,
      bill_no: noticeBillNo || cleanText(bill.bill_no) || null,
      bill_name: cleanText(bill.bill_name),
      proposer: cleanText(bill.proposer) || null,
      committee: cleanText(bill.committee) || null,
      propose_date: cleanText(bill.propose_date) || null,
      one_line_summary: cleanText(bill.one_line_summary) || "",
      s: isStatic ? 1 : 0,
      href: billHref({ bill_id: bill.bill_id, s: isStatic ? 1 : 0 }),
      status: "ongoing",
      start_date: evaluated.startDate,
      end_date: evaluated.endDate,
      daysRemaining: evaluated.daysRemaining,
      ddayLabel: formatNoticeDdayLabel(evaluated.daysRemaining, false),
      link_url: evaluated.linkUrl || PAL_ONGOING_LIST_URL,
    });
  }

  return sortOngoingNotices(items);
}

/**
 * 진행 중 입법예고 슬라이스를 기준일(`referenceDate`, 브라우저 KST 오늘)로 다시 판정해
 * 여전히 진행 중인 건과 기간이 지난 건을 분리한다.
 */
export function partitionNoticesByDate(notices = [], referenceDate = getTodayKst()) {
  const refDate = parseIsoDateUtc(referenceDate) !== null ? referenceDate : getTodayKst();
  const ongoing = [];
  const ended = [];

  for (const item of notices ?? []) {
    if (!item?.bill_id) continue;
    const evaluated = evaluateLegislativeNotice(
      {
        status: item.status || "ongoing",
        start_date: item.start_date,
        end_date: item.end_date,
        link_url: item.link_url,
      },
      item,
      refDate,
    );

    if (evaluated.state === "closed" || evaluated.state === "none") {
      ended.push({
        ...item,
        ended: true,
        daysRemaining: null,
        ddayLabel: formatNoticeDdayLabel(null, true),
      });
    } else {
      ongoing.push({
        ...item,
        ended: false,
        daysRemaining: evaluated.daysRemaining,
        ddayLabel: formatNoticeDdayLabel(evaluated.daysRemaining, false),
        link_url: evaluated.linkUrl || item.link_url || PAL_ONGOING_LIST_URL,
      });
    }
  }

  ended.sort((a, b) => {
    const cmp = (b.end_date || "").localeCompare(a.end_date || "");
    if (cmp !== 0) return cmp;
    return (a.bill_name || "").localeCompare(b.bill_name || "", "ko");
  });

  return {
    ongoing: sortOngoingNotices(ongoing),
    ended,
  };
}

export function extractNoticeCommitteeOptions(notices = []) {
  const set = new Set();
  for (const n of notices ?? []) {
    const c = cleanText(n?.committee);
    if (c) set.add(c);
  }
  return ["전체", ...Array.from(set).sort((a, b) => a.localeCompare(b, "ko"))];
}

export function matchesNoticeCommittee(noticeCommittee, selectedCommittee) {
  const target = cleanText(selectedCommittee);
  if (!target || target === "전체") return true;
  const current = cleanText(noticeCommittee);
  if (!current) return false;
  const alias = COMMITTEE_ALIASES[target];
  return current === target || (alias ? current === alias : false);
}

export function filterNotices(notices = [], { committee = "전체", query = "" } = {}) {
  const tokens = String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return (notices ?? []).filter((n) => {
    if (!matchesNoticeCommittee(n?.committee, committee)) return false;
    if (tokens.length > 0) {
      const hay = [
        n?.bill_name,
        n?.proposer,
        formatProposer(n?.proposer),
        n?.committee,
        n?.one_line_summary,
        n?.bill_no,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!tokens.every((token) => hay.includes(token))) return false;
    }
    return true;
  });
}
