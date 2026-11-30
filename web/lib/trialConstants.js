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
