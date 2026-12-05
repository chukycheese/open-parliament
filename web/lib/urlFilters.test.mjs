import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildFilterQueryString,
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
});
