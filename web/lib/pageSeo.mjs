import { pageMetadata } from "./seo.mjs";
import { collectionPageJsonLd, jsonLdGraph, webPageJsonLd } from "./structuredData.mjs";

/**
 * 목록·허브 페이지의 metadata와 JSON-LD를 한 곳에서 만든다 (이슈 #125).
 * 같은 path·제목·설명이 canonical, OG 카드, 구조화 데이터에 모두 쓰이므로
 * 페이지마다 값을 두 번 적지 않게 한다.
 *
 * kind: "collection" (기록 목록, 기본) | "webpage" (도구 성격의 단일 화면)
 */
export function pageSeo({ path, title, description, kind = "collection" }) {
  const jsonLd =
    kind === "webpage"
      ? webPageJsonLd({ path, name: title, description })
      : collectionPageJsonLd({ path, name: title, description });
  return {
    metadata: pageMetadata({ path, title, description }),
    jsonLd: jsonLdGraph([jsonLd]),
  };
}
