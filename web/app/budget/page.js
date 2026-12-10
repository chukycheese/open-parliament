import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getBudgetData } from "@/lib/data";
import { highlights, shortDate, summarize } from "@/lib/budget.mjs";
import { pageSeo } from "@/lib/pageSeo.mjs";
import BudgetCard from "./BudgetCard";
import BudgetExplorer from "./BudgetExplorer";

const seo = pageSeo({
  path: "/budget/",
  title: "예산·결산",
  description:
    "22대 국회의 예산안·기금운용계획안·추가경정예산안·결산이 예결위와 본회의를 거치며 어디까지 왔는지, 본회의 찬성·반대·기권 수와 함께 정리했습니다. 출처 국회 열린국회정보.",
});

export const metadata = seo.metadata;

export default function BudgetPage() {
  const data = getBudgetData();
  const items = data?.items ?? [];
  const stats = summarize(items);
  const latest = highlights(items, 6);
  const updatedAt = data?.data_updated_at;

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">예산·결산</p>
        <h1 className="page-title">
          예산과 결산은
          <br />
          어디까지 왔나
        </h1>
        <p className="page-lead">
          22대 국회가 처리한 예산안·기금운용계획안·추가경정예산안·결산을 회계연도와
          구분으로 모았습니다. 안건마다 제안부터 예산결산특별위원회 회부·상정·의결,
          본회의 의결까지 다섯 단계를 짚고, 본회의 표결의 찬성·반대·기권 수를 함께
          적었습니다. 표결 수와 처리 결과는 국회가 공표한 값 그대로입니다.
        </p>

        <div className="meta-line">
          {updatedAt ? (
            <span>
              기준일 <strong>{shortDate(updatedAt)}</strong>
            </span>
          ) : null}
          <span>
            22대 안건 <strong>{stats.total}건</strong>
          </span>
          <span>
            본회의 의결 <strong>{stats.resolved}건</strong>
          </span>
          <span>
            표결 수 확인 <strong>{stats.withVotes}건</strong>
          </span>
          <a
            href="https://open.assembly.go.kr/portal/bpm/prc/prcMstPage.do"
            target="_blank"
            rel="noopener noreferrer"
          >
            출처: 국회 의정활동 통합현황 ↗
          </a>
        </div>

        {items.length === 0 ? (
          <div className="empty">
            예산·결산 데이터를 아직 받지 못했습니다. 다음 수집이 끝나면 이 화면에
            채워집니다.
          </div>
        ) : (
          <>
            <section className="budget-section" aria-labelledby="budget-latest-title">
              <div className="budget-section-head">
                <h2 id="budget-latest-title">최근 본회의 의결</h2>
                <p className="budget-section-note">
                  가장 최근 의결일 묶음입니다. 카드를 누르면 국회 의안정보 원문으로
                  이동합니다.
                </p>
              </div>
              <ul className="budget-list budget-highlight-list">
                {latest.map((item) => (
                  <BudgetCard key={`top-${item.key}`} item={item} />
                ))}
              </ul>
            </section>

            <section className="budget-section" aria-labelledby="budget-all-title">
              <div className="budget-section-head">
                <h2 id="budget-all-title">22대 예산·결산 전체</h2>
                <p className="budget-section-note">
                  회계연도와 구분으로 걸러 볼 수 있습니다. 예결위 의결일이 원천에
                  기록되지 않은 안건은 &lsquo;기록 없음&rsquo;으로 표시했습니다.
                </p>
              </div>
              <BudgetExplorer items={items} />
            </section>
          </>
        )}
      </main>

      <SiteFooter />
    </>
  );
}
