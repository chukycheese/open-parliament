"use client";

import { useMemo } from "react";
import { useKstToday } from "@/components/useKstToday";
import { formatDate, formatProposer } from "@/lib/format";
import { liveDeadlineNote, liveNoticePanel, livePetitionPanel } from "@/lib/liveDeadline.mjs";
import { EMPTY_NOTICES_LABEL } from "@/lib/notices.mjs";
import { AGREE_GOAL } from "@/lib/petitions.mjs";

function formatNoticePeriod(startDate, endDate) {
  if (startDate && endDate) return `${formatDate(startDate)} ~ ${formatDate(endDate)}`;
  if (endDate) return `~ ${formatDate(endDate)} 마감`;
  if (startDate) return `${formatDate(startDate)} ~`;
  return null;
}

function countText(count) {
  return (Number(count) || 0).toLocaleString("ko-KR");
}

/**
 * 의견·청원 허브(/participate/)의 목록 구역.
 *
 * 정적 빌드는 마감 라벨과 `진행 중` 목록을 빌드 시점(데이터 기준일)으로 굳혀 두므로,
 * 마운트 뒤 브라우저의 KST 오늘 날짜로 다시 판정해 `오늘 마감`/`N일 남음`을 고치고
 * 기간이 지난 항목은 목록에서 뺀다. 첫 렌더는 서버가 만든 값 그대로라 하이드레이션
 * 불일치가 없다.
 */
export default function ParticipateLiveSections({
  notices,
  petitions,
  limit = 5,
}) {
  const today = useKstToday();

  const noticePanel = useMemo(
    () => (today ? liveNoticePanel(notices, today, limit) : notices),
    [notices, today, limit],
  );
  const petitionPanel = useMemo(
    () => (today ? livePetitionPanel(petitions, today, limit) : petitions),
    [petitions, today, limit],
  );

  const urgentNotices = noticePanel?.items ?? [];
  const urgentPetitions = petitionPanel?.items ?? [];
  const ongoingNoticeCount = notices?.totalOngoingCount ?? urgentNotices.length;
  const ongoingPetitionCount = petitions?.totalOngoingCount ?? urgentPetitions.length;

  return (
    <>
      <section className="participate-summary-grid" aria-label="참여 현황 요약">
        <a href="/notices/" className="stat-card participate-summary-card">
          <span className="stat-label">진행 중 입법예고</span>
          <strong className="participate-summary-num">{countText(ongoingNoticeCount)}건</strong>
          <span className="subtle">
            소관위 회부 법안 D-day · 의견 제출 창구 보기 →
          </span>
        </a>
        <a href="/petitions/" className="stat-card participate-summary-card">
          <span className="stat-label">진행 중 국민동의청원</span>
          <strong className="participate-summary-num">
            {countText(ongoingPetitionCount)}건
          </strong>
          <span className="subtle">
            마감 임박순 · 5만 명 기준 남은 동의 수 보기 →
          </span>
        </a>
      </section>

      <section className="section participate-section" aria-labelledby="hub-notices-heading">
        <div className="participate-section-head">
          <div>
            <h2 id="hub-notices-heading">마감 임박 입법예고</h2>
            <p className="subtle">
              국회입법예고 진행 중 법안 중 마감이 가까운 순으로 최대 {limit}건입니다.
            </p>
          </div>
          <a href="/notices/" className="participate-more-link">
            진행 중 입법예고 전체 보기 ({countText(ongoingNoticeCount)}건) →
          </a>
        </div>

        {urgentNotices.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            <p>{EMPTY_NOTICES_LABEL}</p>
          </div>
        ) : (
          <ul className="notice-list">
            {urgentNotices.map((notice) => {
              const periodText = formatNoticePeriod(notice.start_date, notice.end_date);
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
        )}

        {noticePanel?.droppedCount > 0 ? (
          <p className="subtle participate-live-note">
            {liveDeadlineNote(noticePanel.droppedCount, today)}
          </p>
        ) : null}
      </section>

      <section
        className="section participate-section"
        aria-labelledby="hub-petitions-heading"
      >
        <div className="participate-section-head">
          <div>
            <h2 id="hub-petitions-heading">마감 임박 국민동의청원</h2>
            <p className="subtle">
              공개 기간이 남은 청원을 마감 임박순과 남은 동의 수 기준으로 모았습니다.
            </p>
          </div>
          <a href="/petitions/" className="participate-more-link">
            국민동의청원 전체 보기 ({countText(ongoingPetitionCount)}건) →
          </a>
        </div>

        {urgentPetitions.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            <p>진행 중인 국민동의청원이 없습니다.</p>
          </div>
        ) : (
          <ul className="petition-list">
            {urgentPetitions.map((petition) => (
              <li key={petition.petit_id} className="petition-card">
                <div className="petition-card-badges">
                  <span className="badge">{petition.stage}</span>
                  <span className="badge petition-badge-ongoing">
                    {petition.remainingDaysLabel}
                  </span>
                  {petition.committee ? (
                    <span className="badge">{petition.committee}</span>
                  ) : null}
                  {petition.realm ? (
                    <span className="badge petition-realm-badge">{petition.realm}</span>
                  ) : null}
                </div>

                <h3 className="petition-card-title">
                  <a href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}>
                    {petition.title}
                  </a>
                </h3>

                <div className="petition-progress-wrap">
                  <div
                    className="petition-progress-track"
                    role="progressbar"
                    aria-valuenow={Math.min(
                      petition.agree_count,
                      petition.agree_goal || AGREE_GOAL,
                    )}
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
                      <strong>{petition.agree_count.toLocaleString("ko-KR")}명</strong> (
                      {petition.progressPct}%)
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

                <div className="petition-card-actions">
                  <a
                    href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}
                    className="petition-detail-link"
                  >
                    상세 보기 →
                  </a>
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
            ))}
          </ul>
        )}

        {petitionPanel?.droppedCount > 0 ? (
          <p className="subtle participate-live-note">
            {liveDeadlineNote(petitionPanel.droppedCount, today)}
          </p>
        ) : null}
      </section>
    </>
  );
}
