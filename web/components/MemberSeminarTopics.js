import { OTHER_TOPIC, TOPIC_COLORS, topicLabel } from "@/lib/topicTags.mjs";
import {
  PROPOSAL_SAMPLE_MIN,
  formatKoreanDate,
  mergedTopicRows,
  profileSummary,
  share,
  toTopicRows,
  weekdayLabel,
} from "@/lib/seminars.mjs";

const DISTRIBUTION_TOPICS = 7;

/**
 * 「주최 세미나와 입법」 — 주제별로 세미나 건수와 대표발의 건수를 나란히 둔다.
 * 점수·순위 없음. 매칭 방식과 분류 한계를 각주로 붙인다.
 */
export function MemberSeminarSection({ memberId, stats }) {
  const data = stats?.members?.[memberId];
  if (!data) {
    return (
      <section className="section stats-section member-section" aria-labelledby="member-seminars">
        <h2 id="member-seminars">주최 세미나와 입법</h2>
        <p className="subtle">
          이 의원의 세미나·입법 주제 집계가 아직 없습니다. 데이터 파이프라인이
          세미나를 수집하면 다음 빌드부터 나타납니다.
        </p>
      </section>
    );
  }
  const rows = mergedTopicRows(data);
  const seminarTotal = data.seminars?.total ?? 0;
  const proposalTotal = data.proposals?.total ?? 0;
  const recent = data.seminars?.recent ?? [];
  const window = stats?.window;

  return (
    <section className="section stats-section member-section" aria-labelledby="member-seminars">
      <h2 id="member-seminars">주최 세미나와 입법</h2>
      <p className="section-lead">
        국회도서관에 등록된 주최 세미나·토론회 {seminarTotal}건과 대표발의
        법안 {proposalTotal}건을 같은 키워드 기준으로 분류해 나란히 놓았습니다.
        {window ? ` 세미나 수집 기간은 ${window.from} ~ ${window.to}입니다.` : null}
      </p>

      <div className="meta-line">
        <span>
          주최 세미나 <strong>{seminarTotal}건</strong>
        </span>
        <span>
          대표발의 <strong>{proposalTotal}건</strong>
        </span>
        {data.excluded_seminars > 0 ? (
          <span>
            이름 매칭에서 제외된 세미나{" "}
            <strong>{data.excluded_seminars}건</strong>
          </span>
        ) : null}
      </div>

      {rows.length > 0 ? (
        <div className="table-scroll">
          <table className="member-topic-table">
            <caption className="sr-only">
              주제별 주최 세미나 건수와 대표발의 법안 건수
            </caption>
            <thead>
              <tr>
                <th scope="col">주제</th>
                <th scope="col">주최 세미나</th>
                <th scope="col">대표발의 법안</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <span
                      className="topic-dot"
                      style={{ background: TOPIC_COLORS[row.id] }}
                      aria-hidden="true"
                    />
                    {row.label}
                  </th>
                  <td>{row.seminars}건</td>
                  <td>{row.proposals}건</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="subtle">분류된 세미나·법안이 없습니다.</p>
      )}

      {recent.length > 0 ? (
        <>
          <h3 className="subblock-heading">최근 주최 세미나</h3>
          <ul className="member-seminar-list">
            {recent.map((event) => (
              <li key={event.id}>
                <span className="member-seminar-date">
                  {formatKoreanDate(event.date)} ({weekdayLabel(event.date)})
                  {event.time ? ` ${event.time}` : ""}
                </span>
                <span className="member-seminar-title">
                  {event.link ? (
                    <a href={event.link} target="_blank" rel="noopener noreferrer">
                      {event.title}
                    </a>
                  ) : (
                    event.title
                  )}
                </span>
                {event.place ? (
                  <span className="member-seminar-place">{event.place}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <p className="section-footnote">
        주제는 제목 키워드로 분류했습니다. 실제 법안 내용과 다르거나 다른 표현으로
        발의된 법안은 잡히지 않을 수 있습니다. 주최자는 공개된 이름 문자열로
        찾았으며, 이름이 같은 의원이 둘 이상이면 매칭하지 않았습니다. 공동주최와
        단독주최는 구분하지 않습니다.
      </p>
    </section>
  );
}

/**
 * 「활동 주제 분포」 — 대표발의와 주최 세미나의 주제 분포를 같은 순서·색으로 비교한다.
 * 평가어 없이 건수와 비율만. 표본이 작으면 비율 대신 건수를 보여 준다.
 */
export function MemberTopicProfile({ memberId, stats }) {
  const data = stats?.members?.[memberId];
  if (!data) return null;

  const proposalTotal = data.proposals?.total ?? 0;
  const seminarTotal = data.seminars?.total ?? 0;
  const thinProposals = proposalTotal < PROPOSAL_SAMPLE_MIN;
  const summary = profileSummary({
    proposals: data.proposals?.by_topic,
    seminars: data.seminars,
    proposalTotal,
  });

  // 두 분포를 합쳐 큰 주제부터 고정 순서로 보여 준다 (같은 주제 = 같은 색).
  const combined = toTopicRows(
    Object.fromEntries(
      [...new Set([...Object.keys(data.proposals?.by_topic ?? {}), ...Object.keys(data.seminars?.by_topic ?? {})])].map(
        (id) => [
          id,
          (data.proposals?.by_topic?.[id] ?? 0) + (data.seminars?.by_topic?.[id] ?? 0),
        ],
      ),
    ),
    { dropEmpty: true },
  );
  const main = combined.filter((row) => row.id !== OTHER_TOPIC.id).slice(0, DISTRIBUTION_TOPICS);
  const rest = combined.filter((row) => !main.some((item) => item.id === row.id));

  return (
    <section className="section stats-section member-section" aria-labelledby="member-topics">
      <h2 id="member-topics">활동 주제 분포</h2>
      <p className="section-lead">
        대표발의 법안과 주최 세미나 제목을 같은 키워드 기준으로 분류한
        결과입니다. 발언·회의록은 아직 반영되지 않았습니다. 한 제목이 여러
        주제에 걸리면 각 주제에 함께 세므로 비율 합계는 100%를 넘을 수 있습니다.
      </p>

      {summary.kind === "small-sample" ? null : (
        <p className="profile-summary">{summary.text}</p>
      )}

      {thinProposals || seminarTotal === 0 ? (
        <p className="profile-sample-note">
          {thinProposals
            ? `대표발의 ${proposalTotal}건으로 표본이 부족해 비율 대신 건수로 표시합니다. `
            : ""}
          {seminarTotal === 0
            ? "수집 기간에 주최 세미나가 없어 세미나 분포는 비어 있습니다."
            : ""}
        </p>
      ) : null}

      <p className="profile-legend">
        막대 색은 주제입니다. <strong>진한 막대는 대표발의</strong>, 옅은 막대는
        주최 세미나입니다.
      </p>

      <div className="profile-topics">
        {main.map((row) => (
          <ProfileTopicRow
            key={row.id}
            id={row.id}
            proposalCount={data.proposals?.by_topic?.[row.id] ?? 0}
            seminarCount={data.seminars?.by_topic?.[row.id] ?? 0}
            proposalTotal={proposalTotal}
            seminarTotal={seminarTotal}
            thinProposals={thinProposals}
          />
        ))}
      </div>

      {rest.length > 0 ? (
        <details className="profile-rest">
          <summary>나머지 주제와 기타 {rest.length}개 펼치기</summary>
          <div className="profile-topics">
            {rest.map((row) => (
              <ProfileTopicRow
                key={row.id}
                id={row.id}
                proposalCount={data.proposals?.by_topic?.[row.id] ?? 0}
                seminarCount={data.seminars?.by_topic?.[row.id] ?? 0}
                proposalTotal={proposalTotal}
                seminarTotal={seminarTotal}
                thinProposals={thinProposals}
              />
            ))}
          </div>
        </details>
      ) : null}

      {data.excluded_seminars > 0 ? (
        <p className="section-footnote">
          이름이 같아 특정할 수 없어 이 분포에서 뺀 세미나가{" "}
          {data.excluded_seminars}건 있습니다.
        </p>
      ) : null}
    </section>
  );
}

function ProfileTopicRow({
  id,
  proposalCount,
  seminarCount,
  proposalTotal,
  seminarTotal,
  thinProposals,
}) {
  const color = TOPIC_COLORS[id];
  const proposalShare = share(proposalCount, proposalTotal);
  const seminarShare = share(seminarCount, seminarTotal);

  return (
    <div className="profile-topic-row">
      <div className="profile-topic-label">
        <span className="topic-dot" style={{ background: color }} aria-hidden="true" />
        {topicLabel(id)}
      </div>
      <div className="profile-bars">
        <div className="profile-bar-row">
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{
                width: `${proposalTotal ? Math.max((proposalCount / proposalTotal) * 100, proposalCount ? 2 : 0) : 0}%`,
                background: color,
                opacity: 0.95,
              }}
            />
          </div>
          <span className="profile-bar-value">
            {proposalCount}건
            {!thinProposals && proposalShare !== null && proposalCount > 0
              ? ` (${proposalShare}%)`
              : ""}
          </span>
        </div>
        <div className="profile-bar-row">
          <div className="bar-track">
            <div
              className="bar-fill bar-fill-seminar"
              style={{
                width: `${seminarTotal ? Math.max((seminarCount / seminarTotal) * 100, seminarCount ? 2 : 0) : 0}%`,
                background: color,
                opacity: 0.55,
              }}
            />
          </div>
          <span className="profile-bar-value">
            {seminarCount}건
            {seminarTotal && seminarCount > 0 ? ` (${seminarShare}%)` : ""}
          </span>
        </div>
      </div>
    </div>
  );
}
