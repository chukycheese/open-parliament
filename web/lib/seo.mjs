/**
 * 사이트 공통 SEO 값.
 *
 * metadataBase(루트 레이아웃)와 OG 이미지·사이트 이름은 페이지 metadata 에서도
 * 같은 값을 써야 한다. Next.js 는 하위 페이지가 openGraph 를 정의하면 상위 값을
 * 통째로 덮어쓰므로, 공유 카드가 페이지마다 달라지지 않도록 여기서 한 번만 정의한다.
 */
export const SITE_URL = "https://open-parliament.inkstone.workers.dev";
export const SITE_NAME = "OpenParliament";
export const SITE_TITLE = "국회 장부";
export const FEED_TITLE = `${SITE_NAME} — ${SITE_TITLE}`;
export const SITE_DESCRIPTION =
  "국회의원이 무엇을 했고 무엇에 투표했는지 적어 두고, 시민이 의견을 낼 지점을 알려주는 곳.";

/**
 * sitemap.xml·canonical·JSON-LD가 모두 같은 꼬리 슬래시 경로를 쓰도록 맞춘다.
 * `/bills` · `bills/` → `/bills/`, 루트는 `/`.
 */
export function pathAt(path) {
  const raw = String(path ?? "/").trim() || "/";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/** RSS 링크 — 루트 레이아웃과 홈이 같은 alternates.types 를 쓴다. */
export const FEED_ALTERNATES = {
  "application/rss+xml": [
    {
      url: "/feed.xml",
      title: FEED_TITLE,
    },
  ],
};

/** 검색엔진 소유권 인증 메타 태그 (Google Search Console · 네이버 서치어드바이저, #125) */
export const SITE_VERIFICATION = {
  google: "aoOUcsDJdzqlmsDgSYaBVou0DCC9uaxxk39y2VBE-Xc",
  other: {
    "naver-site-verification": "b894c3f88bbc7190202696a4c51e8fbe073083a7",
  },
};

export const OG_IMAGE = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: FEED_TITLE,
};

/** og/twitter 카드 공통 필드 — 페이지 metadata 의 openGraph 에 펼쳐 쓴다. */
export const OG_DEFAULTS = {
  siteName: SITE_NAME,
  locale: "ko_KR",
  images: [OG_IMAGE],
};

/**
 * 정적 페이지용 metadata — 페이지 제목·설명과 함께 공유 카드(og:url·og:title·
 * og:description)와 canonical을 그 페이지 값으로 맞춘다.
 * canonical 경로는 sitemap.xml 과 같은 꼬리 슬래시 형식(`/bills/`)을 쓴다.
 * (루트 layout.js의 openGraph는 페이지가 openGraph를 정의하면 통째로 덮어써진다.)
 */
export function pageMetadata({ path, title, description }) {
  const cardTitle = `${title} · ${SITE_TITLE}`;
  return {
    title,
    description,
    alternates: { canonical: pathAt(path) },
    openGraph: {
      title: cardTitle,
      description,
      url: path,
      type: "website",
      ...OG_DEFAULTS,
    },
    twitter: {
      card: "summary_large_image",
      title: cardTitle,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
