export const CATEGORIES = [
  { key: "election", label: "선거법·정치자금" },
  { key: "corruption", label: "부정부패·일반형사" },
  { key: "fasttrack", label: "패스트트랙" },
  { key: "special", label: "내란·특검" },
];

export const STATUS_GROUPS = [
  { key: "재판중", label: "재판중" },
  { key: "수사중", label: "수사중" },
  { key: "유죄확정", label: "유죄확정" },
  { key: "무죄·불기소", label: "무죄·불기소" },
  { key: "의원직 상실", label: "의원직 상실" },
];

/** 카드·배지에 쓸 톤(색상 클래스 접미사). */
export function statusTone(statusGroup) {
  switch (statusGroup) {
    case "의원직 상실":
      return "lost";
    case "유죄확정":
      return "guilty";
    case "무죄·불기소":
      return "clear";
    case "수사중":
      return "probe";
    default:
      return "trial";
  }
}

/* ─────────────────────────────────────────────────────────────
   의원직 상실(당선무효) 판정 기준
   - 공직선거법 제264조·정치자금법 제57조: 벌금 100만 원 이상
   - 일반 형사 사건: 금고 이상(벌금·선고유예는 해당 없음)
   ───────────────────────────────────────────────────────────── */

export const SEAT_LOSS_FINE_THRESHOLD_KRW = 1_000_000;

export const SEAT_LOSS_BASIS = {
  election: {
    key: "election",
    label: "공직선거법 제264조·정치자금법 제57조",
    shortLabel: "공직선거법 제264조·정치자금법 제57조",
    thresholdLabel: "벌금 100만 원 이상",
  },
  general: {
    key: "general",
    label: "일반 형사 사건",
    shortLabel: "일반 형사 사건",
    thresholdLabel: "금고 이상",
  },
};

export const SEAT_LOSS_RISKS = [
  { key: "확정대기", label: "확정 대기", tone: "probe" },
  { key: "선고대기", label: "선고 대기", tone: "trial" },
  { key: "상실확정", label: "상실 확정", tone: "lost" },
  { key: "해당없음", label: "해당 없음", tone: "clear" },
];

export const APPEAL_STATUSES = ["항소", "상고", "파기환송", "확정", "미확인"];

/** 10000000 → "1,000만 원" */
export function formatKrw(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "";
  return `${(amount / 10000).toLocaleString("ko-KR")}만 원`;
}

/** 선거·정치자금 사건인지(category 값으로 구분). */
export function seatLossBasisFor(category) {
  return category === "election" ? SEAT_LOSS_BASIS.election : SEAT_LOSS_BASIS.general;
}

/**
 * 선고된 형이 당선무효형(의원직 상실 사유)인지 판정한다.
 * 문자열 파싱 없이 명시적 필드(sentence_kind·sentence_fine_krw)만 본다.
 */
export function isDisqualifyingSentence(trial) {
  const kind = trial.sentence_kind;
  if (kind === "징역" || kind === "금고") return true;
  if (kind !== "벌금") return false;
  if (seatLossBasisFor(trial.category).key !== "election") return false;
  return (trial.sentence_fine_krw ?? 0) >= SEAT_LOSS_FINE_THRESHOLD_KRW;
}

/** 「선고 후 확정 대기」 섹션 대상: 재판중·파기환송이면서 당선무효형 선고, 아직 상실 전. */
export function isSeatLossPending(trial) {
  return (
    trial.seat_loss_risk === "확정대기" &&
    (trial.status_group === "재판중" || trial.status_group === "파기환송") &&
    trial.seat_lost !== true
  );
}

/** 상실 기준 대비 위치 문구. 예) "벌금 1,000만 원 · 기준 100만 원 초과 → 확정 시 의원직 상실" */
export function seatLossStanding(trial) {
  const basis = seatLossBasisFor(trial.category);
  if (trial.sentence_kind === "징역" || trial.sentence_kind === "금고") {
    return {
      line: `${trial.sentence} · 금고 이상 → 확정 시 의원직 상실`,
      basis: basis.label,
      threshold: basis.thresholdLabel,
      over: true,
    };
  }
  if (trial.sentence_kind === "벌금" && typeof trial.sentence_fine_krw === "number") {
    const over = trial.sentence_fine_krw >= SEAT_LOSS_FINE_THRESHOLD_KRW;
    return {
      line: over
        ? `${trial.sentence} · 기준 ${formatKrw(SEAT_LOSS_FINE_THRESHOLD_KRW)} 초과 → 확정 시 의원직 상실`
        : `${trial.sentence} · 기준 ${formatKrw(SEAT_LOSS_FINE_THRESHOLD_KRW)} 미만 → 의원직 유지`,
      basis: basis.label,
      threshold: basis.thresholdLabel,
      over,
    };
  }
  return null;
}

/** 지역구는 재보궐, 비례대표는 승계. */
export function successionFor(district) {
  if (!district) return null;
  if (district.includes("비례")) {
    return { kind: "proportional", line: "비례대표 · 확정 시 승계(재보궐 없음)" };
  }
  return { kind: "district", line: "지역구 · 확정 시 재보궐 대상" };
}

/** 현재 계류 단계 문구. */
export function appealStageLabel(trial) {
  switch (trial.appeal_status) {
    case "항소":
      return "항소심 계류";
    case "상고":
      return "상고심 계류";
    case "파기환송":
      return "파기환송 심리";
    case "확정":
      return "확정";
    case "미확인":
      return "상고 여부 미확인";
    default:
      return null;
  }
}
