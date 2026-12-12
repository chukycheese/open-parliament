/**
 * RSS 피드의 lastBuildDate가 `created_at`(SQLite UTC)을 KST로 옮겨 찍는지 확인한다.
 *
 * CI는 `node --test lib/*.test.mjs`만 돌리므로 scripts/build-feed.mjs를 여기서 import한다
 * (스크립트는 직접 실행할 때만 파일을 쓴다).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildFeedXml } from "../scripts/build-feed.mjs";

const rfc822Pattern = /<lastBuildDate>[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0900<\/lastBuildDate>/;

describe("RSS lastBuildDate — created_at은 UTC, 표시는 KST", () => {
  it("UTC 15:00 이후 created_at은 KST 다음 날 시각으로 찍는다", () => {
    const { xml } = buildFeedXml(
      [
        {
          bill_id: "PRC_1",
          bill_name: "테스트 법률안",
          propose_date: "2026-12-11",
          created_at: "2026-12-11 22:17:51",
        },
      ],
      [],
    );
    // 2026-12-11 22:17:51 UTC = 2026-12-12 07:17:51 KST (토요일)
    assert.match(
      xml,
      /<lastBuildDate>Sat, 12 Dec 2026 07:17:51 \+0900<\/lastBuildDate>/,
    );
    assert.match(xml, rfc822Pattern);
  });

  it("UTC 15:00 이전 created_at은 같은 날짜로 찍는다", () => {
    const { xml } = buildFeedXml(
      [
        {
          bill_id: "PRC_2",
          bill_name: "테스트 법률안",
          propose_date: "2026-12-11",
          created_at: "2026-12-11 14:59:59",
        },
      ],
      [],
    );
    assert.match(xml, /<lastBuildDate>Fri, 11 Dec 2026 23:59:59 \+0900<\/lastBuildDate>/);
  });

  it("법안 pubDate는 이미 KST 달력 날짜인 propose_date를 그대로 쓴다", () => {
    const { xml } = buildFeedXml(
      [
        {
          bill_id: "PRC_3",
          bill_name: "테스트 법률안",
          propose_date: "2026-12-11",
          created_at: "2026-12-11 22:17:51",
        },
      ],
      [],
    );
    assert.match(xml, /<pubDate>Fri, 11 Dec 2026 00:00:00 \+0900<\/pubDate>/);
  });
});
