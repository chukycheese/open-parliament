import { ExternalLink } from "lucide-react";

/**
 * 무기명·주요 표결 (이슈 #132)
 *
 * 국회 Open API가 의원별 찬반을 주지 않는 무기명 표결을 /votes/ 상단에 따로 보여준다.
 * 데이터는 `web/data/secret-votes.json`(lib/secretVotes.mjs로 검증)에서 온다.
 */
export default function SecretVotesSection({ feed }) {
  const items = feed?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className="secret-votes" aria-labelledby="secret-votes-title">
      <div className="secret-votes-head">
        <h2 id="secret-votes-title" className="secret-votes-title">
          무기명·주요 표결
        </h2>
        {feed?.updatedLabel ? (
          <span className="secret-votes-updated">{feed.updatedLabel} 기준</span>
        ) : null}
      </div>
      <p className="section-lead">{feed.note}</p>

      <ul className="secret-vote-list">
        {items.map((vote) => (
          <li className="secret-vote-card" key={vote.id}>
            <h3 className="secret-vote-card-title">{vote.title}</h3>

            <div className="badges">
              {vote.result ? (
                <span className="badge badge-accent">{vote.result}</span>
              ) : null}
              {vote.voteType ? <span className="badge">{vote.voteType}</span> : null}
              {vote.declaredLabel ? (
                <span className="badge">{vote.declaredLabel} 의결</span>
              ) : null}
            </div>

            <div className="vote-tally">
              {vote.chips.map((chip) => (
                <span className={`vote-chip ${chip.className}`} key={chip.key}>
                  {chip.label} {chip.value ?? "–"}
                </span>
              ))}
              <span className="vote-chip vote-total">{vote.participationLabel}</span>
            </div>

            <dl className="secret-vote-notes">
              {vote.quorumNote ? (
                <>
                  <dt>가결 요건</dt>
                  <dd>{vote.quorumNote}</dd>
                </>
              ) : null}
              {vote.partyNotes ? (
                <>
                  <dt>정황</dt>
                  <dd>{vote.partyNotes}</dd>
                </>
              ) : null}
              {vote.aftermath ? (
                <>
                  <dt>이후 절차</dt>
                  <dd>{vote.aftermath}</dd>
                </>
              ) : null}
            </dl>

            {vote.sourceUrl ? (
              <a
                className="secret-vote-source"
                href={vote.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {vote.sourceLabel || "출처"} 기사 보기
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            ) : null}
          </li>
        ))}
      </ul>

      <p className="secret-vote-footnote">
        무기명 투표는 의원별 찬반이 공개되지 않아, 아래 의원별 표결 명단에는 나오지
        않습니다.
      </p>
    </section>
  );
}
