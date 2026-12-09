"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDate } from "@/lib/format";
import {
  AGREE_GOAL,
  EMPTY_DATA_LABEL,
  SORT_OPTIONS,
  STAGE_OPTIONS,
  extractCommitteeOptions,
  filterPetitions,
  partitionPetitions,
  todayKstIso,
} from "@/lib/petitions.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const ENDED_INITIAL_LIMIT = 30;
const ENDED_STEP = 30;

function PetitionCard({ petition, ended = false }) {
  const result = petition.resultDisplay;
  return (
    <li className="petition-card">
      <div className="petition-card-badges">
        <span className="badge">{petition.stage}</span>
        {!ended ? (
          <span className="badge petition-badge-ongoing">
            {petition.remainingDaysLabel}
          </span>
        ) : (
          <span className="badge petition-badge-ended">기간 종료</span>
        )}
        {petition.committee ? (
          <span className="badge">{petition.committee}</span>
        ) : null}
        {petition.realm ? (
          <span className="badge petition-realm-badge">{petition.realm}</span>
        ) : null}
        {ended || petition.stage === "성립 후" ? (
          <span className={`badge petition-result-badge tone-${result.tone}`}>
            {result.label}
            {result.date ? ` · ${formatDate(result.date)}` : ""}
          </span>
        ) : null}
      </div>

      <h3 className="petition-card-title">
        <a href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}>
          {petition.title}
        </a>
      </h3>

      {petition.summary ? (
        <p className="petition-card-summary">{petition.summary}</p>
      ) : null}

      {!ended ? (
        <div className="petition-progress-wrap">
          <div
            className="petition-progress-track"
            role="progressbar"
            aria-valuenow={Math.min(petition.agree_count, petition.agree_goal || AGREE_GOAL)}
            aria-valuemin={0}
            aria-valuemax={petition.agree_goal || AGREE_GOAL}
            aria-label="청원 동의 진행률"
          >
            <div
              className="petition-progress-fill"
              style={{ width: `${petition.progressPct}%` }}
            />
          </div>
          <div className="petition-progress-meta">
            <span>
              동의{" "}
              <strong>{petition.agree_count.toLocaleString("ko-KR")}명</strong>{" "}
              ({petition.progressPct}%)
            </span>
            <span>
              남은 동의{" "}
              <strong>
                {(petition.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
              </strong>
              {petition.agree_end_date
                ? ` · ${formatDate(petition.agree_end_date)} 마감`
                : ""}
            </span>
          </div>
        </div>
      ) : (
        <div className="petition-ended-meta">
          <span>
            최종 동의{" "}
            <strong>{petition.agree_count.toLocaleString("ko-KR")}명</strong>
          </span>
          {petition.referred_date ? (
            <span>회부일 {formatDate(petition.referred_date)}</span>
          ) : petition.ended_date ? (
            <span>종료일 {formatDate(petition.ended_date)}</span>
          ) : petition.agree_end_date ? (
            <span>마감일 {formatDate(petition.agree_end_date)}</span>
          ) : null}
        </div>
      )}

      <div className="petition-card-actions">
        <a
          href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}
          className="petition-detail-link"
        >
          상세 보기 →
        </a>
        {Array.isArray(petition.linked_bills) && petition.linked_bills.length > 0 ? (
          <span className="petition-linked-pill">
            연결 법안 {petition.linked_bills.length}건
          </span>
        ) : null}
        {petition.petition_url ? (
          <a
            href={petition.petition_url}
            target="_blank"
            rel="noopener noreferrer"
            className="petition-ext-link"
          >
            원문 사이트 ↗
          </a>
        ) : null}
      </div>
    </li>
  );
}

