import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFeedXml } from "../scripts/build-feed.mjs";
import {
  FEED_ALTERNATES,
  FEED_TITLE,
  OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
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
