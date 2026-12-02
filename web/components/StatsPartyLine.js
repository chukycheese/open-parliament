"use client";

import { useMemo, useState } from "react";
import { formatDate } from "@/lib/format";
import { partyColor } from "@/lib/parties";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const choiceClass = (choice) =>
  choice === "반대" ? "no" : choice === "기권" ? "abstain" : "yes";

function PartyRow({ party }) {
  return (
    <li className="defect-party">
      <div className="defect-party-head">
        <span
          className="party-dot"
          style={{ background: partyColor(party.name) }}
          aria-hidden="true"
        />
        <span className="defect-party-name">{party.name}</span>
        <span className="defect-party-tally">
          찬성 {party.yes} · 반대 {party.no} · 기권 {party.abstain}
        </span>
        <span className="badge badge-muted">
          다수 {party.majority ?? "동률"}
        </span>
      </div>
      {party.defectors.length ? (
        <div className="defect-names">
          {party.defectors.map((member) => (
            <span
              key={`${party.name}-${member.name}`}
              className={`defector-chip defector-${choiceClass(member.choice)}`}
            >
              {member.name}
              <em>{member.choice}</em>
            </span>
          ))}
          {party.defectorsHidden ? (
            <span className="subtle">외 {party.defectorsHidden}명</span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default function StatsPartyLine({ partyLine }) {
  const [onlyBothSides, setOnlyBothSides] = useState(false);

  const votes = useMemo(
    () => (onlyBothSides ? partyLine.ranking.filter((v) => v.bothSides) : partyLine.ranking),
    [onlyBothSides, partyLine.ranking],
  );

  if (!partyLine.available) {
    return (
      <div className="empty">
        <p>
          <strong>당론 이탈표 데이터 없음.</strong> {partyLine.reason}
        </p>
        <p className="subtle">
          표결 {number(partyLine.voteTotal)}건 중 명단이 확인된 표결은{" "}
          {number(partyLine.rosterTotal)}건입니다.
        </p>
      </div>
    );
  }

  return (
    <div className="defect-block">
      <div className="defect-toolbar">
        <div className="filter-row" role="group" aria-label="표결 필터">
          <button
            type="button"
            className={`filter-chip${onlyBothSides ? "" : " is-active"}`}
            aria-pressed={!onlyBothSides}
            onClick={() => setOnlyBothSides(false)}
          >
            전체 이탈표
          </button>
          <button
            type="button"
            className={`filter-chip${onlyBothSides ? " is-active" : ""}`}
            aria-pressed={onlyBothSides}
            onClick={() => setOnlyBothSides(true)}
          >
            여야 모두 이탈 {number(partyLine.bothSidesCount)}
          </button>
        </div>
        <span className="subtle">
          이탈표가 있는 표결 {number(partyLine.defectionVoteCount)}건 중 상위{" "}
          {number(partyLine.ranking.length)}건
        </span>
      </div>

      {votes.length === 0 ? (
        <div className="empty">
          <p>
            이 조건에 맞는 표결이 없습니다. &ldquo;여야 모두 이탈&rdquo;은 10명
            이상 정당 두 곳 이상에서 각각 2명 이상 이탈한 표결입니다.
          </p>
          <button
            type="button"
            className="empty-reset"
            onClick={() => setOnlyBothSides(false)}
          >
            전체 이탈표 보기
          </button>
        </div>
      ) : (
        <ol className="defect-list">
          {votes.map((vote, index) => {
            const inlineParties = vote.parties.filter((p) => p.defectorCount > 0);
            const inlineNames = new Set(inlineParties.map((p) => p.name));
            const otherParties = vote.parties.filter((p) => !inlineNames.has(p.name));
            return (
              <li
                className={`defect-card${vote.bothSides ? " is-both" : ""}`}
                key={vote.bill_id}
              >
                <div className="defect-head">
                  <span className="defect-rank" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="defect-title">
                    <h3>
                      <a href={`/votes/${vote.bill_id}/`}>{vote.bill_name}</a>
                    </h3>
                    <p className="subtle">
                      {formatDate(vote.proc_dt)} 의결
                      {vote.proc_result ? ` · ${vote.proc_result}` : ""}
                    </p>
                  </div>
                  <span className="defect-total">
                    <strong>{number(vote.total)}</strong>명 이탈
                  </span>
                </div>

                <div className="defect-split">
                  <span className="vote-chip vote-no">반대 {number(vote.byChoice.반대)}</span>
                  <span className="vote-chip vote-abstain">
                    기권 {number(vote.byChoice.기권)}
                  </span>
                  {vote.byChoice.찬성 ? (
                    <span className="vote-chip vote-yes">
                      찬성 {number(vote.byChoice.찬성)}
                    </span>
                  ) : null}
                  {vote.bothSides ? (
                    <span className="badge badge-accent">여야 모두 이탈</span>
                  ) : null}
                </div>

                <ul className="defect-parties">
                  {inlineParties.map((party) => (
                    <PartyRow key={`${vote.bill_id}-${party.name}`} party={party} />
                  ))}
                </ul>

                {otherParties.length ? (
                  <details className="details defect-others">
                    <summary>
                      이탈 없는 정당 포함, 정당별 표결 전체 보기 ({vote.parties.length}
                      개 정당)
                    </summary>
                    <div className="details-body">
                      <ul className="defect-parties">
                        {otherParties.map((party) => (
                          <PartyRow key={`${vote.bill_id}-${party.name}`} party={party} />
                        ))}
                      </ul>
                    </div>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <p className="stats-note">
        &ldquo;이탈&rdquo;은 같은 정당 투표 참여자의 최다 표결과 다르다는 사실
        표시일 뿐, 평가나 점수가 아닙니다. 불참은 이탈로 세지 않습니다.
      </p>
    </div>
  );
}
