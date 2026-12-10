import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFeedXml } from "../scripts/build-feed.mjs";
import { buildSitemapXml, sitemapEntries } from "../scripts/build-seo.mjs";
import {
  FEED_ALTERNATES,
  FEED_TITLE,
  OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
  SITE_VERIFICATION,
  pageMetadata,
  pathAt,
} from "./seo.mjs";
import { STATIC_SITEMAP_ROUTES } from "./seoRoutes.mjs";

describe("seo branding constants and metadata", () => {
  it("uses 국회 장부 brand title and civic ledger subtitle", () => {
    assert.equal(SITE_TITLE, "국회 장부");
    assert.equal(
      SITE_DESCRIPTION,
      "국회의원이 무엇을 했고 무엇에 투표했는지 적어 두고, 시민이 의견을 낼 지점을 알려주는 곳.",
    );
    assert.equal(FEED_TITLE, `${SITE_NAME} — 국회 장부`);
    assert.equal(OG_IMAGE.alt, `${SITE_NAME} — 국회 장부`);

    const combined = [SITE_TITLE, SITE_DESCRIPTION, FEED_TITLE, OG_IMAGE.alt].join(" ");
    assert.ok(!combined.includes("국회 법안 브리프"));
    assert.ok(!combined.includes("열린국회"));
  });

  it("builds pageMetadata with the updated brand suffix", () => {
    const meta = pageMetadata({
      path: "/votes/",
      title: "본회의 표결",
      description: "22대 국회 본회의 표결 결과와 의원별 표결 명단.",
    });
    assert.equal(meta.title, "본회의 표결");
    assert.equal(meta.openGraph.title, "본회의 표결 · 국회 장부");
    assert.equal(meta.twitter.title, "본회의 표결 · 국회 장부");
    assert.equal(meta.alternates.canonical, "/votes/");
  });

  it("canonical 경로를 sitemap과 같은 꼬리 슬래시 형식으로 맞춘다", () => {
    assert.equal(pathAt("/bills"), "/bills/");
    assert.equal(pathAt("bills/"), "/bills/");
    assert.equal(pathAt("/"), "/");
    assert.equal(pathAt(""), "/");

    for (const route of STATIC_SITEMAP_ROUTES) {
      const meta = pageMetadata({ path: route, title: "t", description: "d" });
      assert.equal(meta.alternates.canonical, route);
      assert.ok(route.endsWith("/"), route);
    }
  });

  it("루트 레이아웃과 홈이 같은 RSS alternates를 쓴다", () => {
    assert.deepEqual(FEED_ALTERNATES["application/rss+xml"][0], {
      url: "/feed.xml",
      title: FEED_TITLE,
    });
    assert.equal(SITE_URL, "https://open-parliament.inkstone.workers.dev");
  });

  it("exposes search console and naver verification metadata", () => {
    assert.equal(
      SITE_VERIFICATION.google,
      "aoOUcsDJdzqlmsDgSYaBVou0DCC9uaxxk39y2VBE-Xc",
    );
    assert.equal(
      SITE_VERIFICATION.other["naver-site-verification"],
      "b894c3f88bbc7190202696a4c51e8fbe073083a7",
    );
  });

  it("builds sitemap urls for pages the build actually emits", () => {
    const entries = sitemapEntries({
      bills: [
        { bill_id: "PRC_A", propose_date: "2026-12-01", proc_dt: "2026-12-05" },
        { bill_id: "PRC_B", propose_date: "2026-11-30", proc_dt: null },
      ],
      votes: [{ bill_id: "PRC_A", proc_dt: "2026-12-05" }],
      members: [{ mona_cd: "M001" }],
      petitions: [{ petit_id: "P001", agree_begin_date: "2026-11-20" }],
    });
    const paths = entries.map((entry) => entry.path);

    for (const route of STATIC_SITEMAP_ROUTES) assert.ok(paths.includes(route), route);
    assert.ok(paths.includes("/bills/PRC_A/"));
    assert.ok(paths.includes("/votes/PRC_A/"));
    assert.ok(paths.includes("/members/M001/"));
    assert.ok(paths.includes("/petitions/P001/"));
    assert.ok(paths.every((p) => p.endsWith("/")), "all paths use a trailing slash");
    assert.equal(new Set(paths).size, paths.length, "no duplicate loc");

    const xml = buildSitemapXml(entries);
    assert.ok(xml.includes(`<loc>${SITE_URL}/</loc>`));
    assert.ok(xml.includes(`<loc>${SITE_URL}/bills/PRC_A/</loc>`));
    assert.ok(xml.includes("<lastmod>2026-12-05</lastmod>"));
  });

  it("sitemap은 법안 데이터에 없는 표결 전용 bill_id를 싣지 않는다", () => {
    // 표결에는 data/bills.json 에 없는 id 가 섞인다 (예: 22대 이전 법안).
    // 그 id 의 /bills/{id}/ 페이지는 만들어지지 않으므로 sitemap 에 넣으면 404가 된다.
    const entries = sitemapEntries({
      bills: [{ bill_id: "PRC_KNOWN", propose_date: "2026-12-01" }],
      votes: [
        { bill_id: "PRC_KNOWN", proc_dt: "2026-12-05" },
        { bill_id: "PRC_UNKNOWN", proc_dt: "2026-12-05" },
        { bill_id: "PRC_KNOWN", alt_bill_id: "PRC_ALT_MISSING" },
      ],
    });
    const paths = entries.map((entry) => entry.path);

    assert.ok(paths.includes("/bills/PRC_KNOWN/"));
    assert.ok(!paths.includes("/bills/PRC_UNKNOWN/"));
    assert.ok(!paths.includes("/bills/PRC_ALT_MISSING/"));
    // 표결 페이지 자체는 vote 목록으로 만들어지므로 남는다.
    assert.ok(paths.includes("/votes/PRC_UNKNOWN/"));
  });

  it("emits updated channel title and description in buildFeedXml", () => {
    const { xml } = buildFeedXml(
      [
        {
          bill_id: "PRC_TEST",
          bill_name: "테스트 법률안",
          propose_date: "2026-12-01",
          one_line_summary: "테스트 요약",
          committee: "법제사법위원회",
          created_at: "2026-12-01 09:00:00",
        },
      ],
      [],
    );
    assert.ok(xml.includes(`<title>${FEED_TITLE}</title>`));
    assert.ok(xml.includes(`<description>${SITE_DESCRIPTION}</description>`));
    assert.ok(!xml.includes("국회 법안 브리프"));
    assert.ok(!xml.includes("의정 모니터링"));
    assert.ok(!xml.includes("열린국회"));
  });
});
