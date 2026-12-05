"use client";

import { useMemo, useState } from "react";
import { PROC_STATUS_GROUPS } from "@/lib/billStatus.mjs";

const number = (value) => Number(value ?? 0).toLocaleString("ko-KR");

const STATUS_COLUMNS = PROC_STATUS_GROUPS.map((group) => ({
  key: group.key,
  label: group.label,
  tone: group.tone,
}));

const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name, "ko"),
  total: (a, b) => a.total - b.total,
  rate: (a, b) => a.rate - b.rate,
};

function StackBar({ row }) {
  const pct = (n) => (row.total ? `${(n / row.total) * 100}%` : "0%");
  return (
    <span className="stack-bar" aria-hidden="true">
      {STATUS_COLUMNS.map((column) => (
        <span
          key={column.key}
          className={`stack-seg stack-${column.key}`}
          style={{ width: pct(row[column.key] ?? 0) }}
        />
      ))}
    </span>
  );
}

export default function StatsCommitteeTable({ rows, totals, lowCoverage }) {
  const [sort, setSort] = useState({ key: "total", dir: "desc" });

  const sorted = useMemo(() => {
    const compare = SORTS[sort.key] ?? SORTS.total;
    return [...rows].sort((a, b) => {
      // 미회부는 정렬과 무관하게 항상 마지막
      if (a.unassigned !== b.unassigned) return a.unassigned ? 1 : -1;
      return sort.dir === "asc" ? compare(a, b) : compare(b, a);
    });
  }, [rows, sort]);

  const toggle = (key) =>
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
  const ariaSort = (key) =>
    sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none";

  const arrow = (key) =>
    sort.key === key ? (sort.dir === "asc" ? " ▲" : " ▼") : "";

  return (
    <>
      <div className="stats-legend">
        {STATUS_COLUMNS.map((column) => (
          <span className="legend-item" key={column.key}>
            <i className={`legend-swatch stack-${column.key}`} aria-hidden="true" />
            {column.label} {number(totals[column.key])}
          </span>
        ))}
        <span className="stats-legend-note">막대 길이는 발의 건수 대비 비율</span>
      </div>

      <table className="stats-table">
        <caption className="sr-only">
          상임위별 발의 건수와 가결·대안반영·폐기·부결·철회·계류 건수, 처리율
        </caption>
        <thead>
          <tr>
            <th scope="col" aria-sort={ariaSort("name")}>
              <button type="button" className="sort-button" onClick={() => toggle("name")}>
                상임위
                <span aria-hidden="true">{arrow("name")}</span>
              </button>
            </th>
            <th scope="col" aria-sort={ariaSort("total")} className="num">
              <button type="button" className="sort-button" onClick={() => toggle("total")}>
                발의
                <span aria-hidden="true">{arrow("total")}</span>
              </button>
            </th>
            {STATUS_COLUMNS.map((column) => (
              <th scope="col" className="num" key={column.key}>
                {column.label}
              </th>
            ))}
            <th scope="col" aria-sort={ariaSort("rate")} className="num">
              <button type="button" className="sort-button" onClick={() => toggle("rate")}>
                처리율
                <span aria-hidden="true">{arrow("rate")}</span>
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
              {STATUS_COLUMNS.map((column) => (
                <td data-label={column.label} className="num" key={column.key}>
                  {row[column.key] ? number(row[column.key]) : <span className="num-zero">0</span>}
                </td>
              ))}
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
            {STATUS_COLUMNS.map((column) => (
              <td data-label={column.label} className="num" key={column.key}>
                {number(totals[column.key])}
              </td>
            ))}
            <td data-label="처리율" className="num stats-rate">
              {lowCoverage ? <span className="muted-dash">—</span> : `${totals.rate.toFixed(1)}%`}
            </td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}
