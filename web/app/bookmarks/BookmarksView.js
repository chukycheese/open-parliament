"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDate } from "@/lib/format";
import { billHref } from "@/lib/billPartition.mjs";
import { describeProcStatus, procStatusTone } from "@/lib/billStatus.mjs";
import { loadBillsIndex } from "@/lib/billsClient";
import useBookmarks from "@/components/useBookmarks";
import {
  bookmarkCount,
  clearBookmarks,
  filterBillsByKeywords,
  removeBillBookmark,
  removeKeywordBookmark,
  removeMemberBookmark,
} from "@/lib/bookmarks";

const MATCH_LIMIT = 50;

function KeywordChips({ keywords }) {
  return (
    <ul className="keyword-list">
      {keywords.map((keyword) => (
        <li key={keyword.q}>
          <span className="keyword-chip">
            {keyword.q}
            <button
              type="button"
              className="keyword-remove"
              aria-label={`키워드 "${keyword.q}" 저장 해제`}
              onClick={() => removeKeywordBookmark(keyword.q)}
            >
              ×
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}

function MemberCards({ members }) {
  return (
    <ul className="saved-member-list">
      {members.map((member) => (
        <li className="saved-member-card" key={member.mona_cd}>
          <a href={`/members/${member.mona_cd}/`} className="saved-member-link">
            <strong>{member.hg_nm}</strong>
            <span className="subtle">{member.poly_nm || "정당 정보 없음"}</span>
            <span className="saved-member-go" aria-hidden="true">
              의원 상세 →
            </span>
          </a>
          <button
            type="button"
            className="bookmark-toggle bookmark-toggle-sm"
            aria-pressed="true"
            onClick={() => removeMemberBookmark(member.mona_cd)}
          >
            <span aria-hidden="true">★</span>
            해제
          </button>
        </li>
      ))}
    </ul>
  );
}

function SavedBills({ bills }) {
  return (
    <ul className="bill-list saved-bill-list">
      {bills.map((bill) => {
        const href = billHref(bill);
        const status = bill.proc_result ? describeProcStatus(bill.proc_result) : null;
        return (
          <li className="card" key={bill.bill_id}>
            <h2 className="card-title">
              <a href={href}>{bill.bill_name || "법안"}</a>
            </h2>
            <div className="badges">
              {status ? (
                <span className={`badge vote-badge ${status.tone}`}>{status.label}</span>
              ) : null}
              {bill.propose_date ? (
                <span className="badge">{formatDate(bill.propose_date)} 발의</span>
              ) : null}
              {bill.proposer ? <span className="badge">{bill.proposer}</span> : null}
              {bill.committee ? <span className="badge">{bill.committee}</span> : null}
            </div>
            {bill.one_line_summary ? (
              <p className="summary">{bill.one_line_summary}</p>
            ) : null}
            <div className="card-footer">
              <a href={href}>상세 보기 →</a>
              <button
                type="button"
                className="bookmark-toggle bookmark-toggle-sm is-saved"
                aria-pressed="true"
                aria-label={`${bill.bill_name || "이 법안"} 저장 해제`}
                onClick={() => removeBillBookmark(bill.bill_id)}
              >
                <span aria-hidden="true">★</span>
                저장 해제
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function MatchedBills({ bills, billsError, keywords }) {
  const matches = useMemo(
    () => (bills ? filterBillsByKeywords(bills, keywords) : []),
    [bills, keywords],
  );
  const shown = matches.slice(0, MATCH_LIMIT);

  if (keywords.length === 0) {
    return (
      <p className="subtle">
        키워드를 저장하면 태그·제목·요약에서 일치하는 최신 법안이 여기에 나옵니다.
      </p>
    );
  }

  if (billsError) {
    return (
      <div className="empty" role="status">
        법안 목록을 불러오지 못했습니다. ({billsError})
      </div>
    );
  }

  if (bills === null) {
    return (
      <p className="subtle" role="status" aria-live="polite">
        일치하는 법안을 찾는 중…
      </p>
    );
  }

  if (matches.length === 0) {
    return (
      <div className="empty" role="status">
        저장한 키워드와 맞는 법안이 아직 없습니다. 다른 키워드(예: 개인정보,
        노동)를 저장해 보세요.
      </div>
    );
  }

  return (
    <>
      <p className="result-count" role="status" aria-live="polite">
        {matches.length}건 일치
        {matches.length > MATCH_LIMIT ? ` · 최근 ${MATCH_LIMIT}건 표시` : null}
      </p>
      <ul className="bill-list">
        {shown.map((bill) => {
          const href = billHref(bill);
          const matchedTags = (bill.tags ?? []).filter((tag) =>
            keywords.some((keyword) =>
              tag.toLowerCase().includes(String(keyword.q).toLowerCase()),
            ),
          );
          return (
            <li className="card" key={bill.bill_id}>
              <h2 className="card-title">
                <a href={href}>{bill.bill_name}</a>
              </h2>
              <div className="badges">
                <span className="badge">{formatDate(bill.propose_date)} 발의</span>
                <span className="badge">{bill.proposer}</span>
                {bill.proc_result ? (
                  <span className={`badge vote-badge ${procStatusTone(bill.proc_result)}`}>
                    {bill.proc_result}
                  </span>
                ) : null}
                {matchedTags.map((tag) => (
                  <span className="badge badge-accent" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
              <p className="summary">{bill.one_line_summary}</p>
              <div className="card-footer">
                <a href={href}>상세 보기 →</a>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function BookmarksView() {
  const bookmarks = useBookmarks();
  const [confirming, setConfirming] = useState(false);
  const [bills, setBills] = useState(null);
  const [billsError, setBillsError] = useState(null);

  const loading = bookmarks === null;
  const members = bookmarks?.members ?? [];
  const keywords = bookmarks?.keywords ?? [];
  const savedBills = bookmarks?.bills ?? [];
  const total = bookmarks ? bookmarkCount(bookmarks) : 0;

  useEffect(() => {
    if (keywords.length === 0 || bills !== null) return;
    let cancelled = false;
    loadBillsIndex()
      .then((data) => {
        if (!cancelled) setBills(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) setBillsError(err?.message || "불러오기 오류");
      });
    return () => {
      cancelled = true;
    };
  }, [keywords.length, bills]);

  if (loading) {
    return (
      <p className="subtle" role="status" aria-live="polite">
        북마크를 불러오는 중…
      </p>
    );
  }

  if (total === 0) {
    return (
      <div className="empty" role="status">
        <p>
          아직 저장한 북마크가 없습니다. 법안 목록이나 상세에서{" "}
          <strong>이 법안 저장</strong>을, 의원 상세에서{" "}
          <strong>관심 의원 저장</strong>을, 법안 목록에서{" "}
          <strong>이 검색어 저장</strong>이나 태그(키워드)를 눌러 보세요.
        </p>
        <div className="empty-actions">
          <a className="empty-reset" href="/members/">
            의원 둘러보기
          </a>
          <a className="empty-reset" href="/">
            최신 법안 보기
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="bookmarks-view">
      <div className="bookmarks-summary">
        <p className="result-count" role="status" aria-live="polite">
          저장 {total}개 · 저장한 법안 {savedBills.length}건 · 관심 의원{" "}
          {members.length}명 · 키워드 {keywords.length}개
        </p>
        {confirming ? (
          <div className="clear-confirm">
            <span>저장한 북마크를 모두 지울까요?</span>
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                clearBookmarks();
                setConfirming(false);
              }}
            >
              전체 삭제
            </button>
            <button
              type="button"
              className="empty-reset"
              onClick={() => setConfirming(false)}
            >
              취소
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="empty-reset"
            onClick={() => setConfirming(true)}
          >
            전체 삭제
          </button>
        )}
      </div>

      <section className="section">
        <h2>저장한 법안 ({savedBills.length})</h2>
        {savedBills.length ? (
          <SavedBills bills={savedBills} />
        ) : (
          <p className="subtle">
            저장한 법안이 없습니다. 법안 목록이나 상세에서{" "}
            <strong>이 법안 저장</strong>을 눌러 보세요.
          </p>
        )}
      </section>

      <section className="section">
        <h2>관심 의원 ({members.length})</h2>
        {members.length ? (
          <MemberCards members={members} />
        ) : (
          <p className="subtle">
            저장한 의원이 없습니다. <a href="/members/">의원 목록</a>에서 관심 있는
            의원을 찾아 저장하세요.
          </p>
        )}
      </section>

      <section className="section">
        <h2>저장한 키워드 ({keywords.length})</h2>
        {keywords.length ? (
          <KeywordChips keywords={keywords} />
        ) : (
          <p className="subtle">
            저장한 키워드가 없습니다. 법안 목록의 검색어나 태그를 눌러 저장하세요.
          </p>
        )}
      </section>

      <section className="section">
        <h2>저장한 키워드로 본 최신 법안</h2>
        <MatchedBills bills={bills} billsError={billsError} keywords={keywords} />
      </section>
    </div>
  );
}
