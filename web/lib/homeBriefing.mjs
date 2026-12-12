/**
 * 오늘의 국회 장부(/) 브리핑 데이터 빌더 및 지역구 의원 매칭 순수 헬퍼 (이슈 #117 / CKCZ-150).
 */
import { resolveAlternativeLink } from "./billAlternatives.mjs";
import { evaluateLegislativeNotice, getTodayKst } from "./billOpinion.mjs";
import { billHref } from "./billPartition.mjs";
import { collectSidos, parseDistrict } from "./districts.mjs";
import { DEADLINE_CANDIDATE_BUFFER } from "./liveDeadline.mjs";
import { cleanCommitteeText, cleanDistrictText } from "./memberDisplay.mjs";
import { partitionPetitions, todayKstIso } from "./petitions.mjs";
import { MIN_MEMBER_SAMPLE, participationOf } from "./voteParticipation.mjs";

export const BRIEFING_TOP_LIMIT = 5;
/**
 * 브리핑 목록의 후보 여유분.
 * 정적 빌드 뒤 날짜가 바뀌면 마감이 지난 항목이 빠지므로, 화면(limit)보다
 * 여유 있게 후보를 실어 보내 브라우저가 다시 골라도 목록이 비지 않게 한다.
 */
export const BRIEFING_DEADLINE_CANDIDATE_BUFFER = DEADLINE_CANDIDATE_BUFFER;

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

export function formatNoticeDDayLabel(daysRemaining) {
  if (daysRemaining === null || daysRemaining === undefined) return "진행 중";
  if (daysRemaining <= 0) return "오늘 마감";
  return `D-${daysRemaining}`;
}

/**
 * 마감 임박 순으로 진행 중 입법예고 TOP N을 고른다.
 */
export function selectUrgentNotices({
  bills = [],
  legislativeNotices = null,
  staticBillIds = new Set(),
  billMap = null,
  billByNoMap = null,
  referenceDate = null,
  limit = BRIEFING_TOP_LIMIT,
} = {}) {
  const refDate =
    cleanText(referenceDate) ||
    cleanText(legislativeNotices?.as_of) ||
    getTodayKst();
  const byId = legislativeNotices?.by_bill_id ?? {};
  const idLookup =
    billMap instanceof Map
      ? billMap
      : new Map((bills ?? []).filter((b) => b?.bill_id).map((b) => [b.bill_id, b]));
  const noLookup =
    billByNoMap instanceof Map
      ? billByNoMap
      : new Map((bills ?? []).filter((b) => b?.bill_no).map((b) => [b.bill_no, b]));

  const matched = [];
  const seenBillIds = new Set();
  let ongoingRawCount = 0;

  for (const notice of Object.values(byId)) {
    if (!notice) continue;
    const preCheck = evaluateLegislativeNotice(notice, null, refDate);
    if (preCheck.state !== "ongoing") continue;
    ongoingRawCount += 1;

    const bill =
      (notice.bill_id ? idLookup.get(notice.bill_id) : null) ??
      (notice.bill_no ? noLookup.get(notice.bill_no) : null);
    if (!bill?.bill_id || !bill?.bill_name || seenBillIds.has(bill.bill_id)) {
      continue;
    }

    const evaluated = evaluateLegislativeNotice(notice, bill, refDate);
    if (evaluated.state !== "ongoing") continue;

    seenBillIds.add(bill.bill_id);
    matched.push({
      bill_id: bill.bill_id,
      status: "ongoing",
      bill_name: bill.bill_name,
      proposer: cleanText(bill.proposer),
      committee: cleanText(bill.committee),
      propose_date: bill.propose_date ?? "",
      one_line_summary: cleanText(bill.one_line_summary),
      start_date: evaluated.startDate,
      end_date: evaluated.endDate,
      daysRemaining: evaluated.daysRemaining,
      dDayLabel: formatNoticeDDayLabel(evaluated.daysRemaining),
      href: billHref({
        bill_id: bill.bill_id,
        s: staticBillIds?.has?.(bill.bill_id) ? 1 : 0,
      }),
      link_url: evaluated.linkUrl,
    });
  }

  matched.sort((a, b) => {
    const aHasDays = a.daysRemaining !== null;
    const bHasDays = b.daysRemaining !== null;
    if (aHasDays !== bHasDays) return aHasDays ? -1 : 1;
    if (aHasDays && a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }
    const endCmp = (a.end_date || "9999-12-31").localeCompare(b.end_date || "9999-12-31");
    if (endCmp !== 0) return endCmp;
    const propCmp = (b.propose_date || "").localeCompare(a.propose_date || "");
    if (propCmp !== 0) return propCmp;
    return (a.bill_name || "").localeCompare(b.bill_name || "", "ko");
  });

  const reportedOngoing = Number(legislativeNotices?.counts?.ongoing);
  const totalOngoingCount =
    Number.isFinite(reportedOngoing) && reportedOngoing >= ongoingRawCount
      ? reportedOngoing
      : ongoingRawCount;

  // propose_date는 화면에 쓰지 않으므로 빼고, 브라우저 재계산용 후보를 여유 있게 남긴다.
  const serialized = matched.map(({ propose_date, ...rest }) => rest);
  const max = Math.max(0, limit);

  return {
    items: serialized.slice(0, max),
    candidates: serialized.slice(0, max + BRIEFING_DEADLINE_CANDIDATE_BUFFER),
    asOf: refDate,
    totalOngoingCount,
    matchedOngoingCount: matched.length,
  };
}

