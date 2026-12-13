"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import { formatDate, formatProposer } from "@/lib/format";
import { billsToCsv, buildCsvFilename, downloadCsv } from "@/lib/csv";
import { billHref } from "@/lib/billPartition.mjs";
import {
  PROC_STATUS_OPTIONS,
  SORT_OPTIONS,
  buildFilterOptions,
  filterAndSortBills,
} from "@/lib/billFilter.mjs";
import { describeProcStatus } from "@/lib/billStatus.mjs";
import { kindLabel, kindOf, UNKNOWN_KIND } from "@/lib/proposerKind.mjs";
import { loadBillsIndex, loadBillsIndexLite } from "@/lib/billsClient";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";
import TagBookmarkList from "@/components/TagBookmarkList";
import BillBookmarkButton from "@/components/BillBookmarkButton";
import useBookmarks from "@/components/useBookmarks";
import { isKeywordBookmarked, toggleKeywordBookmark } from "@/lib/bookmarks";

const PAGE_SIZE = 30;
const BILL_URL_SCHEMA = {
  q: { default: "" },
  committee: { default: "전체" },
  status: { default: "전체", allowed: PROC_STATUS_OPTIONS },
  party: { default: "전체" },
  kind: { default: "전체" },
  proposer: { default: "전체" },
  sort: { default: "propose_desc", allowed: SORT_OPTIONS.map((o) => o.value) },
  page: { default: 1, min: 1 },
};

