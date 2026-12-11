/**
 * 의원 상세 페이지의 정치후원금 안내 (이슈 #134).
 *
 * 데이터는 `fetch_donations.py`가 만든 `web/data/member-donations.json`
 * (중앙선거관리위원회 정치후원금센터 후원회 정보)이다. 화면 문구·링크·모금상태
 * 표기를 여기서만 정해 두고, 페이지와 테스트가 같은 규칙을 본다.
 */

export const DONATION_CENTER_URL =
  "https://www.give.go.kr/portal/supporter/supporterSearch/list.do?menuNo=200025";

export const DONATION_TAX_NOTE = "연 10만 원까지 전액 세액공제 (개인이 본인 명의로만 기부 가능)";

export const DONATION_SOURCE_NAME = "중앙선거관리위원회 정치후원금센터";

export const DONATION_STATE_LABELS = {
  모금가능: "모금가능",
  모금중지: "모금중지",
  온라인결제불가: "온라인결제불가",
};

const STOPPED_NOTE = "모금이 중지된 후원회입니다. 후원은 후원회로 직접 문의하세요.";
const UNAVAILABLE_NOTE = "현재 온라인으로 기부할 수 없는 후원회입니다. 후원은 후원회로 직접 문의하세요.";

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

/**
 * 모금상태 → 배지 색조.
 * 모금가능은 초록, 모금중지·온라인결제불가는 경고/중립으로 둔다.
 */
export function donationStateTone(state) {
  const label = cleanText(state);
  if (label === "모금가능") return "ok";
  if (label === "모금중지") return "stopped";
  return "unavailable";
}

/** 후원회가 연결된 의원의 화면 모델. 후원회 정보가 없으면 null. */
export function formatDonationView(entry) {
  if (!entry || typeof entry !== "object") return null;
  const supportName = cleanText(entry.support_name);
  if (!supportName) return null;

  const rawState = cleanText(entry.state);
  const stateLabel = DONATION_STATE_LABELS[rawState] ?? cleanText(entry.state) ?? "확인 필요";
  const tone = donationStateTone(rawState);
  const canDonateOnline = tone === "ok" && Boolean(entry.support_no);
  // 온라인 후원이 막힌 후원회는 후원회별 주소가 아니라 센터 후원회 정보로 보낸다
  // (give.do는 모금중지·결제불가 후원회에서 경고창만 띄운다).
  const href = canDonateOnline ? cleanText(entry.url) || DONATION_CENTER_URL : DONATION_CENTER_URL;

  return {
    has: true,
    supportName,
    representative: cleanText(entry.representative),
    party: cleanText(entry.party),
    district: cleanText(entry.district),
    stateLabel,
    tone,
    canDonateOnline,
    href,
    linkLabel: canDonateOnline
      ? "정치후원금센터(give.go.kr)에서 온라인 후원하기"
      : "정치후원금센터(give.go.kr)에서 후원회 정보 확인",
    stateNote: tone === "stopped" ? STOPPED_NOTE : tone === "unavailable" ? UNAVAILABLE_NOTE : null,
    taxNote: DONATION_TAX_NOTE,
    sourceName: DONATION_SOURCE_NAME,
    asOf: cleanText(entry.as_of),
  };
}

/** 후원회가 연결되지 않은 의원(신규 승계·미등록·동명이인)의 빈 상태 안내. */
export function formatDonationEmpty() {
  return {
    has: false,
    message: "선관위 정치후원금센터에서 최신 등록 여부를 확인할 수 있습니다.",
    href: DONATION_CENTER_URL,
    linkLabel: "정치후원금센터 후원회 정보 보기",
    taxNote: DONATION_TAX_NOTE,
  };
}

/**
 * 연락처에서 첫 전화번호를 뽑는다. 국회가 주는 전화번호에는 `02-784-2747~9`,
 * `02-784-8630(국회) 053-476-9563(지역)`처럼 범위·설명이 섞여 있다.
 */
export function telNumber(tel) {
  const text = cleanText(tel);
  if (!text) return null;
  const match = text.match(/0\d{1,2}-\d{3,4}-\d{4}/);
  if (match) return match[0];
  // 구분자 없이 적힌 번호(`027849241`)만 받는다. `784-6396`처럼 지역번호가 빠진
  // 조각에 지역번호를 지어 붙이지 않는다.
  const digits = text.replace(/[-\s]/g, "");
  if (!/^0\d{8,9}$/.test(digits)) return null;
  return `${digits.slice(0, 2)}-${digits.slice(2, digits.length - 4)}-${digits.slice(-4)}`;
}

/** 연락처의 `tel:` 링크 값. */
export function telHref(tel) {
  const number = telNumber(tel);
  return number ? `tel:${number.replace(/-/g, "")}` : null;
}

/**
 * 출처 표기에서 화면에 노출할 필요 없는 기술 문구를 걘어낸다.
 * `열린국회정보 Open API (국회의원 인적사항)` → `열린국회정보 국회의원 인적사항`
 */
export function cleanSourceName(value) {
  const text = cleanText(value);
  if (!text) return null;
  return text
    .replace(/\s*Open\s*API\s*/gi, " ")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 홈페이지 주소를 링크로 쓸 수 있는지 (http/https만). */
export function safeHttpUrl(value) {
  const text = cleanText(value);
  if (!text) return null;
  return /^https?:\/\//i.test(text) ? text : null;
}

/** 링크에 보여 줄 짧은 주소 (프로토콜·www 제거). */
export function shortUrlLabel(value) {
  const url = safeHttpUrl(value);
  if (!url) return null;
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}
