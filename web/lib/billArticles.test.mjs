import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArticleAnchorHref,
  buildArticleShareUrl,
  normalizeKeyArticles,
} from "./billArticles.mjs";

test("normalizeKeyArticles filters invalid rows and deduplicates ids", () => {
  const result = normalizeKeyArticles([
    null,
    { id: "invalid id!", label: "제1조", text: "내용" },
    { id: "art-132", label: "제132조", title: "", text: "   " },
    {
      id: "art-132",
      label: "제132조",
      title: "근로시간 특례",
      domain: "노동·고용",
      text: "근로기준법 특례 조항",
    },
    {
      id: "art-132",
      label: "제132조 중복",
      title: "중복",
      domain: "노동·고용",
      text: "중복 텍스트",
    },
    {
      id: "art-132-2",
      label: "제132조의2",
      title: "선택근로",
      domain: "노동·고용",
      text: "정산기간 연장",
    },
  ]);

  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    id: "art-132",
    label: "제132조",
    title: "근로시간 특례",
    domain: "노동·고용",
    text: "근로기준법 특례 조항",
  });
  assert.equal(result[1].id, "art-132-2");
});

test("buildArticleAnchorHref and buildArticleShareUrl format static and dynamic links", () => {
  assert.equal(
    buildArticleAnchorHref("PRC_123", "art-132", { staticDetail: true }),
    "/bills/PRC_123/#art-132",
  );
  assert.equal(
    buildArticleAnchorHref("PRC_123", "art-132", { staticDetail: false }),
    "/bills/view/?id=PRC_123#art-132",
  );
  assert.equal(
    buildArticleShareUrl("PRC_123", "art-132-2", {
      staticDetail: true,
      siteUrl: "https://open-parliament.inkstone.workers.dev/",
    }),
    "https://open-parliament.inkstone.workers.dev/bills/PRC_123/#art-132-2",
  );
  assert.equal(buildArticleShareUrl("", "art-132"), "");
});
