import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildFeedXml } from "../scripts/build-feed.mjs";
import {
  FEED_TITLE,
  OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  pageMetadata,
} from "./seo.mjs";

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
