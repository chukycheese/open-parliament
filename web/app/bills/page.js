import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import StaleDataBanner from "@/components/StaleDataBanner";
import {
  getAllBills,
  getBillFilterOptions,
  getBillListPreview,
  getMeta,
} from "@/lib/data";
import { formatDate } from "@/lib/format";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/seo";
import { pageSeo } from "@/lib/pageSeo.mjs";
import BillExplorer from "../BillExplorer";

const seo = pageSeo({
  path: "/bills/",
  title: "전체 법안",
  description:
    "22대 국회에 발의된 전체 법안을 검색어·상임위·처리결과·정당·발의 주체별로 탐색하고 CSV로 내려받을 수 있습니다.",
});

export const metadata = seo.metadata;

export default function BillsPage() {
  const bills = getAllBills();
  const meta = getMeta(bills);
  const initialBills = getBillListPreview(30);
  const initialFilters = getBillFilterOptions();

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">{SITE_TITLE}</p>
        <h1 className="page-title">
          발의된 법안
          <br />
          전체 탐색
        </h1>
        <p className="page-lead">
          {SITE_DESCRIPTION} 발의 법안의 제안이유와 주요 내용은 원문에 근거해 AI가
          정리하며, 판단과 평가는 하지 않습니다.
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
          <span>출처 국회 의안정보시스템</span>
        </div>

        <StaleDataBanner meta={meta} />

        <BillExplorer
          initialBills={initialBills}
          totalCount={meta.count}
          initialFilters={initialFilters}
        />
      </main>

      <SiteFooter />
    </>
  );
}
