import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MOBILE_NAV_HOME,
  NAV_AXES,
  getActiveMobileNavId,
  getActiveNavAxis,
  getActiveNavItemHref,
  getNavAxisById,
  normalizePathname,
} from "./navigation.mjs";

describe("navigation 4-axis IA", () => {
  it("defines the canonical 4 axes with expected defaults and child routes", () => {
    assert.deepEqual(
      NAV_AXES.map((a) => ({ id: a.id, label: a.label, defaultHref: a.defaultHref })),
      [
        { id: "members", label: "의원", defaultHref: "/members/" },
        { id: "legislation", label: "입법·표결", defaultHref: "/bills/" },
        { id: "participate", label: "의견·청원", defaultHref: "/participate/" },
        { id: "records", label: "기록·통계", defaultHref: "/stats/" },
      ],
    );

    const allHrefs = NAV_AXES.flatMap((a) => a.items.map((item) => item.href));
    for (const expected of [
      "/members/",
      "/members/compare/",
      "/bills/",
      "/votes/",
      "/budget/",
      "/participate/",
      "/notices/",
      "/petitions/",
      "/stats/",
      "/sessions/",
      "/seminars/",
      "/trials/",
    ]) {
      assert.ok(allHrefs.includes(expected), `missing canonical route ${expected}`);
    }
  });

  it("normalizes pathnames safely", () => {
    assert.equal(normalizePathname("/"), "/");
    assert.equal(normalizePathname("/members"), "/members/");
    assert.equal(normalizePathname("/members/compare/?a=1#top"), "/members/compare/");
    assert.equal(normalizePathname("bills//view"), "/bills/view/");
    assert.equal(normalizePathname(""), "");
    assert.equal(normalizePathname(null), "");
  });

  it("maps every sub-route to its active axis", () => {
    assert.equal(getActiveNavAxis("/"), null);
    assert.equal(getActiveNavAxis("/bookmarks/"), null);
    assert.equal(getActiveNavAxis("/bookmarks"), null);
    assert.equal(getActiveNavAxis(""), null);

    assert.equal(getActiveNavAxis("/members/"), "members");
    assert.equal(getActiveNavAxis("/members/M123/"), "members");
    assert.equal(getActiveNavAxis("/members/compare/"), "members");

    assert.equal(getActiveNavAxis("/bills/"), "legislation");
    assert.equal(getActiveNavAxis("/bills/view/?id=PRC_1"), "legislation");
    assert.equal(getActiveNavAxis("/bills/PRC_123/"), "legislation");
    assert.equal(getActiveNavAxis("/votes/"), "legislation");
    assert.equal(getActiveNavAxis("/votes/PRC_123/"), "legislation");
    assert.equal(getActiveNavAxis("/budget/"), "legislation");

    assert.equal(getActiveNavAxis("/participate/"), "participate");
    assert.equal(getActiveNavAxis("/notices/"), "participate");
    assert.equal(getActiveNavAxis("/petitions/"), "participate");
    assert.equal(getActiveNavAxis("/petitions/P123/"), "participate");

    assert.equal(getActiveNavAxis("/stats/"), "records");
    assert.equal(getActiveNavAxis("/sessions/"), "records");
    assert.equal(getActiveNavAxis("/seminars/"), "records");
    assert.equal(getActiveNavAxis("/trials/"), "records");
    assert.equal(getActiveNavAxis("/trials/T1/"), "records");
  });

  it("matches longest child route for active sub-navigation item", () => {
    assert.equal(getActiveNavItemHref("/"), null);
    assert.equal(getActiveNavItemHref("/bookmarks/"), null);
    assert.equal(getActiveNavItemHref("/members/"), "/members/");
    assert.equal(getActiveNavItemHref("/members/M123/"), "/members/");
    assert.equal(getActiveNavItemHref("/members/compare/"), "/members/compare/");
    assert.equal(getActiveNavItemHref("/bills/PRC_123/"), "/bills/");
    assert.equal(getActiveNavItemHref("/votes/PRC_123/"), "/votes/");
    assert.equal(getActiveNavItemHref("/budget/"), "/budget/");
    assert.equal(getActiveNavItemHref("/participate/"), "/participate/");
    assert.equal(getActiveNavItemHref("/notices/"), "/notices/");
    assert.equal(getActiveNavItemHref("/petitions/P1/"), "/petitions/");
    assert.equal(getActiveNavItemHref("/stats/"), "/stats/");
    assert.equal(getActiveNavItemHref("/sessions/"), "/sessions/");
    assert.equal(getActiveNavItemHref("/seminars/"), "/seminars/");
    assert.equal(getActiveNavItemHref("/trials/T1/"), "/trials/");
  });

  it("looks up axis metadata by id", () => {
    assert.equal(getNavAxisById("participate")?.label, "의견·청원");
    assert.equal(getNavAxisById("missing"), null);
  });

  it("keeps 2-char short labels for the mobile bottom nav without changing axis labels", () => {
    assert.deepEqual(
      NAV_AXES.map((a) => ({ id: a.id, label: a.label, shortLabel: a.shortLabel })),
      [
        { id: "members", label: "의원", shortLabel: "의원" },
        { id: "legislation", label: "입법·표결", shortLabel: "입법" },
        { id: "participate", label: "의견·청원", shortLabel: "참여" },
        { id: "records", label: "기록·통계", shortLabel: "기록" },
      ],
    );
    assert.equal(MOBILE_NAV_HOME.label, "홈");
    assert.equal(MOBILE_NAV_HOME.shortLabel, "홈");
    assert.equal(MOBILE_NAV_HOME.href, "/");
  });

  it("marks the active mobile bottom-nav item for home and every sub-route", () => {
    assert.equal(getActiveMobileNavId("/"), "home");
    assert.equal(getActiveMobileNavId(""), null);
    assert.equal(getActiveMobileNavId("/bookmarks/"), null);

    assert.equal(getActiveMobileNavId("/members/"), "members");
    assert.equal(getActiveMobileNavId("/members/compare/"), "members");

    assert.equal(getActiveMobileNavId("/bills/"), "legislation");
    assert.equal(getActiveMobileNavId("/laws/"), "legislation");
    assert.equal(getActiveMobileNavId("/votes/"), "legislation");
    assert.equal(getActiveMobileNavId("/budget/"), "legislation");

    assert.equal(getActiveMobileNavId("/participate/"), "participate");
    assert.equal(getActiveMobileNavId("/notices/"), "participate");
    assert.equal(getActiveMobileNavId("/petitions/"), "participate");

    assert.equal(getActiveMobileNavId("/stats/"), "records");
    assert.equal(getActiveMobileNavId("/sessions/"), "records");
    assert.equal(getActiveMobileNavId("/seminars/"), "records");
    assert.equal(getActiveMobileNavId("/trials/"), "records");
  });
});
