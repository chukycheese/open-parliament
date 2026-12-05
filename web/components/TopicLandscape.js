import { OTHER_TOPIC } from "@/lib/topicTags.mjs";

export default function TopicLandscape({ topics }) {
  const ranked = [...(topics ?? [])]
    .filter((topic) => topic.seminars > 0 && topic.id !== OTHER_TOPIC.id)
    .sort((a, b) => b.seminars - a.seminars || b.bills - a.bills);
  const other = (topics ?? []).find((topic) => topic.id === OTHER_TOPIC.id);
  if (ranked.length === 0) {
    return (
      <p className="seminar-empty">
        주제 집계가 아직 없습니다. 수집이 끝난 뒤 빌드하면 이 자리에 주제별
        지형이 나타납니다.
      </p>
    );
  }

  return (
    <>
      <div className="topic-grid">
        {ranked.map((topic) => (
          <article className="topic-card" key={topic.id}>
            <header className="topic-card-head">
              <span
                className="topic-dot topic-dot-lg"
                style={{ background: topic.color }}
                aria-hidden="true"
              />
              <h3>{topic.label}</h3>
            </header>
            <p className="topic-card-meta">
              세미나 <strong>{topic.seminars}</strong>건 · 대표발의{" "}
              <strong>{topic.bills}</strong>건 · 주최 의원 {topic.host_count}명
            </p>
            {topic.hosts.length > 0 ? (
              <ul className="topic-host-list">
                {topic.hosts.slice(0, 5).map((host) => (
                  <li className="topic-host-row" key={host.id}>
                    <a href={`/members/${host.id}/`} className="topic-host-name">
                      {host.name}
                    </a>
                    <span className="topic-host-counts">
                      세미나 <strong>{host.seminars}</strong> · 대표발의{" "}
                      <strong>{host.proposals}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
      <p className="topic-footnote">
        「세미나」는 그 주제로 분류된 주최 행사 건수, 「대표발의」는 그 의원이
        그 주제로 분류된 법안을 대표발의한 건수입니다. 한 행사·법안이 여러
        주제에 걸리면 각 주제에 함께 셉니다. 분류하지 못한 제목은 「기타」로
        남겼습니다(세미나 {other?.seminars ?? 0}건 · 대표발의 {other?.bills ?? 0}건).
        「기타」는 특정 주제가 아니라 분류하지 못한 묶음이라 아래 지형에는 넣지
        않았습니다.
      </p>
    </>
  );
}
