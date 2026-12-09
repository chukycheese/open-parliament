import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import StaleDataBanner from "@/components/StaleDataBanner";
import MyDistrictEntry from "@/components/MyDistrictEntry";
import {
  getAllBills,
  getBillFilterOptions,
  getBillListPreview,
  getMeta,
} from "@/lib/data";
import { formatDate } from "@/lib/format";
import BillExplorer from "./BillExplorer";

export default function HomePage() {
  const bills = getAllBills();
  const meta = getMeta(bills);
  const initialBills = getBillListPreview(30);
  const initialFilters = getBillFilterOptions();

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">
          새로 발의된 법안을
          <br />
          한눈에
        </h1>
        <p className="page-lead">
          국회에 접수된 법안의 제안이유와 주요 내용을 AI가 정리합니다. 요약은 원문에
          근거하며, 판단과 평가는 하지 않습니다.
        </p>

        <div className="meta-line">
          <span>
            분석된 법안 <strong>{meta.count}건</strong>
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

        <MyDistrictEntry />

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
