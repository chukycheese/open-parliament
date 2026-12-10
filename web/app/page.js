import HomeBriefingClient from "@/components/HomeBriefingClient";
import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import StaleDataBanner from "@/components/StaleDataBanner";
import {
  getAllBills,
  getAllMembers,
  getAllVotes,
  getBillAlternatives,
  getLegislativeNotices,
  getMeta,
  getPetitionsData,
  getStaticBillIds,
} from "@/lib/data";
import { formatDate } from "@/lib/format";
import { buildHomeBriefing } from "@/lib/homeBriefing.mjs";
import { FEED_ALTERNATES, SITE_DESCRIPTION, SITE_TITLE } from "@/lib/seo";
import { datasetJsonLd, jsonLdGraph, websiteJsonLd } from "@/lib/structuredData.mjs";

export const metadata = {
  alternates: { canonical: "/", types: FEED_ALTERNATES },
};

export default function HomePage() {
  const bills = getAllBills();
  const meta = getMeta(bills);
  const briefing = buildHomeBriefing({
    bills,
    votes: getAllVotes(),
    billAlternatives: getBillAlternatives(),
    legislativeNotices: getLegislativeNotices(),
    petitionsData: getPetitionsData(),
    members: getAllMembers(),
    staticBillIds: getStaticBillIds(),
  });

  return (
    <>
      <JsonLd
        data={jsonLdGraph([
          websiteJsonLd(),
          datasetJsonLd({ billCount: meta.count, updated: meta.updated }),
        ])}
      />
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">{SITE_TITLE}</p>
        <h1 className="page-title">오늘의 국회 장부</h1>
        <p className="page-lead">
          {SITE_DESCRIPTION} 내 지역구 의원의 활동과 지금 의견을 낼 수 있는
          입법예고·국민동의청원, 실제로 진전된 국회 안건을 한눈에 정리했습니다.
        </p>

        <div className="meta-line">
          <span>
            분석된 법안 <strong>{meta.count.toLocaleString("ko-KR")}건</strong>
          </span>
          {meta.updated ? (
            <span>
              최근 갱신 <strong>{formatDate(meta.updated)}</strong>
            </span>
          ) : null}
          {meta.latestProposeDate ? (
            <span>
              최신 발의일 <strong>{formatDate(meta.latestProposeDate)}</strong>
            </span>
          ) : null}
          <span>출처 국회 의안정보시스템 · 열린국회정보</span>
        </div>

        <StaleDataBanner meta={meta} />

        <HomeBriefingClient briefing={briefing} totalBillsCount={meta.count} />
      </main>

      <SiteFooter />
    </>
  );
}
