/**
 * 의원 상세의 주요 대표발의 선별·링크 보강 및 3축 주제 순위 계산 (순수 함수).
 */
import { procStatusGroup } from "./billStatus.mjs";
import { billHref } from "./billPartition.mjs";
import { resolveMergedIntoSummary } from "./billAlternatives.mjs";
import { share } from "./seminars.mjs";
import { OTHER_TOPIC, TOPIC_ORDER } from "./topicTags.mjs";

const STATUS_PRIORITY = {
  passed: 0,
  alternative: 1,
  pending: 2,
  withdrawn: 3,
  rejected: 3,
};

/** 처리 상태 그룹에 따른 우선순위 (작을수록 주요 법안). */
export function proposalPriority(procResult) {
  const key = procStatusGroup(procResult).key;
  return STATUS_PRIORITY[key] ?? 3;
}

/**
 * 의원별 법안 정렬 기준:
 * 1) 가결 > 대안반영 > 계류 > 철회·폐기·부결
 * 2) 한 줄 요약 보유 우선
 * 3) 처리일(또는 발의일) 내림차순
 * 4) 발의일 내림차순
 * 5) bill_id 내림차순
 */
export function compareMemberBills(a, b) {
  const priDiff = proposalPriority(a?.proc_result) - proposalPriority(b?.proc_result);
  if (priDiff !== 0) return priDiff;

  const summaryDiff = (b?.one_line_summary ? 1 : 0) - (a?.one_line_summary ? 1 : 0);
  if (summaryDiff !== 0) return summaryDiff;

  const dateA = String(a?.proc_dt || a?.propose_date || a?.propose_dt || "");
  const dateB = String(b?.proc_dt || b?.propose_date || b?.propose_dt || "");
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const propA = String(a?.propose_date || a?.propose_dt || "");
  const propB = String(b?.propose_date || b?.propose_dt || "");
  if (propA !== propB) return propB.localeCompare(propA);

  return String(b?.bill_id || "").localeCompare(String(a?.bill_id || ""));
}

/** 주제별 드릴다운에 표시할 대표 법안 최대 limit건 선별. */
export function selectTopicBills(bills = [], limit = 3) {
  if (!Array.isArray(bills) || limit <= 0) return [];
  return [...bills].sort(compareMemberBills).slice(0, limit);
}

/** 대표발의 중 본회의 가결·위원회 대안반영 법안 최대 limit건 선별. */
export function selectKeyProposals(bills = [], limit = 5) {
  if (!Array.isArray(bills) || limit <= 0) return [];
  return bills
    .filter((bill) => {
      const key = procStatusGroup(bill?.proc_result).key;
      return key === "passed" || key === "alternative";
    })
    .sort(compareMemberBills)
    .slice(0, limit);
}

/** 전체 대표발의의 가결·대안반영 건수 집계. */
export function countProposalOutcomes(bills = []) {
  let passed = 0;
  let alternative = 0;
  for (const bill of bills ?? []) {
    const key = procStatusGroup(bill?.proc_result).key;
    if (key === "passed") passed += 1;
    else if (key === "alternative") alternative += 1;
  }
  return { passed, alternative };
}

/**
 * 의원 대표발의 항목에 analyzed_bills(`billMap`) 한 줄 요약과 이동 링크를 결합한다.
 * 정적/동적 내부 법안 페이지(`/bills/[id]/` 또는 `/bills/view/?id=...`)를 우선 쓰고,
 * 미요약 의안은 국회 의안정보시스템(`detail_link`)으로 폴백한다.
 */
export function enrichMemberProposal(
  proposal,
  billMap = null,
  staticBillIds = null,
  billAlternatives = null,
) {
  if (!proposal) return null;
  const billId = proposal.bill_id ?? null;
  const analyzed = billId && billMap ? billMap.get(billId) ?? null : null;
  const resolvedId = billId ?? analyzed?.bill_id ?? null;

  let href = null;
  let isInternal = false;
  if (analyzed?.bill_id) {
    href = billHref({
      bill_id: analyzed.bill_id,
      s: Boolean(staticBillIds && staticBillIds.has(analyzed.bill_id)),
    });
    isInternal = true;
  } else if (proposal.detail_link) {
    href = proposal.detail_link;
  }

  const merged_into = resolveMergedIntoSummary(resolvedId, billAlternatives, {
    billMap,
    staticBillIds,
  });

  return {
    bill_id: resolvedId,
    bill_name: proposal.bill_name || analyzed?.bill_name || "",
    propose_dt: proposal.propose_dt || analyzed?.propose_date || "",
    proc_result: proposal.proc_result || analyzed?.proc_result || null,
    proc_dt: proposal.proc_dt || analyzed?.proc_dt || null,
    one_line_summary: proposal.one_line_summary || analyzed?.one_line_summary || null,
    href,
    isInternal,
    merged_into,
  };
}

/**
 * 의원 1명의 대표발의·주최 세미나·발언 3축을 각각 0~100%로 정규화해
 * 합산 비중 순으로 주제를 정렬한다.
 */
export function rankMemberTopics(data, { limit = 7, topLimit = 3 } = {}) {
  if (!data) return { rows: [], main: [], rest: [], topTopics: [] };

  const proposalTotal = data.proposals?.total ?? 0;
  const seminarTotal = data.seminars?.total ?? 0;
  const speech = data.speeches ?? null;
  const speechChars = speech?.tagged_chars ?? 0;

  const topicIds = new Set([
    ...Object.keys(data.proposals?.by_topic ?? {}),
    ...Object.keys(data.seminars?.by_topic ?? {}),
    ...Object.keys(speech?.by_topic ?? {}),
  ]);

  const rows = TOPIC_ORDER.filter((id) => topicIds.has(id))
    .map((id) => ({
      id,
      proposalCount: data.proposals?.by_topic?.[id] ?? 0,
      seminarCount: data.seminars?.by_topic?.[id] ?? 0,
      speechCount: speech?.by_topic?.[id]?.n ?? 0,
      speechCharCount: speech?.by_topic?.[id]?.chars ?? 0,
    }))
    .map((row) => ({
      ...row,
      score:
        (share(row.proposalCount, proposalTotal) ?? 0) +
        (share(row.seminarCount, seminarTotal) ?? 0) +
        (share(row.speechCharCount, speechChars) ?? 0),
    }))
    .filter((row) => row.proposalCount + row.seminarCount + row.speechCount > 0)
    .sort((a, b) => b.score - a.score || TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id));

  const main = rows.filter((row) => row.id !== OTHER_TOPIC.id).slice(0, limit);
  const rest = rows.filter((row) => !main.some((item) => item.id === row.id));
  const topTopics = main.slice(0, topLimit);

  return { rows, main, rest, topTopics };
}
