"use client";

import { useEffect, useMemo, useState } from "react";
import { getTodayKst } from "@/lib/billOpinion.mjs";
import { formatDate, formatProposer } from "@/lib/format";
import {
  EMPTY_NOTICES_LABEL,
  extractNoticeCommitteeOptions,
  filterNotices,
  partitionNoticesByDate,
} from "@/lib/notices.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const INITIAL_VISIBLE_LIMIT = 60;
const VISIBLE_STEP = 60;

function formatPeriodText(startDate, endDate) {
  if (startDate && endDate) {
    return `${formatDate(startDate)} ~ ${formatDate(endDate)}`;
  }
  if (endDate) {
    return `~ ${formatDate(endDate)} 마감`;
  }
  if (startDate) {
    return `${formatDate(startDate)} ~`;
  }
  return null;
}

export default function NoticesExplorer({ initialNotices = [], asOfDate = null }) {
  const [today, setToday] = useState(asOfDate || "");
  const [committee, setCommittee] = useState("전체");
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_LIMIT);
  const [urlReady, setUrlReady] = useState(false);

  const { ongoing, ended } = useMemo(
    () => partitionNoticesByDate(initialNotices, today || asOfDate || getTodayKst()),
    [initialNotices, today, asOfDate],
  );

  const committeeOptions = useMemo(
    () => extractNoticeCommitteeOptions(ongoing),
    [ongoing],
  );

  const urlSchema = useMemo(
    () => ({
      committee: { default: "전체", allowed: committeeOptions },
      q: { default: "" },
    }),
    [committeeOptions],
  );

  useEffect(() => {
    setToday(getTodayKst());
    const parsed = parseFilterParams(window.location.search, urlSchema);
    setCommittee(parsed.committee);
    setQuery(parsed.q);
    setUrlReady(true);
  }, [urlSchema]);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams({ committee, q: query }, urlSchema);
  }, [urlReady, committee, query, urlSchema]);

  const filtered = useMemo(
    () => filterNotices(ongoing, { committee, query }),
    [ongoing, committee, query],
  );

  const visibleItems = filtered.slice(0, visibleLimit);
  const hasFilter = committee !== "전체" || query.trim() !== "";

  const reset = () => {
    setCommittee("전체");
    setQuery("");
    setVisibleLimit(INITIAL_VISIBLE_LIMIT);
  };

  if (ongoing.length === 0) {
    return (
      <div className="empty" role="status" aria-live="polite">
        <p>{EMPTY_NOTICES_LABEL}</p>
        <p className="subtle">
          현재 마감 전 상태의 입법예고 자료가 없거나 수집 파이프라인 반영 대기 중입니다.
        </p>
        {ended.length > 0 ? (
          <p className="subtle">
            기준일 이후 기간이 종료된 예고 {ended.length.toLocaleString("ko-KR")}건은 목록에서 제외되었습니다.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <div className="notices-controls">
        <div className="notice-search-row">
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(INITIAL_VISIBLE_LIMIT);
            }}
            placeholder="법안명, 발의자, 소관위원회 또는 의안번호 검색…"
            aria-label="진행 중 입법예고 검색"
          />
          <label className="notice-select-wrap">
            <span className="filter-label">소관위</span>
            <select
              className="petition-select"
              value={committee}
              onChange={(e) => {
                setCommittee(e.target.value);
                setVisibleLimit(INITIAL_VISIBLE_LIMIT);
              }}
              aria-label="소관위원회 필터"
            >
              {committeeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          {hasFilter ? (
            <button type="button" className="empty-reset" onClick={reset}>
              필터 초기화
            </button>
          ) : null}
        </div>
      </div>

      <section className="section notice-section" aria-labelledby="ongoing-notices-heading">
        <div className="notice-section-head">
          <h2 id="ongoing-notices-heading">
            진행 중 입법예고 ({filtered.length.toLocaleString("ko-KR")}건)
          </h2>
          <p className="subtle">
            마감 임박(D-day) 순으로 정렬됩니다.
            {today ? ` · 기준일 ${formatDate(today)} (KST)` : ""}
            {ended.length > 0
              ? ` · 기간 종료 ${ended.length.toLocaleString("ko-KR")}건 제외`
              : ""}
          </p>
        </div>

        {filtered.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            <p>조건에 맞는 진행 중 입법예고 법안이 없습니다.</p>
            {hasFilter ? (
              <button type="button" className="empty-reset" onClick={reset}>
                필터 초기화
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <ul className="notice-list">
              {visibleItems.map((notice) => {
                const periodText = formatPeriodText(notice.start_date, notice.end_date);
                const isUrgent =
                  typeof notice.daysRemaining === "number" && notice.daysRemaining <= 3;

                return (
                  <li key={notice.bill_id} className="notice-card">
                    <div className="notice-card-badges">
                      <span
                        className={`badge ${
                          isUrgent ? "notice-badge-urgent" : "petition-badge-ongoing"
                        }`}
                      >
                        {notice.ddayLabel}
                      </span>
                      {notice.committee ? (
                        <span className="badge">{notice.committee}</span>
                      ) : null}
                      {notice.bill_no ? (
                        <span className="badge notice-billno-badge">
                          의안번호 {notice.bill_no}
                        </span>
                      ) : null}
                    </div>

                    <h3 className="notice-card-title">
                      <a href={notice.href}>{notice.bill_name}</a>
                    </h3>

                    {notice.one_line_summary ? (
                      <p className="notice-card-summary">{notice.one_line_summary}</p>
                    ) : null}

                    <div className="notice-card-meta">
                      {periodText ? (
                        <span>
                          예고 기간 <strong>{periodText}</strong>
                        </span>
                      ) : null}
                      {notice.proposer ? (
                        <span>
                          발의 <strong>{formatProposer(notice.proposer)}</strong>
                        </span>
                      ) : null}
                    </div>

                    <div className="notice-card-actions">
                      <a href={notice.href} className="notice-detail-link">
                        법안 상세 · 의견 초안 →
                      </a>
                      {notice.link_url ? (
                        <a
                          href={notice.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="notice-ext-link"
                        >
                          국회입법예고에서 의견 제출 ↗
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>

            {filtered.length > visibleLimit ? (
              <div className="more-wrap">
                <button
                  type="button"
                  className="more-btn"
                  onClick={() => setVisibleLimit((prev) => prev + VISIBLE_STEP)}
                >
                  더 보기 ({(filtered.length - visibleLimit).toLocaleString("ko-KR")}건 남음)
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
