import { sampleNote } from "@/lib/voteParticipation.mjs";
import { partyColor } from "@/lib/parties";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const percent = (value) => (value == null ? "—" : `${value}%`);
const CHIP_LIMIT = 12;

function PartyRateRow({ party }) {
  return (
    <li className="vp-party">
      <span className="party-dot" style={{ background: partyColor(party.name) }} aria-hidden="true" />
      <span className="vp-party-name">
        {party.name}
        <span className="subtle"> {number(party.members)}명</span>
      </span>
      <span className="vp-party-bar" aria-hidden="true">
        <span style={{ width: `${Math.min(party.rate ?? 0, 100)}%` }} />
      </span>
      <span className="vp-party-figure">
        <strong className="vp-party-rate">{percent(party.rate)}</strong>
        <span className="vp-party-count subtle">불참 {number(party.absent)}</span>
      </span>
    </li>
  );
}

export default function StatsVoteParticipation({ participation }) {
  if (!participation) return null;

  if (!participation.available) {
    return (
      <div className="empty">
        <p>
          <strong>표결 참여율 데이터 없음.</strong> {participation.reason}
        </p>
      </div>
    );
  }

  const {
    overall,
    parties,
    absentTop,
    presentFull,
    presentFullCount,
    sampleVotes,
    memberTotal,
    minSample,
    lowCoverage,
  } = participation;
  const topAbsent = absentTop[0] ?? null;
  const chips = presentFull.slice(0, CHIP_LIMIT);
  const hiddenChips = Math.max(0, presentFullCount - chips.length);

  return (
    <div className="vp-block">
      <div className="vp-grid">
        <div className="vp-card">
          <span className="stat-label">표본 표결</span>
          <span className="stat-value">
            {number(sampleVotes)}
            <span className="stat-unit">건</span>
          </span>
          <span className="stat-note">수집된 본회의 표결</span>
        </div>
        <div className="vp-card">
          <span className="stat-label">전체 참여율</span>
          <span className="stat-value">
            {percent(overall.rate)}
          </span>
          <span className="stat-note">
            표 {number(overall.cast)} / {number(overall.total)}건
          </span>
        </div>
        <div className="vp-card">
          <span className="stat-label">불참이 가장 많은 의원</span>
          <span className="stat-value vp-card-name">{topAbsent ? topAbsent.name : "—"}</span>
          <span className="stat-note">
            {topAbsent
              ? `${topAbsent.party} · 불참 ${number(topAbsent.absent)}건 · 참여율 ${percent(topAbsent.rate)}`
              : "불참 기록 없음"}
          </span>
        </div>
        <div className="vp-card">
          <span className="stat-label">전 표결 참여</span>
          <span className="stat-value">
            {number(presentFullCount)}
            <span className="stat-unit">명</span>
          </span>
          <span className="stat-note">불참 0건</span>
        </div>
      </div>

      {lowCoverage ? (
        <div className="notice notice-warn" role="note">
          <strong>표본 부족</strong>
          <p>
            수집된 본회의 표결이 {number(sampleVotes)}건뿐입니다. 표본이{" "}
            {number(minSample)}건을 넘지 않으면 의원 한두 번의 불참으로 순위가
            크게 흔들리므로, 순위는 참고용으로만 봐 주세요.
          </p>
        </div>
      ) : null}

      <p className="stats-note">{sampleNote(participation)}</p>

      <div className="vp-columns">
        <div className="vp-column">
          <h3 className="vp-subtitle">정당별 평균 참여율</h3>
          <ul className="vp-party-list">
            {parties.map((party) => (
              <PartyRateRow key={party.name} party={party} />
            ))}
          </ul>
          <p className="subtle">
            정당은 수집 시점 기준이며, 의원별 비율의 평균이 아니라 표 수 합계로
            계산합니다(표결에 많이 나온 의원의 영향이 더 큼).
          </p>
        </div>

        <div className="vp-column">
          <h3 className="vp-subtitle">참여율 100% 의원</h3>
          {presentFull.length ? (
            <>
              <div className="vp-chips">
                {chips.map((member) => (
                  <a
                    key={member.id}
                    className="vp-chip"
                    href={`/members/${member.id}/`}
                    style={{ borderColor: `${partyColor(member.party)}66` }}
                  >
                    {member.name}
                    <em>{member.party}</em>
                  </a>
                ))}
                {hiddenChips ? <span className="subtle">외 {hiddenChips}명</span> : null}
              </div>
              <p className="subtle">
                수집된 표결 {number(sampleVotes)}건에 모두 이름을 올린 의원입니다.
                결석이 아니라 &lsquo;표결 참여&rsquo; 기록이 없는 경우도 포함됩니다.
              </p>
            </>
          ) : (
            <p className="subtle">불참 0건인 의원이 없습니다.</p>
          )}
        </div>
      </div>

      <div className="vp-column">
        <h3 className="vp-subtitle">불참 상위 {number(absentTop.length)}명</h3>
        {absentTop.length ? (
          <div className="table-wrap">
            <table className="data-table vp-table">
              <thead>
                <tr>
                  <th scope="col">순위</th>
                  <th scope="col">의원</th>
                  <th scope="col">정당</th>
                  <th scope="col" className="num">대상 표결</th>
                  <th scope="col" className="num">불참</th>
                  <th scope="col" className="num">참여율</th>
                </tr>
              </thead>
              <tbody>
                {absentTop.map((member, index) => (
                  <tr key={member.id}>
                    <td>{index + 1}</td>
                    <td>
                      <a href={`/members/${member.id}/`}>{member.name}</a>
                    </td>
                    <td>{member.party}</td>
                    <td className="num">{number(member.total)}</td>
                    <td className="num">{number(member.absent)}</td>
                    <td className="num">{percent(member.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="subtle">불참 기록이 있는 의원이 없습니다.</p>
        )}
        <p className="subtle">
          대상 표결 {number(minSample)}건 이상인 재직 의원만 순위에 넣습니다. 임기
          중 이탈한 의원은 제외합니다.
        </p>
      </div>
    </div>
  );
}
