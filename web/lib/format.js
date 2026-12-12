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
