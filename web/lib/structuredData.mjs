/**
 * JSON-LD 구조화 데이터 빌더 (이슈 #125).
 *
 * 정적 페이지가 약 7,000개라 페이지당 노드는 1~2개, 필드는 데이터로 확인되는
 * 값만 넣는다. 확인할 수 없는 값(수상·평점 등)은 넣지 않는다 — 공개 화면에
 * 근거 없는 값이 실리면 안 된다는 이 저장소의 원칙을 구조화 데이터에도 적용한다.
 */
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "./seo.mjs";
import { cleanDistrictText } from "./memberDisplay.mjs";

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

const ASSEMBLY_URL = "https://www.assembly.go.kr/";
const PETITION_HOME_URL = "https://petitions.assembly.go.kr/";

/** 사이트 공통 엔티티 — 페이지 노드가 @id로 가리킨다. */
export function publisherRef() {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_TITLE,
    url: `${SITE_URL}/`,
  };
}

/** 다른 페이지에서 isPartOf로 참조하는 축약 WebSite 노드 (한 줄짜리 자기 설명). */
export function websiteRef() {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_TITLE,
    url: `${SITE_URL}/`,
  };
}

function cleanText(value) {
  if (value == null) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

function truncate(value, max) {
  const text = cleanText(value);
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** `2026-12-01 09:00:00`·`2026-12-01` → `2026-12-01`. 형식이 아니면 null. */
export function isoDate(value) {
  const text = cleanText(value);
  if (!text) return null;
  const head = text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : null;
}

/** null 필드를 지운다 (JSON-LD에 빈 값이 남지 않게). */
function compact(node) {
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export function absoluteUrl(path) {
  return `${SITE_URL}${path}`;
}

/** 홈: WebSite */
export function websiteJsonLd() {
  return compact({
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_TITLE,
    alternateName: SITE_NAME,
    url: `${SITE_URL}/`,
    description: SITE_DESCRIPTION,
    inLanguage: "ko-KR",
    publisher: publisherRef(),
  });
}

/**
 * 홈: Dataset — 이 사이트가 무엇을 담은 기록인지 기계가 읽을 수 있게.
 * (건수는 빌드 시점 스냅샷 값이라 dateModified를 함께 둔다.)
 */
export function datasetJsonLd({ billCount = null, updated = null } = {}) {
  return compact({
    "@type": "Dataset",
    "@id": `${SITE_URL}/#dataset`,
    name: "국회 장부 — 22대 국회 법안·표결·의원 기록",
    description:
      "국회 의안정보시스템과 열린국회정보 공개 데이터로 정리한 22대 국회 법안, 본회의 표결, 의원별 발의·표결, 국민동의청원 기록.",
    url: `${SITE_URL}/bills/`,
    inLanguage: "ko-KR",
    isAccessibleForFree: true,
    keywords: ["국회", "법안", "표결", "국회의원", "입법", "국민동의청원", "대한민국"],
    dateModified: isoDate(updated),
    spatialCoverage: { "@type": "Country", name: "대한민국" },
    creator: publisherRef(),
    publisher: publisherRef(),
    variableMeasured: billCount
      ? [
          { "@type": "PropertyValue", name: "수록 법안 수", value: billCount },
          { "@type": "PropertyValue", name: "표결 단위", value: "본회의 표결" },
        ]
      : undefined,
  });
}

/** 목록·허브 페이지: CollectionPage */
export function collectionPageJsonLd({ path, name, description = null }) {
  return compact({
    "@type": "CollectionPage",
    "@id": `${absoluteUrl(path)}#collection`,
    name,
    description: truncate(description, 300),
    url: absoluteUrl(path),
    inLanguage: "ko-KR",
    isPartOf: websiteRef(),
  });
}

/** 도구 성격의 단일 화면(법안 상세 보기·의원 비교): WebPage */
export function webPageJsonLd({ path, name, description = null }) {
  return compact({
    "@type": "WebPage",
    "@id": `${absoluteUrl(path)}#webpage`,
    name,
    description: truncate(description, 300),
    url: absoluteUrl(path),
    inLanguage: "ko-KR",
    isPartOf: websiteRef(),
  });
}

/** 법안 상세: Legislation (가결된 법안만 legislationPassedBy·legislationDate를 붙인다) */
export function legislationJsonLd(bill, path) {
  const passed = Boolean(bill?.proc_result && /가결/.test(bill.proc_result));
  const procDate = isoDate(bill?.proc_dt);
  return compact({
    "@type": "Legislation",
    "@id": `${absoluteUrl(path)}#legislation`,
    name: cleanText(bill?.bill_name),
    legislationIdentifier: cleanText(bill?.bill_no) || cleanText(bill?.bill_id),
    identifier: cleanText(bill?.bill_id),
    url: absoluteUrl(path),
    description: truncate(bill?.one_line_summary, 300),
    inLanguage: "ko-KR",
    datePublished: isoDate(bill?.propose_date),
    legislationJurisdiction: { "@type": "AdministrativeArea", name: "대한민국" },
    legislationResponsible: cleanText(bill?.committee)
      ? { "@type": "GovernmentOrganization", name: cleanText(bill?.committee) }
      : undefined,
    legislationPassedBy:
      passed && procDate
        ? { "@type": "GovernmentOrganization", name: "대한민국 국회", url: ASSEMBLY_URL }
        : undefined,
    legislationDate: passed ? procDate : undefined,
    isPartOf: websiteRef(),
  });
}

/** 의원 상세: Person */
/**
 * 의원 상세: Person.
 * `contact`는 의원실 공개 연락처(이슈 #134). 확인된 값만 넣고, 없으면 비운다.
 */
export function personJsonLd(member, path, contact = null) {
  const party = cleanText(member?.poly_nm);
  const district = cleanText(cleanDistrictText(member?.orig_nm));
  const departed = cleanText(member?.status) === "이탈";
  const telephone = cleanText(contact?.telephone);
  const email = cleanText(contact?.email);
  return compact({
    "@type": "Person",
    "@id": `${absoluteUrl(path)}#person`,
    name: cleanText(member?.hg_nm),
    jobTitle: departed ? "전직 국회의원" : "국회의원",
    identifier: cleanText(member?.mona_cd),
    url: absoluteUrl(path),
    description: [party, district].filter(Boolean).join(" · ") || null,
    telephone,
    email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    affiliation: party ? { "@type": "PoliticalParty", name: party } : undefined,
    memberOf: { "@type": "GovernmentOrganization", name: "대한민국 국회", url: ASSEMBLY_URL },
  });
}

/** 표결 상세: WebPage (about = 해당 법안) */
export function voteJsonLd(vote, path) {
  const procDate = isoDate(vote?.proc_dt);
  const name = cleanText(vote?.bill_name);
  return compact({
    "@type": "WebPage",
    "@id": `${absoluteUrl(path)}#webpage`,
    name: name ? `표결 · ${name}` : "본회의 표결",
    description: truncate(
      [isoDate(vote?.proc_dt), cleanText(vote?.proc_result), "의원별 표결 명단"]
        .filter(Boolean)
        .join(" · "),
      200,
    ),
    url: absoluteUrl(path),
    inLanguage: "ko-KR",
    datePublished: procDate,
    about: name
      ? compact({
          "@type": "Legislation",
          name,
          identifier: cleanText(vote?.bill_id),
          legislationJurisdiction: { "@type": "AdministrativeArea", name: "대한민국" },
        })
      : undefined,
    isPartOf: websiteRef(),
  });
}

/** 청원 상세: WebPage (동의 수는 InteractionCounter로) */
export function petitionJsonLd(petition, path) {
  const agreeCount = Number.isFinite(Number(petition?.agree_count))
    ? Number(petition.agree_count)
    : null;
  return compact({
    "@type": "WebPage",
    "@id": `${absoluteUrl(path)}#webpage`,
    name: cleanText(petition?.title),
    description: truncate(petition?.summary, 250),
    url: absoluteUrl(path),
    inLanguage: "ko-KR",
    datePublished: isoDate(petition?.registered_date),
    about: { "@type": "Thing", name: "국민동의청원", url: PETITION_HOME_URL },
    interactionStatistic:
      agreeCount === null
        ? undefined
        : {
            "@type": "InteractionCounter",
            name: "동의",
            interactionType: "https://schema.org/EndorseAction",
            userInteractionCount: agreeCount,
          },
    isPartOf: websiteRef(),
  });
}

/** BreadcrumbList — items: [{ name, path }] (마지막 항목은 보통 현재 페이지) */
export function breadcrumbJsonLd(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) =>
      compact({
        "@type": "ListItem",
        position: index + 1,
        name: cleanText(item?.name),
        item: item?.path ? absoluteUrl(item.path) : undefined,
      }),
    ),
  };
}

/** 여러 노드를 @graph 하나로 묶어 script 태그를 한 번만 쓴다. */
export function jsonLdGraph(nodes) {
  return {
    "@context": "https://schema.org",
    "@graph": nodes.filter(Boolean),
  };
}

/**
 * <script type="application/ld+json"> 안에 넣을 문자열.
 * JSON 안의 `<`를 이스케이프해 `</script>`로 조기 종료되지 않게 한다.
 */
export function serializeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
