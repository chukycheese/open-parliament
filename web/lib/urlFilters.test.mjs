import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBillsFilterHref,
  buildFilterQueryString,
  getLegacyBillRedirectHref,
  parseFilterParams,
} from "./urlFilters.mjs";

const BILL_SCHEMA = {
  q: { default: "" },
  committee: { default: "전체" },
  status: { default: "전체", allowed: ["전체", "계류", "가결", "폐기·부결"] },
  sort: { default: "propose_desc", allowed: ["propose_desc", "propose_asc", "proc_desc"] },
  page: { default: 1, min: 1 },
  departed: { default: true },
};

describe("urlFilters helpers", () => {
  it("parses valid params and falls back safely for invalid/unknown values", () => {
    const parsed = parseFilterParams(
      "?q=반도체&status=가결&sort=proc_desc&page=4&departed=0",
      BILL_SCHEMA,
    );
    assert.deepEqual(parsed, {
      q: "반도체",
      committee: "전체",
      status: "가결",
      sort: "proc_desc",
      page: 4,
      departed: false,
    });

    const fallback = parseFilterParams(
      "?status=invalid&sort=evil&page=-3&departed=maybe",
      BILL_SCHEMA,
    );
    assert.deepEqual(fallback, {
      q: "",
      committee: "전체",
      status: "전체",
      sort: "propose_desc",
      page: 1,
      departed: true,
    });
  });

  it("omits default values and preserves unmanaged query params", () => {
    const qsAllDefault = buildFilterQueryString(
      {
        q: "",
        committee: "전체",
        status: "전체",
        sort: "propose_desc",
        page: 1,
        departed: true,
      },
      BILL_SCHEMA,
    );
    assert.equal(qsAllDefault, "");

    const qsFiltered = buildFilterQueryString(
      {
        q: "AI",
        committee: "법제사법위원회",
        status: "가결",
        sort: "propose_desc",
        page: 2,
        departed: false,
      },
      BILL_SCHEMA,
      "?utm=test&status=계류",
    );
    const params = new URLSearchParams(qsFiltered);
    assert.equal(params.get("utm"), "test");
    assert.equal(params.get("q"), "AI");
    assert.equal(params.get("committee"), "법제사법위원회");
    assert.equal(params.get("status"), "가결");
    assert.equal(params.get("page"), "2");
    assert.equal(params.get("departed"), "0");
    assert.equal(params.has("sort"), false);
  });

  it("builds /bills/ filter links and detects legacy root query redirects", () => {
    assert.equal(buildBillsFilterHref(), "/bills/");
    assert.equal(buildBillsFilterHref({ q: "", committee: "전체" }), "/bills/");
    assert.equal(
      buildBillsFilterHref({ q: "반도체" }),
      "/bills/?q=%EB%B0%98%EB%8F%84%EC%B2%B4",
    );
    assert.equal(
      buildBillsFilterHref({ committee: "법제사법위원회", status: "대안반영" }),
      "/bills/?committee=%EB%B2%95%EC%A0%9C%EC%82%AC%EB%B2%95%EC%9C%84%EC%9B%90%ED%9A%8C&status=%EB%8C%80%EC%95%88%EB%B0%98%EC%98%81",
    );

    assert.equal(getLegacyBillRedirectHref(""), null);
    assert.equal(getLegacyBillRedirectHref("?utm_source=x"), null);
    assert.equal(getLegacyBillRedirectHref("?q="), null);
    assert.equal(getLegacyBillRedirectHref("?q=AI"), "/bills/?q=AI");
    assert.equal(
      getLegacyBillRedirectHref("?committee=법제사법위원회&status=가결"),
      "/bills/?committee=법제사법위원회&status=가결",
    );
    for (const key of ["q", "committee", "status", "party", "kind", "tag", "proposer", "sort"]) {
      assert.equal(getLegacyBillRedirectHref(`?${key}=test`), `/bills/?${key}=test`);
    }
  });
});
