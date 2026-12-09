import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STATIC_SITEMAP_ROUTES } from "./seoRoutes.mjs";

describe("STATIC_SITEMAP_ROUTES", () => {
  it("includes all static top-level tabs including budget, seminars, and sessions", () => {
    for (const expected of [
      "/",
      "/bills/",
      "/bills/view/",
      "/participate/",
      "/notices/",
      "/petitions/",
      "/votes/",
      "/budget/",
      "/members/",
      "/members/compare/",
      "/seminars/",
      "/sessions/",
      "/stats/",
      "/trials/",
      "/bookmarks/",
    ]) {
      assert.ok(STATIC_SITEMAP_ROUTES.includes(expected), `missing ${expected}`);
    }
  });
});
