import Link from "next/link";
import { notFound } from "next/navigation";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllBills, getBill, getVote } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllBills().map((bill) => ({ id: bill.bill_id }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const bill = getBill(id);
  if (!bill) return {};
  return {
    title: bill.bill_name,
    description: bill.one_line_summary,
  };
}

export default async function BillPage({ params }) {
  const { id } = await params;
  const bill = getBill(id);
  if (!bill) notFound();
  const vote = getVote(id);

  const statusTone =
    bill.proc_result?.includes("가결")
      ? "vote-yes"
      : bill.proc_result?.includes("부결")
        ? "vote-no"
        : bill.proc_result
          ? "vote-abstain"
          : "vote-absent";
  const statusLabel = bill.proc_result || "계류 (위원회·본회의 심사 전)";

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <Link href="/" className="breadcrumb">
          ← 목록으로
        </Link>

        <article>
          <header className="article-header">
            <p className="eyebrow">법안 브리프</p>
            <h1 className="article-title">{bill.bill_name}</h1>
            <div className="badges">
              <span className={`badge vote-badge ${statusTone}`}>
                {statusLabel}
                {bill.proc_result && bill.proc_dt
                  ? ` · ${formatDate(bill.proc_dt)}`
                  : ""}
              </span>
              <span className="badge">{formatDate(bill.propose_date)} 발의</span>
              <span className="badge">{bill.proposer}</span>
              {bill.bill_no ? (
                <span className="badge">의안번호 {bill.bill_no}</span>
              ) : null}
              {bill.committee ? (
                <span className="badge">소관 {bill.committee}</span>
              ) : null}
            </div>
          </header>

          <div className="article-body">
            <section className="section">
              <h2>핵심</h2>
              <p className="lead-summary">{bill.one_line_summary}</p>
            </section>

            {bill.key_points?.length ? (
              <section className="section">
                <h2>주요 골자</h2>
                <ul className="bullets">
                  {bill.key_points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="section">
              <h2>영향</h2>
              <div className="impact-grid">
                <div className="panel">
                  <h4>시민</h4>
                  <p>{bill.stakeholder_citizens || "정보 없음"}</p>
                </div>
                <div className="panel">
                  <h4>산업</h4>
                  <p>{bill.stakeholder_industry || "정보 없음"}</p>
                </div>
              </div>
            </section>

            {bill.issues_and_debates ? (
              <section className="section">
                <h2>쟁점</h2>
                <p className="issues">{bill.issues_and_debates}</p>
              </section>
            ) : null}

            {bill.tags?.length ? (
              <section className="section">
                <h2>태그</h2>
                <div className="tags">
                  {bill.tags.map((tag) => (
                    <span key={tag} className="tag">
                      {tag}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            {bill.detail_link ? (
              <div>
                <a
                  href={bill.detail_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="source-link"
                >
                  국회 의안 원문 보기 ↗
                </a>
              </div>
            ) : null}
          </div>
        </article>

        <p className="disclaimer">
          이 요약은 국회에 제출된 제안이유·주요내용을 AI가 정리한 보조 자료입니다.
          법안의 정확한 내용과 진행 상황은 국회 의안정보시스템 원문에서 확인하세요.
        </p>
      </main>

      <SiteFooter />
    </>
  );
}
