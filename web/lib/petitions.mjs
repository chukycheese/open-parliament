export const AGREE_GOAL = 50000;
export const RESULT_PENDING_LABEL = "결과 확인 중";
export const EMPTY_DATA_LABEL = "자료 없음";
export const STAGE_OPTIONS = ["전체", "성립 전", "성립 후"];
export const SORT_OPTIONS = [
  { value: "deadline_asc", label: "마감 임박순" },
  { value: "agrees_desc", label: "동의 많은 순" },
  { value: "recent_desc", label: "최근 등록순" },
];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function todayKstIso(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function parseIsoDateUtcMs(isoDate) {
  if (!isoDate || typeof isoDate !== "string") return null;
  const trimmed = isoDate.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 남은 동의 수 계산식: max(0, 50000 - 현재 동의 수)
 * (기간 종료 청원은 호출부에서 null 처리해 계속 세지 않는다.)
 */
export function remainingAgrees(agreeCount, goal = AGREE_GOAL) {
  const count = Math.max(0, Number(agreeCount) || 0);
  const target = Math.max(0, Number(goal) || AGREE_GOAL);
  return Math.max(0, target - count);
}

export function agreeProgressPct(agreeCount, goal = AGREE_GOAL) {
  const count = Math.max(0, Number(agreeCount) || 0);
  const target = Math.max(1, Number(goal) || AGREE_GOAL);
  return Math.min(100, Math.round((count / target) * 1000) / 10);
}

export function isPetitionEnded(petition, today = todayKstIso()) {
  if (!petition) return true;
  if (!petition.is_ongoing) return true;
  if (petition.agree_end_date && today && petition.agree_end_date < today) {
    return true;
  }
  return false;
}

export function remainingDays(deadlineDate, today = todayKstIso()) {
  const endMs = parseIsoDateUtcMs(deadlineDate);
  const todayMs = parseIsoDateUtcMs(today);
  if (endMs === null || todayMs === null) return null;
  return Math.floor((endMs - todayMs) / MS_PER_DAY);
}

export function formatRemainingDaysLabel(daysLeft, ended) {
  if (ended) return "기간 종료";
  if (daysLeft === null || daysLeft === undefined) return "마감일 미상";
  if (daysLeft < 0) return "기간 종료";
  if (daysLeft === 0) return "오늘 마감";
  return `${daysLeft}일 남음`;
}

export function resolveResultDisplay(petition, ended) {
  const rawLabel = petition?.result_label ? String(petition.result_label).trim() : "";
  if (rawLabel) {
    return {
      label: rawLabel,
      date: petition?.result_date ?? null,
      isPending: false,
      tone: resultTone(rawLabel),
    };
  }
  if (ended) {
    return {
      label: RESULT_PENDING_LABEL,
      date: null,
      isPending: true,
      tone: "pending",
    };
  }
  const step = petition?.step_label ? String(petition.step_label).trim() : "";
  return {
    label: step || "동의 진행 중",
    date: null,
    isPending: false,
    tone: "ongoing",
  };
}

export function resultTone(label) {
  const text = String(label || "");
  if (!text || text === RESULT_PENDING_LABEL) return "pending";
  if (text.includes("채택")) return "adopted";
  if (text.includes("대안")) return "alternative";
  if (text.includes("불부의") || text.includes("폐기") || text.includes("철회") || text.includes("불수리")) {
    return "closed";
  }
  if (text.includes("심사") || text.includes("접수") || text.includes("진행")) {
    return "review";
  }
  return "pending";
}

export function decoratePetition(petition, today = todayKstIso()) {
  const ended = isPetitionEnded(petition, today);
  const agreeCount = Math.max(0, Number(petition?.agree_count) || 0);
  const goal = Math.max(1, Number(petition?.agree_goal) || AGREE_GOAL);
  const daysLeft = ended ? null : remainingDays(petition?.agree_end_date, today);
  const remAgrees = ended ? null : remainingAgrees(agreeCount, goal);
  const progressPct = agreeProgressPct(agreeCount, goal);
  const resultDisplay = resolveResultDisplay(petition, ended);

  return {
    ...petition,
    agree_count: agreeCount,
    agree_goal: goal,
    ended,
    daysLeft,
    remainingDaysLabel: formatRemainingDaysLabel(daysLeft, ended),
    remainingAgrees: remAgrees,
    progressPct,
    resultDisplay,
  };
}

export function sortPetitions(petitions, sortBy = "deadline_asc") {
  const list = [...(petitions ?? [])];
  if (sortBy === "agrees_desc") {
    return list.sort((a, b) => {
      const diff = (b.agree_count ?? 0) - (a.agree_count ?? 0);
      if (diff !== 0) return diff;
      return (a.agree_end_date || "9999-12-31").localeCompare(b.agree_end_date || "9999-12-31");
    });
  }
  if (sortBy === "recent_desc") {
    return list.sort((a, b) => {
      const aDt = a.agree_begin_date || a.registered_date || "";
      const bDt = b.agree_begin_date || b.registered_date || "";
      return bDt.localeCompare(aDt);
    });
  }
  // 기본값: 마감 임박순
  return list.sort((a, b) => {
    const aEnd = a.agree_end_date || "9999-12-31";
    const bEnd = b.agree_end_date || "9999-12-31";
    const cmp = aEnd.localeCompare(bEnd);
    if (cmp !== 0) return cmp;
    return (b.agree_count ?? 0) - (a.agree_count ?? 0);
  });
}

export function sortEndedPetitions(petitions) {
  return [...(petitions ?? [])].sort((a, b) => {
    const aDt = a.result_date || a.ended_date || a.referred_date || a.agree_end_date || "";
    const bDt = b.result_date || b.ended_date || b.referred_date || b.agree_end_date || "";
    const cmp = bDt.localeCompare(aDt);
    if (cmp !== 0) return cmp;
    return (a.title || "").localeCompare(b.title || "", "ko");
  });
}

export function partitionPetitions(petitions, { today = todayKstIso(), sortBy = "deadline_asc" } = {}) {
  const decorated = (petitions ?? []).map((p) => decoratePetition(p, today));
  const ongoing = sortPetitions(
    decorated.filter((p) => !p.ended),
    sortBy,
  );
  const ended = sortEndedPetitions(decorated.filter((p) => p.ended));
  return { ongoing, ended };
}

export function extractCommitteeOptions(petitions) {
  const set = new Set();
  for (const p of petitions ?? []) {
    if (p?.committee) set.add(p.committee);
  }
  return ["전체", ...Array.from(set).sort((a, b) => a.localeCompare(b, "ko"))];
}

export function filterPetitions(
  petitions,
  { stage = "전체", committee = "전체", query = "" } = {},
) {
  const needle = String(query || "").trim().toLowerCase();
  return (petitions ?? []).filter((p) => {
    if (stage !== "전체" && p.stage !== stage) return false;
    if (committee !== "전체" && p.committee !== committee) return false;
    if (needle) {
      const hay = [p.title, p.summary, p.realm, p.committee, p.result_label]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

function cleanWs(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function makeSnippet(text, start, end, radius = 28) {
  const s = Math.max(0, start - radius);
  const e = Math.min(text.length, end + radius);
  let snippet = cleanWs(text.slice(s, e));
  if (s > 0) snippet = `…${snippet}`;
  if (e < text.length) snippet = `${snippet}…`;
  return snippet;
}

/**
 * 순수 근거 기반 법안 연결 (추정/유사도 매칭 금지).
 * 명시적 의안번호(`의안번호 22xxxxx`, `제22xxxxx호`) 또는 정확한 법률안명(`...법률안`)만 연결한다.
 */
export function matchPetitionBillsStrict(sourceText, bills = []) {
  const text = String(sourceText || "");
  if (!text.trim() || !Array.isArray(bills) || bills.length === 0) return [];

  const byNo = new Map();
  const byName = new Map();
  for (const bill of bills) {
    if (!bill?.bill_id || !bill?.bill_name) continue;
    const bno = String(bill.bill_no || "").trim();
    const bname = cleanWs(bill.bill_name);
    if (bno && !byNo.has(bno)) byNo.set(bno, bill);
    if (!byName.has(bname)) byName.set(bname, []);
    byName.get(bname).push(bill);
  }

  const linked = [];
  const seenIds = new Set();
  const linkedNames = new Set();

  const clauseRe = /(?:의안\s*번호\s*[:：]?\s*|의안\s*제\s*)([0-9제호,\s·및/]+)|제\s*(22\d{5})\s*호/g;
  const tokenRe = /(22\d{5})/g;
  for (const m of text.matchAll(clauseRe)) {
    const tokens = [];
    if (m[2]) {
      tokens.push([m[2], m.index, m.index + m[0].length]);
    } else if (m[1]) {
      const base = m.index + m[0].indexOf(m[1]);
      for (const tm of m[1].matchAll(tokenRe)) {
        tokens.push([tm[1], base + tm.index, base + tm.index + tm[0].length]);
      }
    }
    for (const [bno, s, e] of tokens) {
      const bill = byNo.get(bno);
      if (!bill || seenIds.has(bill.bill_id)) continue;
      const bname = cleanWs(bill.bill_name);
      seenIds.add(bill.bill_id);
      if (bname) linkedNames.add(bname);
      linked.push({
        bill_id: bill.bill_id,
        bill_no: bno,
        bill_name: bname,
        match_type: "bill_no",
        matched_text: `의안번호 ${bno}`,
        evidence_snippet: makeSnippet(text, s, e),
      });
    }
  }

  const quotedLawRe = /「([^」]{2,80}?법률안)」/g;
  const bareLawRe = /([가-힣A-Za-z0-9·]{2,60}(?:\s+[가-힣A-Za-z0-9·]{1,20}){0,6}법률안)/g;
  const candidates = [];
  for (const m of text.matchAll(quotedLawRe)) {
    candidates.push([cleanWs(m[1]), m.index, m.index + m[0].length]);
  }
  for (const m of text.matchAll(bareLawRe)) {
    candidates.push([cleanWs(m[1]), m.index, m.index + m[0].length]);
  }

  const compactText = text.replace(/\s+/g, "");
  for (const [candName, s, e] of candidates) {
    if (!candName || linkedNames.has(candName)) continue;
    const matches = byName.get(candName);
    if (!matches || matches.length === 0) continue;
    let chosen = matches;
    if (matches.length > 1) {
      chosen = matches.filter((b) => {
        const lead = String(b.proposer || "").match(/^([가-힣]{2,10})의원/)?.[1];
        return Boolean(lead && compactText.includes(lead));
      });
    }
    if (chosen.length === 0) continue;
    for (const bill of chosen) {
      if (seenIds.has(bill.bill_id)) continue;
      seenIds.add(bill.bill_id);
      linkedNames.add(candName);
      linked.push({
        bill_id: bill.bill_id,
        bill_no: String(bill.bill_no || "").trim() || null,
        bill_name: cleanWs(bill.bill_name),
        match_type: "bill_name",
        matched_text: candName,
        evidence_snippet: makeSnippet(text, s, e),
      });
    }
  }

  return linked;
}

export function buildBillPetitionsIndex(petitions) {
  const byBillId = {};
  for (const pet of petitions ?? []) {
    for (const link of pet?.linked_bills ?? []) {
      if (!link?.bill_id) continue;
      if (!byBillId[link.bill_id]) byBillId[link.bill_id] = [];
      byBillId[link.bill_id].push({
        petit_id: pet.petit_id,
        title: pet.title,
        stage: pet.stage,
        is_ongoing: Boolean(pet.is_ongoing),
        agree_count: pet.agree_count ?? 0,
        agree_goal: pet.agree_goal ?? AGREE_GOAL,
        agree_begin_date: pet.agree_begin_date ?? null,
        agree_end_date: pet.agree_end_date ?? null,
        ended_date: pet.ended_date ?? null,
        committee: pet.committee ?? null,
        result_label: pet.result_label ?? null,
        result_date: pet.result_date ?? null,
        step_label: pet.step_label ?? null,
        petition_url: pet.petition_url ?? null,
        match_type: link.match_type ?? "bill_name",
        matched_text: link.matched_text ?? "",
        evidence_snippet: link.evidence_snippet ?? "",
      });
    }
  }
  return byBillId;
}

export function findPetitionsForBill(petitions, billId, today = todayKstIso()) {
  if (!billId) return [];
  const index = buildBillPetitionsIndex(petitions);
  const rawList = index[billId] ?? [];
  return rawList
    .map((item) => decoratePetition(item, today))
    .sort((a, b) => {
      if (a.ended !== b.ended) return a.ended ? 1 : -1;
      if (!a.ended) {
        return (a.agree_end_date || "9999-12-31").localeCompare(b.agree_end_date || "9999-12-31");
      }
      return (b.result_date || b.ended_date || "").localeCompare(a.result_date || a.ended_date || "");
    });
}
