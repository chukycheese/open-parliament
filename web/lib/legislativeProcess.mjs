/**
 * 국회 입법 절차 흐름 (이슈 #21)
 *
 * `/stats`의 다이어그램과 테스트가 함께 읽는 데이터. 좌표는 컴포넌트가 계산하고
 * 여기에는 단계·분기·중간 이탈의 내용만 둔다.
 */
import { PROC_STATUS_GROUPS } from "./billStatus.mjs";

export const PROCESS_STAGES = [
  {
    id: "proposal",
    step: 1,
    title: "발의·접수",
    detail: "의원 10인 이상 또는 정부 제출",
  },
  {
    id: "committee",
    step: 2,
    title: "소관 상임위 심사",
    detail: "소관위 회부 → 심사·조정",
  },
  {
    id: "judiciary",
    step: 3,
    title: "법사위 체계·자구 심사",
    detail: "체계·자구 심사 후 본회의 회부",
  },
  {
    id: "plenary",
    step: 4,
    title: "본회의 심의·표결",
    detail: "찬반 표결",
  },
  {
    id: "promulgation",
    step: 5,
    title: "정부 이송·공포",
    detail: "15일 이내 공포 또는 재의요구",
  },
];

export const PROCESS_BRANCHES = [
  {
    id: "committee-branch",
    after: "committee",
    title: "위원회 심사 결과 — 갈라지는 길",
    items: [
      {
        key: "alternative",
        label: "대안반영폐기 · 수정안반영폐기",
        note: "내용이 대안에 반영 → 본회의로",
      },
      {
        key: "rejected",
        label: "폐기",
        note: "본회의에 부의하지 않음",
      },
    ],
  },
  {
    id: "plenary-branch",
    after: "plenary",
    title: "본회의 표결 결과 — 갈라지는 길",
    items: [
      {
        key: "passed",
        label: "원안가결 · 수정가결",
        note: "가결 → 정부 이송",
      },
      {
        key: "rejected",
        label: "부결",
        note: "부결 → 폐기",
      },
    ],
  },
];

export const PROCESS_EXITS = {
  title: "중간 이탈 — 어느 단계에서든",
  items: [
    { key: "withdrawn", label: "철회" },
    { key: "rejected", label: "임기만료폐기" },
  ],
  note: "처리 종결",
};

/** 다이어그램에 등장하는 5분류가 모두 정의돼 있는지 확인할 때 쓴다. */
export function diagramStatusKeys() {
  const keys = new Set();
  for (const branch of PROCESS_BRANCHES) {
    for (const item of branch.items) keys.add(item.key);
  }
  for (const item of PROCESS_EXITS.items) keys.add(item.key);
  keys.add("pending"); // 계류는 다이어그램의 '심사 중' 상태
  return [...keys].sort();
}

export function statusLabelOf(key) {
  return PROC_STATUS_GROUPS.find((group) => group.key === key)?.label ?? key;
}

export function statusToneOf(key) {
  return PROC_STATUS_GROUPS.find((group) => group.key === key)?.tone ?? "status-pending";
}