/**
 * 마감 임박 순으로 진행 중 국민동의청원 TOP N을 고른다.
 */
export function selectUrgentPetitions({
  petitionsData = null,
  referenceDate = null,
  limit = BRIEFING_TOP_LIMIT,
} = {}) {
  const refDate =
    cleanText(referenceDate) ||
    cleanText(petitionsData?.as_of_date) ||
    todayKstIso();
  const petitions = Array.isArray(petitionsData?.petitions)
    ? petitionsData.petitions
    : [];
  const { ongoing } = partitionPetitions(petitions, {
    today: refDate,
    sortBy: "deadline_asc",
  });

  const serialized = ongoing.map((p) => ({
    petit_id: p.petit_id,
    title: p.title || "",
    stage: p.stage || "",
    committee: cleanText(p.committee),
    realm: cleanText(p.realm),
    agree_count: p.agree_count,
    agree_goal: p.agree_goal,
    // 브라우저가 접속 시각(KST) 기준으로 다시 판정할 때 필요한 원천 필드.
    is_ongoing: true,
    agree_begin_date: p.agree_begin_date ?? null,
    agree_end_date: p.agree_end_date ?? null,
    ended_date: p.ended_date ?? null,
    result_label: p.result_label ?? null,
    result_date: p.result_date ?? null,
    step_label: p.step_label ?? null,
    daysLeft: p.daysLeft,
    remainingDaysLabel: p.remainingDaysLabel,
    remainingAgrees: p.remainingAgrees,
    progressPct: p.progressPct,
    linked_bills_count: Array.isArray(p.linked_bills) ? p.linked_bills.length : 0,
    href: `/petitions/${encodeURIComponent(p.petit_id)}/`,
    petition_url: p.petition_url ?? null,
  }));

  const max = Math.max(0, limit);

  return {
    items: serialized.slice(0, max),
    candidates: serialized.slice(0, max + BRIEFING_DEADLINE_CANDIDATE_BUFFER),
    asOf: refDate,
    totalOngoingCount: ongoing.length,
  };
}

/**
 * 최근 본회의 표결 TOP N을 고른다.
 */
