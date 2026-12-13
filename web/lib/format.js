/**
 * 날짜만 있는 값(`YYYY-MM-DD`)을 화면 표기(`YYYY.MM.DD`)로 바꾼다.
 *
 * 발의일·표결일·입법예고 기간·청원 기간처럼 **이미 KST 달력 날짜**인 값에만 쓴다.
 * `created_at`·`latest_created_at`·`exported_at`·`generated_at` 같은 UTC 타임스탬프에
 * 쓰면 앞 10자가 UTC 날짜라 KST 기준 하루가 밀린다 — 그 둘을 함께 받는
 * `formatKstDate()`(lib/kstTime.mjs)를 쓴다.
 */
export function formatDate(value) {
  if (!value) return "-";
  const [year, month, day] = value.slice(0, 10).split("-");
  if (!year || !month || !day) return value;
  return `${year}.${month}.${day}`;
}

/**
 * 문장 안에 섞인 ISO 날짜를 화면 표기로 바꾼다 (이슈 #42).
 * 데이터의 자유 서술(status_detail, seat_loss_note 등)에는 `2026-11-27`,
 * `2025-11` 같은 ISO 표기가 남아 있어, 같은 카드의 `2024.10.10`(formatDate)과
 * 섞여 보였다. 표시할 때만 바꾸고 데이터 파일은 손대지 않는다.
 */
export function normalizeDateText(value) {
  if (value == null || value === "") return value;
  return String(value)
    .replace(/(\d{4})-(\d{2})-(\d{2})/g, "$1.$2.$3")
    .replace(/(\d{4})-(\d{2})(?!\d)/g, "$1.$2");
}

const NON_NAME_MEMBER_PREFIXES = new Set([
  "국회",
  "현역",
  "전직",
  "역대",
  "재적",
  "비례",
  "비례대표",
  "초선",
  "재선",
  "다선",
  "소속",
  "당선",
  "여성",
  "청년",
  "지방",
  "광역",
  "기초",
  "시도",
  "상임",
  "전문",
  "입법",
  "치과",
  "한",
  "병",
  "구",
  "시",
  "도",
  "군의",
  "시의",
  "도의",
  "구의회",
  "시의회",
  "도의회",
  "대표발의",
  "연구책임",
  "한중",
  "한일",
  "비",
  "의료",
]);
const NON_NAME_MEMBER_SUFFIXES = ["국회", "의회", "대표", "책임"];

/**
 * 발의자 문자열에서 의원 이름과 '의원'/'의원실' 사이에 공백을 넣는다.
 * 예: "김석기의원 등 11인" → "김석기 의원 등 11인"
 *     "안도걸의원ㆍ황운하의원 등 10인" → "안도걸 의원ㆍ황운하 의원 등 10인"
 * "국회의원", "재적의원", "정부", "법제사법위원장" 등은 그대로 둔다.
 */
export function formatProposer(value) {
  if (value == null || value === "") return value;
  return String(value).replace(
    /([가-힣]{2,6})(의원실|의원)(?=\s|$|[ㆍ·,)]|등|외)/g,
    (match, name, suffix) => {
      if (
        NON_NAME_MEMBER_PREFIXES.has(name) ||
        NON_NAME_MEMBER_SUFFIXES.some((s) => name.endsWith(s))
      ) {
        return match;
      }
      return `${name} ${suffix}`;
    },
  );
}

/**
 * 대안반영 원안 법안명 끝 괄호 안 발의자 표기에만 띄어쓰기를 적용한다.
 * 예: "국민건강보험법 일부개정법률안(이만희의원 등 11인)" → "...(이만희 의원 등 11인)"
 */
export function formatBillNameProposer(value) {
  if (value == null || value === "") return value;
  return String(value).replace(/\(([^()]*의원[^()]*)\)/g, (match, inner) => {
    const formatted = formatProposer(inner);
    return formatted === inner ? match : `(${formatted})`;
  });
}
