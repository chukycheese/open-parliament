/** 비례대표 위성정당 → 합당 본정당 정규화. */
const SATELLITE_PARTY_MAP = {
  국민의미래: "국민의힘",
  더불어민주연합: "더불어민주당",
};

export function normalizeParty(party) {
  if (typeof party !== "string") return party;
  const cleaned = party.trim();
  if (!cleaned) return "";
  return SATELLITE_PARTY_MAP[cleaned] ?? cleaned;
}

/** 정당 상징색 (공식 색상 근사값). 미등록 정당은 회색. */
const PARTY_COLORS = {
  더불어민주당: "#004EA2",
  국민의힘: "#E61E2B",
  조국혁신당: "#0073CF",
  개혁신당: "#FF7210",
  진보당: "#D6001C",
  기본소득당: "#00B7A8",
  사회민주당: "#F58220",
  무소속: "#6B7280",
};

export function partyColor(party) {
  return PARTY_COLORS[normalizeParty(party)] ?? "#6B7280";
}