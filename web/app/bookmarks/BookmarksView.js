"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDate, formatProposer } from "@/lib/format";
import { billHref } from "@/lib/billPartition.mjs";
import { describeProcStatus, procStatusTone } from "@/lib/billStatus.mjs";
import {
  acknowledgeBillChanges,
  detectBillChanges,
  matchDistrictMembers,
} from "@/lib/bookmarkChanges.mjs";
import {
  loadBillAlternatives,
  loadBillsIndex,
  loadBillsIndexLite,
  loadMembersIndex,
  loadOngoingNotices,
} from "@/lib/billsClient";
import {
  MY_DISTRICT_KEY,
  clearMyDistrict,
  myDistrictHref,
  readMyDistrict,
} from "@/lib/myDistrict.mjs";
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

function DistrictSummaryCard({ myDistrict, membersIndex, onClear }) {
  if (!myDistrict) {
    return (
      <section className="section ledger-district-section" aria-label="내 지역구 의원">
        <div className="ledger-district-empty">
          <div>
            <h2>내 지역구 의원</h2>
            <p className="subtle">
              의원 목록에서 내 지역구를 고르면 여기에서 지역구 의원 요약과 최근 안건
              바로가기를 모아 볼 수 있습니다.
            </p>
          </div>
          <a className="empty-reset" href="/members/#district-browse">
            내 지역구 고르기 →
          </a>
        </div>
      </section>
    );
  }

  const matched = matchDistrictMembers(myDistrict, membersIndex);
  const districtUrl = myDistrictHref(myDistrict);

  return (
    <section className="section ledger-district-section" aria-label="내 지역구 의원">
      <div className="ledger-district-header">
        <div className="ledger-district-title">
          <span className="my-district-label">내 지역구</span>
          <h2>{myDistrict.label}</h2>
          <span className="subtle">{myDistrict.sido}</span>
        </div>
        <div className="ledger-district-actions">
          <a href={districtUrl} className="subtle">
            선거구 의원 전체 보기 →
          </a>
          <button
            type="button"
            className="district-clear"
            onClick={onClear}
          >
            지역구 지우기
          </button>
        </div>
      </div>

      {matched.length > 0 ? (
        <ul className="ledger-district-members">
          {matched.map(({ name, member }) => {
            if (!member) {
              return (
                <li className="ledger-district-member-card" key={name}>
                  <div className="ledger-district-member-info">
                    <strong>{name} 의원</strong>
                    <span className="subtle">{myDistrict.label}</span>
                  </div>
                  <div className="ledger-district-member-links">
                    <a href={districtUrl}>의원 상세·안건 보기 →</a>
                  </div>
                </li>
              );
            }

            const proposeCount = member.propose?.["대표발의"] ?? 0;
            const voteRate = member.vote_participation?.rate;
            return (
              <li className="ledger-district-member-card" key={member.id}>
                <div className="ledger-district-member-info">
                  <div className="ledger-district-member-head">
                    <a href={`/members/${member.id}/`}>
                      <strong>{member.name}</strong>
                    </a>
                    {member.party ? (
                      <span className="badge">{member.party}</span>
                    ) : null}
                  </div>
                  <p className="subtle">
                    대표발의 {proposeCount}건
                    {voteRate != null ? ` · 본회의 표결 참여 ${voteRate}%` : ""}
                  </p>
                </div>
                <div className="ledger-district-member-links">
                  <a href={`/members/${member.id}/#bills`}>최근 발의 안건 →</a>
                  <a href={`/members/${member.id}/#votes`}>표결 기록 →</a>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="subtle">
          <a href={districtUrl}>{myDistrict.label} 의원 목록 보기 →</a>
        </p>
      )}
    </section>
  );
}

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

function SavedBills({ entries }) {
  return (
    <ul className="bill-list saved-bill-list">
      {entries.map(({ bill, latestBill, latestNotice, hasAlt, changes }) => {
        const effectiveBill = latestBill
          ? {
              ...bill,
              ...latestBill,
              s: bill.s || latestBill.s ? 1 : 0,
              one_line_summary:
                bill.one_line_summary || latestBill.one_line_summary || "",
            }
          : bill;
        const href = billHref(effectiveBill);
        const status = effectiveBill.proc_result
          ? describeProcStatus(effectiveBill.proc_result)
          : null;

        return (
          <li
            className={`card${changes.length > 0 ? " ledger-card-changed" : ""}`}
            key={bill.bill_id}
          >
            {changes.length > 0 ? (
              <div className="ledger-change-row" aria-label="법안 변동 내역">
                {changes.map((ch) => (
                  <span
                    key={`${bill.bill_id}-${ch.type}-${ch.label}`}
                    className={`badge vote-badge ledger-change-badge ${ch.tone}`}
                  >
                    {ch.label}
                    {ch.detail ? ` (${ch.detail})` : ""}
                  </span>
                ))}
              </div>
            ) : null}

            <h2 className="card-title">
              <a href={href}>{effectiveBill.bill_name || "법안"}</a>
            </h2>
            <div className="badges">
              {status ? (
                <span className={`badge vote-badge ${status.tone}`}>
                  {status.label}
                </span>
              ) : null}
              {effectiveBill.propose_date ? (
                <span className="badge">
                  {formatDate(effectiveBill.propose_date)} 발의
                </span>
              ) : null}
              {effectiveBill.proposer ? (
                <span className="badge">{formatProposer(effectiveBill.proposer)}</span>
              ) : null}
              {effectiveBill.committee ? (
                <span className="badge">{effectiveBill.committee}</span>
              ) : null}
            </div>
            {effectiveBill.one_line_summary ? (
              <p className="summary">{effectiveBill.one_line_summary}</p>
            ) : null}
            <div className="card-footer">
              <a href={href}>상세 보기 →</a>
              {changes.length > 0 ? (
                <button
                  type="button"
                  className="ledger-ack-btn"
                  aria-label={`${effectiveBill.bill_name || "이 법안"} 변동 확인`}
                  onClick={() =>
                    acknowledgeBillChanges(bill.bill_id, {
                      latestBill,
                      latestNotice,
                      hasAlt,
                    })
                  }
                >
                  변동 확인
                </button>
              ) : null}
              <button
                type="button"
                className="bookmark-toggle bookmark-toggle-sm is-saved"
                aria-pressed="true"
                aria-label={`${effectiveBill.bill_name || "이 법안"} 저장 해제`}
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
                <span className="badge">{formatProposer(bill.proposer)}</span>
                {bill.proc_result ? (
                  <span
                    className={`badge vote-badge ${procStatusTone(bill.proc_result)}`}
                  >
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
  const [myDistrict, setMyDistrict] = useState(null);
  const [districtReady, setDistrictReady] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [billsFull, setBillsFull] = useState(null);
  const [billsLite, setBillsLite] = useState(null);
  const [billsError, setBillsError] = useState(null);
  const [ongoingNotices, setOngoingNotices] = useState(null);
  const [alternatives, setAlternatives] = useState(null);
  const [membersIndex, setMembersIndex] = useState([]);

  const loading = bookmarks === null || !districtReady;
  const members = bookmarks?.members ?? [];
  const keywords = bookmarks?.keywords ?? [];
  const savedBills = bookmarks?.bills ?? [];
  const total = bookmarks ? bookmarkCount(bookmarks) : 0;

  useEffect(() => {
    setMyDistrict(readMyDistrict());
    setDistrictReady(true);
    const onStorage = (event) => {
      if (!event.key || event.key === MY_DISTRICT_KEY) {
        setMyDistrict(readMyDistrict());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!myDistrict?.members?.length) return;
    let cancelled = false;
    loadMembersIndex().then((list) => {
      if (!cancelled && Array.isArray(list)) {
        setMembersIndex(list);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [myDistrict]);

  useEffect(() => {
    if (keywords.length === 0 || billsFull !== null) return;
    let cancelled = false;
    loadBillsIndex()
      .then((data) => {
        if (!cancelled) setBillsFull(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) setBillsError(err?.message || "불러오기 오류");
      });
    return () => {
      cancelled = true;
    };
  }, [keywords.length, billsFull]);

  useEffect(() => {
    if (savedBills.length === 0) return;
    let cancelled = false;
    if (billsFull === null && billsLite === null) {
      loadBillsIndexLite()
        .then((data) => {
          if (!cancelled) setBillsLite(Array.isArray(data) ? data : []);
        })
        .catch(() => {
          if (!cancelled) setBillsLite([]);
        });
    }
    if (ongoingNotices === null) {
      loadOngoingNotices().then((data) => {
        if (!cancelled) setOngoingNotices(data || { as_of: null, by_bill_id: {} });
      });
    }
    if (alternatives === null) {
      loadBillAlternatives().then((data) => {
        if (!cancelled) setAlternatives(data);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [savedBills.length, billsFull, billsLite, ongoingNotices, alternatives]);

  const latestBills = billsFull ?? billsLite;
  const billMap = useMemo(() => {
    const map = new Map();
    for (const b of latestBills ?? []) {
      if (b?.bill_id) map.set(b.bill_id, b);
    }
    return map;
  }, [latestBills]);

  const billEntries = useMemo(
    () =>
      savedBills.map((bill) => {
        const latestBill = billMap.get(bill.bill_id) ?? null;
        const latestNotice = ongoingNotices?.by_bill_id?.[bill.bill_id] ?? null;
        const hasAlt = Boolean(alternatives?.by_original?.[bill.bill_id]);
        const changes = detectBillChanges(bill, latestBill, latestNotice, hasAlt);
        return { bill, latestBill, latestNotice, hasAlt, changes };
      }),
    [savedBills, billMap, ongoingNotices, alternatives],
  );

  const changedBillCount = useMemo(
    () => billEntries.filter((entry) => entry.changes.length > 0).length,
    [billEntries],
  );

  if (loading) {
    return (
      <p className="subtle" role="status" aria-live="polite">
        내 장부를 불러오는 중…
      </p>
    );
  }

  if (total === 0 && !myDistrict) {
    return (
      <div className="empty" role="status">
        <p>
          아직 내 장부에 저장된 기록이 없습니다. 법안 목록이나 상세에서{" "}
          <strong>이 법안 저장</strong>을, 의원 상세에서{" "}
          <strong>관심 의원 저장</strong>을, 의원 목록에서{" "}
          <strong>내 지역구</strong>를 골라 보세요.
        </p>
        <div className="empty-actions">
          <a className="empty-reset" href="/members/">
            의원·지역구 둘러보기
          </a>
          <a className="empty-reset" href="/bills/">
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
          {changedBillCount > 0 ? (
            <strong className="ledger-summary-changed">
              변동 있는 법안 {changedBillCount}건 ·{" "}
            </strong>
          ) : null}
          저장 {total}개 · 법안 {savedBills.length}건 · 관심 의원{" "}
          {members.length}명 · 키워드 {keywords.length}개
        </p>
        {total > 0 ? (
          confirming ? (
            <div className="clear-confirm">
              <span>내 장부에 저장한 법안·의원·키워드를 모두 지울까요?</span>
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
          )
        ) : null}
      </div>

      <DistrictSummaryCard
        myDistrict={myDistrict}
        membersIndex={membersIndex}
        onClear={() => {
          clearMyDistrict();
          setMyDistrict(null);
        }}
      />

      <section className="section">
        <h2>저장한 법안 ({savedBills.length})</h2>
        {savedBills.length ? (
          <SavedBills entries={billEntries} />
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
        <MatchedBills
          bills={billsFull}
          billsError={billsError}
          keywords={keywords}
        />
      </section>
    </div>
  );
}
