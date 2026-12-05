import { TOPIC_COLORS, topicLabel } from "@/lib/topicTags.mjs";
import { formatKoreanDate, pastGroups, upcomingGroups, weekdayLabel } from "@/lib/seminars.mjs";

/** 주제 id 배열(또는 {id,label,color} 배열)을 칩으로 보여 준다. */
export function TopicChips({ topics }) {
  if (!topics || topics.length === 0) return null;
  return (
    <span className="topic-chips">
      {topics.map((topic) => {
        const id = typeof topic === "string" ? topic : topic.id;
        return (
          <span className="topic-chip" key={id}>
            <span
              className="topic-dot"
              style={{ background: TOPIC_COLORS[id] }}
              aria-hidden="true"
            />
            {topicLabel(id)}
          </span>
        );
      })}
    </span>
  );
}

export default function SeminarWeek({ events, today }) {
  const upcoming = upcomingGroups(events, today, 7);
  const past = pastGroups(events, today, 4);
  const upcomingCount = upcoming.reduce((sum, day) => sum + day.events.length, 0);
  const pastCount = past.reduce((sum, day) => sum + day.events.length, 0);

  return (
    <div className="seminar-week">
      {upcomingCount === 0 ? (
        <p className="seminar-empty">
          이번 주(오늘부터 7일) 예정된 행사가 아직 수집되지 않았습니다. 아래 지난
          행사에서 최근 일정을 볼 수 있습니다.
        </p>
      ) : (
        upcoming.map((day) => (
          <div className="seminar-day" key={day.date}>
            <h3 className="seminar-day-head">
              <span className="seminar-day-date">{formatKoreanDate(day.date)}</span>
              <span className="seminar-day-weekday">({day.weekday})</span>
              {day.label ? <span className="seminar-day-badge">{day.label}</span> : null}
              <span className="seminar-day-count">{day.events.length}건</span>
            </h3>
            <SeminarList events={day.events} />
          </div>
        ))
      )}

      {pastCount > 0 ? (
        <details className="seminar-past">
          <summary>
            지난 4주 행사 {pastCount.toLocaleString("ko-KR")}건 펼치기
          </summary>
          <div className="seminar-past-body">
            {past.map((day) => (
              <div className="seminar-day" key={day.date}>
                <h3 className="seminar-day-head">
                  <span className="seminar-day-date">{formatKoreanDate(day.date)}</span>
                  <span className="seminar-day-weekday">({weekdayLabel(day.date)})</span>
                  <span className="seminar-day-count">{day.events.length}건</span>
                </h3>
                <SeminarList events={day.events} />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function SeminarList({ events }) {
  return (
    <ul className="seminar-list">
      {events.map((event) => (
        <li className="seminar-item" key={event.id}>
          <span className="seminar-time">{event.time ?? "시간 미정"}</span>
          <div className="seminar-body">
            <p className="seminar-title">
              {event.link ? (
                <a href={event.link} target="_blank" rel="noopener noreferrer">
                  {event.title}
                </a>
              ) : (
                event.title
              )}
            </p>
            <p className="seminar-sub">
              <span>주최 {event.host || "미상"}</span>
              {event.place ? <span>{event.place}</span> : null}
            </p>
            <TopicChips topics={event.topics} />
          </div>
        </li>
      ))}
    </ul>
  );
}
