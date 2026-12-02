"use client";

import { useMemo, useState } from "react";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");
const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name, "ko"),
  total: (a, b) => a.total - b.total,
  rate: (a, b) => a.rate - b.rate,
};

function StackBar({ row }) {
  const pct = (n) => (row.total ? `${(n / row.total) * 100}%` : "0%");
  return (
    <span className="stack-bar" aria-hidden="true">
      <span className="stack-seg stack-passed" style={{ width: pct(row.passed) }} />
      <span className="stack-seg stack-discarded" style={{ width: pct(row.discarded) }} />
      <span className="stack-seg stack-pending" style={{ width: pct(row.pending) }} />
    </span>
  );
}

export default function StatsCommitteeTable({ rows, totals, lowCoverage }) {
  const [sort, setSort] = useState({ key: "total", dir: "desc" });

  const sorted = useMemo(() => {
    const compare = SORTS[sort.key] ?? SORTS.total;
    const list = [...rows].sort((a, b) => {
      // 미회부는 정렬과 무관하게 항상 마지막
      if (a.unassigned !== b.unassigned) return a.unassigned ? 1 : -1;
      return sort.dir === "asc" ? compare(a, b) : compare(b, a);
    });
    return list;
  }, [rows, sort]);

  const toggle = (key) =>
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
  const ariaSort = (key) =>
    sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";

  return (
    <>
      <div className="stats-legend" aria-hidden="true">
        <span className="legend-item">
          <i className="legend-swatch stack-passed" /> 가결 {number(totals.passed)}
        </span>
        <span className="legend-item">
          <i className="legend-swatch stack-discarded" /> 폐기 {number(totals.discarded)}
        </span>
        <span className="legend-item">
          <i className="legend-swatch stack-pending" /> 계류 {number(totals.pending)}
        </span>
        <span className="stats-legend-note">막대 길이는 발의 건수 대비 비율</span>
      </div>

      <table className="stats-table">
        <caption className="sr-only">
          상임위별 발의 건수, 가결·폐기·계류 건수와 처리율
        </caption>
        <thead>
          <tr>
            <th scope="col" aria-sort={ariaSort("name")}>
              <button type="button" className="sort-button" onClick={() => toggle("name")}>
                상임위
                <span aria-hidden="true">{sort.key === "name" ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
              </button>
            </th>
            <th scope="col" aria-sort={ariaSort("total")} className="num">
              <button type="button" className="sort-button" onClick={() => toggle("total")}>
                발의
                <span aria-hidden="true">{sort.key === "total" ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
              </button>
            </th>
            <th scope="col" className="num">
              가결
            </th>
            <th scope="col" className="num">
              폐기
            </th>
            <th scope="col" className="num">
              계류
            </th>
            <th scope="col" aria-sort={ariaSort("rate")} className="num">
              <button type="button" className="sort-button" onClick={() => toggle("rate")}>
                처리율
                <span aria-hidden="true">{sort.key === "rate" ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.name} className={row.unassigned ? "is-unassigned" : undefined}>
              <th scope="row" className="stats-name">
                <span className="stats-name-label">{row.name}</span>
                <StackBar row={row} />
              </th>
              <td data-label="발의" className="num">
                {number(row.total)}
              </td>
              <td data-label="가결" className="num">
                {number(row.passed)}
              </td>
              <td data-label="폐기" className="num">
                {number(row.discarded)}
              </td>
              <td data-label="계류" className="num">
                {number(row.pending)}
              </td>
              <td data-label="처리율" className="num stats-rate">
                {lowCoverage ? (
                  <span className="muted-dash" title="처리결과가 아직 수집되지 않았습니다">
                    —
                  </span>
                ) : (
                  `${row.rate.toFixed(1)}%`
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">합계</th>
            <td data-label="발의" className="num">
              {number(totals.total)}
            </td>
            <td data-label="가결" className="num">
              {number(totals.passed)}
            </td>
            <td data-label="폐기" className="num">
              {number(totals.discarded)}
            </td>
            <td data-label="계류" className="num">
              {number(totals.pending)}
            </td>
            <td data-label="처리율" className="num stats-rate">
              {lowCoverage ? <span className="muted-dash">—</span> : `${totals.rate.toFixed(1)}%`}
            </td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}