export default function PetitionsExplorer({ petitions, asOfDate }) {
  const committeeOptions = useMemo(
    () => extractCommitteeOptions(petitions),
    [petitions],
  );

  const urlSchema = useMemo(
    () => ({
      stage: { default: "전체", allowed: STAGE_OPTIONS },
      committee: { default: "전체", allowed: committeeOptions },
      sort: {
        default: "deadline_asc",
        allowed: SORT_OPTIONS.map((o) => o.value),
      },
      q: { default: "" },
    }),
    [committeeOptions],
  );

  const [stage, setStage] = useState("전체");
  const [committee, setCommittee] = useState("전체");
  const [sort, setSort] = useState("deadline_asc");
  const [query, setQuery] = useState("");
  const [endedLimit, setEndedLimit] = useState(ENDED_INITIAL_LIMIT);
  const [today, setToday] = useState(asOfDate || todayKstIso());
  const [urlReady, setUrlReady] = useState(false);

  useEffect(() => {
    setToday(todayKstIso());
    const parsed = parseFilterParams(window.location.search, urlSchema);
    setStage(parsed.stage);
    setCommittee(parsed.committee);
    setSort(parsed.sort);
    setQuery(parsed.q);
    setUrlReady(true);
  }, [urlSchema]);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams({ stage, committee, sort, q: query }, urlSchema);
  }, [urlReady, stage, committee, sort, query, urlSchema]);

  const filtered = useMemo(
    () => filterPetitions(petitions, { stage, committee, query }),
    [petitions, stage, committee, query],
  );

  const { ongoing, ended } = useMemo(
    () => partitionPetitions(filtered, { today, sortBy: sort }),
    [filtered, today, sort],
  );

  const visibleEnded = ended.slice(0, endedLimit);
  const hasFilter =
    stage !== "전체" || committee !== "전체" || query.trim() !== "";

  const reset = () => {
    setStage("전체");
    setCommittee("전체");
    setQuery("");
    setSort("deadline_asc");
  };

  return (
    <>
      <div className="petitions-controls">
        <div className="petition-search-row">
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="청원 제목, 취지, 분야 또는 소관위원회 검색…"
            aria-label="청원 검색"
          />
          <label className="petition-select-wrap">
            <span className="filter-label">정렬</span>
            <select
              className="petition-select"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              aria-label="진행 중 청원 정렬"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="filter-block">
          <span className="filter-label" id="petition-stage-label">
            단계
          </span>
          <div
            className="filter-row"
            role="group"
            aria-labelledby="petition-stage-label"
          >
            {STAGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`filter-chip${stage === option ? " is-active" : ""}`}
                aria-pressed={stage === option}
                onClick={() => setStage(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-block">
          <label className="filter-label" htmlFor="petition-committee-select">
            소관위
          </label>
          <select
            id="petition-committee-select"
            className="petition-select"
            value={committee}
            onChange={(e) => setCommittee(e.target.value)}
          >
            {committeeOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          {hasFilter ? (
            <button type="button" className="empty-reset" onClick={reset}>
              필터 초기화
            </button>
          ) : null}
        </div>
      </div>

      <section
        className="section petition-section"
        aria-labelledby="ongoing-petitions-heading"
      >
        <div className="petition-section-head">
          <h2 id="ongoing-petitions-heading">
            진행 중 청원 ({ongoing.length.toLocaleString("ko-KR")}건)
          </h2>
          <p className="subtle">
            마감 임박순으로 정렬됩니다. 남은 동의 수 = max(0, 50,000 − 현재 동의 수).
          </p>
        </div>

        {ongoing.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            {petitions.length === 0
              ? EMPTY_DATA_LABEL
              : "조건에 맞는 진행 중 청원이 없습니다."}
            {hasFilter ? (
              <button type="button" className="empty-reset" onClick={reset}>
                필터 초기화
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="petition-list">
            {ongoing.map((petition) => (
              <PetitionCard key={petition.petit_id} petition={petition} />
            ))}
          </ul>
        )}
      </section>

      <section
        className="section petition-section"
        aria-labelledby="ended-petitions-heading"
      >
        <div className="petition-section-head">
          <h2 id="ended-petitions-heading">
            기간 종료 · 처리 현황 ({ended.length.toLocaleString("ko-KR")}건)
          </h2>
          <p className="subtle">
            동의 기간이 지난 청원은 남은 동의 수를 계산하지 않고 처리 결과만 추적합니다.
            결과가 아직 갱신되지 않은 청원은 &lsquo;결과 확인 중&rsquo;으로 표시합니다.
          </p>
        </div>

        {ended.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            {petitions.length === 0
              ? EMPTY_DATA_LABEL
              : "조건에 맞는 기간 종료 청원이 없습니다."}
          </div>
        ) : (
          <>
            <ul className="petition-list">
              {visibleEnded.map((petition) => (
                <PetitionCard key={petition.petit_id} petition={petition} ended />
              ))}
            </ul>
            {endedLimit < ended.length ? (
              <div className="load-all">
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => setEndedLimit((n) => n + ENDED_STEP)}
                >
                  기간 종료 청원 더 보기 ({endedLimit}/{ended.length})
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
