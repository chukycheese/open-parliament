"use client";

import { useMemo, useState } from "react";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");

export default function StatsMonthlyChart({ months, overall, parties, hasParty }) {
  const [selected, setSelected] = useState("전체");

  const series = useMemo(() => {
    if (selected === "전체") return overall;
    return parties.find((p) => p.name === selected) ?? overall;
  }, [overall, parties, selected]);

  const max = Math.max(1, ...series.proposed, ...series.processed);
  const peakMonth = months[series.proposed.indexOf(Math.max(...series.proposed))];
  const proposedSum = series.proposed.reduce((sum, n) => sum + n, 0);
  const processedSum = series.processed.reduce((sum, n) => sum + n, 0);

  const chips = [{ name: "전체" }, ...parties];

  return (
    <div className="chart-block">
      {hasParty ? (
        <div className="filter-block">
          <span className="filter-label">대표발의자</span>
          <div className="filter-row" role="group" aria-label="대표발의자 정당 필터">
            {chips.map((party) => (
              <button
                key={party.name}
                type="button"
                className={`filter-chip${selected === party.name ? " is-active" : ""}`}
                aria-pressed={selected === party.name}
                onClick={() => setSelected(party.name)}
              >
                {party.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="stats-note">
          대표발의자 정당 정보가 아직 없어 전체 발의만 볼 수 있습니다. 다음
          파이프라인 실행으로 정당 정보가 채워지면 정당별 필터가 나타납니다.
        </p>
      )}

      <div className="chart-summary">
        <span>
          {selected === "전체" ? "전체" : selected} 발의 <strong>{number(proposedSum)}</strong>건 ·
          처리 <strong>{number(processedSum)}</strong>건
        </span>
        <span className="subtle">가장 많은 달 {peakMonth?.replace("-", ".")}</span>
      </div>

      <div className="chart-wrap">
        <span className="chart-max" aria-hidden="true">
          {number(max)}건
        </span>
        <div
          className="chart"
          role="img"
          aria-label={`${months[0]}부터 ${months.at(-1)}까지 월별 발의·처리 건수 막대 그래프. 화면 낭독기용 수치는 아래 '월별 수치'에서 확인할 수 있습니다.`}
        >
          {months.map((month, i) => {
            const proposed = series.proposed[i];
            const processed = series.processed[i];
            return (
              <div
                className="chart-col"
                key={month}
                title={`${month} · 발의 ${proposed}건 · 처리 ${processed}건`}
              >
                <div className="chart-track">
                  <span
                    className="chart-bar-proposed"
                    style={{ height: `${(proposed / max) * 100}%` }}
                  />
                  <span
                    className="chart-bar-processed"
                    style={{ height: `${(processed / max) * 100}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="chart-axis" aria-hidden="true">
          {months.map((month, i) => (
            <span className="chart-tick" key={month}>
              {i % 3 === 0 || i === months.length - 1 ? month.slice(2).replace("-", ".") : ""}
            </span>
          ))}
        </div>
      </div>

      <div className="chart-legend">
        <span className="legend-item">
          <i className="legend-swatch chart-swatch-proposed" /> 발의
        </span>
        <span className="legend-item">
          <i className="legend-swatch chart-swatch-processed" /> 처리 완료(처리일 기준)
        </span>
      </div>

      <details className="details chart-data">
        <summary>월별 수치 보기</summary>
        <div className="details-body">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">월</th>
                  <th scope="col">발의</th>
                  <th scope="col">처리 완료</th>
                </tr>
              </thead>
              <tbody>
                {months.map((month, i) => (
                  <tr key={month}>
                    <th scope="row">{month.replace("-", ".")}</th>
                    <td>{number(series.proposed[i])}</td>
                    <td>{number(series.processed[i])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}
