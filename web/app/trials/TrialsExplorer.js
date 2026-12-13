"use client";

import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, STATUS_GROUPS, statusTone } from "@/lib/trialConstants";
import { normalizeDateText } from "@/lib/format";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const TRIAL_URL_SCHEMA = {
  q: { default: "" },
  party: { default: "전체" },
  category: { default: "전체", allowed: ["전체", ...CATEGORIES] },
  status: { default: "전체", allowed: ["전체", ...STATUS_GROUPS] },
};

function fmtDate(value) {
  if (!value) return "";
  const [year, month, day] = String(value).split("-");
  if (!month) return year;
  if (!day) return `${year}.${month}`;
  return `${year}.${month}.${day}`;
}

export default function TrialsExplorer({ cases, updatedAt }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("전체");
  const [statusGroup, setStatusGroup] = useState("전체");
  const [party, setParty] = useState("전체");
  const [highlight, setHighlight] = useState("");
  const [urlReady, setUrlReady] = useState(false);

  // URL 쿼리 및 /trials/#m-의원명 형태의 링크를 마운트 후 반영
  useEffect(() => {
    const applyFromLocation = () => {
      const next = parseFilterParams(window.location.search, TRIAL_URL_SCHEMA);
      const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      if (hash.startsWith("m-")) {
        const name = hash.slice(2);
        setQuery(name);
        setHighlight(name);
        requestAnimationFrame(() => {
          document
            .querySelector(`[data-member="${name}"]`)
            ?.scrollIntoView({ block: "start", behavior: "smooth" });
        });
      } else {
        setQuery(next.q);
      }
      setParty(next.party);
      setCategory(next.category);
      setStatusGroup(next.status);
      setUrlReady(true);
    };
    applyFromLocation();
    window.addEventListener("popstate", applyFromLocation);
    window.addEventListener("hashchange", applyFromLocation);
    return () => {
      window.removeEventListener("popstate", applyFromLocation);
      window.removeEventListener("hashchange", applyFromLocation);
    };
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams(
      { q: query, party, category, status: statusGroup },
      TRIAL_URL_SCHEMA,
    );
  }, [urlReady, query, party, category, statusGroup]);

  const parties = useMemo(() => {
    const unique = new Set(cases.map((c) => c.party).filter(Boolean));
    return ["전체", ...Array.from(unique).sort((a, b) => a.localeCompare(b, "ko"))];
  }, [cases]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cases.filter((c) => {
      if (category !== "전체" && c.category !== category) return false;
      if (statusGroup !== "전체" && c.status_group !== statusGroup) return false;
      if (party !== "전체" && c.party !== party) return false;
      if (!needle) return true;
      const haystack = [
        c.member,
        c.party,
        c.district,
        c.charges,
        c.summary,
        c.court,
        c.status,
        c.status_detail,
        ...(c.events ?? []).map((e) => `${e.label} ${e.detail} ${e.org}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [cases, query, category, statusGroup, party]);

  const reset = () => {
    setQuery("");
    setCategory("전체");
    setStatusGroup("전체");
    setParty("전체");
    setHighlight("");
  };

  const hasFilter = query || category !== "전체" || statusGroup !== "전체" || party !== "전체";

  return (
    <>
      <div className="toolbar toolbar-trials">
        <div className="field">
          <label htmlFor="trial-search">검색</label>
          <input
            id="trial-search"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlight("");
            }}
            placeholder="의원명, 혐의, 법원"
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor="trial-party">정당</label>
          <select
            id="trial-party"
            value={party}
            onChange={(event) => setParty(event.target.value)}
          >
            {parties.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="filter-block">
        <span className="filter-label" id="trial-category-label">
          유형
        </span>
        <div className="filter-row" role="group" aria-labelledby="trial-category-label">
          {[{ key: "전체", label: "전체" }, ...CATEGORIES].map((item) => (
            <button
              key={item.key}
              type="button"
              className={`filter-chip${category === item.key ? " is-active" : ""}`}
              aria-pressed={category === item.key}
              onClick={() => setCategory(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-block">
        <span className="filter-label" id="trial-status-label">
          상태
        </span>
        <div className="filter-row" role="group" aria-labelledby="trial-status-label">
          {[{ key: "전체", label: "전체" }, ...STATUS_GROUPS].map((item) => (
            <button
              key={item.key}
              type="button"
              className={`filter-chip${statusGroup === item.key ? " is-active" : ""}`}
              aria-pressed={statusGroup === item.key}
              onClick={() => setStatusGroup(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <p className="result-count" role="status" aria-live="polite">
        {filtered.length}건 · 기준일 {fmtDate(updatedAt)}
      </p>

      {filtered.length === 0 ? (
        <div className="empty" role="status" aria-live="polite">
          조건에 맞는 사건이 없습니다.
          <br />
          검색어를 바꾸거나 필터를 초기화해 보세요.
          {hasFilter && (
            <button type="button" className="empty-reset" onClick={reset}>
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <ul className="trial-list">
          {filtered.map((trial) => {
            const tone = statusTone(trial.status_group);
            const isHighlight = highlight && trial.member === highlight;
            return (
              <li
                key={trial.id}
                id={trial.id}
                data-member={trial.member}
                className={`card trial-card${isHighlight ? " is-highlight" : ""}`}
              >
                <div className="trial-head">
                  <div>
                    <h2 className="card-title">
                      {trial.member_id ? (
                        <a href={`/members/${trial.member_id}/`}>{trial.member}</a>
                      ) : (
                        trial.member
                      )}
                    </h2>
                    <p className="trial-sub">
                      {trial.party}
                      {trial.district ? ` · ${trial.district}` : ""}
                      {trial.committee ? ` · ${trial.committee}` : ""}
                    </p>
                  </div>
                  <span className={`status-pill status-${tone}`}>
                    {trial.status_group}
                  </span>
                </div>

                <div className="badges">
                  <span className="badge badge-accent">
                    {CATEGORIES.find((c) => c.key === trial.category)?.label ?? trial.category}
                  </span>
                  <span className={`badge status-badge status-${tone}`}>
                    {normalizeDateText(trial.status_detail || trial.status)}
                  </span>
                </div>

                <p className="trial-charges">{trial.charges}</p>
                <p className="summary">{normalizeDateText(trial.summary)}</p>

                <details className="details">
                  <summary>경과·출처 보기</summary>
                  <div className="details-body">
                    <div>
                      <h4 className="block-title">심급별 경과</h4>
                      {trial.events?.length ? (
                        <ol className="timeline">
                          {trial.events.map((event, index) => (
                            <li key={`${trial.id}-e${index}`}>
                              <span className="timeline-date">{fmtDate(event.date)}</span>
                              <span className="timeline-label">{event.label}</span>
                              <span className="timeline-detail">
                                {normalizeDateText(event.detail)}
                                {event.org && event.org !== "-" ? ` · ${event.org}` : ""}
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="subtle">상세 경과가 정리되지 않았습니다.</p>
                      )}
                    </div>

                    <div className="trial-facts">
                      <div className="panel">
                        <h4>수사·재판 기관</h4>
                        <p>{trial.court || "정보 없음"}</p>
                      </div>
                      <div className="panel">
                        <h4>최신 확인 상태</h4>
                        <p>{normalizeDateText(trial.status_detail || trial.status)}</p>
                      </div>
                    </div>

                    {trial.unknowns?.length ? (
                      <div>
                        <h4 className="block-title">미확인 사항</h4>
                        <ul className="bullets">
                          {trial.unknowns.map((item, index) => (
                            <li key={`${trial.id}-u${index}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div>
                      <h4 className="block-title">보도 출처</h4>
                      {trial.sources?.length ? (
                        <ul className="source-list">
                          {trial.sources.map((source, index) => (
                            <li key={`${trial.id}-s${index}`}>
                              <a href={source.url} target="_blank" rel="noopener noreferrer">
                                [{source.outlet}] {source.title} ↗
                              </a>
                              {source.date ? (
                                <span className="subtle"> {fmtDate(source.date)}</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="subtle">
                          개별 보도 링크는 확보하지 못했습니다. 참여연대 기록(2025-10-14)과
                          수사·재판 기관 공개 자료를 기준으로 정리했습니다.
                        </p>
                      )}
                    </div>
                    <p className="subtle">기준일 {fmtDate(trial.as_of)}</p>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
