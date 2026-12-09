"use client";

import { useEffect, useMemo, useState } from "react";
import {
  OPINION_STANCES,
  buildBillOpinionContext,
  buildOpinionDraft,
  evaluateLegislativeNotice,
  getTodayKst,
} from "@/lib/billOpinion.mjs";
import { formatDate } from "@/lib/format";

function formatNoticePeriod(startDate, endDate) {
  if (startDate && endDate) {
    return `${formatDate(startDate)} ~ ${formatDate(endDate)}`;
  }
  if (endDate) {
    return `~ ${formatDate(endDate)} 마감`;
  }
  return null;
}

export default function BillOpinionBlock({ bill, opinion = null, statusLabel = "" }) {
  const baseOpinion = useMemo(
    () => opinion ?? buildBillOpinionContext(bill, {}),
    [opinion, bill],
  );
  const [todayKst, setTodayKst] = useState(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [stance, setStance] = useState("찬성");
  const [userOpinion, setUserOpinion] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [copied, setCopied] = useState(false);

  // 정적 빌드 이후 날짜가 바뀌어도 브라우저 현재 날짜(KST)로 마감일·남은 일수를 갱신한다.
  useEffect(() => {
    setTodayKst(getTodayKst());
  }, []);

  const evaluatedNotice = useMemo(() => {
    const refDate = todayKst || baseOpinion.asOf;
    if (baseOpinion.noticeRaw !== undefined) {
      return evaluateLegislativeNotice(baseOpinion.noticeRaw, bill, refDate);
    }
    return baseOpinion.notice;
  }, [baseOpinion, bill, todayKst]);

  const draft = useMemo(
    () =>
      buildOpinionDraft({
        bill,
        stance,
        userOpinion,
        authorName,
        voteSummary: baseOpinion.voteSummary,
        statusLabel,
      }),
    [bill, stance, userOpinion, authorName, baseOpinion.voteSummary, statusLabel],
  );

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleCopyDraft = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(draft.fullText);
      } else {
        const el = document.createElement("textarea");
        el.value = draft.fullText;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const committee = baseOpinion.committee;
  const proposer = baseOpinion.proposer;
  const periodText = formatNoticePeriod(evaluatedNotice.startDate, evaluatedNotice.endDate);

  return (
    <section className="section opinion-block" aria-labelledby="opinion-block-heading">
      <div className="opinion-head">
        <div>
          <h2 id="opinion-block-heading">의견 보내기</h2>
          <p className="subtle opinion-subtitle">
            입법예고 일정과 소관 위원회·대표발의 의원실 창구를 확인하고, 직접 보낼 의견 초안을 정리할 수 있습니다.
          </p>
        </div>
      </div>

      {/* 1. 입법예고 상태 (진행 중 / 종료 / 미예고) */}
      <div className={`opinion-notice opinion-notice-${evaluatedNotice.state}`}>
        {evaluatedNotice.state === "ongoing" ? (
          <>
            <div className="opinion-notice-top">
              <span className="badge opinion-badge-ongoing">입법예고 진행 중</span>
              {evaluatedNotice.daysRemaining !== null ? (
                <span className="opinion-dday">
                  {evaluatedNotice.daysRemaining === 0
                    ? "오늘 마감"
                    : `${evaluatedNotice.daysRemaining}일 남음`}
                </span>
              ) : null}
            </div>
            <div className="opinion-notice-meta">
              {periodText ? <span>예고 기간: <strong>{periodText}</strong></span> : null}
              {evaluatedNotice.asOf ? (
                <span className="subtle">기준일 {formatDate(evaluatedNotice.asOf)}</span>
              ) : null}
            </div>
            {evaluatedNotice.showSubmissionGuide && evaluatedNotice.linkUrl ? (
              <div className="opinion-notice-actions">
                <a
                  href={evaluatedNotice.linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="opinion-cta"
                >
                  국회입법예고에서 의견 제출 ↗
                </a>
                <span className="subtle opinion-hint">
                  국회입법예고 사이트에서 본인 확인 후 직접 의견을 등록할 수 있습니다.
                </span>
              </div>
            ) : null}
          </>
        ) : null}

        {evaluatedNotice.state === "closed" ? (
          <>
            <div className="opinion-notice-top">
              <span className="badge opinion-badge-closed">
                입법예고 종료({evaluatedNotice.endDate ? formatDate(evaluatedNotice.endDate) : "기간 만료"})
              </span>
            </div>
            {evaluatedNotice.startDate && evaluatedNotice.endDate ? (
              <p className="subtle opinion-notice-desc">
                예고 기간: {formatDate(evaluatedNotice.startDate)} ~{" "}
                {formatDate(evaluatedNotice.endDate)}
              </p>
            ) : null}
          </>
        ) : null}

        {evaluatedNotice.state === "none" ? (
          <>
            <p className="opinion-notice-empty">이 법안은 아직 입법예고되지 않았습니다.</p>
            {evaluatedNotice.stageGuide ? (
              <p className="subtle opinion-notice-desc">{evaluatedNotice.stageGuide}</p>
            ) : null}
          </>
        ) : null}
      </div>

      {/* 2. 소관 상임위원회 & 대표발의 의원실 */}
      <div className="opinion-channels">
        <div className="panel opinion-channel-card">
          <h3>소관 상임위원회</h3>
          {committee ? (
            <div className="opinion-channel-body">
              <p className="opinion-channel-name">{committee.name}</p>
              <ul className="opinion-contact-list">
                {committee.phone ? (
                  <li>
                    <span className="opinion-contact-label">대표번호</span>
                    <a href={`tel:${committee.phone}`}>{committee.phone}</a>
                    {committee.phoneSourceName && committee.phoneSourceName !== committee.name ? (
                      <span className="subtle"> (안내 표기: {committee.phoneSourceName})</span>
                    ) : null}
                  </li>
                ) : null}
                {committee.homepage ? (
                  <li>
                    <a href={committee.homepage} target="_blank" rel="noopener noreferrer">
                      위원회 홈페이지 바로가기 ↗
                    </a>
                  </li>
                ) : null}
                <li>
                  <a href={committee.membersHref}>소관위원회 위원 명단 보기 →</a>
                </li>
              </ul>
              {committee.asOf ? (
                <p className="subtle opinion-source">
                  출처 {committee.sourceName} · 기준일 {formatDate(committee.asOf)}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="subtle opinion-channel-empty">소관위원회가 아직 지정되지 않았습니다.</p>
          )}
        </div>

        <div className="panel opinion-channel-card">
          <h3>대표발의 의원·의원실</h3>
          {proposer.isInstitutional ? (
            <div className="opinion-channel-body">
              <p className="opinion-channel-name">{proposer.displayProposer}</p>
              <p className="subtle">정부 또는 위원회가 제안한 의안입니다.</p>
            </div>
          ) : (
            <div className="opinion-channel-body">
              <p className="opinion-channel-name">
                {proposer.memberHref ? (
                  <a href={proposer.memberHref}>
                    {proposer.hgNm ? `${proposer.hgNm} 의원` : proposer.displayProposer}
                    {proposer.polyNm ? ` (${proposer.polyNm})` : ""} →
                  </a>
                ) : (
                  proposer.displayProposer || "대표발의자 정보"
                )}
              </p>
              {proposer.hasContacts ? (
                <>
                  <ul className="opinion-contact-list">
                    {proposer.tel ? (
                      <li>
                        <span className="opinion-contact-label">전화</span>
                        <a href={`tel:${proposer.tel.split("~")[0].trim()}`}>{proposer.tel}</a>
                      </li>
                    ) : null}
                    {proposer.email ? (
                      <li>
                        <span className="opinion-contact-label">이메일</span>
                        <a href={`mailto:${proposer.email}`}>{proposer.email}</a>
                      </li>
                    ) : null}
                    {proposer.office ? (
                      <li>
                        <span className="opinion-contact-label">사무실</span>
                        <span>{proposer.office}</span>
                      </li>
                    ) : null}
                    {proposer.homepage ? (
                      <li>
                        <a href={proposer.homepage} target="_blank" rel="noopener noreferrer">
                          의원 홈페이지 ↗
                        </a>
                      </li>
                    ) : null}
                  </ul>
                  {proposer.asOf ? (
                    <p className="subtle opinion-source">
                      출처 {proposer.sourceName} · 기준일 {formatDate(proposer.asOf)}
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="opinion-fallback-link">
                  <a href={proposer.fallbackUrl} target="_blank" rel="noopener noreferrer">
                    의원실 연락처는 국회 의원 정보에서 확인 ↗
                  </a>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. 의견 초안 작성 보조 (전송 기능 없음) */}
      <div className="opinion-draft-wrap">
        <button
          type="button"
          className="opinion-draft-toggle"
          aria-expanded={draftOpen}
          onClick={() => setDraftOpen((open) => !open)}
        >
          {draftOpen ? "의견 초안 작성 닫기 ▲" : "의견 초안 작성하기 (복사용) ▼"}
        </button>

        {draftOpen ? (
          <div className="opinion-draft-panel">
            <div className="opinion-stance-row" role="group" aria-label="의견 입장">
              {OPINION_STANCES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`filter-chip${stance === option ? " is-active" : ""}`}
                  aria-pressed={stance === option}
                  onClick={() => setStance(option)}
                >
                  {option}
                </button>
              ))}
            </div>

            <div className="opinion-draft-fields">
              <div className="field">
                <label htmlFor="opinion-author-input">작성자 이름 (선택)</label>
                <input
                  id="opinion-author-input"
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="예: 홍길동 (비워 두어도 됩니다)"
                />
              </div>
              <div className="field">
                <label htmlFor="opinion-body-input">전달할 의견 내용</label>
                <textarea
                  id="opinion-body-input"
                  rows={4}
                  value={userOpinion}
                  onChange={(e) => setUserOpinion(e.target.value)}
                  placeholder="법안에 찬성·반대하는 이유나 수정 의견을 적으면 아래 메일 초안에 자동으로 반영됩니다."
                />
              </div>
            </div>

            <div className="opinion-preview-box">
              <div className="opinion-preview-head">
                <span className="opinion-contact-label">생성된 메일 초안 미리보기</span>
                <button type="button" className="opinion-copy-btn" onClick={handleCopyDraft}>
                  {copied ? "복사되었습니다" : "초안 복사"}
                </button>
              </div>
              <pre className="opinion-preview-text">{draft.fullText}</pre>
            </div>

            <p className="subtle opinion-safety-note">
              자동으로 전송되거나 발송되지 않습니다. 복사한 내용을 국회입법예고 또는 본인의 메일 프로그램에 붙여넣어 직접 보내세요.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
