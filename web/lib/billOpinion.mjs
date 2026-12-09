/**
 * 법안 상세 '의견 보내기' 블록 순수 로직 (이슈 #105 / CKCZ-141)
 *
 * - 입법예고 3상태 판정 (진행 중 / 종료 / 미예고) 및 기준일 기반 남은 일수 계산
 * - 소관 상임위원회 연락처·홈페이지·위원 명단 경로 매핑
 * - 대표발의 의원·의원실 확인된 연락처 연결 (미확인 값 생성·추정 금지)
 * - 법안 근거 기반 의견 메일 초안 생성 (자동 전송 없음)
 */

export const COMMITTEE_ALIASES = {
  재정경제기획위원회: "기획재정위원회",
  기획재정위원회: "재정경제기획위원회",
  기후에너지환경노동위원회: "환경노동위원회",
  환경노동위원회: "기후에너지환경노동위원회",
  성평등가족위원회: "여성가족위원회",
  여성가족위원회: "성평등가족위원회",
};

export const PAL_ONGOING_LIST_URL =
  "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/list.do?menuNo=1100026";
export const PAL_SEARCH_BILL_NO_URL =
  "https://pal.assembly.go.kr/napal/search/lgsltpaSearch/list.do?menuNo=1100025&billNo=";
export const MEMBER_DIRECTORY_URL =
  "https://www.assembly.go.kr/portal/cnts/cntsCont/dataA.do?cntsDivCd=NAAS&menuNo=600137";
export const OPINION_STANCES = ["찬성", "반대", "수정 의견", "기타"];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MEMBER_PROPOSER_RE = /^([가-힣]{2,10})의원(?:\s|$)/;

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

export function parseIsoDateUtc(value) {
  const text = cleanText(value);
  if (!text || !ISO_DATE_RE.test(text)) return null;
  const [y, m, d] = text.split("-").map((n) => Number.parseInt(n, 10));
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

export function diffIsoDays(laterIso, earlierIso) {
  const a = parseIsoDateUtc(laterIso);
  const b = parseIsoDateUtc(earlierIso);
  if (a === null || b === null) return null;
  return Math.round((a - b) / 86_400_000);
}

/**
 * KST(Asia/Seoul) 기준 YYYY-MM-DD 날짜 문자열을 반환한다.
 */
export function getTodayKst(now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  }
}

export function describeBillStage(bill) {
  const procResult = cleanText(bill?.proc_result);
  if (procResult) {
    return {
      stageLabel: procResult,
      stageGuide: `현재 단계: ${procResult} (본회의 처리 또는 종결된 의안입니다)`,
    };
  }
  if (cleanText(bill?.law_proc_dt) || cleanText(bill?.law_proc_result)) {
    return {
      stageLabel: "법제사법위원회 심사",
      stageGuide: "현재 단계: 법제사법위원회 체계·자구 심사 중",
    };
  }
  if (cleanText(bill?.cmt_proc_dt) || cleanText(bill?.cmt_proc_result)) {
    const cmtResult = cleanText(bill?.cmt_proc_result);
    return {
      stageLabel: "소관위원회 심사 완료",
      stageGuide: cmtResult
        ? `현재 단계: 소관위원회 심사 완료 (${cmtResult})`
        : "현재 단계: 소관위원회 심사 완료 (본회의 부의 대기)",
    };
  }
  const committee = cleanText(bill?.committee);
  if (cleanText(bill?.committee_dt) || committee) {
    return {
      stageLabel: "위원회 회부 · 심사 중",
      stageGuide: committee
        ? `현재 단계: ${committee} 회부 · 심사 중 (위원회 회부 후 위원장 결정으로 입법예고 여부가 정해집니다)`
        : "현재 단계: 소관위원회 회부 · 심사 중 (위원회 회부 후 입법예고 여부가 정해집니다)",
    };
  }
  return {
    stageLabel: "소관위원회 회부 전",
    stageGuide:
      "현재 단계: 발의 접수 · 소관위원회 회부 전 (위원회 회부 후 입법예고 여부가 정해집니다)",
  };
}

export function findNoticeForBill(noticesPayload, bill) {
  if (!noticesPayload || !bill) return null;
  const byId = noticesPayload.by_bill_id ?? {};
  if (bill.bill_id && byId[bill.bill_id]) {
    return byId[bill.bill_id];
  }
  const byNo = noticesPayload.by_bill_no ?? {};
  if (bill.bill_no && byNo[bill.bill_no] && byId[byNo[bill.bill_no]]) {
    return byId[byNo[bill.bill_no]];
  }
  return null;
}

