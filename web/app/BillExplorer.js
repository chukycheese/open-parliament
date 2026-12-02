"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { formatDate } from "@/lib/format";
import { billsToCsv, buildCsvFilename, downloadCsv } from "@/lib/csv";
import TagBookmarkList from "@/components/TagBookmarkList";
import useBookmarks from "@/components/useBookmarks";
import { isKeywordBookmarked, toggleKeywordBookmark } from "@/lib/bookmarks";

function statusOf(bill) {
  const result = bill.proc_result || "";
  if (result.includes("가결")) return { label: result, tone: "vote-yes" };
  if (result.includes("부결")) return { label: result, tone: "vote-no" };
  if (result) return { label: result, tone: "vote-abstain" };
  return { label: "계류", tone: "vote-absent" };
}

export default function BillExplorer({ bills }) {
  const [query, setQuery] = useState("");
  const [proposer, setProposer] = useState("전체");
  const [announce, setAnnounce] = useState("");
  const bookmarks = useBookmarks();
  const trimmedQuery = query.trim();
  const querySaved = bookmarks && trimmedQuery ? isKeywordBookmarked(bookmarks, trimmedQuery) : false;

  function handleSaveQuery() {
    if (!trimmedQuery) return;
    const nowSaved = toggleKeywordBookmark(trimmedQuery);
    setAnnounce(
      nowSaved
        ? `검색어 "${trimmedQuery}"를 키워드로 저장했습니다.`
        : `검색어 "${trimmedQuery}" 저장을 해제했습니다.`,
    );
  }

  const proposers = useMemo(() => {
    const unique = new Set(bills.map((bill) => bill.proposer).filter(Boolean));
    return ["전체", ...Array.from(unique).sort((a, b) => a.localeCompare(b, "ko"))];
  }, [bills]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bills.filter((bill) => {
      if (proposer !== "전체" && bill.proposer !== proposer) return false;
      if (!needle) return true;
      const haystack = [
        bill.bill_name,
        bill.one_line_summary,
        bill.proposer,
        ...(bill.tags ?? []),
        ...(bill.key_points ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [bills, query, proposer]);

  function handleExportCsv() {
    if (filtered.length === 0) return;
    downloadCsv(billsToCsv(filtered), buildCsvFilename());
    setAnnounce(`필터된 법안 ${filtered.length}건을 CSV 파일로 다운로드했습니다.`);
  }

  return (
    <>
      <div className="toolbar">
        <div className="field">
          <label htmlFor="bill-search">검색</label>
          <input
            id="bill-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="법안명, 의원명, 키워드"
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
        <div className="field">
          <label htmlFor="bill-proposer">발의자</label>
          <select
            id="bill-proposer"
            value={proposer}
            onChange={(event) => setProposer(event.target.value)}
          >
            {proposers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bills-result-bar">
        <p className="result-count" role="status" aria-live="polite">
          {filtered.length}건
        </p>
        <button
          type="button"
          className="csv-download-btn"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          aria-label={`필터된 법안 ${filtered.length}건 CSV 다운로드`}
        >
          <Download size={14} aria-hidden="true" />
          CSV 다운로드 ({filtered.length}건)
        </button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>

      {filtered.length === 0 ? (
        <div className="empty" role="status" aria-live="polite">
          조건에 맞는 법안이 없습니다.
          <br />
          검색어를 바꾸거나 발의자 필터를 초기화해 보세요.
          {(query || proposer !== "전체") && (
            <button
              type="button"
              className="empty-reset"
              onClick={() => {
                setQuery("");
                setProposer("전체");
              }}
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <ul className="bill-list">
          {filtered.map((bill) => (
            <li key={bill.bill_id} className="card">
              <h2 className="card-title">
                <a href={`/bills/${bill.bill_id}/`}>{bill.bill_name}</a>
              </h2>

              <div className="badges">
                {(() => {
                  const status = statusOf(bill);
                  return (
                    <span className={`badge vote-badge ${status.tone}`}>
                      {status.label}
                      {bill.proc_result && bill.proc_dt
                        ? ` · ${formatDate(bill.proc_dt)}`
                        : ""}
                    </span>
                  );
                })()}
                <span className="badge">{formatDate(bill.propose_date)} 발의</span>
                <span className="badge">{bill.proposer}</span>
                {bill.bill_no ? (
                  <span className="badge">의안번호 {bill.bill_no}</span>
                ) : null}
              </div>

              <p className="summary">{bill.one_line_summary}</p>

              <details className="details">
                <summary>세부 분석 보기</summary>
                <div className="details-body">
                  <div className="impact-grid">
                    <div className="panel">
                      <h4>시민 영향</h4>
                      <p>{bill.stakeholder_citizens || "정보 없음"}</p>
                    </div>
                    <div className="panel">
                      <h4>산업 영향</h4>
                      <p>{bill.stakeholder_industry || "정보 없음"}</p>
                    </div>
                  </div>

                  {bill.key_points?.length ? (
                    <div>
                      <h4 className="block-title">주요 골자</h4>
                      <ul className="bullets">
                        {bill.key_points.map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {bill.issues_and_debates ? (
                    <div className="panel panel-accent">
                      <h4>쟁점</h4>
                      <p>{bill.issues_and_debates}</p>
                    </div>
                  ) : null}

                  {bill.tags?.length ? (
                    <TagBookmarkList tags={bill.tags} />
                  ) : null}
                </div>
              </details>

              <div className="card-footer">
                <a href={`/bills/${bill.bill_id}/`}>상세 보기 →</a>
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
          ))}
        </ul>
      )}
    </>
  );
}
