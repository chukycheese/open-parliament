import { OTHER_TOPIC, TOPIC_COLORS, TOPIC_ORDER, topicLabel } from "@/lib/topicTags.mjs";
import {
  PROPOSAL_SAMPLE_MIN,
  SPEECH_SAMPLE_MIN,
  formatKoreanDate,
  mergedTopicRows,
  profileSummary,
  share,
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
 * 「활동 주제 분포」 — 대표발의·주최 세미나·발언 세 축의 주제 분포를
 * 같은 주제 순서·색으로 나란히 둔다. 평가어 없이 건수와 비율만.
 * 표본이 작은 축은 비율 대신 건수로 보여 준다.
 */
export function MemberTopicProfile({ memberId, stats }) {
  const data = stats?.members?.[memberId];
  if (!data) return null;

  const proposalTotal = data.proposals?.total ?? 0;
  const seminarTotal = data.seminars?.total ?? 0;
  const speech = data.speeches ?? null;
  const speechTagged = speech?.tagged ?? 0;
  const speechChars = speech?.tagged_chars ?? 0;
  const speechShort = speech?.short ?? 0;
  const speechOther = speech?.other ?? 0;
  const thinProposals = proposalTotal < PROPOSAL_SAMPLE_MIN;
  const thinSpeeches = speechTagged < SPEECH_SAMPLE_MIN;
  const summary = profileSummary({
    proposals: data.proposals?.by_topic,
    seminars: data.seminars,
    proposalTotal,
  });

  // 세 축의 비중을 각각 0~100%로 정규화해 더한 값으로 순서를 정한다.
  // 축마다 단위(건수·글자 수)가 달라 원값을 더하면 발언이 다른 축을 압도한다.
  const topicIds = new Set([
    ...Object.keys(data.proposals?.by_topic ?? {}),
    ...Object.keys(data.seminars?.by_topic ?? {}),
    ...Object.keys(speech?.by_topic ?? {}),
  ]);
  const rows = TOPIC_ORDER.filter((id) => topicIds.has(id))
    .map((id) => ({
      id,
      proposalCount: data.proposals?.by_topic?.[id] ?? 0,
      seminarCount: data.seminars?.by_topic?.[id] ?? 0,
      speechCount: speech?.by_topic?.[id]?.n ?? 0,
      speechCharCount: speech?.by_topic?.[id]?.chars ?? 0,
    }))
    .map((row) => ({
      ...row,
      score:
        (share(row.proposalCount, proposalTotal) ?? 0) +
        (share(row.seminarCount, seminarTotal) ?? 0) +
        (share(row.speechCharCount, speechChars) ?? 0),
    }))
    .filter((row) => row.proposalCount + row.seminarCount + row.speechCount > 0)
    .sort((a, b) => b.score - a.score || TOPIC_ORDER.indexOf(a.id) - TOPIC_ORDER.indexOf(b.id));

  const main = rows.filter((row) => row.id !== OTHER_TOPIC.id).slice(0, DISTRIBUTION_TOPICS);
  const rest = rows.filter((row) => !main.some((item) => item.id === row.id));
  const speechWindow = stats?.speech_window;

  return (
    <section className="section stats-section member-section" aria-labelledby="member-topics">
      <h2 id="member-topics">활동 주제 분포</h2>
      <p className="section-lead">
        대표발의 법안과 주최 세미나 제목, 그리고 50자 이상 발언을 같은 키워드
        기준으로 분류한 결과입니다. 한 항목이 여러 주제에 걸리면 각 주제에 함께
        세므로 비율 합계는 100%를 넘을 수 있습니다.
        {speechWindow?.from && speechWindow?.to
          ? ` 발언은 ${speechWindow.from} ~ ${speechWindow.to} 회의록 기준입니다.`
          : null}
      </p>

      {summary.kind === "small-sample" ? null : (
        <p className="profile-summary">{summary.text}</p>
      )}

      {speech ? (
        <div className="meta-line">
          <span>
            발언 <strong>{speechTagged.toLocaleString()}건</strong> 태깅
          </span>
          <span>
            진행·단문(50자 미만) <strong>{speechShort.toLocaleString()}건</strong>
          </span>
          <span>
            주제 미분류 <strong>{speechOther.toLocaleString()}건</strong>
          </span>
        </div>
      ) : (
        <p className="profile-sample-note">
          발언·회의록 집계가 아직 없어 두 축만 표시합니다. 다음 파이프라인
          실행부터 발언 축이 채워집니다.
        </p>
      )}

      {thinProposals || seminarTotal === 0 || (speech && thinSpeeches) ? (
        <p className="profile-sample-note">
          {thinProposals
            ? `대표발의 ${proposalTotal}건으로 표본이 부족해 법안 비율은 건수로 표시합니다. `
            : ""}
          {seminarTotal === 0
            ? "수집 기간에 주최 세미나가 없어 세미나 분포는 비어 있습니다. "
            : ""}
          {speech && thinSpeeches
            ? `태깅된 발언 ${speechTagged}건으로 표본이 부족해 발언 비율은 건수로만 표시합니다.`
            : ""}
        </p>
      ) : null}

      <p className="profile-legend">
        막대 색은 주제입니다. <strong>진한 막대는 대표발의</strong>, 중간 막대는
        주최 세미나, 옅은 막대는 발언입니다. 발언 막대 길이는 태깅된 발언의{" "}
        <strong>글자 수</strong> 기준입니다.
      </p>

      <div className="profile-topics">
        {main.map((row) => (
          <ProfileTopicRow
            key={row.id}
            row={row}
            proposalTotal={proposalTotal}
            seminarTotal={seminarTotal}
            speechChars={speechChars}
            thinProposals={thinProposals}
            thinSpeeches={thinSpeeches}
            hasSpeech={Boolean(speech)}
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
                row={row}
                proposalTotal={proposalTotal}
                seminarTotal={seminarTotal}
                speechChars={speechChars}
                thinProposals={thinProposals}
                thinSpeeches={thinSpeeches}
                hasSpeech={Boolean(speech)}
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

      <p className="section-footnote">
        발언은 회의록이 공개된 회의만 반영합니다(공개까지 보통 수 주). 서면발언과
        영상회의록은 포함하지 않았고, 50자 미만 발언은 주제를 붙이지 않고
        ‘진행·단문’으로 따로 셉니다. 의원 매칭은 이름 기반이라 이름이 같은
        의원(동명이인)과 장관·전문위원 등 비의원 발언은 빠집니다. 주제는 제목·발언
        키워드 휴리스틱이라 다른 표현으로 발의·발언한 내용은 잡히지 않을 수
        있습니다.
      </p>
    </section>
  );
}

function ProfileTopicRow({
  row,
  proposalTotal,
  seminarTotal,
  speechChars,
  thinProposals,
  thinSpeeches,
  hasSpeech,
}) {
  const color = TOPIC_COLORS[row.id];
  const proposalShare = share(row.proposalCount, proposalTotal);
  const seminarShare = share(row.seminarCount, seminarTotal);
  const speechShare = share(row.speechCharCount, speechChars);

  return (
    <div className="profile-topic-row">
      <div className="profile-topic-label">
        <span className="topic-dot" style={{ background: color }} aria-hidden="true" />
        {topicLabel(row.id)}
      </div>
      <div className="profile-bars">
        <div className="profile-bar-row">
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{
                width: `${proposalTotal ? Math.max((row.proposalCount / proposalTotal) * 100, row.proposalCount ? 2 : 0) : 0}%`,
                background: color,
                opacity: 0.95,
              }}
            />
          </div>
          <span className="profile-bar-value">
            {row.proposalCount}건
            {!thinProposals && proposalShare !== null && row.proposalCount > 0
              ? ` (${proposalShare}%)`
              : ""}
          </span>
        </div>
        <div className="profile-bar-row">
          <div className="bar-track">
            <div
              className="bar-fill bar-fill-seminar"
              style={{
                width: `${seminarTotal ? Math.max((row.seminarCount / seminarTotal) * 100, row.seminarCount ? 2 : 0) : 0}%`,
                background: color,
                opacity: 0.55,
              }}
            />
          </div>
          <span className="profile-bar-value">
            {row.seminarCount}건
            {seminarTotal && row.seminarCount > 0 ? ` (${seminarShare}%)` : ""}
          </span>
        </div>
        {hasSpeech ? (
          <div className="profile-bar-row">
            <div className="bar-track">
              <div
                className="bar-fill bar-fill-speech"
                style={{
                  width: `${speechChars ? Math.max((row.speechCharCount / speechChars) * 100, row.speechCharCount ? 2 : 0) : 0}%`,
                  background: color,
                  opacity: 0.3,
                }}
              />
            </div>
            <span
              className="profile-bar-value"
              title={`${row.speechCharCount.toLocaleString()}자`}
            >
              {row.speechCount}건
              {!thinSpeeches && speechShare !== null && row.speechCount > 0
                ? ` (${speechShare}%)`
                : ""}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
