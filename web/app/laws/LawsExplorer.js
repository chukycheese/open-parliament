"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { billHref } from "@/lib/billPartition.mjs";
import { describeProcStatus } from "@/lib/billStatus.mjs";
import { formatBillNameProposer, formatDate, formatProposer } from "@/lib/format";
import {
  LAW_SORT_OPTIONS,
  LAW_SORT_VALUES,
  LAW_STATUS_OPTIONS,
  filterAndSortLaws,
  lawBillsSearchHref,
  lawEntryHref,
} from "@/lib/laws.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const PAGE_SIZE = 30;
const AMENDMENT_STEP = 20;

const URL_SCHEMA = {
  q: { default: "" },
  status: { default: "전체", allowed: LAW_STATUS_OPTIONS },
  sort: { default: "count_desc", allowed: LAW_SORT_VALUES },
  page: { default: 1, min: 1 },
  law: { default: "" },
};

function LawStatusTally({ counts }) {
  const rows = [
    { key: "passed", label: "가결", value: counts?.passed ?? 0 },
    { key: "alternative", label: "대안반영", value: counts?.alternative ?? 0 },
    { key: "rejected", label: "폐기·부결", value: counts?.rejected ?? 0 },
    { key: "withdrawn", label: "철회", value: counts?.withdrawn ?? 0 },
    { key: "pending", label: "계류", value: counts?.pending ?? 0 },
  ].filter((row) => row.value > 0);

  return (
    <ul className="laws-tally" aria-label="처리 상태별 개정안 건수">
      {rows.map((row) => (
        <li key={row.key} className="laws-tally-item">
          <span className={`laws-tally-dot stack-${row.key}`} aria-hidden="true" />
          {row.label} <strong>{row.value.toLocaleString("ko-KR")}</strong>
        </li>
      ))}
    </ul>
  );
}

