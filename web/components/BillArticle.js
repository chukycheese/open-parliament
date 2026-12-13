import TagBookmarkList from "@/components/TagBookmarkList";
import BillBookmarkButton from "@/components/BillBookmarkButton";
import BillKeyArticles from "@/components/BillKeyArticles";
import BillOpinionBlock from "@/components/BillOpinionBlock";
import BillRelationsBlock from "@/components/BillRelationsBlock";
import CitationCopyButton from "@/components/CitationCopyButton";
import { formatBillNameProposer, formatDate, formatProposer } from "@/lib/format";
import { describeProcStatus } from "@/lib/billStatus.mjs";
import { formatBillCitation } from "@/lib/citation.mjs";

function buildTimeline(bill) {
  // 발의 → 위원회 심사 → 본회의 진행 경과 (국회 API 원기록 기준, CKCZ-69)
  const events = [
    bill.propose_date
      ? { date: bill.propose_date, label: "발의", detail: formatProposer(bill.proposer) || "" }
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

export default function BillArticle({
  bill,
  staticDetail = false,
  alternative = null,
  opinion = null,
  relations = null,
}) {
  const status = describeProcStatus(bill.proc_result);
  const statusLabel = status.isPending
    ? "계류 (위원회·본회의 심사 전)"
    : status.label;
  const timeline = buildTimeline(bill);
  const reflectedIn = alternative?.reflectedIn ?? null;
  const reflectedBills = alternative?.reflected ?? [];
  const citationText = formatBillCitation(bill, { staticDetail });

  return (
    <>
      <a href="/bills/" className="breadcrumb">
        ← 법안 목록으로
      </a>

      <article>
        <header className="article-header">
          <p className="eyebrow">법안 브리프</p>
          <h1 className="article-title">{bill.bill_name}</h1>
          <div className="badges">
            <span
              className={`badge vote-badge ${status.tone}`}
              title={`처리 상태: ${status.groupLabel}`}
            >
              {statusLabel}
              {bill.proc_result && bill.proc_dt
                ? ` · ${formatDate(bill.proc_dt)}`
                : ""}
            </span>
            <span className="badge">{formatDate(bill.propose_date)} 발의</span>
            <span className="badge">{formatProposer(bill.proposer)}</span>
            {bill.bill_no ? (
              <span className="badge">의안번호 {bill.bill_no}</span>
            ) : null}
            {bill.committee ? (
              <span className="badge">소관 {bill.committee}</span>
            ) : null}
          </div>
          <div className="article-bookmark-row">
            <BillBookmarkButton
              bill={bill}
              staticDetail={staticDetail}
              noticeState={opinion?.notice?.state ?? ""}
              hasAlt={Boolean(reflectedIn)}
            />
            <CitationCopyButton text={citationText} />
            <a href="/bookmarks/" className="subtle">
              내 장부에서 모아 보기 →
            </a>
          </div>
        </header>

        <div className="article-body">
          {reflectedIn ? (
            <section className="section alternative-notice">
              <h2>대안 반영 안내</h2>
              <p>
                이 법안은{" "}
                {reflectedIn.committee ? `${reflectedIn.committee} ` : "위원회 "}
                대안 법안에 반영되어 <strong>대안반영폐기</strong>되었습니다.
                {reflectedIn.decision_date
                  ? ` 대안 의결일 ${formatDate(reflectedIn.decision_date)}.`
                  : ""}
              </p>
              <p className="alternative-link">
                {reflectedIn.internal ? (
                  <a href={reflectedIn.href}>
                    대안 법안: {reflectedIn.alt_display_name || reflectedIn.alt_bill_name}
                    {reflectedIn.alt_bill_no ? ` (${reflectedIn.alt_bill_no})` : ""} →
                  </a>
                ) : (
                  <a href={reflectedIn.href} target="_blank" rel="noopener noreferrer">
                    대안 법안: {reflectedIn.alt_display_name || reflectedIn.alt_bill_name}
                    {reflectedIn.alt_bill_no ? ` (${reflectedIn.alt_bill_no})` : ""} ↗
                  </a>
                )}
              </p>
            </section>
          ) : null}

          {reflectedBills.length ? (
            <section className="section alternative-notice">
              <h2>이 대안에 반영된 법안 ({reflectedBills.length}건)</h2>
              <p className="subtle">
                이 대안은 아래 발의안을 반영해 마련되었습니다. 원안은 처리 결과가
                대안반영폐기로 기록됩니다.
              </p>
              <ul className="alternative-list">
                {reflectedBills.map((row) => (
                  <li key={row.bill_id}>
                    {row.internal ? (
                      <a href={row.href}>{formatBillNameProposer(row.bill_name)}</a>
                    ) : (
                      <a href={row.href} target="_blank" rel="noopener noreferrer">
                        {formatBillNameProposer(row.bill_name)} ↗
                      </a>
                    )}
                    <span className="subtle">
                      {row.bill_no ? `의안번호 ${row.bill_no}` : ""}
                      {row.propose_date ? ` · ${formatDate(row.propose_date)} 발의` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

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

          <BillKeyArticles
            billId={bill.bill_id}
            articles={bill.key_articles}
            staticDetail={staticDetail}
          />

          <BillRelationsBlock
            bill={bill}
            relations={relations}
            alternative={alternative}
          />

          {bill.tags?.length ? (
            <section className="section">
              <h2>태그</h2>
              <p className="subtle">태그를 누르면 키워드로 저장되어 북마크에서 모아 볼 수 있습니다.</p>
              <TagBookmarkList tags={bill.tags} />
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

          <BillOpinionBlock bill={bill} opinion={opinion} statusLabel={statusLabel} />
        </div>
      </article>

      <p className="disclaimer">
        이 요약은 국회에 제출된 제안이유·주요내용을 AI가 정리한 보조 자료입니다.
        법안의 정확한 내용과 진행 상황은 국회 의안정보시스템 원문에서 확인하세요.
      </p>
    </>
  );
}