/**
 * 법안의 입법예고 상태를 기준일(`referenceDate`, YYYY-MM-DD) 기준으로 평가한다.
 */
export function evaluateLegislativeNotice(notice, bill, referenceDate = null) {
  const refDate = parseIsoDateUtc(referenceDate) !== null ? referenceDate : null;
  if (!notice) {
    const stage = describeBillStage(bill);
    return {
      state: "none",
      startDate: null,
      endDate: null,
      daysRemaining: null,
      linkUrl: null,
      showSubmissionGuide: false,
      stageLabel: stage.stageLabel,
      stageGuide: stage.stageGuide,
      asOf: refDate,
    };
  }

  const startDate = parseIsoDateUtc(notice.start_date) !== null ? notice.start_date : null;
  const endDate = parseIsoDateUtc(notice.end_date) !== null ? notice.end_date : null;
  const diff = endDate && refDate ? diffIsoDays(endDate, refDate) : null;
  const isClosed = notice.status === "closed" || (diff !== null && diff < 0);

  if (isClosed) {
    return {
      state: "closed",
      startDate,
      endDate,
      daysRemaining: null,
      linkUrl: null,
      showSubmissionGuide: false,
      stageLabel: null,
      stageGuide: null,
      asOf: refDate,
    };
  }

  const linkUrl =
    cleanText(notice.link_url) ||
    (bill?.bill_no
      ? `${PAL_SEARCH_BILL_NO_URL}${encodeURIComponent(bill.bill_no)}`
      : PAL_ONGOING_LIST_URL);

  return {
    state: "ongoing",
    startDate,
    endDate,
    daysRemaining: diff !== null ? Math.max(0, diff) : null,
    linkUrl,
    showSubmissionGuide: true,
    stageLabel: null,
    stageGuide: null,
    asOf: refDate,
  };
}

/**
 * 의원의 `cmits` 쉼표 구분 문자열이 대상 위원회(개편 전후 별칭 포함)에 속하는지 판별한다.
 */
export function matchesCommittee(memberCmits, targetCommittee) {
  const target = cleanText(targetCommittee);
  if (!target) return true;
  const raw = cleanText(memberCmits);
  if (!raw) return false;
  const alias = COMMITTEE_ALIASES[target];
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return parts.some((part) => part === target || (alias && part === alias));
}

export function extractCommitteeOptions(members) {
  const set = new Set();
  for (const m of members ?? []) {
    const raw = cleanText(m?.cmits);
    if (!raw) continue;
    for (const part of raw.split(",")) {
      const name = part.trim();
      if (name) set.add(name);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, "ko"));
}

export function resolveCommitteeContact(committeeContactsPayload, committeeName) {
  const name = cleanText(committeeName);
  if (!name) return null;
  const map = committeeContactsPayload?.committees ?? {};
  const aliasName = COMMITTEE_ALIASES[name];
  const entry = map[name] ?? (aliasName ? map[aliasName] : null) ?? null;

  return {
    name,
    phone: cleanText(entry?.phone),
    phoneSourceName: cleanText(entry?.phone_source_name),
    homepage: cleanText(entry?.homepage),
    membersHref: `/members/?committee=${encodeURIComponent(name)}`,
    sourceName: cleanText(committeeContactsPayload?.source?.name) || "국회입법예고 · 국회 위원회 포털",
    sourceUrl: cleanText(committeeContactsPayload?.source?.phone_url) || PAL_ONGOING_LIST_URL,
    asOf: cleanText(committeeContactsPayload?.as_of),
  };
}

export function extractLeadProposerName(proposerText) {
  const text = cleanText(proposerText);
  if (!text) return null;
  if (text === "정부" || text.endsWith("위원장")) return null;
  const match = text.match(MEMBER_PROPOSER_RE);
  return match ? match[1] : null;
}

