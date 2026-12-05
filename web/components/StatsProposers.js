import { PROC_STATUS_GROUPS } from "@/lib/billStatus.mjs";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const percent = (value) => (value == null ? "—" : `${value.toFixed(1)}%`);

/**
 * 발의 주체(의원·정부·위원장 대안)별 법안 수와 처리 상태 (이슈 #22).
 *
 * 서버 컴포넌트 — 집계는 build-stats.mjs가 빌드 전에 끝낸다.
 */
export default function StatsProposers({ proposers, lowCoverage }) {
  if (!proposers || !proposers.rows?.length) {
    return (
      <p className="section-note">
        발의 주체 집계가 아직 없습니다. 다음 수집·빌드 후 채워집니다.
      </p>
    );
  }

  const { rows, totals, available, unknownCount, sampleBills } = proposers;

  return (
    <>
      <p className="section-note">
        {available
          ? `요약이 끝나 목록에 실린 법안 ${number(sampleBills)}건을 발의 주체로 나눈 값입니다. 국회에 접수된 전체 법안 수와는 다릅니다.`
          : "발의 주체 필드가 있는 법안이 아직 없습니다. 다음 수집 후 채워집니다."}
        {unknownCount > 0
          ? ` 발의 주체를 확인하지 못한 법안 ${number(unknownCount)}건은 '미상'으로 따로 셉니다.`
          : ""}
      </p>

      <table className="stats-table">
        <caption className="sr-only">
          발의 주체별 법안 건수와 가결·대안반영·폐기·부결·철회·계류 건수, 처리율
        </caption>
        <thead>
          <tr>
            <th scope="col">발의 주체</th>
            <th scope="col" className="num">
              법안
            </th>
            {PROC_STATUS_GROUPS.map((group) => (
              <th scope="col" className="num" key={group.key}>
                {group.label}
              </th>
            ))}
            <th scope="col" className="num">
              처리율
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.kind}>
              <th scope="row" className="stats-name">
                <span className="stats-name-label">{row.label}</span>
                <span className="stats-name-note">{row.note}</span>
              </th>
              <td data-label="법안" className="num">
                {number(row.total)}
              </td>
              {PROC_STATUS_GROUPS.map((group) => (
                <td data-label={group.label} className="num" key={group.key}>
                  {row[group.key] ? number(row[group.key]) : <span className="num-zero">0</span>}
                </td>
              ))}
              <td data-label="처리율" className="num stats-rate">
                {lowCoverage ? (
                  <span className="muted-dash" title="처리결과가 아직 수집되지 않았습니다">
                    —
                  </span>
                ) : (
                  percent(row.rate)
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">합계</th>
            <td data-label="법안" className="num">
              {number(totals.total)}
            </td>
            {PROC_STATUS_GROUPS.map((group) => (
              <td data-label={group.label} className="num" key={group.key}>
                {number(totals[group.key])}
              </td>
            ))}
            <td data-label="처리율" className="num stats-rate">
              {lowCoverage ? <span className="muted-dash">—</span> : percent(totals.rate)}
            </td>
          </tr>
        </tfoot>
      </table>

      <p className="section-note">
        가결과 대안반영을 합친 실질 통과는{" "}
        {totals.passedTotal ? number(totals.passedTotal) : 0}건({percent(totals.passedRate)})입니다.
        처리율은 계류를 빼고 계산하며, 처리결과가 아직 수집되지 않은 법안은 계류로 남습니다.
      </p>
    </>
  );
}