export function selectRecentVotes({ votes = [], limit = BRIEFING_TOP_LIMIT } = {}) {
  const valid = (votes ?? []).filter((v) => v?.bill_id && v?.bill_name);
  const sorted = [...valid].sort(
    (a, b) =>
      (b.proc_dt || "").localeCompare(a.proc_dt || "") ||
      (a.bill_name || "").localeCompare(b.bill_name || "", "ko"),
  );

  return {
    items: sorted.slice(0, Math.max(0, limit)).map((v) => ({
      bill_id: v.bill_id,
      bill_name: v.bill_name,
      proc_dt: v.proc_dt ?? null,
      proc_result: cleanText(v.proc_result),
      yes_cnt: Number(v.yes_cnt ?? 0),
      no_cnt: Number(v.no_cnt ?? 0),
      abstain_cnt: Number(v.abstain_cnt ?? 0),
      absent_cnt: Number(v.absent_cnt ?? 0),
      href: `/votes/${encodeURIComponent(v.bill_id)}/`,
    })),
    totalCount: valid.length,
  };
}

function isCommitteeOrPlenaryPassed(bill) {
  const procResult = cleanText(bill?.proc_result) || "";
  const cmtResult = cleanText(bill?.cmt_proc_result) || "";
  if (/(철회|부결|폐기|만료|심사미료)/.test(procResult)) return false;
  if (procResult.includes("가결")) return true;
  if (/(철회|부결|폐기|만료|심사미료)/.test(cmtResult)) return false;
  return cmtResult.includes("가결");
}

/**
 * 최근 위원회 대안·가결 등 실질 진전 법안 TOP N을 고른다.
 */
export function selectRecentCommitteeMoves({
  bills = [],
  billAlternatives = null,
  staticBillIds = new Set(),
  billMap = null,
  limit = BRIEFING_TOP_LIMIT,
} = {}) {
  const idLookup =
    billMap instanceof Map
      ? billMap
      : new Map((bills ?? []).filter((b) => b?.bill_id).map((b) => [b.bill_id, b]));
  const itemsById = new Map();

  const substitutes = billAlternatives?.substitutes ?? {};
  for (const sub of Object.values(substitutes)) {
    const title = cleanText(sub?.display_name) || cleanText(sub?.bill_name);
    if (!sub?.bill_id || !title) continue;
    const link = resolveAlternativeLink(sub.bill_id, sub.detail_link, {
      staticIds: staticBillIds,
      knownIds: idLookup,
    });
    itemsById.set(sub.bill_id, {
      bill_id: sub.bill_id,
      title,
      committee: cleanText(sub.committee),
      date: cleanText(sub.decision_date) || "",
      statusLabel: "위원회 대안",
      reflectedCount: Array.isArray(sub.reflected) ? sub.reflected.length : 0,
      href: link.href,
      internal: link.internal,
    });
  }

  for (const bill of bills ?? []) {
    if (!bill?.bill_id || !bill?.bill_name || itemsById.has(bill.bill_id)) continue;
    if (!isCommitteeOrPlenaryPassed(bill)) continue;
    const procResult = cleanText(bill.proc_result);
    const cmtResult = cleanText(bill.cmt_proc_result);
    const date = cleanText(bill.proc_dt) || cleanText(bill.cmt_proc_dt) || "";
    itemsById.set(bill.bill_id, {
      bill_id: bill.bill_id,
      title: bill.bill_name,
      committee: cleanText(bill.committee),
      date,
      statusLabel: procResult || (cmtResult ? `위원회 ${cmtResult}` : "위원회 가결"),
      reflectedCount: 0,
      href: billHref({
        bill_id: bill.bill_id,
        s: staticBillIds?.has?.(bill.bill_id) ? 1 : 0,
      }),
      internal: true,
    });
  }

  const sorted = [...itemsById.values()].sort(
    (a, b) =>
      (b.date || "").localeCompare(a.date || "") ||
      (b.reflectedCount || 0) - (a.reflectedCount || 0) ||
      (a.title || "").localeCompare(b.title || "", "ko"),
  );

  return sorted.slice(0, Math.max(0, limit));
}

/**
 * 재직 의원(약 299명) 경량 브리핑 색인을 만든다.
 * (`mona_cd`는 링크 경로 생성에만 사용하고 UI 텍스트에 노출하지 않는다.)
 */
