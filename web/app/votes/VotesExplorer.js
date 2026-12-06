"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadVotesIndex } from "@/lib/billsClient";
import { formatDate } from "@/lib/format";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";
import { VOTE_PAGE_SIZE, filterVotes, paginateVotes } from "@/lib/voteFilter.mjs";

const VOTE_URL_SCHEMA = {
  q: { default: "" },
  page: { default: 1, min: 1 },
};

export default function VotesExplorer({
  initialVotes = [],
  totalCount = initialVotes.length,
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [urlReady, setUrlReady] = useState(false);
  const [allVotes, setAllVotes] = useState(null);
  const [indexLoading, setIndexLoading] = useState(false);
  const [indexError, setIndexError] = useState(false);
  const toolbarRef = useRef(null);
  const requestedRef = useRef(false);

  const loadIndex = useCallback(() => {
    if (allVotes || requestedRef.current) return;
    requestedRef.current = true;
    setIndexLoading(true);
    setIndexError(false);
    loadVotesIndex()
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setAllVotes(rows);
        } else {
          requestedRef.current = false;
          setIndexError(true);
        }
        setIndexLoading(false);
      })
      .catch(() => {
        requestedRef.current = false;
        setIndexError(true);
        setIndexLoading(false);
      });
  }, [allVotes]);

  useEffect(() => {
    const applyFromUrl = () => {
      const next = parseFilterParams(window.location.search, VOTE_URL_SCHEMA);
      setQuery(next.q);
      setPage(next.page);
      setUrlReady(true);
      if (next.q || next.page > 1) {
        loadIndex();
      }
    };
    applyFromUrl();
    window.addEventListener("popstate", applyFromUrl);
    return () => window.removeEventListener("popstate", applyFromUrl);
  }, [loadIndex]);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams({ q: query, page }, VOTE_URL_SCHEMA);
  }, [urlReady, query, page]);

  const trimmedQuery = query.trim();
  const filtered = useMemo(
    () => filterVotes(allVotes ?? initialVotes, query),
    [allVotes, initialVotes, query],
  );

  const paginated = useMemo(() => {
    if (!allVotes && !trimmedQuery) {
      return {
        items: initialVotes,
        page: 1,
        totalPages: Math.max(1, Math.ceil(totalCount / VOTE_PAGE_SIZE)),
        total: totalCount,
      };
    }
    return paginateVotes(filtered, page, VOTE_PAGE_SIZE);
  }, [allVotes, trimmedQuery, initialVotes, totalCount, filtered, page]);

  const visibleVotes = paginated.items;
  const currentPage = paginated.page;
  const totalPages = paginated.totalPages;
  const displayCount = !allVotes && !trimmedQuery ? totalCount : filtered.length;

  function goToPage(nextPage) {
    loadIndex();
    const maxPages = Math.max(1, totalPages);
    const clamped = Math.max(1, Math.min(maxPages, nextPage));
    setPage(clamped);
    toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <>
      <div className="toolbar" ref={toolbarRef}>
        <div className="field">
          <label htmlFor="vote-search">검색</label>
          <input
            id="vote-search"
            type="search"
            value={query}
            onChange={(event) => {
              loadIndex();
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="의안명, 의안번호, 처리결과 검색"
            autoComplete="off"
          />
        </div>
        <div className="meta-line">
          <span>
            {trimmedQuery ? "검색 결과 " : "표결 "}
            <strong>{displayCount.toLocaleString("ko-KR")}건</strong>
          </span>
          {indexLoading ? <span className="subtle">전체 표결 불러오는 중…</span> : null}
          {indexError ? (
            <span className="subtle">
              목록을 불러오지 못했습니다.{" "}
              <button
                type="button"
                className="empty-reset"
                onClick={loadIndex}
              >
                다시 시도
              </button>
            </span>
          ) : null}
        </div>
      </div>

      {visibleVotes.length === 0 ? (
        <div className="empty">
          <p>
            {indexLoading
              ? "전체 표결 목록을 불러오는 중입니다…"
              : `“${trimmedQuery}”에 해당하는 표결이 없습니다.`}
          </p>
          {trimmedQuery ? (
            <button
              type="button"
              className="empty-reset"
              onClick={() => {
                setQuery("");
                setPage(1);
              }}
            >
              검색 초기화
            </button>
          ) : null}
        </div>
      ) : (
        <div className="bill-list">
          {visibleVotes.map((v) => (
            <div className="card" key={v.bill_id}>
              <h3 className="card-title">
                <a href={`/votes/${v.bill_id}/`}>{v.bill_name}</a>
              </h3>
              <div className="badges">
                {v.proc_dt ? (
                  <span className="badge">{formatDate(v.proc_dt)} 의결</span>
                ) : null}
                {v.proc_result ? (
                  <span className="badge badge-accent">{v.proc_result}</span>
                ) : null}
                {v.bill_no ? (
                  <span className="badge">의안번호 {v.bill_no}</span>
                ) : null}
              </div>
              <div className="vote-tally">
                <span className="vote-chip vote-yes">찬성 {v.yes_cnt ?? 0}</span>
                <span className="vote-chip vote-no">반대 {v.no_cnt ?? 0}</span>
                <span className="vote-chip vote-abstain">기권 {v.abstain_cnt ?? 0}</span>
                <span className="vote-chip vote-absent">불참 {v.absent_cnt ?? 0}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {!allVotes && totalCount > initialVotes.length ? (
        <div className="load-all">
          <button
            type="button"
            className="pagination-btn"
            onClick={loadIndex}
            disabled={indexLoading}
          >
            {indexLoading
              ? "전체 표결 불러오는 중…"
              : `전체 ${totalCount.toLocaleString("ko-KR")}건 표결 불러오기`}
          </button>
          <p className="subtle">
            검색과 다른 페이지 이동은 전체 표결 목록을 받은 뒤 쓸 수 있습니다.
          </p>
        </div>
      ) : null}

      {totalPages > 1 ? (
        <nav className="pagination" aria-label="표결 목록 페이지">
          <button
            type="button"
            className="pagination-btn"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            ← 이전
          </button>
          <span className="pagination-info" aria-live="polite">
            {currentPage} / {totalPages} 페이지
          </span>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            다음 →
          </button>
        </nav>
      ) : null}
    </>
  );
}
