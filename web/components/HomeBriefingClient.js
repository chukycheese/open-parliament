"use client";

import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import MyDistrictEntry from "@/components/MyDistrictEntry";
import { useKstToday } from "@/components/useKstToday";
import { describeProcStatus } from "@/lib/billStatus.mjs";
import { formatDate, formatProposer } from "@/lib/format";
import { BRIEFING_TOP_LIMIT, formatNoticeDDayLabel, resolveDistrictMemberBriefings } from "@/lib/homeBriefing.mjs";
import { liveDeadlineNote, liveNoticePanel, livePetitionPanel } from "@/lib/liveDeadline.mjs";
import { clearMyDistrict, myDistrictHref, readMyDistrict } from "@/lib/myDistrict.mjs";
import { partyColor } from "@/lib/parties";
import { getLegacyBillRedirectHref } from "@/lib/urlFilters.mjs";

function formatShortDeadline(isoDate) {
  if (!isoDate) return null;
  const formatted = formatDate(isoDate);
  return formatted ? `${formatted} 마감` : null;
}

function DistrictBriefingCard({ savedDistrict, memberBriefings, onClear }) {
  const matched = useMemo(
    () => resolveDistrictMemberBriefings(savedDistrict, memberBriefings),
    [savedDistrict, memberBriefings],
  );

  if (!savedDistrict) {
    return <MyDistrictEntry />;
  }

  // 비례대표처럼 다수 의원이 매칭되거나 스냅샷 빌드(members 미포함)인 경우 요약 카드
  if (matched.length === 0 || matched.length > 4) {
    const previewMembers = matched.slice(0, 4);
    const fallbackNames = savedDistrict.members?.length
      ? `${savedDistrict.members.join(", ")} 의원`
      : null;

    return (
      <section className="home-district-card" aria-label="내 지역구 의원 브리핑">
        <div className="home-district-head">
          <div className="home-district-title-group">
            <span className="my-district-label">내 지역구</span>
            <strong className="home-district-name">{savedDistrict.label}</strong>
            {matched.length > 4 ? (
              <span className="subtle">재직 의원 {matched.length}명</span>
            ) : null}
          </div>
          <div className="home-district-controls">
            <a href="/members/#district-browse" className="home-district-change">
              지역구 변경
            </a>
            <button type="button" className="district-clear" onClick={onClear}>
              지우기
            </button>
          </div>
        </div>

        {previewMembers.length > 0 ? (
          <div className="home-district-pill-row">
            {previewMembers.map((m) => (
              <a
                key={m.id}
                href={`/members/${encodeURIComponent(m.id)}/`}
                className="home-district-member-pill"
              >
                <strong>{m.name}</strong>
                {m.party ? <span>{m.party}</span> : null}
              </a>
            ))}
          </div>
        ) : fallbackNames ? (
          <p className="home-district-fallback-text">{fallbackNames}</p>
        ) : null}

        <div className="home-district-foot">
          <a href={myDistrictHref(savedDistrict)} className="home-section-more">
            지역구 의원 보기 →
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="home-district-card" aria-label="내 지역구 의원 브리핑">
      <div className="home-district-head">
        <div className="home-district-title-group">
          <span className="my-district-label">내 지역구 의원</span>
          <strong className="home-district-name">{savedDistrict.label}</strong>
        </div>
        <div className="home-district-controls">
          <a href="/members/#district-browse" className="home-district-change">
            지역구 변경
          </a>
          <button type="button" className="district-clear" onClick={onClear}>
            지우기
          </button>
        </div>
      </div>

      <div className="home-district-members">
        {matched.map((m) => (
          <article key={m.id} className="home-district-member-box">
            <div className="home-district-member-top">
              <a
                href={`/members/${encodeURIComponent(m.id)}/`}
                className="home-district-member-name"
              >
                {m.name} 의원
              </a>
              {m.party ? (
                <span
                  className="badge badge-party"
                  style={{
                    color: partyColor(m.party),
                    borderColor: partyColor(m.party),
                  }}
                >
                  {m.party}
                </span>
              ) : null}
              <span className="home-district-committee">
                {m.committee ?? "소속 위원회 정보 없음"}
              </span>
            </div>

            <div className="home-district-stats">
              <div className="home-district-stat">
                <span className="home-district-stat-label">발의 실적</span>
                <strong className="home-district-stat-val">
                  대표발의 {m.leadBills.toLocaleString("ko-KR")}건
                </strong>
                <span className="home-district-stat-hint">
                  공동발의 {m.coBills.toLocaleString("ko-KR")}건
                  {m.passedBills > 0 ? ` · 가결·대안 ${m.passedBills}건` : ""}
                </span>
              </div>

              <div className="home-district-stat">
                <span className="home-district-stat-label">본회의 표결 참여</span>
                <strong className="home-district-stat-val">
                  {m.voteRate !== null ? `${m.voteRate}%` : "표본 부족"}
                </strong>
                <span className="home-district-stat-hint">
                  {m.voteTotal
                    ? `${m.voteCast}/${m.voteTotal}건 참여 · 불참 ${m.voteAbsent ?? 0}건`
                    : "표결 기록 없음"}
                </span>
              </div>

              <div className="home-district-stat">
                <span className="home-district-stat-label">출석률</span>
                <strong className="home-district-stat-val">
                  {m.plenaryRate !== null ? `본회의 ${m.plenaryRate}%` : "본회의 집계 중"}
                </strong>
                <span className="home-district-stat-hint">
                  {m.committeeRate !== null ? `상임위 ${m.committeeRate}%` : "상임위 집계 중"}
                </span>
              </div>
            </div>

            <div className="home-district-foot">
              <a
                href={`/members/${encodeURIComponent(m.id)}/`}
                className="home-section-more"
              >
                {m.name} 의원 활동 전체 보기 →
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default function HomeBriefingClient({ briefing, totalBillsCount = 0 }) {
  const [savedDistrict, setSavedDistrict] = useState(null);
  const [redirecting, setRedirecting] = useState(false);
  // 정적 빌드 다음 날 접속해도 `오늘 마감`·`N일 남음`이 옳게 보이도록,
  // 마운트 뒤 브라우저의 KST 오늘 날짜로 다시 판정한다. (첫 렌더는 빌드 값 그대로)
  const today = useKstToday();

  useEffect(() => {
    const redirectHref = getLegacyBillRedirectHref(window.location.search);
    if (redirectHref) {
      setRedirecting(true);
      window.location.replace(redirectHref);
      return;
    }
    setSavedDistrict(readMyDistrict());
  }, []);

  function openQuickSearch() {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    );
  }

  const urgentNotices = useMemo(
    () =>
      today
        ? liveNoticePanel(briefing?.urgentNotices, today, BRIEFING_TOP_LIMIT)
        : briefing?.urgentNotices ?? { items: [], totalOngoingCount: 0 },
    [briefing, today],
  );
  const urgentPetitions = useMemo(
    () =>
      today
        ? livePetitionPanel(briefing?.urgentPetitions, today, BRIEFING_TOP_LIMIT)
        : briefing?.urgentPetitions ?? { items: [], totalOngoingCount: 0 },
    [briefing, today],
  );
  const recentVotes = briefing?.recentVotes ?? { items: [], totalCount: 0 };
  const recentCommitteeMoves = briefing?.recentCommitteeMoves ?? [];
  const memberBriefings = briefing?.memberBriefings ?? [];

  if (redirecting) {
    return (
      <div className="empty" role="status" aria-live="polite">
        전체 법안 탐색기로 이동 중입니다…{" "}
        <a href="/bills/">바로 이동하기 →</a>
      </div>
    );
  }

  return (
    <div className="home-briefing">
      {/* 빠른 검색 및 주요 탐색 진입점 */}
      <section className="home-quick-bar" aria-label="빠른 탐색">
        <button
          type="button"
          className="home-search-trigger"
          onClick={openQuickSearch}
        >
          <Search size={16} aria-hidden="true" />
          <span>법안·의원·표결·청원 통합 검색</span>
          <kbd aria-hidden="true">⌘K</kbd>
        </button>

        <nav className="home-quick-links" aria-label="주요 섹션 바로가기">
          <a href="/bills/" className="home-quick-pill is-primary">
            전체 법안 ({totalBillsCount.toLocaleString("ko-KR")}건) →
          </a>
          <a href="/laws/" className="home-quick-pill">
            법률별 개정안
          </a>
          <a href="/participate/" className="home-quick-pill">
            의견·참여 허브
          </a>
          <a href="/notices/" className="home-quick-pill">
            입법예고
          </a>
          <a href="/petitions/" className="home-quick-pill">
            국민동의청원
          </a>
          <a href="/votes/" className="home-quick-pill">
            본회의 표결
          </a>
          <a href="/members/" className="home-quick-pill">
            국회의원
          </a>
        </nav>
      </section>

      {/* 1. 내 지역구 의원 브리핑 */}
      <DistrictBriefingCard
        savedDistrict={savedDistrict}
        memberBriefings={memberBriefings}
        onClear={() => {
          clearMyDistrict();
          setSavedDistrict(null);
        }}
      />

      {/* 2. 지금 의견을 낼 수 있는 곳 */}
      <section className="home-section" aria-labelledby="home-participate-heading">
        <div className="home-section-intro">
          <div>
            <h2 id="home-participate-heading">지금 의견을 낼 수 있는 곳</h2>
            <p className="subtle">
              마감이 가까운 입법예고와 국민동의청원을 마감일 순으로 모았습니다.
            </p>
          </div>
          <a href="/participate/" className="home-section-more">
            참여 허브 전체 보기 →
          </a>
        </div>

        <div className="home-two-col">
          {/* 마감 임박 입법예고 TOP 5 */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3>
                마감 임박 입법예고
                {urgentNotices.totalOngoingCount > 0 ? (
                  <span className="home-panel-count">
                    {" "}
                    · 진행 중 {urgentNotices.totalOngoingCount.toLocaleString("ko-KR")}건
                  </span>
                ) : null}
              </h3>
              <a href="/notices/" className="home-section-more">
                전체 보기 →
              </a>
            </div>

            {urgentNotices.items.length === 0 ? (
              <p className="home-panel-empty">
                현재 마감 임박 입법예고 목록이 없습니다.{" "}
                <a href="/notices/">입법예고 페이지에서 확인하기 →</a>
              </p>
            ) : (
              <>
                <ul className="home-briefing-list">
                  {urgentNotices.items.map((item) => {
                    const isUrgent = item.daysRemaining !== null && item.daysRemaining <= 3;
                    const deadlineText = formatShortDeadline(item.end_date);
                    return (
                      <li key={item.bill_id} className="home-briefing-item">
                        <div className="home-item-badges">
                          <span
                            className={`badge ${
                              isUrgent ? "home-badge-urgent" : "petition-badge-ongoing"
                            }`}
                          >
                            {formatNoticeDDayLabel(item.daysRemaining)}
                          </span>
                          {item.committee ? (
                            <span className="badge">{item.committee}</span>
                          ) : null}
                          {deadlineText ? (
                            <span className="home-item-date">{deadlineText}</span>
                          ) : null}
                        </div>

                        <h4 className="home-item-title">
                          <a href={item.href}>{item.bill_name}</a>
                        </h4>

                        {item.one_line_summary ? (
                          <p className="home-item-summary">{item.one_line_summary}</p>
                        ) : null}

                        <div className="home-item-foot">
                          <span>{formatProposer(item.proposer) || "발의자 정보 없음"}</span>
                          <div className="home-item-links">
                            <a href={item.href}>의견 보내기 →</a>
                            {item.link_url ? (
                              <a
                                href={item.link_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="subtle"
                              >
                                국회입법예고 ↗
                              </a>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {urgentNotices.droppedCount > 0 ? (
                  <p className="subtle home-panel-note">
                    {liveDeadlineNote(urgentNotices.droppedCount, today)}
                  </p>
                ) : null}
              </>
            )}
          </div>

          {/* 마감 임박 국민동의청원 TOP 5 */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3>
                마감 임박 국민동의청원
                {urgentPetitions.totalOngoingCount > 0 ? (
                  <span className="home-panel-count">
                    {" "}
                    · 진행 중 {urgentPetitions.totalOngoingCount.toLocaleString("ko-KR")}건
                  </span>
                ) : null}
              </h3>
              <a href="/petitions/" className="home-section-more">
                전체 보기 →
              </a>
            </div>

            {urgentPetitions.items.length === 0 ? (
              <p className="home-panel-empty">
                현재 진행 중인 국민동의청원이 없습니다.{" "}
                <a href="/petitions/">청원 목록 보기 →</a>
              </p>
            ) : (
              <>
                <ul className="home-briefing-list">
                  {urgentPetitions.items.map((p) => {
                    const isUrgent = p.daysLeft !== null && p.daysLeft <= 3;
                    return (
                      <li key={p.petit_id} className="home-briefing-item">
                        <div className="home-item-badges">
                          <span
                            className={`badge ${
                              isUrgent ? "home-badge-urgent" : "petition-badge-ongoing"
                            }`}
                          >
                            {p.remainingDaysLabel}
                          </span>
                          {p.stage ? <span className="badge">{p.stage}</span> : null}
                          {p.committee || p.realm ? (
                            <span className="badge">{p.committee || p.realm}</span>
                          ) : null}
                        </div>

                        <h4 className="home-item-title">
                          <a href={p.href}>{p.title}</a>
                        </h4>

                        <div className="home-petition-progress">
                          <div
                            className="petition-progress-track"
                            role="progressbar"
                            aria-valuenow={Math.min(p.agree_count, p.agree_goal || 50000)}
                            aria-valuemin={0}
                            aria-valuemax={p.agree_goal || 50000}
                            aria-label="청원 동의 진행률"
                          >
                            <div
                              className="petition-progress-fill"
                              style={{ width: `${p.progressPct}%` }}
                            />
                          </div>
                          <div className="home-petition-meta">
                            <span>
                              동의 <strong>{p.agree_count.toLocaleString("ko-KR")}명</strong> (
                              {p.progressPct}%)
                            </span>
                            <span>
                              남은 동의{" "}
                              <strong>
                                {(p.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
                              </strong>
                            </span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {urgentPetitions.droppedCount > 0 ? (
                  <p className="subtle home-panel-note">
                    {liveDeadlineNote(urgentPetitions.droppedCount, today)}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3. 실제로 움직인 국회 */}
      <section className="home-section" aria-labelledby="home-moved-heading">
        <div className="home-section-intro">
          <div>
            <h2 id="home-moved-heading">실제로 움직인 국회</h2>
            <p className="subtle">
              발의만 되고 멈춘 안건이 아니라, 본회의 표결과 위원회 대안 의결로
              실제로 진전된 최근 기록입니다.
            </p>
          </div>
          <a href="/bills/" className="home-section-more">
            전체 법안 탐색 →
          </a>
        </div>

        <div className="home-two-col">
          {/* 최근 본회의 표결 TOP 5 */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3>최근 본회의 표결</h3>
              <a href="/votes/" className="home-section-more">
                전체 표결 →
              </a>
            </div>

            {recentVotes.items.length === 0 ? (
              <p className="home-panel-empty">
                수집된 본회의 표결 데이터가 준비되면 최신 표결 결과가 여기에
                표시됩니다. <a href="/votes/">표결 페이지 보기 →</a>
              </p>
            ) : (
              <ul className="home-briefing-list">
                {recentVotes.items.map((v) => {
                  const status = describeProcStatus(v.proc_result);
                  return (
                    <li key={v.bill_id} className="home-briefing-item">
                      <div className="home-item-badges">
                        <span className={`badge vote-badge ${status.tone}`}>
                          {status.label}
                        </span>
                        {v.proc_dt ? (
                          <span className="home-item-date">{formatDate(v.proc_dt)}</span>
                        ) : null}
                      </div>

                      <h4 className="home-item-title">
                        <a href={v.href}>{v.bill_name}</a>
                      </h4>

                      <div className="home-vote-counts">
                        <span className="home-vote-yes">
                          찬성 {v.yes_cnt.toLocaleString("ko-KR")}
                        </span>
                        <span className="home-vote-no">
                          반대 {v.no_cnt.toLocaleString("ko-KR")}
                        </span>
                        <span>기권 {v.abstain_cnt.toLocaleString("ko-KR")}</span>
                        <a href={v.href} className="home-section-more">
                          표결 명단 →
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* 최근 위원회 통과·대안 의결 TOP 5 */}
          <div className="home-panel">
            <div className="home-panel-head">
              <h3>최근 위원회 통과 · 대안 의결</h3>
              <a href="/bills/?status=%EB%8C%80%EC%95%88%EB%B0%98%EC%98%81" className="home-section-more">
                대안반영 보기 →
              </a>
            </div>

            {recentCommitteeMoves.length === 0 ? (
              <p className="home-panel-empty">
                최근 위원회 대안 및 통과 의결 기록이 아직 없습니다.{" "}
                <a href="/bills/">전체 법안 보기 →</a>
              </p>
            ) : (
              <ul className="home-briefing-list">
                {recentCommitteeMoves.map((item) => (
                  <li key={item.bill_id} className="home-briefing-item">
                    <div className="home-item-badges">
                      <span className="badge vote-badge status-alternative">
                        {item.statusLabel}
                      </span>
                      {item.committee ? (
                        <span className="badge">{item.committee}</span>
                      ) : null}
                      {item.date ? (
                        <span className="home-item-date">{formatDate(item.date)}</span>
                      ) : null}
                    </div>

                    <h4 className="home-item-title">
                      {item.internal ? (
                        <a href={item.href}>{item.title}</a>
                      ) : (
                        <a href={item.href} target="_blank" rel="noopener noreferrer">
                          {item.title} ↗
                        </a>
                      )}
                    </h4>

                    <div className="home-item-foot">
                      <span>
                        {item.reflectedCount > 0
                          ? `관련 법안 ${item.reflectedCount.toLocaleString("ko-KR")}건 통합 반영`
                          : "위원회·본회의 심사 통과"}
                      </span>
                      {item.internal ? (
                        <a href={item.href}>법안 보기 →</a>
                      ) : (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="subtle"
                        >
                          국회 원문 ↗
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