function LawPanel({ law, detail, onRetry }) {
  const [visible, setVisible] = useState(AMENDMENT_STEP);
  const bills = Array.isArray(detail?.data?.bills) ? detail.data.bills : [];
  const shown = bills.slice(0, visible);

  if (!detail || detail.loading) {
    return (
      <div className="laws-panel" id={`law-panel-${law.key}`}>
        <p className="subtle" role="status">
          개정안 목록을 불러오는 중…
        </p>
      </div>
    );
  }

  if (detail?.error) {
    return (
      <div className="laws-panel" id={`law-panel-${law.key}`}>
        <p className="notice notice-warn" role="status">
          {detail.error}
        </p>
        <button type="button" className="pagination-btn" onClick={onRetry}>
          다시 불러오기
        </button>
      </div>
    );
  }

  return (
    <div className="laws-panel" id={`law-panel-${law.key}`}>
      <div className="laws-panel-head">
        <LawStatusTally counts={law.counts} />
        <a className="laws-panel-search" href={lawBillsSearchHref(law.name)}>
          전체 법안에서 이 법률로 검색 →
        </a>
      </div>

      <ul className="laws-amendment-list">
        {shown.map((bill) => {
          const status = describeProcStatus(bill.proc_result);
          return (
            <li key={bill.bill_id} className="laws-amendment">
              <div className="laws-amendment-head">
                <a className="laws-amendment-title" href={billHref(bill)}>
                  {formatBillNameProposer(bill.bill_name)}
                </a>
                <span className={`badge vote-badge ${status.tone}`}>
                  {status.label}
                  {bill.proc_result && bill.proc_dt ? ` · ${formatDate(bill.proc_dt)}` : ""}
                </span>
              </div>
              <div className="laws-amendment-meta">
                {bill.bill_no ? <span>의안번호 {bill.bill_no}</span> : null}
                {bill.propose_date ? (
                  <span>{formatDate(bill.propose_date)} 발의</span>
                ) : null}
                {bill.proposer ? <span>{formatProposer(bill.proposer)}</span> : null}
                {bill.proposer_party ? <span>{bill.proposer_party}</span> : null}
                {bill.committee ? <span>{bill.committee}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>

      {bills.length > shown.length ? (
        <button
          type="button"
          className="pagination-btn laws-more"
          onClick={() => setVisible((prev) => prev + AMENDMENT_STEP)}
        >
          개정안 {Math.min(AMENDMENT_STEP, bills.length - shown.length)}건 더 보기 (남은{" "}
          {(bills.length - shown.length).toLocaleString("ko-KR")}건)
        </button>
      ) : null}

      <p className="subtle laws-panel-note">
        개정안 {law.total.toLocaleString("ko-KR")}건을 최근 발의순으로 모두 실었습니다.
        법안 이름을 누르면 요약·심사 경과를 봅니다.
      </p>
    </div>
  );
}

export default function LawsExplorer({
  initialLaws = [],
  totalLaws = initialLaws.length,
  asOf = null,
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("전체");
  const [sortBy, setSortBy] = useState("count_desc");
  const [page, setPage] = useState(1);
  const [urlReady, setUrlReady] = useState(false);
  const [allLaws, setAllLaws] = useState(null);
  const [indexLoading, setIndexLoading] = useState(false);
  const [indexError, setIndexError] = useState(null);
  const [openKey, setOpenKey] = useState("");
  const [detail, setDetail] = useState(null);
  const [announce, setAnnounce] = useState("");
  const [pendingLawKey, setPendingLawKey] = useState("");

  const toolbarRef = useRef(null);
  const indexRequestedRef = useRef(false);
  const detailRequestRef = useRef(0);
  const detailCacheRef = useRef(new Map());

  const loadIndex = useCallback(() => {
    if (indexRequestedRef.current) return;
    indexRequestedRef.current = true;
    setIndexLoading(true);
    fetch("/data/laws-index.json")
      .then((response) => {
        if (!response.ok) throw new Error("법률 목록을 불러오지 못했습니다.");
        return response.json();
      })
      .then((data) => {
        const list = Array.isArray(data?.laws) ? data.laws : [];
        setAllLaws(list);
        setIndexLoading(false);
      })
      .catch((error) => {
        indexRequestedRef.current = false;
        setIndexError(error?.message || "법률 목록을 불러오지 못했습니다.");
        setIndexLoading(false);
      });
  }, []);

  const loadDetail = useCallback((law) => {
    if (!law?.key || law.total < 2) return;
    const cached = detailCacheRef.current.get(law.key);
    if (cached) {
      setDetail({ key: law.key, data: cached, loading: false, error: null });
      return;
    }
    const requestId = detailRequestRef.current + 1;
    detailRequestRef.current = requestId;
    setDetail({ key: law.key, data: null, loading: true, error: null });
    fetch(`/data/laws/${encodeURIComponent(law.key)}.json`)
      .then((response) => {
        if (!response.ok) throw new Error("개정안 목록을 불러오지 못했습니다.");
        return response.json();
      })
      .then((data) => {
        if (detailRequestRef.current !== requestId) return;
        detailCacheRef.current.set(law.key, data);
        setDetail({ key: law.key, data, loading: false, error: null });
      })
      .catch((error) => {
        if (detailRequestRef.current !== requestId) return;
        setDetail({
          key: law.key,
          data: null,
          loading: false,
          error: error?.message || "개정안 목록을 불러오지 못했습니다.",
        });
      });
  }, []);

  const openLaw = useCallback(
    (law) => {
      // 개정안 1건짜리 법률은 펼칠 묶음이 없다 — 목록에서 법안으로 바로 간다.
      if (!law?.key || law.total < 2) return;
      setOpenKey(law.key);
      setAnnounce(`${law.name} 개정안 ${law.total}건을 펼쳤습니다.`);
      loadDetail(law);
    },
    [loadDetail],
  );

  // 진입 시 URL 상태 복원 (검색·필터·정렬·페이지, 그리고 펼칠 법률)
  useEffect(() => {
    const next = parseFilterParams(window.location.search, URL_SCHEMA);
    setQuery(next.q || "");
    setStatus(next.status);
    setSortBy(next.sort);
    setPage(next.page);
    if (next.law) {
      setPendingLawKey(next.law);
      loadIndex();
    }
    setUrlReady(true);
  }, [loadIndex]);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams(
      {
        q: query.trim(),
        status,
        sort: sortBy,
        page,
        law: openKey,
      },
      URL_SCHEMA,
    );
  }, [urlReady, query, status, sortBy, page, openKey]);

  // `?law=<키>` 링크로 들어오면 그 법률을 찾아 펼친다.
  useEffect(() => {
    if (!pendingLawKey || !allLaws) return;
    const target = allLaws.find((law) => law.key === pendingLawKey);
    setPendingLawKey("");
    if (!target) return;
    setQuery(target.name);
    setStatus("전체");
    setSortBy("count_desc");
    setPage(1);
    openLaw(target);
  }, [pendingLawKey, allLaws, openLaw]);

  // 공유 링크로 검색·필터·페이지가 걸린 채 들어오면 첫 30개만으로 판단하면 안 되므로
  // 전체 목록을 받는다(예: `?q=주택법`).
  useEffect(() => {
    if (!urlReady) return;
    const fromUrl =
      Boolean(query.trim()) || status !== "전체" || sortBy !== "count_desc" || page > 1;
    if (fromUrl) loadIndex();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlReady]);

  const source = allLaws ?? initialLaws;
  const rows = useMemo(
    () => filterAndSortLaws(source, { q: query, status, sort: sortBy }),
    [source, query, status, sortBy],
  );

  const totalPages = allLaws ? Math.max(1, Math.ceil(rows.length / PAGE_SIZE)) : 1;
  const currentPage = Math.min(page, totalPages);
  const pageRows = allLaws
    ? rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
    : rows;

  const hasActiveFilters = Boolean(query.trim()) || status !== "전체" || sortBy !== "count_desc";

  function resetFilters() {
    setQuery("");
    setStatus("전체");
    setSortBy("count_desc");
    setPage(1);
    setAnnounce("검색어와 필터를 초기화했습니다.");
  }

  function goToPage(nextPage) {
    loadIndex();
    setPage(Math.max(1, Math.min(totalPages, nextPage)));
    toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleToggle(law) {
    if (openKey === law.key) {
      setOpenKey("");
      setDetail(null);
      setAnnounce(`${law.name} 개정안을 접었습니다.`);
      return;
    }
    openLaw(law);
  }

  return (
    <>
      <div className="toolbar toolbar-stacked" ref={toolbarRef}>
        <div className="field">
          <label htmlFor="law-search">법률 이름</label>
          <input
            id="law-search"
            type="search"
            value={query}
            onChange={(event) => {
              loadIndex();
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="예: 조세특례제한법, 주택법"
            autoComplete="off"
          />
        </div>
        <div className="filter-grid">
          <div className="field">
            <label htmlFor="law-status">계류·처리</label>
            <select
              id="law-status"
              value={status}
              onChange={(event) => {
                loadIndex();
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              {LAW_STATUS_OPTIONS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="law-sort">정렬</label>
            <select
              id="law-sort"
              value={sortBy}
              onChange={(event) => {
                loadIndex();
                setSortBy(event.target.value);
                setPage(1);
              }}
            >
              {LAW_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bills-result-bar">
        <p className="result-count" role="status" aria-live="polite">
          법률 {(allLaws ? rows.length : totalLaws).toLocaleString("ko-KR")}개
          {indexLoading ? " · 전체 목록 불러오는 중…" : null}
          {indexError ? ` · ${indexError}` : null}
        </p>
        <div className="bills-result-actions">
          {hasActiveFilters ? (
            <button type="button" className="filter-reset-inline" onClick={resetFilters}>
              필터 초기화
            </button>
          ) : null}
          {asOf ? <span className="subtle">최신 발의일 {formatDate(asOf)}</span> : null}
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>

      {rows.length === 0 && !indexLoading ? (
        <div className="empty" role="status" aria-live="polite">
          조건에 맞는 법률이 없습니다.
          <br />
          법률 이름을 바꾸거나 필터를 초기화해 보세요.
          {hasActiveFilters ? (
            <button type="button" className="empty-reset" onClick={resetFilters}>
              필터 초기화
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <ul className="laws-list">
            {pageRows.map((law) => {
              const isOpen = openKey === law.key;
              const expandable = law.total >= 2;
              const panelId = `law-panel-${law.key}`;
              return (
                <li key={law.key} className={`laws-row${isOpen ? " is-open" : ""}`}>
                  <div className="laws-row-head">
                    <span className="laws-row-title">
                      {expandable ? (
                        <button
                          type="button"
                          className="laws-row-toggle"
                          aria-expanded={isOpen}
                          aria-controls={panelId}
                          onClick={() => handleToggle(law)}
                        >
                          <span className="laws-row-name">{law.name}</span>
                          <span className="laws-row-chevron" aria-hidden="true">
                            {isOpen ? "▾" : "▸"}
                          </span>
                        </button>
                      ) : (
                        <a className="laws-row-name laws-row-name-link" href={lawEntryHref(law)}>
                          {law.name}
                          <span className="laws-row-chevron" aria-hidden="true">
                            ↗
                          </span>
                        </a>
                      )}
                    </span>
                    <span className="laws-row-count">
                      개정안 <strong>{law.total.toLocaleString("ko-KR")}건</strong>
                    </span>
                  </div>

                  <div className="laws-row-bar-wrap">
                    <span className="stack-bar laws-bar" aria-hidden="true">
                      {[
                        { key: "passed", value: law.counts?.passed ?? 0 },
                        { key: "alternative", value: law.counts?.alternative ?? 0 },
                        { key: "rejected", value: law.counts?.rejected ?? 0 },
                        { key: "withdrawn", value: law.counts?.withdrawn ?? 0 },
                        { key: "pending", value: law.counts?.pending ?? 0 },
                      ]
                        .filter((segment) => segment.value > 0)
                        .map((segment) => (
                          <span
                            key={segment.key}
                            className={`stack-seg stack-${segment.key}`}
                            style={{ width: `${(segment.value / Math.max(law.total, 1)) * 100}%` }}
                          />
                        ))}
                    </span>
                  </div>

                  <div className="laws-row-meta">
                    <span>
                      계류 <strong>{law.pending.toLocaleString("ko-KR")}</strong>
                    </span>
                    <span>
                      처리 <strong>{law.processed.toLocaleString("ko-KR")}</strong>
                    </span>
                    {law.latest_date ? (
                      <span>최근 발의 {formatDate(law.latest_date)}</span>
                    ) : null}
                  </div>

                  {isOpen ? (
                    <LawPanel
                      law={law}
                      detail={detail?.key === law.key ? detail : null}
                      onRetry={() => {
                        detailCacheRef.current.delete(law.key);
                        loadDetail(law);
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>

          {!allLaws ? (
            <div className="load-all">
              <button
                type="button"
                className="pagination-btn"
                onClick={loadIndex}
                disabled={indexLoading}
              >
                {indexLoading
                  ? "전체 목록 불러오는 중…"
                  : `전체 법률 ${totalLaws.toLocaleString("ko-KR")}개 불러오기`}
              </button>
              <p className="subtle">
                검색·필터·정렬과 페이지 이동은 전체 목록을 받은 뒤 쓸 수 있습니다.
              </p>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <nav className="pagination" aria-label="법률 목록 페이지">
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
      )}
    </>
  );
}
