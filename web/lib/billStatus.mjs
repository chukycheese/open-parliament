/**
 * 법안 처리 상태 5분류 (이슈 #21)
 *
 * 국회 의안정보의 `proc_result` 원문을 UI 필터·법안 배지·통계 집계가 함께 쓰는
 * 하나의 구분으로 정규화한다. 예전에는 `가결` / `폐기` / `계류` 3분류라
 * `대안반영폐기`·`수정안반영폐기`가 `폐기`로 뭉개졌다.
 */

export const PROC_STATUS_GROUPS = [
  {
    key: "passed",
    label: "가결",
    tone: "status-passed",
    values: ["원안가결", "수정가결"],
    description: "본회의에서 원안 또는 수정안 그대로 통과",
  },
  {
    key: "alternative",
    label: "대안반영",
    tone: "status-alternative",
    values: ["대안반영폐기", "수정안반영폐기"],
    description: "위원회 대안·수정안에 내용이 반영돼 실질적으로 통과",
  },
  {
    key: "rejected",
    label: "폐기·부결",
    tone: "status-rejected",
    values: ["폐기", "부결", "임기만료폐기"],
    description: "부결·폐기·임기만료로 종결",
  },
  {
    key: "withdrawn",
    label: "철회",
    tone: "status-withdrawn",
    values: ["철회"],
    description: "발의자가 철회해 종결",
  },
  {
    key: "pending",
    label: "계류",
    tone: "status-pending",
    values: [],
    description: "처리 결과가 아직 없음(심사 중)",
  },
];

const GROUP_BY_KEY = new Map(PROC_STATUS_GROUPS.map((group) => [group.key, group]));
const GROUP_BY_VALUE = new Map(
  PROC_STATUS_GROUPS.flatMap((group) => group.values.map((value) => [value, group])),
);

const PENDING = GROUP_BY_KEY.get("pending");

export const PROC_STATUS_LABELS = PROC_STATUS_GROUPS.map((group) => group.label);

/** 필터 드롭다운에 쓰는 목록(전체 + 5분류). */
export const PROC_STATUS_OPTIONS = ["전체", ...PROC_STATUS_LABELS];

export function procStatusGroupByKey(key) {
  return GROUP_BY_KEY.get(key) ?? PENDING;
}

function normalizeResult(procResult) {
  return String(procResult ?? "").replace(/\s+/g, "");
}

/**
 * `proc_result` 원문 → 5분류 그룹.
 * 정확히 일치하는 값이 없으면 국회 표기 변형을 부분 일치로 받아낸다.
 * (예: "수정안반영폐기"의 "수정안"을 먼저 보고, "임기만료폐기"는 "폐기"로)
 * 그래도 모르는 값은 예전 분류와 같은 방향(폐기·부결)으로 묶는다.
 */
export function procStatusGroup(procResult) {
  const raw = normalizeResult(procResult);
  if (!raw) return PENDING;

  const exact = GROUP_BY_VALUE.get(raw);
  if (exact) return exact;

  if (raw.includes("철회")) return GROUP_BY_KEY.get("withdrawn");
  if (raw.includes("대안") || raw.includes("수정안")) {
    return GROUP_BY_KEY.get("alternative");
  }
  if (raw.includes("가결")) return GROUP_BY_KEY.get("passed");
  if (raw.includes("폐기") || raw.includes("부결") || raw.includes("만료")) {
    return GROUP_BY_KEY.get("rejected");
  }
  return GROUP_BY_KEY.get("rejected");
}

/** 5분류 이름("가결", "대안반영", …). 필터 값으로 쓴다. */
export function classifyProcStatus(procResult) {
  return procStatusGroup(procResult).label;
}

/** 배지 색상 클래스(`status-passed` 등). */
export function procStatusTone(procResult) {
  return procStatusGroup(procResult).tone;
}

/**
 * 법안 배지에 쓸 표시 정보.
 * label 은 원문이 있으면 원문 그대로(예: "대안반영폐기"), 없으면 "계류".
 */
export function describeProcStatus(procResult) {
  const group = procStatusGroup(procResult);
  return {
    key: group.key,
    groupLabel: group.label,
    tone: group.tone,
    label: String(procResult ?? "").trim() || group.label,
    isPending: group.key === "pending",
  };
}

/**
 * 5분류별 건수를 0으로 채운 객체.
 */
export function emptyStatusCounts() {
  return Object.fromEntries(PROC_STATUS_GROUPS.map((group) => [group.key, 0]));
}
