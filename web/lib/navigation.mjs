/**
 * 상단·하단 내비게이션 목적 중심 4개 축 정의 및 활성 경로 판별 유틸리티.
 * 순수 모듈(.mjs)로 유지해 node --test 로 직접 검증한다.
 */

export const NAV_AXES = [
  {
    id: "members",
    label: "의원",
    shortLabel: "의원",
    defaultHref: "/members/",
    items: [
      { href: "/members/", label: "의원 찾기" },
      { href: "/members/compare/", label: "의원 비교" },
    ],
  },
  {
    id: "legislation",
    label: "입법·표결",
    shortLabel: "입법",
    defaultHref: "/bills/",
    items: [
      { href: "/bills/", label: "전체 법안" },
      { href: "/laws/", label: "법률별 개정안" },
      { href: "/votes/", label: "본회의 표결" },
      { href: "/budget/", label: "예산·결산" },
    ],
  },
  {
    id: "participate",
    label: "의견·청원",
    shortLabel: "참여",
    defaultHref: "/participate/",
    items: [
      { href: "/participate/", label: "참여 허브" },
      { href: "/notices/", label: "진행 중 입법예고" },
      { href: "/petitions/", label: "국민동의청원" },
    ],
  },
  {
    id: "records",
    label: "기록·통계",
    shortLabel: "기록",
    defaultHref: "/stats/",
    items: [
      { href: "/stats/", label: "통계" },
      { href: "/sessions/", label: "회기" },
      { href: "/seminars/", label: "행사" },
      { href: "/trials/", label: "재판" },
    ],
  },
];

const AXIS_ROUTE_PREFIXES = [
  { id: "members", prefixes: ["/members/"] },
  { id: "legislation", prefixes: ["/bills/", "/laws/", "/votes/", "/budget/"] },
  { id: "participate", prefixes: ["/participate/", "/notices/", "/petitions/"] },
  { id: "records", prefixes: ["/stats/", "/sessions/", "/seminars/", "/trials/"] },
];

export function normalizePathname(pathname) {
  if (typeof pathname !== "string") return "";
  const stripped = pathname.split(/[?#]/)[0].trim();
  if (!stripped) return "";
  const withLeading = stripped.startsWith("/") ? stripped : `/${stripped}`;
  const collapsed = withLeading.replace(/\/+/g, "/");
  if (collapsed === "/") return "/";
  return collapsed.endsWith("/") ? collapsed : `${collapsed}/`;
}

/** 모바일 하단 네비게이션의 홈 항목 (4축 앞에 붙는 5번째 칸). */
export const MOBILE_NAV_HOME = {
  id: "home",
  label: "홈",
  shortLabel: "홈",
  href: "/",
};

export function getNavAxisById(axisId) {
  if (!axisId) return null;
  return NAV_AXES.find((axis) => axis.id === axisId) || null;
}

export function getActiveNavAxis(pathname) {
  const norm = normalizePathname(pathname);
  if (!norm || norm === "/" || norm === "/bookmarks/") return null;

  for (const entry of AXIS_ROUTE_PREFIXES) {
    if (entry.prefixes.some((prefix) => norm.startsWith(prefix))) {
      return entry.id;
    }
  }
  return null;
}

/**
 * 모바일 하단 네비게이션에서 active 로 표시할 항목 id.
 * `/` 는 "home", 나머지 하위 경로는 해당 4축 id, 매칭 없으면 null.
 */
export function getActiveMobileNavId(pathname) {
  const norm = normalizePathname(pathname);
  if (!norm) return null;
  if (norm === "/") return MOBILE_NAV_HOME.id;
  return getActiveNavAxis(norm);
}

export function getActiveNavItemHref(pathname) {
  const axisId = getActiveNavAxis(pathname);
  const axis = getNavAxisById(axisId);
  if (!axis) return null;

  const norm = normalizePathname(pathname);
  const candidates = [...axis.items].sort((a, b) => b.href.length - a.href.length);
  for (const item of candidates) {
    if (norm.startsWith(item.href)) {
      return item.href;
    }
  }
  return axis.defaultHref;
}
