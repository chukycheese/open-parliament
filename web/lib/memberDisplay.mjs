/**
 * 의원 표시용 문자열 정리 (이슈 #108).
 *
 * 소속 위원회(cmits)·지역구(orig_nm) 등 원본 API가 주지 않는 값은 추정·대체값으로
 * 채우지 않고 비워 둔 뒤, 화면에서 일관되게 "정보 없음"(또는 전달된 fallback)으로 표시한다.
 */

export function cleanCommitteeText(cmits) {
  if (cmits == null) return null;
  const cleaned = String(cmits)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  return cleaned || null;
}

export function formatCommitteeText(cmits, fallback = "정보 없음") {
  return cleanCommitteeText(cmits) ?? fallback;
}

export function cleanDistrictText(origNm) {
  if (origNm == null) return null;
  const cleaned = String(origNm).trim();
  return cleaned || null;
}
