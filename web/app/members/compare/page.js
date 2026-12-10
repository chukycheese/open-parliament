import { Suspense } from "react";
import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import MemberCompare from "@/components/MemberCompare";
import { pageSeo } from "@/lib/pageSeo.mjs";

const seo = pageSeo({
  path: "/members/compare/",
  title: "의원 비교",
  description:
    "두 국회의원의 정당·지역구·발의 건수·공동발의 겹침·본회의 표결 일치율을 나란히 비교합니다.",
  kind: "webpage",
});

export const metadata = seo.metadata;

export default function ComparePage() {
  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">의원 비교</h1>
        <p className="page-lead">
          두 의원을 골라 소속 정당·지역구·발의 건수·공동발의 겹침·본회의 표결
          일치율을 나란히 봅니다. 표결 일치율은 두 의원이 모두 표를 던진
          본회의 표결만 모아 계산합니다(불참은 제외).
        </p>

        <Suspense
          fallback={
            <p className="subtle" role="status">
              비교 화면을 불러오는 중…
            </p>
          }
        >
          <MemberCompare />
        </Suspense>
      </main>

      <SiteFooter />
    </>
  );
}
