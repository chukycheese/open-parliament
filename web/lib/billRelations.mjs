/**
 * 법안 간 관계 인덱스(사전 계산 인접 리스트) 및 1-hop SVG 관계도 레이아웃 (#155, #157).
 *
 * LLM·GraphDB 없이 빌드 타임 결정적 규칙과 역색인(O(N))만으로 4종 관계를 계산한다:
 *  1. same_law   : 같은 모법(기본 법률) 개정안
 *  2. similar    : 제정법·특별법 등 비(非)동일모법 법안 간 제목 키워드·태그·위원회 유사 경쟁안
 *  3. package    : 같은 대표발의자 + 같은 발의일 동시 발의 패키지
 *  4. cited_laws : 조문·요약에 인용된 타 법률(「...법」)
 *
 * `bill-relations.json`은 중복을 줄이기 위해 `nodes`(법안당 1회) + `by_bill`(ID 참조)로 저장하며,
 * `hydrateBillRelations(index, billId)`가 화면용 이웃 목록으로 복원한다.
 */
import { billHref, resolveProposerParty } from "./billPartition.mjs";

const AMENDMENT_SUFFIX_RE =
  /\s*(?:일부개정법률안|전부개정법률안|폐지법률안|개정법률안)(?:\([^)]*\))?$/;
const TRAILING_PAREN_RE = /\s*\([^)]*\)$/;
const LAW_CITATION_RE =
  /[「『]([가-힣0-9·\s]{2,28}(?:법|기본법|특별법|특례법))[」』]/g;
const LEAD_PROPOSER_RE = /^([가-힣]{2,6}?)(?:\s*의원|[ㆍ·])/;

const TITLE_STOPWORDS = new Set([
  "일부개정법률안",
  "전부개정법률안",
  "폐지법률안",
  "개정법률안",
  "특별법안",
  "특례법안",
  "특별법",
  "특례법",
  "기본법안",
  "기본법",
  "법률안",
  "법안",
  "법률",
  "지정",
  "운영",
  "지원",
  "촉진",
  "강화",
  "관한",
  "위한",
  "특례",
  "육성",
  "개정",
  "설치",
  "관리",
  "조성",
  "활성화",
  "보장",
  "방지",
  "개선",
  "규제",
  "처벌",
  "대안",
]);

function cleanWs(value) {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim();
}

function truncateText(value, maxChars = 75) {
  const s = cleanWs(value);
  if (!s || s.length <= maxChars) return s;
  return `${s.slice(0, maxChars).trimEnd()}…`;
}

/**
 * 개정·폐지 법률안 제목에서 모법(기본 법률명)을 추출한다.
 * 제정법·특별법 등 개정 접미사가 없으면 null.
 */
export function extractBaseLawName(billName) {
  const name = cleanWs(billName);
  if (!name || !AMENDMENT_SUFFIX_RE.test(name)) return null;
  const base = cleanWs(name.replace(AMENDMENT_SUFFIX_RE, ""));
  return base.length >= 2 ? base : null;
}

/**
 * 발의자 문자열에서 대표발의 의원 성명 키를 추출한다 (정부·위원장은 null).
 */
export function extractLeadProposerKey(proposerText) {
  const text = cleanWs(proposerText);
  if (!text || text === "정부" || text.endsWith("위원장")) return null;
  const match = text.match(LEAD_PROPOSER_RE);
  return match ? match[1] : null;
}

/**
 * 요약·핵심 조문 텍스트에서 인용된 타 법률(「...법」) 이름을 추출한다.
 */
export function extractCitedLaws(bill, ownBaseLaw = null, maxCited = 8) {
  const parts = [
    bill?.one_line_summary,
    ...(Array.isArray(bill?.key_points) ? bill.key_points : []),
    bill?.issues_and_debates,
    ...(Array.isArray(bill?.key_articles)
      ? bill.key_articles.map((a) => `${a?.title || ""} ${a?.text || ""}`)
      : []),
  ];
  const blob = parts.filter(Boolean).join(" ");
  if (!blob) return [];

  const found = [];
  const seen = new Set();
  LAW_CITATION_RE.lastIndex = 0;
  let match;
  while ((match = LAW_CITATION_RE.exec(blob)) !== null) {
    const law = cleanWs(match[1]);
    if (!law || law === ownBaseLaw || seen.has(law)) continue;
    seen.add(law);
    found.push(law);
    if (found.length >= maxCited) break;
  }
  return found;
}

function stripKoreanParticle(token) {
  if (token.length >= 3 && /[을를의에와과로]$/.test(token)) {
    return token.slice(0, -1);
  }
  return token;
}

