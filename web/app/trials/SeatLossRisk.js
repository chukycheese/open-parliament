import { CATEGORIES, SEAT_LOSS_FINE_THRESHOLD_KRW, formatKrw } from "@/lib/trialConstants";
import { formatDate, normalizeDateText } from "@/lib/format";

function CaseBlock({ trial }) {
  const categoryLabel =
    CATEGORIES.find((category) => category.key === trial.category)?.label ?? trial.category;

  return (
    <article className="seat-risk-case">
      <div className="badges">
        <span className="badge badge-accent">{categoryLabel}</span>
        <span className="badge">{normalizeDateText(trial.status_detail || trial.sentence_level)}</span>
      </div>

      <p className="trial-charges">{trial.charges}</p>
      <p className="summary">{normalizeDateText(trial.summary)}</p>

      <ol className="sentence-track" aria-label="심급별 형량">
        {trial.timeline.map((item, index) => (
          <li className="sentence-step" key={`${trial.id}-s${index}`}>
            <span className="sentence-step-label">{item.level}</span>
            <strong className="sentence-step-value">{item.detail}</strong>
            <span className="sentence-step-date">{formatDate(item.date)}</span>
          </li>
        ))}
        {trial.stage ? (
          <li className="sentence-step is-current">
            <span className="sentence-step-label">현재</span>
            <strong className="sentence-step-value">{trial.stage}</strong>
          </li>
        ) : null}
      </ol>

      {trial.standing ? (
        <div
          className={`seat-loss-gauge${trial.standing.over ? " is-over" : ""}`}
        >
          <span className="seat-loss-gauge-line">{trial.standing.line}</span>
          <span className="seat-loss-gauge-basis">
            기준 · {trial.standing.basis} ({trial.standing.threshold})
          </span>
        </div>
      ) : null}

      {trial.seat_loss_note ? (
        <p className="seat-risk-note-line">{normalizeDateText(trial.seat_loss_note)}</p>
      ) : null}

      {trial.unknowns?.length ? (
        <p className="seat-risk-unknown">
          미확인 · {trial.unknowns.join(" / ")}
        </p>
      ) : null}

      <p className="seat-risk-source">
        <span>기준일 {formatDate(trial.as_of)}</span>
        {trial.sources?.length ? (
          <>
            <span aria-hidden="true"> · </span>
            <span>출처 </span>
            {trial.sources.slice(0, 2).map((source, index) => (
              <span key={`${trial.id}-src${index}`}>
                {index > 0 ? " · " : ""}
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  [{source.outlet}] {source.title} ↗
                </a>
              </span>
            ))}
          </>
        ) : null}
      </p>
    </article>
  );
}

export default function SeatLossRisk({ overview }) {
  const { pendingGroups, pendingMemberCount, partyCounts, lostCount } = overview;

  return (
    <section
      className="seat-risk"
      aria-label="의원직 상실 위기 — 선고 후 확정 대기"
    >
      <div className="seat-risk-head">
        <p className="eyebrow seat-risk-eyebrow">의원직 상실 위기</p>
        <h2 id="seat-risk-title" className="seat-risk-title">
          선고 후 확정 대기
        </h2>
        <p className="seat-risk-summary">
          <span>
            확정 대기 <strong>{pendingMemberCount}명</strong>
          </span>
          {partyCounts.map((item) => (
            <span key={item.party}>
              · {item.party} <strong>{item.count}</strong>
            </span>
          ))}
          <span className="seat-risk-summary-lost">
            · 상실 확정 <strong>{lostCount}명</strong>
          </span>
        </p>
        <p className="seat-risk-intro">
          당선무효형(선거·정치자금 사건은 벌금 {formatKrw(SEAT_LOSS_FINE_THRESHOLD_KRW)}{" "}
          이상, 일반 형사 사건은 금고 이상)이 1심·2심에서 선고됐지만 아직 확정되지
          않아 의원직이 걸려 있는 사건입니다. 항소·상고가 끝나 형이 확정되면 의원직을
          잃고, 지역구는 재보궐 선거로, 비례대표는 다음 순번 승계로 이어집니다.
        </p>
      </div>

      {pendingMemberCount === 0 ? (
        <p className="seat-risk-empty">
          기준일 현재 선고 후 확정을 기다리는 의원은 없습니다.
        </p>
      ) : (
        <ul className="seat-risk-list">
          {pendingGroups.map((group) => (
            <li key={group.member} className="card seat-risk-card">
              <div className="trial-head">
                <div>
                  <h3 className="card-title">
                    {group.member_id ? (
                      <a href={`/members/${group.member_id}/`}>{group.member}</a>
                    ) : (
                      group.member
                    )}
                  </h3>
                  <p className="trial-sub">
                    {group.party}
                    {group.district ? ` · ${group.district}` : ""}
                  </p>
                </div>
                <span className="status-pill status-probe">확정 대기</span>
              </div>

              <div className="seat-risk-facts">
                {group.succession ? (
                  <span
                    className={`seat-risk-fact${
                      group.succession.kind === "district" ? " is-district" : ""
                    }`}
                  >
                    {group.succession.line}
                  </span>
                ) : null}
                {group.cases.length > 1 ? (
                  <span className="seat-risk-fact">
                    사건 {group.cases.length}건 · 의원 단위로 묶음
                  </span>
                ) : null}
              </div>

              {group.cases.map((trial) => (
                <CaseBlock key={trial.id} trial={trial} />
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