export default function BillExplorer({
  initialBills = [],
  totalCount = initialBills.length,
  initialFilters = null,
  initialProposers = ["전체"],
}) {
  const [query, setQuery] = useState("");
  const [proposer, setProposer] = useState("전체");
  const [committee, setCommittee] = useState("전체");
  const [party, setParty] = useState("전체");
  const [proposerKind, setProposerKind] = useState("전체");
  const [procStatus, setProcStatus] = useState("전체");
  const [sortBy, setSortBy] = useState("propose_desc");
  const [page, setPage] = useState(1);
  const [urlReady, setUrlReady] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [allBills, setAllBills] = useState(null);
  const [indexLoading, setIndexLoading] = useState(false);
  const [indexError, setIndexError] = useState(null);
  const toolbarRef = useRef(null);
  const indexRequestedRef = useRef(false);

  useEffect(() => {
    const applyFromUrl = () => {
      const next = parseFilterParams(window.location.search, BILL_URL_SCHEMA);
      const rawParams = new URLSearchParams(window.location.search);
      const tagFallback = rawParams.get("tag")?.trim() || "";
      setQuery(next.q || tagFallback);
      setCommittee(next.committee);
      setProcStatus(next.status);
      setParty(next.party);
      setProposerKind(next.kind);
      setProposer(next.proposer);
      setSortBy(next.sort);
      setPage(next.page);
      setUrlReady(true);
    };
    applyFromUrl();
    window.addEventListener("popstate", applyFromUrl);
    return () => window.removeEventListener("popstate", applyFromUrl);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams(
      {
        q: query,
        committee,
        status: procStatus,
        party,
        kind: proposerKind,
        proposer,
        sort: sortBy,
        page,
      },
      BILL_URL_SCHEMA,
    );
  }, [urlReady, query, committee, procStatus, party, proposerKind, proposer, sortBy, page]);

  const bookmarks = useBookmarks();
  const trimmedQuery = query.trim();
  const querySaved =
    bookmarks && trimmedQuery ? isKeywordBookmarked(bookmarks, trimmedQuery) : false;

  // 전체 목록은 먼저 경량 인덱스(bills-index-lite.json)로 즉시 띄우고,
  // 요약·태그·CSV용 전체 인덱스는 백그라운드로 이어서 채운다 (#41, #95).
  const loadIndex = useCallback(() => {
    if (indexRequestedRef.current) return;
    indexRequestedRef.current = true;
    setIndexLoading(true);
    loadBillsIndexLite()
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setAllBills(list);
        setIndexLoading(false);
        if (list[0]?.lite) {
          loadBillsIndex()
            .then((full) => {
              if (Array.isArray(full) && full.length > 0) {
                setAllBills(full);
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        indexRequestedRef.current = false;
        setIndexError(err?.message || "전체 목록을 불러오지 못했습니다.");
        setIndexLoading(false);
      });
  }, []);

  // 공유 링크로 검색·필터·페이지가 걸린 채 들어오면 그때는 바로 받는다.
  useEffect(() => {
    if (!urlReady) return;
    const fromUrl =
      Boolean(query.trim()) ||
      committee !== "전체" ||
      procStatus !== "전체" ||
      party !== "전체" ||
      proposerKind !== "전체" ||
      proposer !== "전체" ||
      sortBy !== "propose_desc" ||
      page > 1;
    if (fromUrl) loadIndex();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlReady]);

  function handleSaveQuery() {
    if (!trimmedQuery) return;
    const nowSaved = toggleKeywordBookmark(trimmedQuery);
    setAnnounce(
      nowSaved
        ? `검색어 "${trimmedQuery}"를 키워드로 저장했습니다.`
        : `검색어 "${trimmedQuery}" 저장을 해제했습니다.`,
    );
  }

  const filterOptions = useMemo(() => {
    if (allBills) return buildFilterOptions(allBills);
    if (initialFilters) return initialFilters;
    return {
      proposers: initialProposers,
      committees: ["전체"],
      parties: ["전체"],
      kinds: ["전체", "의원", "정부", "위원장"],
    };
  }, [allBills, initialFilters, initialProposers]);

  const activeBills = allBills ?? initialBills;

  const filtered = useMemo(
    () =>
      filterAndSortBills(activeBills, {
        query,
        proposer,
        committee,
        party,
        procStatus,
        proposerKind,
        sortBy,
      }),
    [activeBills, query, proposer, committee, party, procStatus, proposerKind, sortBy],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageBills = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, currentPage]);

  const hasActiveFilters =
    Boolean(trimmedQuery) ||
    proposer !== "전체" ||
    committee !== "전체" ||
    party !== "전체" ||
    proposerKind !== "전체" ||
    procStatus !== "전체";

  const displayCount = !allBills && !hasActiveFilters ? totalCount : filtered.length;

  function resetFilters() {
    setQuery("");
    setProposer("전체");
    setCommittee("전체");
    setParty("전체");
    setProposerKind("전체");
    setProcStatus("전체");
    setSortBy("propose_desc");
    setPage(1);
    setAnnounce("검색어와 필터를 초기화했습니다.");
  }

  function goToPage(nextPage) {
    loadIndex();
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    toolbarRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleExportCsv() {
    if (!allBills) {
      loadIndex();
      setAnnounce("전체 목록을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    if (indexLoading || filtered.length === 0) return;
    downloadCsv(billsToCsv(filtered), buildCsvFilename());
    setAnnounce(`필터된 법안 ${filtered.length}건을 CSV 파일로 다운로드했습니다.`);
  }

  return (
    <>
      <div className="toolbar toolbar-stacked" ref={toolbarRef}>
        <div className="field">
          <label htmlFor="bill-search">검색</label>
          <input
            id="bill-search"
            type="search"
            value={query}
            onChange={(event) => {
              loadIndex();
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="법안명, 의원명, 상임위, 정당, 발의 주체, 키워드"
            autoComplete="off"
          />
          {trimmedQuery ? (
            <div className="search-save-row">
              <button
                type="button"
                className={`bookmark-toggle bookmark-toggle-sm${querySaved ? " is-saved" : ""}`}
                aria-pressed={Boolean(querySaved)}
                onClick={handleSaveQuery}
              >
                <span aria-hidden="true">{querySaved ? "★" : "☆"}</span>
                {querySaved ? "이 검색어 저장됨" : "이 검색어 저장"}
              </button>
              {querySaved ? (
                <a className="subtle" href="/bookmarks/">
                  북마크에서 보기 →
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="filter-grid">
          <div className="field">
            <label htmlFor="bill-committee">상임위</label>
            <select
              id="bill-committee"
              value={committee}
              onChange={(event) => {
                loadIndex();
                setCommittee(event.target.value);
                setPage(1);
              }}
            >
              {filterOptions.committees.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bill-proc-status">처리결과</label>
            <select
              id="bill-proc-status"
              value={procStatus}
              onChange={(event) => {
                loadIndex();
                setProcStatus(event.target.value);
                setPage(1);
              }}
            >
              {PROC_STATUS_OPTIONS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bill-party">정당</label>
            <select
              id="bill-party"
              value={party}
              onChange={(event) => {
                loadIndex();
                setParty(event.target.value);
                setPage(1);
              }}
            >
              {filterOptions.parties.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bill-proposer-kind">발의 주체</label>
            <select
              id="bill-proposer-kind"
              value={proposerKind}
              onChange={(event) => {
                loadIndex();
                setProposerKind(event.target.value);
                setPage(1);
              }}
            >
              {(filterOptions.kinds ?? ["전체", "의원", "정부", "위원장"]).map((kind) => (
                <option key={kind} value={kind}>
                  {kind === "전체" ? "전체" : kindLabel(kind)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bill-proposer">발의자</label>
            <select
              id="bill-proposer"
              value={proposer}
              onChange={(event) => {
                loadIndex();
                setProposer(event.target.value);
                setPage(1);
              }}
            >
              {filterOptions.proposers.map((name) => (
                <option key={name} value={name}>
                  {formatProposer(name)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bill-sort">정렬</label>
            <select
              id="bill-sort"
              value={sortBy}
              onChange={(event) => {
                loadIndex();
                setSortBy(event.target.value);
                setPage(1);
              }}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bills-result-bar">
        <p className="result-count" role="status" aria-live="polite">
          {displayCount.toLocaleString("ko-KR")}건
          {indexLoading ? " · 전체 목록 불러오는 중…" : null}
          {indexError ? ` · ${indexError}` : null}
        </p>
        <div className="bills-result-actions">
          {hasActiveFilters || sortBy !== "propose_desc" ? (
            <button
              type="button"
              className="filter-reset-inline"
              onClick={resetFilters}
            >
              필터 초기화
            </button>
          ) : null}
          <button
            type="button"
            className="csv-download-btn"
            onClick={handleExportCsv}
            disabled={indexLoading || filtered.length === 0}
            aria-label={`필터된 법안 ${displayCount}건 CSV 다운로드`}
          >
            <Download size={14} aria-hidden="true" />
            CSV 다운로드 ({displayCount.toLocaleString("ko-KR")}건)
          </button>
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>

      {filtered.length === 0 ? (
        <div className="empty" role="status" aria-live="polite">
          조건에 맞는 법안이 없습니다.
          <br />
          검색어를 바꾸거나 필터를 초기화해 보세요.
          {hasActiveFilters && (
            <button
              type="button"
              className="empty-reset"
              onClick={resetFilters}
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <>
          <ul className="bill-list">
            {pageBills.map((bill) => {
              const href = billHref(bill);
              const status = describeProcStatus(bill.proc_result);
              return (
                <li key={bill.bill_id} className="card">
                  <h2 className="card-title">
                    <a href={href}>{bill.bill_name}</a>
                  </h2>

                  <div className="badges">
                    <span
                      className={`badge vote-badge ${status.tone}`}
                      title={`처리 상태: ${status.groupLabel}`}
                    >
                      {status.label}
                      {bill.proc_result && bill.proc_dt
                        ? ` · ${formatDate(bill.proc_dt)}`
                        : ""}
                    </span>
                    <span className="badge">{formatDate(bill.propose_date)} 발의</span>
                    {["정부", "위원장"].includes(kindOf(bill)) ? (
                      <span className="badge badge-kind">{kindLabel(kindOf(bill))}</span>
                    ) : null}
                    {kindOf(bill) === UNKNOWN_KIND ? (
                      <span className="badge badge-kind" title="발의 주체 필드가 없는 예전 수집분">
                        발의 주체 미상
                      </span>
                    ) : null}
                    <span className="badge">{formatProposer(bill.proposer)}</span>
                    {bill.proposer_party ? (
                      <span className="badge">{bill.proposer_party}</span>
                    ) : null}
                    {bill.committee ? (
                      <span className="badge">{bill.committee}</span>
                    ) : null}
                    {bill.bill_no ? (
                      <span className="badge">의안번호 {bill.bill_no}</span>
                    ) : null}
                  </div>

                  <p className="summary">{bill.one_line_summary}</p>

                  {bill.tags?.length ? (
                    <TagBookmarkList tags={bill.tags} />
                  ) : null}

                  <div className="card-footer">
                    <a href={href}>상세 보기 →</a>
                    <BillBookmarkButton
                      bill={bill}
                      className="card-bookmark-btn"
                    />
                    {bill.detail_link ? (
                      <a
                        href={bill.detail_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="subtle"
                      >
                        국회 원문 ↗
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          {!allBills ? (
            <div className="load-all">
              <button
                type="button"
                className="pagination-btn"
                onClick={loadIndex}
                disabled={indexLoading}
              >
                {indexLoading
                  ? "전체 목록 불러오는 중…"
                  : `전체 ${totalCount.toLocaleString("ko-KR")}건 목록 불러오기`}
              </button>
              <p className="subtle">
                검색·필터·정렬과 페이지 이동은 전체 목록을 받은 뒤 쓸 수 있습니다.
              </p>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <nav className="pagination" aria-label="법안 목록 페이지">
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
