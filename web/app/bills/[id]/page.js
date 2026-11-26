import { notFound } from "next/navigation";
import BookmarkButton from "@/components/BookmarkButton";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllBills, getAllVotes, getBill, getVote } from "@/lib/data";
import { formatDate } from "@/lib/format";

export const dynamicParams = false;

export function generateStaticParams() {
  // 하이브리드 (CKCZ-76): 표결 있는 법안 + 최근 200건만 정적 생성 (SEO 노출)
  // 나머지는 /bills/view/?id=... 클라이언트 렌더링
  const votes = getAllVotes();
  const votedIds = new Set(votes.map((v) => v.bill_id));
  const recent = getAllBills().slice(0, 200).map((b) => b.bill_id);
  const ids = new Set([...votedIds, ...recent]);
  return Array.from(ids).map((id) => ({ id }));
}

function buildTimeline(bill) {
  // 발의 → 위원회 심사 → 본회의 진행 경과 (국회 API 원기록 기준, CKCZ-69)
  const events = [
    bill.propose_date
      ? { date: bill.propose_date, label: "발의", detail: bill.proposer || "" }
      : null,
    bill.committee_dt
      ? { date: bill.committee_dt, label: "소관위원회 회부", detail: bill.committee || "" }
      : null,
    ...(bill.committee_meetings ?? []).map((m) => ({
      date: m.dt,
      label: m.nm || "위원회 회의",
      detail: m.rslt || "",
    })),
    bill.cmt_proc_dt
      ? { date: bill.cmt_proc_dt, label: "소관위원회 처리", detail: bill.cmt_proc_result || "" }
      : null,
    bill.law_proc_dt
      ? { date: bill.law_proc_dt, label: "법사위 처리", detail: bill.law_proc_result || "" }
      : null,
    bill.proc_dt
      ? { date: bill.proc_dt, label: "본회의 의결", detail: bill.proc_result || "" }
      : null,
  ].filter(Boolean);
  // 안정 정렬: 같은 날짜는 위 논리 순서 유지
  return events.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const bill = getBill(id);
  if (!bill) return {};
  return {
    title: `${bill.bill_name} — 국회 법안 브리프`,
    description: bill.one_line_summary,
    openGraph: {
      title: bill.bill_name,
      description: bill.one_line_summary,
      type: "article",
      url: `https://open-parliament.inkstone.workers.dev/bills/${id}/`,
    },
    twitter: {
      card: "summary",
      title: bill.bill_name,
      description: bill.one_line_summary,
    },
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
  const timeline = buildTimeline(bill);

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <a href="/" className="breadcrumb">
          ← 목록으로
        </a>

        <article>
          <header className="article-header">
            <p className="eyebrow">법안 브리프</p>
            <div className="article-title-row">
              <h1 className="article-title">{bill.bill_name}</h1>
              <BookmarkButton billId={bill.bill_id} />
            </div>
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
            {timeline.length > 1 ? (
              <section className="section">
                <h2>심사 경과</h2>
                <ol className="timeline">
                  {timeline.map((event, index) => (
                    <li
                      key={`${event.date}-${event.label}`}
                      className={index === timeline.length - 1 ? "timeline-current" : ""}
                    >
                      <span className="timeline-date">{formatDate(event.date)}</span>
                      <span className="timeline-label">{event.label}</span>
                      {event.detail ? (
                        <span className="timeline-detail">{event.detail}</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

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
