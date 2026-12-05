import { partyColor } from "@/lib/parties";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const percent = (value) => (value == null ? "—" : `${value}%`);

function MemberList({ title, rows, tone }) {
  if (!rows?.length) return null;
  return (
    <div className="att-list">
      <h3 className="att-list-title">{title}</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.id} className="att-row">
            <span className="party-dot" style={{ background: partyColor(row.party) }} aria-hidden="true" />
            <a className="att-name" href={`/members/${row.id}/`}>
              {row.name}
            </a>
            <span className="att-party subtle">{row.party}</span>
            <span className={`att-rate ${tone}`}>{percent(row.rate)}</span>
            <span className="att-count subtle">
              {number(row.attended)}/{number(row.meetings)}회
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function KindBlock({ kind, label, periodLabel }) {
  if (!kind) return null;
  return (
    <section className="att-kind">
      <h3 className="att-kind-title">
        {label}
        <span className="subtle">
          {" "}
          · {kind.files}개 자료 · 기준 {periodLabel}
        </span>
      </h3>
      <div className="att-kind-summary">
        <span className="att-kind-rate">{percent(kind.overallRate)}</span>
        <span className="subtle">
          연인원 {number(kind.meetings)}일 중 출석 {number(kind.attended)}일 · 의원 {number(kind.covered)}명
        </span>
      </div>
      <MemberList title={`출석률 상위 ${kind.top.length}명`} rows={kind.top} tone="is-high" />
      <MemberList title={`출석률 하위 ${kind.bottom.length}명`} rows={kind.bottom} tone="is-low" />
      <p className="subtle att-thin">
        {kind.thin > 0
          ? `회의 ${kind.minMeetings}일 미만인 의원 ${number(kind.thin)}명은 표본이 적어 순위에서 뺐습니다.`
          : `회의 ${kind.minMeetings}일 미만인 의원은 없습니다. 순위는 상위·하위 ${kind.topN}명만 보여 줍니다.`}
      </p>
    </section>
  );
}

/** 본회의·상임위 출석률 (이슈 #25) — 표결 참여율과 다른 지표임을 화면에서 분명히 한다. */
export default function StatsAttendance({ attendance }) {
  if (!attendance || !attendance.available) {
    return (
      <p className="section-note">
        {attendance?.reason ?? "출결 자료가 아직 없습니다. 다음 수집·빌드 후 채워집니다."}
      </p>
    );
  }

  const { plenary, committee, coveredCount, missing, notes, minMeetings } = attendance;

  return (
    <div className="vp-block att-block">
      <div className="vp-grid">
        <div className="vp-card">
          <span className="stat-label">본회의 평균 출석률</span>
          <span className="stat-value">{percent(plenary?.overallRate)}</span>
          <span className="stat-note">
            연인원 {number(plenary?.meetings)}일 중 출석 {number(plenary?.attended)}일
          </span>
        </div>
        <div className="vp-card">
          <span className="stat-label">상임위·특위 평균 출석률</span>
          <span className="stat-value">{percent(committee?.overallRate)}</span>
          <span className="stat-note">
            연인원 {number(committee?.meetings)}일 중 출석 {number(committee?.attended)}일
          </span>
        </div>
        <div className="vp-card">
          <span className="stat-label">출결 자료가 있는 의원</span>
          <span className="stat-value">
            {number(coveredCount)}
            <span className="stat-unit">명</span>
          </span>
          <span className="stat-note">자료 없음 {number(missing)}명</span>
        </div>
      </div>

      <div className="att-columns">
        <KindBlock
          kind={plenary}
          label="본회의"
          periodLabel={
            plenary
              ? `${plenary.firstPeriod ?? "—"}~${plenary.latestPeriod ?? "—"} (${plenary.latestPublished ?? "공개일 미상"} 공개)`
              : "—"
          }
        />
        <KindBlock
          kind={committee}
          label="상임위·특위"
          periodLabel={
            committee
              ? `${committee.firstPeriod ?? "—"}~${committee.latestPeriod ?? "—"} (${committee.latestPublished ?? "공개일 미상"} 공개)`
              : "—"
          }
        />
      </div>

      <div className="att-notes">
        <p className="section-note">
          <strong>표결 참여율과 다른 지표입니다.</strong> 표결 참여율은 본회의 표결 명단에서
          찬성·반대·기권·불참을 세고, 출석률은 회의 출결부에서 출석·결석·청가·출장을 셉니다.
          모집단과 갱신 시점이 달라 두 값을 더하거나 평균 내지 않습니다.
        </p>
        <ul className="session-notes">
          {notes
            .filter((note) => !note.includes("표결 참여율과 다른 지표"))
            .map((note) => (
              <li key={note}>{note}</li>
            ))}
          <li>순위는 회의 {number(minMeetings)}일 이상인 의원만 대상으로 합니다.</li>
        </ul>
      </div>
    </div>
  );
}
