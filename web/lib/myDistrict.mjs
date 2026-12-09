/**
 * "내 지역구" 기억 (이슈 #103).
 *
 * 마지막으로 고른 지역구를 브라우저에만 남긴다(localStorage). 서버로 보내지 않고,
 * 저장값은 계정과 무관하며 화면에서 바로 지울 수 있다.
 */

export const MY_DISTRICT_KEY = "op.district.v1";

function defaultStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** 저장값을 화면에서 쓸 수 있는 최소 형태로 정리한다. 형식이 어긋나면 null. */
export function normalizeMyDistrict(value) {
  if (!value || typeof value !== "object") return null;
  const sido = typeof value.sido === "string" ? value.sido.trim() : "";
  const district = typeof value.district === "string" ? value.district.trim() : "";
  if (!sido || !district) return null;

  const label =
    typeof value.label === "string" && value.label.trim() ? value.label.trim() : district;
  const members = Array.isArray(value.members)
    ? value.members
        .filter((name) => typeof name === "string" && name.trim())
        .map((name) => name.trim())
        .slice(0, 10)
    : [];

  return { sido, district, label, members };
}

/** 선택값으로 저장 객체를 만든다. 필수 값이 없으면 null. */
export function makeMyDistrict({ sido, district, label, members } = {}) {
  return normalizeMyDistrict({ sido, district, label, members });
}

export function readMyDistrict(storage = defaultStorage()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MY_DISTRICT_KEY);
    if (!raw) return null;
    return normalizeMyDistrict(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeMyDistrict(selection, storage = defaultStorage()) {
  const normalized = normalizeMyDistrict(selection);
  if (!normalized || !storage) return null;
  try {
    storage.setItem(MY_DISTRICT_KEY, JSON.stringify(normalized));
  } catch {
    return null;
  }
  return normalized;
}

export function clearMyDistrict(storage = defaultStorage()) {
  if (!storage) return false;
  try {
    storage.removeItem(MY_DISTRICT_KEY);
    return true;
  } catch {
    return false;
  }
}

/** 저장된 지역구로 의원 목록 주소를 만든다. */
export function myDistrictHref(selection) {
  const normalized = normalizeMyDistrict(selection);
  if (!normalized) return "/members/";
  const params = new URLSearchParams({ sido: normalized.sido, district: normalized.district });
  return `/members/?${params.toString()}`;
}
