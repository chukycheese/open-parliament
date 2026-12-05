import { formatDate } from "@/lib/format";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const percent = (value) => (value == null ? "—" : `${value.toFixed(1)}%`);

function StatCard({ label, value, unit, note }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {value}
        {unit ? <span className="stat-unit">{unit}</span> : null}
      </span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

/** 회기 활동 요약 — 서버 컴포넌트 (집계는 build-stats.mjs). */
export default function SessionActivity({ sessions }) {
  if (!sessions || !sessions.available) {
    return (
      <div className="empty">
        <p>
          {sessions?.reason ??
            "회기 데이터가 아직 없습니다. 다음 수집·빌드 후 이 화면이 채워집니다."}
        </p>
        <a className="empty-reset" href="/stats/">
          의정 통계로
        </a>
      </div>
    );
  }

  const { rows = [], years, totals, latest, outside, notes } = {
    rows: sessions.sessions,
    years: sessions.years,
    totals: sessions.totals,
    latest: sessions.latest,
    outside: sessions.outside,
    notes: sessions.notes,
  };

  return (
    <>
      <div className="meta-line">
        <span>
          회기 <strong>{number(totals.sessions)}개</strong>
        </span>
        <span>
          개회일수 합 <strong>{number(totals.days)}일</strong>
        </span>
        <span>
          본회의 <strong>{number(totals.plenaryDays)}일</strong>
        </span>
        <span>
          상임위 전체회의 <strong>{number(totals.committeeDays)}일</strong>
        </span>
        {latest ? (
          <span>
            최근 회기 <strong>{latest.label}</strong> ({latest.kindLabel})
          </span>
        ) : null}
        <span>출처 국회 열린국회정보</span>
      </div>

      <div className="stat-grid">
        <StatCard
          label="개회일수 합"
          value={number(totals.days)}
          unit="일"
          note="회기 시작~종료 달력 일수"
        />
        <StatCard
          label="본회의"
          value={number(totals.plenaryDays)}
          unit="일"
          note={`${number(totals.plenaryMeetings)}차례 개최`}
        />
        <StatCard
          label="상임위 전체회의"
          value={number(totals.committeeDays)}
          unit="일"
          note={`${number(totals.committeeMeetings)}차례 개최`}
        />
        <StatCard
          label="회기 중 발의"
          value={number(totals.proposed)}
          unit="건"
          note="발의일 기준"
        />
        <StatCard
          label="회기 중 처리"
          value={number(totals.processed)}
          unit="건"
          note="처리일 기준"
        />
      </div>

      <section className="section stats-section" aria-labelledby="sessions-yearly">
        <h2 id="sessions-yearly">연도별로 본 국회</h2>
        <p className="section-lead">
          회기 시작일이 든 연도로 묶었습니다. 정기회는 매년 9월 1일에 시작하고,
          나머지 회기는 임시회입니다.
        </p>
        <table className="stats-table">
          <caption className="sr-only">연도별 회기 수, 개회일수, 본회의·상임위 일수, 법안 발의·처리</caption>
          <thead>
            <tr>
              <th scope="col">연도</th>
              <th scope="col" className="num">회기</th>
              <th scope="col" className="num">개회일수</th>
              <th scope="col" className="num">본회의</th>
              <th scope="col" className="num">상임위</th>
              <th scope="col" className="num">발의</th>
              <th scope="col" className="num">처리</th>
            </tr>
          </thead>
          <tbody>
            {years.map((row) => (
              <tr key={row.year}>
                <th scope="row" className="stats-name">
                  <span className="stats-name-label">{row.year}년</span>
                </th>
                <td data-label="회기" className="num">
                  {number(row.sessions)}
                </td>
                <td data-label="개회일수" className="num">
                  {number(row.days)}
                </td>
                <td data-label="본회의" className="num">
                  {number(row.plenaryDays)}
                </td>
                <td data-label="상임위" className="num">
                  {number(row.committeeDays)}
                </td>
                <td data-label="발의" className="num">
                  {number(row.proposed)}
                </td>
                <td data-label="처리" className="num">
                  {number(row.processed)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="section stats-section" aria-labelledby="sessions-list">
        <h2 id="sessions-list">회기별 요약</h2>
        <p className="section-lead">
          최근 회기부터 놓았습니다. 개회일수는 달력상 회기 기간이고, 본회의·상임위는
          그 기간에 실제로 열린 날짜를 센 값입니다.
        </p>
        <table className="stats-table">
          <caption className="sr-only">회기별 구분, 기간, 개회일수, 본회의·상임위 일수, 법안 발의·처리</caption>
          <thead>
            <tr>
              <th scope="col">회기</th>
              <th scope="col" className="num">구분</th>
              <th scope="col">기간</th>
              <th scope="col" className="num">개회일수</th>
              <th scope="col" className="num">본회의</th>
              <th scope="col" className="num">상임위</th>
              <th scope="col" className="num">발의</th>
              <th scope="col" className="num">처리율</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.no}>
                <th scope="row" className="stats-name">
                  <span className="stats-name-label">{row.label}</span>
                  <span className="stats-name-note">
                    처리 가결 {number(row.passed)} · 대안반영 {number(row.alternative)} · 발의분
                    계류 {number(row.pending)}
                  </span>
                </th>
                <td data-label="구분">{row.kindLabel}</td>
                <td data-label="기간" className="num session-range">
                  {row.bg ? formatDate(row.bg) : "—"} ~ {row.ed ? formatDate(row.ed) : "—"}
                </td>
                <td data-label="개회일수" className="num">
                  {row.days == null ? "—" : number(row.days)}
                </td>
                <td data-label="본회의" className="num">
                  {number(row.plenaryDays)}
                </td>
                <td data-label="상임위" className="num">
                  {number(row.committeeDays)}
                </td>
                <td data-label="발의" className="num">
                  {number(row.proposed)}
                </td>
                <td data-label="처리율" className="num stats-rate">
                  {percent(row.processingRate)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">합계</th>
              <td data-label="구분">—</td>
              <td data-label="기간" className="num">
                —
              </td>
              <td data-label="개회일수" className="num">
                {number(totals.days)}
              </td>
              <td data-label="본회의" className="num">
                {number(totals.plenaryDays)}
              </td>
              <td data-label="상임위" className="num">
                {number(totals.committeeDays)}
              </td>
              <td data-label="발의" className="num">
                {number(totals.proposed)}
              </td>
              <td data-label="처리율" className="num stats-rate">
                —
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      <section className="section stats-section" aria-labelledby="sessions-notes">
        <h2 id="sessions-notes">읽는 법</h2>
        <ul className="session-notes">
          <li>{notes?.days}</li>
          <li>{notes?.committee}</li>
          <li>{notes?.bills}</li>
          <li>
            회기 구분은 일정 응답의 회기 표기에서 읽고, 표기가 없는 회기는 9월 1일
            시작 여부로만 추정해 &lsquo;(추정)&rsquo;을 붙입니다.
          </li>
          {outside && (outside.proposed > 0 || outside.processed > 0) ? (
            <li>
              어느 회기에도 들지 않은 발의 {number(outside.proposed)}건, 처리{" "}
              {number(outside.processed)}건이 있습니다(휴회일·개원 전·수집 범위 밖).
            </li>
          ) : null}
          <li>
            처리율 분모는 그 회기에 발의된 법안 수입니다. 이전 회기 발의분이 이번
            회기에 처리된 경우 처리 건수에 포함되므로 100%를 넘을 수 있습니다.
          </li>
        </ul>
      </section>
    </>
  );
}