export function resolveLeadProposerContact(
  bill,
  { memberContacts = null, members = [], memberProposalsReverse = null } = {},
) {
  const displayProposer = cleanText(bill?.proposer);
  const leadNameFromText = extractLeadProposerName(displayProposer);
  const isGroupOrInstitutional =
    displayProposer === "정부" || (displayProposer?.endsWith("위원장") ?? false);

  let monaCd = cleanText(bill?.lead_proposer?.mona_cd);
  let hgNm = cleanText(bill?.lead_proposer?.hg_nm) || leadNameFromText;

  if (!monaCd && bill?.bill_id && memberProposalsReverse) {
    const mapped =
      memberProposalsReverse instanceof Map
        ? memberProposalsReverse.get(bill.bill_id)
        : memberProposalsReverse[bill.bill_id];
    if (cleanText(mapped)) monaCd = cleanText(mapped);
  }

  const membersList = Array.isArray(members) ? members : [];
  const contactMap = memberContacts?.members ?? {};

  // mona_cd가 없을 때는 이름이 유일하게 1명과 일치할 때만 연결한다 (동명이인 추정 금지).
  if (!monaCd && leadNameFromText) {
    const candidatePool = membersList.length
      ? membersList
      : Object.values(contactMap);
    const matched = candidatePool.filter((m) => cleanText(m?.hg_nm) === leadNameFromText);
    if (matched.length === 1 && cleanText(matched[0]?.mona_cd)) {
      monaCd = cleanText(matched[0].mona_cd);
      hgNm = cleanText(matched[0].hg_nm) || hgNm;
    }
  }

  const memberRow = monaCd
    ? membersList.find((m) => cleanText(m?.mona_cd) === monaCd) ?? null
    : null;
  const contactRow = monaCd ? contactMap[monaCd] ?? null : null;

  const tel = cleanText(contactRow?.tel ?? memberRow?.tel_no);
  const email = cleanText(contactRow?.email ?? memberRow?.e_mail);
  const homepage = cleanText(contactRow?.homepage ?? memberRow?.homepage);
  const office = cleanText(contactRow?.office ?? memberRow?.assem_addr);
  const profileUrl = cleanText(memberRow?.profile_url);
  const polyNm = cleanText(contactRow?.poly_nm ?? memberRow?.poly_nm ?? bill?.proposer_party);
  const finalName = cleanText(memberRow?.hg_nm ?? contactRow?.hg_nm ?? hgNm);

  const hasContacts = Boolean(tel || email || homepage || office);

  return {
    isInstitutional: isGroupOrInstitutional,
    displayProposer,
    monaCd,
    hgNm: finalName,
    polyNm,
    memberHref: monaCd ? `/members/${monaCd}/` : null,
    tel,
    email,
    homepage,
    office,
    hasContacts,
    fallbackUrl: profileUrl || MEMBER_DIRECTORY_URL,
    sourceName: (cleanText(memberContacts?.source?.name) || "열린국회정보 국회의원 인적사항").replace(/\s*Open API\s*/gi, " ").replace(/\s+/g, " ").trim(),
    asOf: cleanText(memberContacts?.as_of),
  };
}

export function summarizeVoteEvidence(bill, votes, alternative = null) {
  if (!bill || !votes) return null;
  const voteMap =
    votes instanceof Map
      ? votes
      : new Map((Array.isArray(votes) ? votes : []).map((v) => [v.bill_id, v]));

  const direct = bill.bill_id ? voteMap.get(bill.bill_id) : null;
  const altId = alternative?.reflectedIn?.alt_bill_id ?? null;
  const altVote = !direct && altId ? voteMap.get(altId) : null;
  const chosen = direct || altVote;
  if (!chosen) return null;

  return {
    yes: chosen.yes_cnt ?? 0,
    no: chosen.no_cnt ?? 0,
    abstain: chosen.abstain_cnt ?? 0,
    absent: chosen.absent_cnt ?? 0,
    total: chosen.total_cnt ?? 0,
    procResult: cleanText(chosen.proc_result),
    voteDate: cleanText(chosen.vote_date ?? chosen.proc_dt),
    isAlternativeVote: Boolean(altVote),
  };
}

export function buildMemberProposalsReverseMap(memberProposals) {
  const reverse = new Map();
  if (!memberProposals || typeof memberProposals !== "object") return reverse;
  for (const [monaCd, billIds] of Object.entries(memberProposals)) {
    if (!Array.isArray(billIds)) continue;
    for (const billId of billIds) {
      if (billId && !reverse.has(billId)) {
        reverse.set(billId, monaCd);
      }
    }
  }
  return reverse;
}

