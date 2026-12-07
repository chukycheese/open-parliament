"use client";

import { useEffect, useMemo, useState } from "react";
import { KIND_OPTIONS, filterItems, sortItems, summarize } from "@/lib/budget.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";
import BudgetCard from "./BudgetCard";

const URL_SCHEMA = {
  year: { default: "전체" },
  kind: { default: "전체", allowed: KIND_OPTIONS },
};

export default function BudgetExplorer({ items }) {
  const [year, setYear] = useState("전체");
  const [kind, setKind] = useState("전체");
  const [urlReady, setUrlReady] = useState(false);

  const stats = useMemo(() => summarize(items), [items]);

  useEffect(() => {
    const next = parseFilterParams(window.location.search, URL_SCHEMA);
    const years = stats.years.map(String);
    setKind(next.kind);
    setYear(next.year === "전체" || years.includes(next.year) ? next.year : "전체");
    setUrlReady(true);
  }, [stats.years]);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams({ year, kind }, URL_SCHEMA);
  }, [urlReady, year, kind]);

  const filtered = useMemo(
    () => sortItems(filterItems(items, { year, kind })),
    [items, year, kind],
  );

  const reset = () => {
    setYear("전체");
    setKind("전체");
  };
  const hasFilter = year !== "전체" || kind !== "전체";

  return (
    <>
      <div className="filter-block budget-filter">
        <span className="filter-label" id="budget-year-label">
          회계연도
        </span>
        <div className="filter-row" role="group" aria-labelledby="budget-year-label">
          {["전체", ...stats.years.map(String)].map((option) => (
            <button
              key={option}
              type="button"
              className={`filter-chip${year === option ? " is-active" : ""}`}
              aria-pressed={year === option}
              onClick={() => setYear(option)}
            >
              {option === "전체" ? "전체" : `${option}년`}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-block">
        <span className="filter-label" id="budget-kind-label">
          구분
        </span>
        <div className="filter-row" role="group" aria-labelledby="budget-kind-label">
          {KIND_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={`filter-chip${kind === option ? " is-active" : ""}`}
              aria-pressed={kind === option}
              onClick={() => setKind(option)}
            >
              {option}
              {option !== "전체" && stats.byKind[option]
                ? ` ${stats.byKind[option]}`
                : ""}
            </button>
          ))}
        </div>
      </div>

      <p className="result-count" role="status" aria-live="polite">
        {filtered.length}건
        {kind !== "전체" || year !== "전체" ? ` / 전체 ${stats.total}건` : ""}
      </p>

      {filtered.length === 0 ? (
        <div className="empty" role="status" aria-live="polite">
          조건에 맞는 예산·결산 안건이 없습니다.
          {hasFilter ? (
            <button type="button" className="empty-reset" onClick={reset}>
              필터 초기화
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="budget-list">
          {filtered.map((item) => (
            <BudgetCard key={item.key} item={item} />
          ))}
        </ul>
      )}
    </>
  );
}
