/**
 * 발의 주체 구분 (이슈 #22)
 *
 * 국회 의안검색 API(TVBPMBILL11)의 `PROPOSER_KIND`는 셋 중 하나다.
 *   - 의원   : 국회의원이 대표발의한 법률안
 *   - 정부   : 정부가 제출한 법률안
 *   - 위원장 : 위원회 위원장이 제안한 대안(위원회 대안)
 *
 * 수집 이전 데이터에는 이 필드가 없을 수 있으므로, 없는 값은 추정하지 않고
 * `미상`으로 둔다. 통계는 미상을 별도 행으로 보여 주고 분모에서 숨기지 않는다.
 */
import { emptyStatusCounts, procStatusGroup } from "./billStatus.mjs";

export const PROPOSER_KINDS = Object.freeze(["의원", "정부", "위원장"]);
export const UNKNOWN_KIND = "미상";

const KIND_LABELS = {
  의원: "의원 발의",
  정부: "정부 제안",
  위원장: "위원장 대안",
  [UNKNOWN_KIND]: "발의 주체 미상",
};

const KIND_NOTES = {
  의원: "국회의원이 대표발의한 법률안",
  정부: "정부가 제출한 법률안",
  위원장: "상임위원장이 제안한 위원회 대안",
  [UNKNOWN_KIND]: "발의 주체 필드가 없는 예전 수집분",
};

const round1 = (value) => Math.round(value * 10) / 10;

/** 법안 1건의 발의 주체. 모르는 값은 `미상`. */
export function kindOf(bill) {
  const raw = String(bill?.proposer_kind ?? "").trim();
  return PROPOSER_KINDS.includes(raw) ? raw : UNKNOWN_KIND;
}

/** 화면용 이름 — "정부 제안", "위원장 대안" 등. */
export function kindLabel(kind) {
  return KIND_LABELS[kind] ?? KIND_LABELS[UNKNOWN_KIND];
}

/** 표·범례에 쓰는 한 줄 설명. */
export function kindNote(kind) {
  return KIND_NOTES[kind] ?? KIND_NOTES[UNKNOWN_KIND];
}

/**
 * 필터 드롭다운 목록. 실제로 있는 구분만 넣고, 미상은 맨 끝에 둔다.
 * 아직 수집 전이라 미상만 있으면 ["전체", "미상"]이 된다.
 */
export function buildKindOptions(bills = []) {
  const seen = new Set((bills ?? []).map((bill) => kindOf(bill)));
  const kinds = PROPOSER_KINDS.filter((kind) => seen.has(kind));
  if (seen.has(UNKNOWN_KIND)) kinds.push(UNKNOWN_KIND);
  return ["전체", ...kinds];
}

/**
 * 발의 주체별 건수·처리 상태 분포.
 *
 * - 건수는 지금 화면에 있는 법안(요약이 끝나 목록에 실린 법안) 기준이다.
 *   국회 전체 발의 건수와 다를 수 있으므로 화면에 표본을 함께 적는다.
 * - 처리율 = (전체 − 계류) / 전체. 가결률 = 가결 / 전체.
 *   가결률은 대안반영을 빼므로, 실질 통과는 `alternative`도 함께 본다.
 */
export function buildProposerStats(bills = []) {
  const list = Array.isArray(bills) ? bills : [];
  const byKind = new Map();

  for (const bill of list) {
    const kind = kindOf(bill);
    const row =
      byKind.get(kind) ??
      {
        kind,
        label: kindLabel(kind),
        note: kindNote(kind),
        total: 0,
        ...emptyStatusCounts(),
      };
    const group = procStatusGroup(bill?.proc_result);
    row.total += 1;
    row[group.key] += 1;
    byKind.set(kind, row);
  }

  const order = [...PROPOSER_KINDS, UNKNOWN_KIND];
  const rows = [...byKind.values()]
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map((row) => {
      const processed = row.total - row.pending;
      // 실질 통과 = 가결 + 대안반영 (대안반영폐기는 위원회 대안에 내용이 반영된 것)
      const passedTotal = row.passed + row.alternative;
      return {
        ...row,
        processed,
        passedTotal,
        rate: row.total ? round1((processed / row.total) * 100) : null,
        passedRate: row.total ? round1((passedTotal / row.total) * 100) : null,
      };
    });

  const totals = {
    total: rows.reduce((sum, row) => sum + row.total, 0),
    ...emptyStatusCounts(),
  };
  for (const row of rows) {
    for (const key of Object.keys(totals)) {
      if (key !== "total") totals[key] += row[key];
    }
  }
  totals.processed = totals.total - totals.pending;
  totals.passedTotal = totals.passed + totals.alternative;
  totals.rate = totals.total ? round1((totals.processed / totals.total) * 100) : null;
  totals.passedRate = totals.total ? round1((totals.passedTotal / totals.total) * 100) : null;

  const known = rows.filter((row) => row.kind !== UNKNOWN_KIND);
  return {
    // 정부·위원장 구분이 한 건이라도 잡혔는지 — 화면에서 안내 문구를 가른다.
    available: known.length > 0,
    rows,
    totals,
    knownKinds: known.map((row) => row.kind),
    unknownCount: rows.find((row) => row.kind === UNKNOWN_KIND)?.total ?? 0,
    sampleBills: list.length,
  };
}
