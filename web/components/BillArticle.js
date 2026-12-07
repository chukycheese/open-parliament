import TagBookmarkList from "@/components/TagBookmarkList";
import BillBookmarkButton from "@/components/BillBookmarkButton";
import { formatDate } from "@/lib/format";
import { describeProcStatus } from "@/lib/billStatus.mjs";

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

export default function BillArticle({
  bill,
  staticDetail = false,
  altRelation = null,
}) {
  const status = describeProcStatus(bill.proc_result);
  const statusLabel = status.isPending
    ? "계류 (위원회·본회의 심사 전)"
    : status.label;
  const timeline = buildTimeline(bill);
  const relation = altRelation ?? bill.alt_relation ?? null;

  const renderAltLink = (item, fallbackLabel) => {
    const label = item.bill_name || fallbackLabel;
    if (!item.href) return <span className="bill-alt-title">{label}</span>;
    if (item.isInternal) {
      return (
        <a href={item.href} className="bill-alt-title">
          {label}
        </a>
      );
    }
    return (
      <a
        href={item.href}
        className="bill-alt-title"
        target="_blank"
        rel="noopener noreferrer"
      >
        {label} ↗
      </a>
    );
  };

  const renderMergedItem = (item) => (
    <li key={item.bill_id} className="bill-alt-item">
      <div className="bill-alt-row">
        {renderAltLink(item, "원안 법안")}
        <span className="bill-alt-meta">
          {item.proposer ? <span>{item.proposer}</span> : null}
          {item.propose_dt ? (
            <span className="subtle">{formatDate(item.propose_dt)}</span>
          ) : null}
        </span>
      </div>
    </li>
  );

  const visibleMerged =
    relation?.type === "alternative" ? relation.merged_bills.slice(0, 6) : [];
  const hiddenMerged =
    relation?.type === "alternative" ? relation.merged_bills.slice(6) : [];

  return (
    <>
      <a href="/" className="breadcrumb">
        ← 목록으로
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
            <span className="badge">{bill.proposer}</span>
            {bill.bill_no ? (
              <span className="badge">의안번호 {bill.bill_no}</span>
            ) : null}
            {bill.committee ? (
              <span className="badge">소관 {bill.committee}</span>
            ) : null}
          </div>
          <div className="article-bookmark-row">
            <BillBookmarkButton bill={bill} staticDetail={staticDetail} />
            <a href="/bookmarks/" className="subtle">
              저장한 법안 모아 보기 →
            </a>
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

          {relation?.type === "merged_into" ? (
            <section className="section bill-alt-section" aria-labelledby="bill-alt-heading">
              <h2 id="bill-alt-heading">대안 반영 안내</h2>
              <div className="bill-alt-callout">
                <p className="bill-alt-desc">
                  이 법안은 위원회 심사를 거쳐 대안반영폐기 처리되었으며, 아래 위원회 대안에 통합 반영되었습니다.
                </p>
                <div className="bill-alt-row">
                  {renderAltLink(relation.alternative, "위원회 대안")}
                  <span className="bill-alt-meta">
                    {relation.alternative.bill_no ? (
                      <span className="badge">의안 {relation.alternative.bill_no}</span>
                    ) : null}
                    {relation.alternative.proc_result ? (
                      <span
                        className={`badge vote-badge ${
                          describeProcStatus(relation.alternative.proc_result).tone
                        }`}
                      >
                        {describeProcStatus(relation.alternative.proc_result).label}
                      </span>
                    ) : null}
                    {relation.alternative.proposer ? (
                      <span>{relation.alternative.proposer}</span>
                    ) : null}
                    {relation.alternative.proc_dt ? (
                      <span className="subtle">
                        의결 {formatDate(relation.alternative.proc_dt)}
                      </span>
                    ) : relation.alternative.propose_dt ? (
                      <span className="subtle">
                        제안 {formatDate(relation.alternative.propose_dt)}
                      </span>
                    ) : null}
                  </span>
                </div>
              </div>
            </section>
          ) : null}

          {relation?.type === "alternative" ? (
            <section className="section bill-alt-section" aria-labelledby="bill-alt-heading">
              <h2 id="bill-alt-heading">
                이 대안에 반영된 법안 ({relation.merged_count}건)
              </h2>
              <p className="subtle">
                위원회 대안으로 통합 심사되면서 함께 대안반영폐기된 발의안 목록입니다.
              </p>
              <ul className="bill-alt-list">
                {visibleMerged.map(renderMergedItem)}
              </ul>
              {hiddenMerged.length ? (
                <details className="details bill-alt-more">
                  <summary>나머지 {hiddenMerged.length}건 더 보기</summary>
                  <ul className="bill-alt-list bill-alt-list-rest">
                    {hiddenMerged.map(renderMergedItem)}
                  </ul>
                </details>
              ) : null}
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
        </div>
      </article>

      <p className="disclaimer">
        이 요약은 국회에 제출된 제안이유·주요내용을 AI가 정리한 보조 자료입니다.
        법안의 정확한 내용과 진행 상황은 국회 의안정보시스템 원문에서 확인하세요.
      </p>
    </>
  );
}
