/**
 * /budget 탭 계산 (이슈 #81)
 *
 * `web/data/budget.json`(export_json.export_budget 산출물)을 화면이 그대로 그릴 수 있게
 * 다듬는 순수 함수만 둔다. 심사 단계 판정·필터·하이라이트 선택은 서버 컴포넌트와
 * 클라이언트 컴포넌트가 같이 쓰므로 여기 한 곳에 모은다.
 */

/** 구분(필터 칩) 순서 — 본예산 → 추경 → 기금 → 결산 → 한도액. */
export const KIND_ORDER = ["본예산", "추경", "기금", "결산", "한도액"];
export const KIND_OPTIONS = ["전체", ...KIND_ORDER];

/**
 * 심사 단계 5단계 — 제안 → 예결위 회부 → 예결위 상정 → 예결위 의결 → 본회의 의결.
 * 예산·결산은 소관위가 예산결산특별위원회로 고정이고, 본회의 상정과 의결은 같은
 * 날 처리되는 경우가 많아 의결일을 기준으로 본다.
 */
export const STAGES = [
  { key: "propose", label: "제안", short: "제안", field: "propose_dt" },
  { key: "submit", label: "예결위 회부", short: "회부", field: "judge_submit_dt" },
  { key: "present", label: "예결위 상정", short: "상정", field: "judge_present_dt" },
  { key: "resolve", label: "예결위 의결", short: "의결", field: "judge_resolve_dt" },
  { key: "plenary", label: "본회의 의결", short: "본회의", field: "plenary_resolve_dt" },
];

/**
 * 단계별 상태.
 * - done: 그 날짜가 있다
 * - missing: 뒤 단계는 처리됐는데 이 단계 날짜만 원천에 기록이 없다
 * - upcoming: 아직 그 단계에 이르지 않았다
 */
export function stageStates(item) {
  let reached = -1;
  STAGES.forEach((stage, index) => {
    if (item?.[stage.field]) reached = index;
  });
  return STAGES.map((stage, index) => {
    const date = item?.[stage.field] ?? null;
    let state = "upcoming";
    if (date) state = "done";
    else if (index < reached) state = "missing";
    return { ...stage, date, state };
  });
}

/** 몇 단계까지 왔는지 (0~5) — 진행 바와 목록의 요약에 쓴다. */
export function progress(item) {
  const states = stageStates(item);
  const done = states.filter((stage) => stage.state === "done").length;
  return { done, total: STAGES.length, complete: done === STAGES.length };
}

/** '2027년도 예산안(정부)' → '2027년도 예산안'. */
export function itemTitle(billName) {
  return String(billName ?? "").replace(/\s*\(([^()]+)\)\s*$/, "").trim();
}

/** 회계연도 표기 — 본예산·추경·기금은 '2027 회계연도', 결산은 그대로 쓴다. */
export function yearLabel(item) {
  return item?.fiscal_year ? `${item.fiscal_year} 회계연도` : "회계연도 미상";
}

/** 표결 수를 백분율로 — 숫자가 없으면 0으로 두고 total로 판단한다. */
export function voteParts(votes) {
  const yes = Number(votes?.yes ?? 0);
  const no = Number(votes?.no ?? 0);
  const abstain = Number(votes?.abstain ?? 0);
  const total = Number(votes?.total ?? yes + no + abstain);
  const base = total || 1;
  return {
    yes,
    no,
    abstain,
    total,
    pct: {
      yes: (yes / base) * 100,
      no: (no / base) * 100,
      abstain: (abstain / base) * 100,
    },
  };
}

/** 우리 사이트의 표결 상세(/votes/{id}/) 링크 — 표결 원기록이 없으면 null. */
export function voteHref(item) {
  const id = item?.vote_bill_id;
  return id ? `/votes/${id}/` : null;
}

/** '2026.12.02' 형태로 — 화면 표기용. */
export function shortDate(value) {
  if (!value) return null;
  const [year, month, day] = String(value).split("-");
  if (!day) return `${year}.${month}`;
  return `${year}.${month}.${day}`;
}

/** 구분 필터·회계연도 필터를 적용한다. '전체'는 통과. */
export function filterItems(items, { year = "전체", kind = "전체" } = {}) {
  return (items ?? []).filter((item) => {
    if (kind !== "전체" && item.kind !== kind) return false;
    if (year !== "전체" && String(item.fiscal_year ?? "") !== String(year)) return false;
    return true;
  });
}

const KIND_WEIGHT = new Map(KIND_ORDER.map((kind, index) => [kind, index]));

/** 목록 정렬 — 본회의 의결일 → 제안일 → 구분 순(최근 먼저). */
export function sortItems(items) {
  return [...(items ?? [])].sort((a, b) => {
    const byDate = String(b.plenary_resolve_dt ?? "").localeCompare(String(a.plenary_resolve_dt ?? ""));
    if (byDate !== 0) return byDate;
    const byPropose = String(b.propose_dt ?? "").localeCompare(String(a.propose_dt ?? ""));
    if (byPropose !== 0) return byPropose;
    return (KIND_WEIGHT.get(a.kind) ?? 9) - (KIND_WEIGHT.get(b.kind) ?? 9);
  });
}

/**
 * 상단 하이라이트 — 가장 최근 본회의 의결일 묶음에서 주요 안건을 고른다.
 * 같은 날짜라도 본예산·결산을 먼저 보여 주고, 기금운용계획변경안 같은 다수 항목이
 * 목록을 덮지 않게 한다.
 */
export function highlights(items, limit = 6) {
  const resolved = (items ?? []).filter((item) => item.plenary_resolve_dt);
  if (resolved.length === 0) return [];
  const latest = resolved.reduce(
    (max, item) => (String(item.plenary_resolve_dt) > max ? String(item.plenary_resolve_dt) : max),
    "",
  );
  return sortItems(resolved.filter((item) => item.plenary_resolve_dt === latest)).slice(0, limit);
}

/** 요약 수치 — 머리말과 필터 칩에 쓰는 집계. */
export function summarize(items) {
  const list = items ?? [];
  const byKind = {};
  for (const item of list) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
  }
  const years = [...new Set(list.map((item) => item.fiscal_year).filter(Boolean))].sort(
    (a, b) => b - a,
  );
  const resolved = list.filter((item) => item.plenary_resolve_dt).length;
  const withVotes = list.filter((item) => Number(item.votes?.total ?? 0) > 0).length;
  return { total: list.length, resolved, withVotes, byKind, years };
}