/**
 * 제목 키워드·합성어 3글자 n-gram·태그를 추출해 유사·경쟁안 매칭에 쓴다.
 */
export function extractTitleTerms(bill) {
  const rawTitle = cleanWs(bill?.bill_name).replace(TRAILING_PAREN_RE, "");
  const tokens = rawTitle
    .replace(/[·ㆍ,()「」『』\[\]/]/g, " ")
    .split(/\s+/)
    .map((t) => stripKoreanParticle(t.trim()))
    .filter((t) => t.length >= 2 && !TITLE_STOPWORDS.has(t));

  const termWeights = new Map();
  const displayLabels = new Map();

  for (const tok of tokens) {
    const cleanTok = tok.replace(/(?:법률안|특별법안|특례법안|법안|특별법|특례법)$/, "");
    const effective = cleanTok.length >= 2 ? cleanTok : tok;
    if (effective.length < 2 || TITLE_STOPWORDS.has(effective)) continue;

    if (!termWeights.has(effective)) {
      termWeights.set(effective, 1.0);
      displayLabels.set(effective, effective);
    }

    if (/^[가-힣]{4,}$/.test(effective)) {
      for (let i = 0; i <= effective.length - 3; i += 1) {
        const gram = `g:${effective.slice(i, i + 3)}`;
        if (!termWeights.has(gram)) {
          termWeights.set(gram, 0.55);
          displayLabels.set(gram, effective.slice(i, i + 3));
        }
      }
    }
  }

  for (const rawTag of Array.isArray(bill?.tags) ? bill.tags : []) {
    const tag = cleanWs(rawTag).replace(/^#/, "");
    if (tag.length >= 2 && !TITLE_STOPWORDS.has(tag) && !termWeights.has(tag)) {
      termWeights.set(tag, 0.75);
      displayLabels.set(tag, tag);
    }
  }

  return { termWeights, displayLabels };
}

function toCompactNode(bill, { staticIds = null, partyLookup = null } = {}) {
  const party =
    bill?.proposer_party ??
    (partyLookup ? resolveProposerParty(bill, partyLookup) : null);
  const summary = truncateText(bill.one_line_summary, 75);
  return {
    bill_id: bill.bill_id,
    ...(bill.bill_no ? { bill_no: bill.bill_no } : {}),
    bill_name: bill.bill_name ?? "",
    ...(bill.proposer ? { proposer: bill.proposer } : {}),
    ...(party ? { proposer_party: party } : {}),
    ...(bill.propose_date ? { propose_date: bill.propose_date } : {}),
    ...(bill.proc_result ? { proc_result: bill.proc_result } : {}),
    ...(summary ? { one_line_summary: summary } : {}),
    ...(staticIds?.has?.(bill.bill_id) ? { s: 1 } : {}),
  };
}

function expandNode(node, extra = {}) {
  if (!node) return null;
  return {
    bill_id: node.bill_id,
    bill_no: node.bill_no ?? null,
    bill_name: node.bill_name ?? "",
    proposer: node.proposer ?? "",
    proposer_party: node.proposer_party ?? null,
    propose_date: node.propose_date ?? "",
    proc_result: node.proc_result ?? null,
    one_line_summary: node.one_line_summary ?? "",
    href: billHref({ bill_id: node.bill_id, s: node.s ? 1 : 0 }),
    ...extra,
  };
}

function compareBillsNewestFirst(a, b) {
  return (
    (b.propose_date || "").localeCompare(a.propose_date || "") ||
    (a.bill_id || "").localeCompare(b.bill_id || "")
  );
}

/**
 * 전체 법안 목록으로부터 빌드 타임 관계 인접 리스트(bill-relations.json)를 생성한다.
 */
export function buildBillRelationsIndex(
  bills = [],
  {
    staticIds = null,
    partyLookup = null,
    maxSameLaw = 5,
    maxSimilar = 4,
    maxPackage = 5,
    maxCited = 8,
  } = {},
) {
  const validBills = (bills ?? []).filter((b) => b?.bill_id);
  const byId = new Map();
  const baseLawMap = new Map();
  const packageMap = new Map();
  const baseLawGroups = new Map();
  const rawCitedByBill = new Map();
  const citedFrequency = new Map();

  const billFeatures = new Map();
  const termPosting = new Map();

  for (const bill of validBills) {
    byId.set(bill.bill_id, bill);

    const baseLaw = extractBaseLawName(bill.bill_name);
    if (baseLaw) {
      baseLawMap.set(bill.bill_id, baseLaw);
      if (!baseLawGroups.has(baseLaw)) baseLawGroups.set(baseLaw, []);
      baseLawGroups.get(baseLaw).push(bill);
    }

    const lead = extractLeadProposerKey(bill.proposer);
    const propDate = cleanWs(bill.propose_date);
    if (lead && propDate) {
      const pkgKey = `${lead}|${propDate}`;
      if (!packageMap.has(pkgKey)) packageMap.set(pkgKey, []);
      packageMap.get(pkgKey).push(bill);
    }

    const cited = extractCitedLaws(bill, baseLaw, maxCited);
    if (cited.length > 0) {
      rawCitedByBill.set(bill.bill_id, cited);
      for (const law of cited) {
        citedFrequency.set(law, (citedFrequency.get(law) ?? 0) + 1);
      }
    }

    const features = extractTitleTerms(bill);
    billFeatures.set(bill.bill_id, features);
    for (const term of features.termWeights.keys()) {
      if (!termPosting.has(term)) termPosting.set(term, []);
      termPosting.get(term).push(bill.bill_id);
    }
  }

  for (const group of baseLawGroups.values()) {
    group.sort(compareBillsNewestFirst);
  }
  for (const pkg of packageMap.values()) {
    pkg.sort((a, b) => (a.bill_name || "").localeCompare(b.bill_name || "", "ko"));
  }

  const totalCount = validBills.length;
  const maxDf = Math.max(80, Math.floor(totalCount * 0.05));
  const billIdfNorm = new Map();
  for (const bill of validBills) {
    const { termWeights } = billFeatures.get(bill.bill_id);
    let normSq = 0;
    for (const [term, w] of termWeights.entries()) {
      const df = termPosting.get(term)?.length ?? 0;
      if (df < 2 || df > maxDf) continue;
      const idf = Math.log(1 + totalCount / df);
      const val = w * idf;
      normSq += val * val;
    }
    billIdfNorm.set(bill.bill_id, Math.sqrt(normSq));
  }

  const nodes = {};
  const ensureNode = (billId) => {
    if (!nodes[billId]) {
      const b = byId.get(billId);
      if (b) nodes[billId] = toCompactNode(b, { staticIds, partyLookup });
    }
  };

  const byBill = {};
  let withRelations = 0;
  let similarEdgeCount = 0;

  for (const bill of validBills) {
    const id = bill.bill_id;
    const baseLaw = baseLawMap.get(id) ?? null;

    // 1. 같은 모법 개정안
    const sameGroup = baseLaw ? baseLawGroups.get(baseLaw) ?? [] : [];
    const sameSiblings = sameGroup.filter((b) => b.bill_id !== id);
    const sameSet = new Set(sameSiblings.map((b) => b.bill_id));
    const sameLawIds = sameSiblings.slice(0, maxSameLaw).map((b) => {
      ensureNode(b.bill_id);
      return b.bill_id;
    });

    // 2. 동시 발의 패키지
    const lead = extractLeadProposerKey(bill.proposer);
    const propDate = cleanWs(bill.propose_date);
    const pkgGroup =
      lead && propDate ? packageMap.get(`${lead}|${propDate}`) ?? [] : [];
    const pkgSiblings = pkgGroup.filter((b) => b.bill_id !== id);
    const packageIds = pkgSiblings.slice(0, maxPackage).map((b) => {
      ensureNode(b.bill_id);
      return b.bill_id;
    });

    // 3. 유사·경쟁안 (동일 모법 제외, 역색인 기반)
    const { termWeights, displayLabels } = billFeatures.get(id);
    const normA = billIdfNorm.get(id) ?? 0;
    const candidateAccum = new Map();

    if (normA > 0) {
      for (const [term, wA] of termWeights.entries()) {
        const posting = termPosting.get(term);
        if (!posting || posting.length < 2 || posting.length > maxDf) continue;
        const idf = Math.log(1 + totalCount / posting.length);
        const weightA = wA * idf;
        for (const otherId of posting) {
          if (otherId === id || sameSet.has(otherId)) continue;
          const { termWeights: otherW } = billFeatures.get(otherId);
          const wB = otherW.get(term) ?? 0;
          if (!wB) continue;
          let acc = candidateAccum.get(otherId);
          if (!acc) {
            acc = { dot: 0, sharedTerms: [], minDf: Infinity };
            candidateAccum.set(otherId, acc);
          }
          acc.dot += weightA * (wB * idf);
          acc.sharedTerms.push(term);
          if (posting.length < acc.minDf) acc.minDf = posting.length;
        }
      }
    }

    const scoredSimilar = [];
    for (const [otherId, acc] of candidateAccum.entries()) {
      const otherBill = byId.get(otherId);
      const normB = billIdfNorm.get(otherId) ?? 0;
      if (!normB) continue;
      const sameCommittee =
        Boolean(bill.committee) && bill.committee === otherBill.committee;
      const fullShared = acc.sharedTerms.filter((t) => !t.startsWith("g:"));
      const gramShared = acc.sharedTerms.filter((t) => t.startsWith("g:"));
      const qualifies =
        acc.sharedTerms.length >= 2 ||
        (sameCommittee && acc.minDf <= 20 && fullShared.length >= 1);
      if (!qualifies) continue;

      let score = acc.dot / (normA * normB);
      if (sameCommittee) score += 0.08;
      score = Math.min(1, score);
      if (score < 0.30) continue;

      const sharedDisplay = [];
      const seenShared = new Set();
      for (const tok of [...fullShared, ...gramShared]) {
        const label = displayLabels.get(tok) || tok;
        if (TITLE_STOPWORDS.has(label) || seenShared.has(label)) continue;
        if (sharedDisplay.some((existing) => existing.includes(label))) continue;
        seenShared.add(label);
        sharedDisplay.push(label);
        if (sharedDisplay.length >= 3) break;
      }

      scoredSimilar.push({
        id: otherId,
        score: Number(score.toFixed(2)),
        shared: sharedDisplay,
      });
    }

    scoredSimilar.sort(
      (a, b) =>
        b.score - a.score ||
        compareBillsNewestFirst(byId.get(a.id), byId.get(b.id)),
    );
    const similarRefs = scoredSimilar.slice(0, maxSimilar).map((item) => {
      ensureNode(item.id);
      return item;
    });
    similarEdgeCount += similarRefs.length;

    // 4. 타법 인용
    const rawCited = rawCitedByBill.get(id) ?? [];
    const citedLaws = rawCited.map((lawName) => ({
      name: lawName,
      bill_count:
        (baseLawGroups.get(lawName)?.length ?? 0) +
        (citedFrequency.get(lawName) ?? 0),
    }));

    if (
      sameLawIds.length === 0 &&
      similarRefs.length === 0 &&
      packageIds.length === 0 &&
      citedLaws.length === 0
    ) {
      continue;
    }

    withRelations += 1;
    byBill[id] = {
      ...(baseLaw ? { base_law: baseLaw } : {}),
      ...(sameLawIds.length > 0
        ? { same_law: sameLawIds, same_law_total: sameSiblings.length }
        : {}),
      ...(similarRefs.length > 0 ? { similar: similarRefs } : {}),
      ...(packageIds.length > 0
        ? { package: packageIds, package_total: pkgSiblings.length }
        : {}),
      ...(citedLaws.length > 0 ? { cited_laws: citedLaws } : {}),
    };
  }

  return {
    nodes,
    by_bill: byBill,
    stats: {
      total_bills: validBills.length,
      with_relations: withRelations,
      same_law_groups: [...baseLawGroups.values()].filter((g) => g.length >= 2)
        .length,
      package_groups: [...packageMap.values()].filter((g) => g.length >= 2).length,
      similar_edges: similarEdgeCount,
      cited_law_count: citedFrequency.size,
    },
  };
}

/**
 * 저장된 인덱스(`nodes` + `by_bill`)에서 특정 법안 1건의 화면 표시용 관계 객체를 복원한다.
 */
export function hydrateBillRelations(index, billId) {
  if (!index || !billId) return null;
  const raw = index.by_bill?.[billId];
  if (!raw) return null;
  const nodes = index.nodes ?? {};

  const sameLaw = (raw.same_law ?? [])
    .map((id) => expandNode(nodes[id]))
    .filter(Boolean);
  const similar = (raw.similar ?? [])
    .map((ref) => expandNode(nodes[ref.id], { score: ref.score, shared: ref.shared ?? [] }))
    .filter(Boolean);
  const pkg = (raw.package ?? [])
    .map((id) => expandNode(nodes[id]))
    .filter(Boolean);
  const citedLaws = Array.isArray(raw.cited_laws) ? raw.cited_laws : [];

  if (
    sameLaw.length === 0 &&
    similar.length === 0 &&
    pkg.length === 0 &&
    citedLaws.length === 0
  ) {
    return null;
  }

  return {
    ...(raw.base_law ? { base_law: raw.base_law } : {}),
    ...(sameLaw.length > 0
      ? { same_law: sameLaw, same_law_total: raw.same_law_total ?? sameLaw.length }
      : {}),
    ...(similar.length > 0 ? { similar } : {}),
    ...(pkg.length > 0
      ? { package: pkg, package_total: raw.package_total ?? pkg.length }
      : {}),
    ...(citedLaws.length > 0 ? { cited_laws: citedLaws } : {}),
  };
}

function shortNodeLabel(billName, maxChars = 15) {
  const cleaned = cleanWs(billName)
    .replace(TRAILING_PAREN_RE, "")
    .replace(/\s*(?:일부개정법률안|전부개정법률안|폐지법률안|개정법률안)$/, " 개정안")
    .replace(/\s*특별법안$/, " 특별법");
  if (!cleaned) return "법안";
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars).trimEnd()}…`;
}

/**
 * 1-hop SVG Ego-Graph 좌표와 엣지 목록을 계산하는 순수 레이아웃 함수.
 */
export function buildEgoGraphLayout(
  bill,
  relations,
  alternative = null,
  { maxNodes = 10 } = {},
) {
  const width = 680;
  const height = 340;
  const cx = 340;
  const cy = 170;

  const neighbors = [];
  const seenIds = new Set(bill?.bill_id ? [bill.bill_id] : []);

  const pushNeighbor = (kind, raw) => {
    if (!raw?.bill_id || seenIds.has(raw.bill_id) || neighbors.length >= maxNodes) {
      return;
    }
    seenIds.add(raw.bill_id);
    neighbors.push({
      kind,
      bill_id: raw.bill_id,
      bill_no: raw.bill_no ?? null,
      bill_name: raw.bill_name || raw.name || "법안",
      label: shortNodeLabel(raw.bill_name || raw.name),
      proposer: raw.proposer ?? "",
      proposer_party: raw.proposer_party ?? null,
      propose_date: raw.propose_date ?? raw.decision_date ?? "",
      proc_result: raw.proc_result ?? null,
      one_line_summary: raw.one_line_summary ?? "",
      shared: Array.isArray(raw.shared) ? raw.shared : [],
      score: raw.score ?? null,
      href: raw.href || `/bills/${encodeURIComponent(raw.bill_id)}/`,
    });
  };

  if (alternative?.reflectedIn?.alt_bill_id) {
    pushNeighbor("alternative", {
      bill_id: alternative.reflectedIn.alt_bill_id,
      bill_no: alternative.reflectedIn.alt_bill_no ?? null,
      bill_name:
        alternative.reflectedIn.alt_display_name ||
        alternative.reflectedIn.alt_bill_name ||
        "대안 법안",
      propose_date: alternative.reflectedIn.decision_date ?? "",
      proc_result: "위원회 대안",
      href: alternative.reflectedIn.href,
    });
  }
  for (const row of alternative?.reflected ?? []) {
    pushNeighbor("alternative", row);
  }
  for (const item of relations?.same_law ?? []) {
    pushNeighbor("same_law", item);
  }
  for (const item of relations?.similar ?? []) {
    pushNeighbor("similar", item);
  }
  for (const item of relations?.package ?? []) {
    pushNeighbor("package", item);
  }

  const count = neighbors.length;
  const rx = 232;
  const ry = 118;
  const nodes = [];
  const edges = [];
  const counts = { alternative: 0, same_law: 0, similar: 0, package: 0 };

  neighbors.forEach((item, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(count, 1);
    const x = Math.round(cx + rx * Math.cos(angle));
    const y = Math.round(cy + ry * Math.sin(angle));
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    let textAnchor = "middle";
    let labelDx = 0;
    let labelDy = sin >= 0 ? 22 : -15;
    if (cos > 0.35) {
      textAnchor = "start";
      labelDx = 14;
      labelDy = 4;
    } else if (cos < -0.35) {
      textAnchor = "end";
      labelDx = -14;
      labelDy = 4;
    }

    counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    nodes.push({
      ...item,
      x,
      y,
      textAnchor,
      labelDx,
      labelDy,
    });
    edges.push({
      id: `${item.kind}-${item.bill_id}`,
      kind: item.kind,
      targetId: item.bill_id,
      x1: cx,
      y1: cy,
      x2: x,
      y2: y,
    });
  });

  return {
    width,
    height,
    center: {
      bill_id: bill?.bill_id ?? "",
      bill_name: bill?.bill_name ?? "",
      label: shortNodeLabel(bill?.bill_name, 16),
      x: cx,
      y: cy,
    },
    nodes,
    edges,
    counts,
  };
}