export function serializeMemberBriefings(members = []) {
  const active = (members ?? []).filter(
    (m) => (!m?.status || m.status === "재직") && m?.mona_cd && m?.hg_nm,
  );
  const sidos = collectSidos(active);

  return active
    .map((m) => {
      const parsed = parseDistrict(m.orig_nm, sidos);
      const participation = participationOf(m);
      const hasReliableVotes = Boolean(
        participation && participation.total >= MIN_MEMBER_SAMPLE,
      );
      return {
        id: m.mona_cd,
        name: m.hg_nm,
        party: cleanText(m.poly_nm),
        origNm: cleanDistrictText(m.orig_nm),
        district: parsed?.display ?? cleanDistrictText(m.orig_nm),
        proportional: Boolean(parsed?.proportional),
        committee: cleanCommitteeText(m.cmits),
        leadBills: Number(m.propose_counts?.["대표발의"] ?? 0),
        coBills: Number(m.propose_counts?.["공동발의"] ?? 0),
        passedBills: Number(
          (m.proposal_outcomes?.passed ?? 0) + (m.proposal_outcomes?.alternative ?? 0),
        ),
        voteRate: hasReliableVotes ? participation.rate : null,
        voteCast: participation?.cast ?? null,
        voteTotal: participation?.total ?? null,
        voteAbsent: participation?.absent ?? null,
        plenaryRate: m.attendance?.plenary?.rate ?? null,
        committeeRate: m.attendance?.committee?.rate ?? null,
      };
    })
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ko"));
}

/**
 * 브라우저 localStorage에 저장된 내 지역구(`readMyDistrict()`)와 재직 의원 목록을 매칭한다.
 */
export function resolveDistrictMemberBriefings(savedDistrict, memberBriefings = []) {
  if (!savedDistrict || !Array.isArray(memberBriefings) || memberBriefings.length === 0) {
    return [];
  }

  const targetDistrict = cleanText(savedDistrict.district);
  const targetLabel = cleanText(savedDistrict.label);
  const byDistrict = memberBriefings.filter((m) => {
    if (targetDistrict && (m.origNm === targetDistrict || m.district === targetDistrict)) {
      return true;
    }
    if (targetLabel && (m.origNm === targetLabel || m.district === targetLabel)) {
      return true;
    }
    return false;
  });
  if (byDistrict.length > 0) {
    return byDistrict;
  }

  const savedNames = Array.isArray(savedDistrict.members)
    ? savedDistrict.members.map(cleanText).filter(Boolean)
    : [];
  if (savedNames.length === 1) {
    const uniqueNameMatch = memberBriefings.filter((m) => m.name === savedNames[0]);
    if (uniqueNameMatch.length === 1) {
      return uniqueNameMatch;
    }
  }
  return [];
}

/**
 * 오늘의 국회 장부(/) 빌드 타임 전체 브리핑 데이터를 만든다.
 */
export function buildHomeBriefing({
  bills = [],
  votes = [],
  billAlternatives = null,
  legislativeNotices = null,
  petitionsData = null,
  members = [],
  staticBillIds = new Set(),
  referenceDate = null,
  limit = BRIEFING_TOP_LIMIT,
} = {}) {
  const billMap = new Map((bills ?? []).filter((b) => b?.bill_id).map((b) => [b.bill_id, b]));
  const billByNoMap = new Map(
    (bills ?? []).filter((b) => b?.bill_no).map((b) => [b.bill_no, b]),
  );

  return {
    urgentNotices: selectUrgentNotices({
      bills,
      legislativeNotices,
      staticBillIds,
      billMap,
      billByNoMap,
      referenceDate,
      limit,
    }),
    urgentPetitions: selectUrgentPetitions({
      petitionsData,
      referenceDate,
      limit,
    }),
    recentVotes: selectRecentVotes({ votes, limit }),
    recentCommitteeMoves: selectRecentCommitteeMoves({
      bills,
      billAlternatives,
      staticBillIds,
      billMap,
      limit,
    }),
    memberBriefings: serializeMemberBriefings(members),
  };
}
