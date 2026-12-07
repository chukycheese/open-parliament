import { procStatusTone } from "@/lib/billStatus.mjs";
import {
  itemTitle,
  progress,
  shortDate,
  stageStates,
  voteHref,
  voteParts,
  yearLabel,
} from "@/lib/budget.mjs";

const RESULT_NAMES = { yes: "찬성", no: "반대", abstain: "기권" };

/**
 * 예산·결산 카드 1장 — 구분·회계연도, 본회의 의결 결과와 찬반 수,
 * 제안 → 예결위 회부·상정·의결 → 본회의 의결 5단계, 원문·표결 링크.
 */
export default function BudgetCard({ item }) {
  const stages = stageStates(item);
  const { done, total, complete } = progress(item);
  const votes = voteParts(item.votes);
  const href = voteHref(item);
  const hasVotes = votes.total > 0;
  const label = `${itemTitle(item.bill_name)} 표결: 찬성 ${votes.yes}, 반대 ${votes.no}, 기권 ${votes.abstain}`;

  return (
    <li className="card budget-card">
      <div className="budget-head">
        <div className="budget-head-main">
          <p className="budget-kicker">
            <span className="budget-kind">{item.kind}</span>
            <span>{yearLabel(item)}</span>
            {item.bill_no ? <span>의안 {item.bill_no}</span> : null}
          </p>
          <h3 className="card-title">
            {item.link_url ? (
              <a href={item.link_url} target="_blank" rel="noopener noreferrer">
                {itemTitle(item.bill_name)}
              </a>
            ) : (
              itemTitle(item.bill_name)
            )}
          </h3>
        </div>
        {item.proc_result ? (
          <span className={`badge vote-badge ${procStatusTone(item.proc_result)}`}>
            {item.proc_result}
          </span>
        ) : null}
      </div>

      {hasVotes ? (
        <div className="budget-vote">
          <p className="budget-vote-figures">
            <span className="budget-vote-yes">찬성 {votes.yes}</span>
            <span className="budget-vote-no">반대 {votes.no}</span>
            <span className="budget-vote-abstain">기권 {votes.abstain}</span>
            <span className="budget-vote-total">표결 {votes.total}</span>
          </p>
          <div className="budget-vote-bar" role="img" aria-label={label}>
            <span
              className="budget-vote-yes-part"
              style={{ width: `${votes.pct.yes}%` }}
            />
            <span
              className="budget-vote-abstain-part"
              style={{ width: `${votes.pct.abstain}%` }}
            />
            <span className="budget-vote-no-part" style={{ width: `${votes.pct.no}%` }} />
          </div>
        </div>
      ) : (
        <p className="budget-vote-missing">표결 기록이 아직 없습니다.</p>
      )}

      <div className="budget-stage-head">
        <span className="budget-stage-head-label">심사 단계</span>
        <span className="budget-stage-head-count">
          {done}/{total}
          {complete ? " · 완료" : ""}
        </span>
      </div>
      <ol className="budget-stages" aria-label="예산안 심사 단계">
        {stages.map((stage) => (
          <li key={stage.key} className={`budget-stage is-${stage.state}`}>
            <span className="budget-stage-dot" aria-hidden="true" />
            <span className="budget-stage-label">{stage.label}</span>
            <span className="budget-stage-date">
              {stage.date ? shortDate(stage.date) : stage.state === "missing" ? "기록 없음" : "—"}
            </span>
          </li>
        ))}
      </ol>

      <div className="budget-links">
        {item.link_url ? (
          <a href={item.link_url} target="_blank" rel="noopener noreferrer">
            의안 원문 ↗
          </a>
        ) : null}
        {href ? <a href={href}>표결 상세 →</a> : null}
        {item.plenary_resolve_dt ? (
          <span className="budget-links-note">
            본회의 의결 {shortDate(item.plenary_resolve_dt)}
          </span>
        ) : null}
      </div>

      {item.party_votes?.length ? (
        <details className="details budget-party">
          <summary>정당별 표결 보기</summary>
          <div className="details-body">
            <table className="budget-party-table">
              <thead>
                <tr>
                  <th scope="col">정당</th>
                  <th scope="col">찬성</th>
                  <th scope="col">반대</th>
                  <th scope="col">기권</th>
                </tr>
              </thead>
              <tbody>
                {item.party_votes.map((party) => (
                  <tr key={party.party}>
                    <th scope="row">{party.party}</th>
                    <td>{party.yes}</td>
                    <td>{party.no}</td>
                    <td>{party.abstain}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="budget-party-note">
              국회 본회의 표결 명단(찬성·반대·기권)을 정당별로 센 값입니다.{" "}
              {RESULT_NAMES.yes}·{RESULT_NAMES.no}·{RESULT_NAMES.abstain} 표시만 세고
              불참은 뺐습니다.
            </p>
          </div>
        </details>
      ) : null}
    </li>
  );
}