export function buildBillOpinionContext(
  bill,
  {
    noticesPayload = null,
    committeeContactsPayload = null,
    memberContactsPayload = null,
    members = [],
    memberProposalsReverse = null,
    votes = null,
    alternative = null,
  } = {},
  referenceDate = null,
) {
  const noticeRaw = findNoticeForBill(noticesPayload, bill);
  const asOf = cleanText(referenceDate) || cleanText(noticesPayload?.as_of) || null;
  return {
    asOf,
    noticeRaw,
    notice: evaluateLegislativeNotice(noticeRaw, bill, asOf),
    committee: resolveCommitteeContact(committeeContactsPayload, bill?.committee),
    proposer: resolveLeadProposerContact(bill, {
      memberContacts: memberContactsPayload,
      members,
      memberProposalsReverse,
    }),
    voteSummary: summarizeVoteEvidence(bill, votes, alternative),
  };
}

export function buildOpinionDraft({
  bill,
  stance = "찬성",
  userOpinion = "",
  authorName = "",
  voteSummary = null,
  statusLabel = "",
} = {}) {
  const billName = cleanText(bill?.bill_name) || "해당 법률안";
  const billNo = cleanText(bill?.bill_no);
  const proposer = cleanText(bill?.proposer);
  const proposeDate = cleanText(bill?.propose_date);
  const committee = cleanText(bill?.committee);
  const chosenStance = cleanText(stance) || "의견";
  const trimmedOpinion = String(userOpinion ?? "").trim();
  const trimmedAuthor = String(authorName ?? "").trim();

  const subject = `[법안 의견 · ${chosenStance}] ${billName}${billNo ? ` (의안번호 ${billNo})` : ""}`;

  const basisLines = [
    `- 의안명: ${billName}${billNo ? ` (의안번호 ${billNo})` : ""}`,
    proposer || proposeDate
      ? `- 발의: ${[proposer, proposeDate ? `${proposeDate} 발의` : null].filter(Boolean).join(" · ")}`
      : null,
    committee ? `- 소관위원회: ${committee}` : null,
    statusLabel ? `- 처리 상태: ${statusLabel}` : null,
    voteSummary
      ? `- 관련 본회의 표결${voteSummary.isAlternativeVote ? "(반영 대안)" : ""}: 찬성 ${voteSummary.yes} · 반대 ${voteSummary.no} · 기권 ${voteSummary.abstain} (총 ${voteSummary.total}인${voteSummary.voteDate ? `, ${voteSummary.voteDate}` : ""})`
      : null,
  ].filter(Boolean);

  const opinionSection = trimmedOpinion || "(여기에 구체적인 의견과 이유를 작성해 주세요.)";
  const closing = trimmedAuthor ? `\n\n작성자: ${trimmedAuthor} 드림` : "";

  const body = [
    `안녕하세요. 「${billName}」에 대해 ${chosenStance} 의견을 전달드립니다.`,
    "",
    "[법안 기본 정보]",
    ...basisLines,
    "",
    `[의견 (${chosenStance})]`,
    opinionSection,
  ].join("\n") + closing;

  return {
    subject,
    body,
    fullText: `제목: ${subject}\n\n${body}`,
  };
}

/**
 * `legislative-notices.json`에서 진행 중인 예고만 추려 경량 JSON을 만든다.
 * 종료된 과거 예고(수만 건)를 빼서 클라이언트 부담을 최소화한다.
 */
export function buildOngoingNoticesIndex(noticesPayload) {
  const asOf =
    typeof noticesPayload?.as_of === "string" && noticesPayload.as_of.trim()
      ? noticesPayload.as_of.trim()
      : null;
  const rawById = noticesPayload?.by_bill_id ?? {};
  const byBillId = {};

  for (const [billId, entry] of Object.entries(rawById)) {
    if (!billId || !entry || entry.status !== "ongoing") continue;
    const endDate =
      typeof entry.end_date === "string" && entry.end_date.trim()
        ? entry.end_date.trim()
        : null;
    if (asOf && endDate && endDate < asOf) continue;
    byBillId[billId] = {
      bill_no: entry.bill_no ?? null,
      start_date:
        typeof entry.start_date === "string" && entry.start_date.trim()
          ? entry.start_date.trim()
          : null,
      end_date: endDate,
    };
  }

  return {
    as_of: asOf,
    by_bill_id: byBillId,
  };
}
