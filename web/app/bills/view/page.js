"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { formatDate } from "@/lib/format";

function BillDetailView() {
  const params = useSearchParams();
  const id = params.get("id");
  const [bill, setBill] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!id) {
      setError(true);
      setLoading(false);
      return;
    }
    // Find the chunk containing this bill
    fetch(`/data/bills/index.json`)
      .then((r) => {
        if (!r.ok) throw new Error("index fetch failed");
        return r.json();
      })
      .then((index) => {
        const entry = index.find((b) => b.bill_id === id);
        if (!entry) throw new Error("not found");
        // Fetch detail from chunk
        const chunkIndex = Math.floor(
          index.findIndex((b) => b.bill_id === id) / 500,
        );
        return fetch(`/data/bills/chunks/${chunkIndex}.json`);
      })
      .then((r) => {
        if (!r.ok) throw new Error("chunk fetch failed");
        return r.json();
      })
      .then((chunk) => {
        const detail = chunk.find((b) => b.bill_id === id);
        if (!detail) throw new Error("detail not found");
        setBill(detail);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return (
      <main className="shell page">
        <p className="subtle" role="status" aria-live="polite">법안 정보를 불러오는 중…</p>
      </main>
    );
  }

  if (error || !bill) {
    return (
      <main className="shell page">
        <p className="subtle" role="alert">법안을 찾을 수 없습니다.</p>
        <a href="/bills" className="source-link">← 목록으로</a>
      </main>
    );
  }

  const statusTone = bill.proc_result?.includes("가결")
    ? "vote-yes"
    : bill.proc_result?.includes("부결")
      ? "vote-no"
      : bill.proc_result
        ? "vote-abstain"
        : "vote-absent";
  const statusLabel = bill.proc_result || "계류 (위원회·본회의 심사 전)";

  return (
    <main className="shell page">
      <a href="/bills" className="breadcrumb">← 목록으로</a>
      <article>
        <header className="article-header">
          <p className="eyebrow">법안 브리프</p>
          <h1 className="article-title">{bill.bill_name}</h1>
          <div className="badges">
            <span className={`badge vote-badge ${statusTone}`}>
              {statusLabel}
              {bill.proc_result && bill.proc_dt ? ` · ${formatDate(bill.proc_dt)}` : ""}
            </span>
            <span className="badge">{formatDate(bill.propose_date)} 발의</span>
            <span className="badge">{bill.proposer}</span>
            {bill.bill_no ? <span className="badge">의안번호 {bill.bill_no}</span> : null}
            {bill.committee ? <span className="badge">소관 {bill.committee}</span> : null}
          </div>
        </header>

        <div className="article-body">
          {bill.one_line_summary ? (
            <section className="section">
              <h2>핵심</h2>
              <p className="lead-summary">{bill.one_line_summary}</p>
            </section>
          ) : (
            <section className="section">
              <p className="subtle">AI 분석이 아직 완료되지 않았습니다.</p>
            </section>
          )}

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

          {bill.stakeholder_citizens || bill.stakeholder_industry ? (
            <section className="section">
              <h2>영향</h2>
              <div className="impact-grid">
                {bill.stakeholder_citizens ? (
                  <div className="panel">
                    <h4>시민 영향</h4>
                    <p>{bill.stakeholder_citizens}</p>
                  </div>
                ) : null}
                {bill.stakeholder_industry ? (
                  <div className="panel">
                    <h4>산업 영향</h4>
                    <p>{bill.stakeholder_industry}</p>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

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
                {bill.tags.map((t) => (
                  <span className="tag" key={t}>{t}</span>
                ))}
              </div>
            </section>
          ) : null}

          {bill.detail_link ? (
            <div>
              <a href={bill.detail_link} target="_blank" rel="noopener noreferrer" className="source-link">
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
  );
}

export default function BillViewPage() {
  return (
    <>
      <SiteHeader />
      <Suspense fallback={<main className="shell page"><p className="subtle">로딩 중…</p></main>}>
        <BillDetailView />
      </Suspense>
      <SiteFooter />
    </>
  );
}
