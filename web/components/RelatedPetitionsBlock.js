"use client";

import { useMemo } from "react";
import { useKstToday } from "@/components/useKstToday";
import { formatDate } from "@/lib/format";
import { AGREE_GOAL, decoratePetition } from "@/lib/petitions.mjs";

export default function RelatedPetitionsBlock({ petitions = [] }) {
  // 정적 빌드 다음 날 접속해도 `오늘 마감`·`N일 남음`이 옳게 보이도록
  // 마운트 뒤 브라우저의 KST 오늘 날짜로 다시 판정한다 (첫 렌더는 빌드 값 그대로).
  const today = useKstToday();
  const items = useMemo(
    () =>
      (Array.isArray(petitions) ? petitions : []).map((raw) => {
        if (today) return decoratePetition(raw, today);
        return raw.resultDisplay && typeof raw.progressPct === "number"
          ? raw
          : decoratePetition(raw);
      }),
    [petitions, today],
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <section
      className="section related-petitions-block"
      aria-labelledby="related-petitions-title"
    >
      <div className="related-petitions-head">
        <h2 id="related-petitions-title">
          이 법안과 관련된 청원 ({petitions.length}건)
        </h2>
        <p className="subtle">
          청원 원문에 의안번호 또는 정확한 법률안명이 직접 언급된 청원만
          연결했습니다.
        </p>
      </div>

      <ul className="related-petitions-list">
        {items.map((p) => {
          const evidenceKind =
            p.match_type === "bill_no" ? "의안번호 일치" : "법안명 일치";
          return (
            <li key={p.petit_id} className="petition-card related-petition-item">
              <div className="petition-card-badges">
                <span className="badge">{p.stage}</span>
                {!p.ended ? (
                  <span className="badge petition-badge-ongoing">
                    {p.remainingDaysLabel}
                  </span>
                ) : (
                  <span className="badge petition-badge-ended">기간 종료</span>
                )}
                {p.resultDisplay?.label && (!p.ended ? p.stage === "성립 후" : true) ? (
                  <span
                    className={`badge petition-result-badge tone-${p.resultDisplay.tone}`}
                  >
                    {p.resultDisplay.label}
                    {p.resultDisplay.date ? ` · ${formatDate(p.resultDisplay.date)}` : ""}
                  </span>
                ) : null}
                {p.committee ? <span className="badge">{p.committee}</span> : null}
              </div>

              <h3 className="petition-card-title">
                <a href={`/petitions/${encodeURIComponent(p.petit_id)}/`}>
                  {p.title}
                </a>
              </h3>

              {!p.ended ? (
                <div className="petition-progress-wrap">
                  <div
                    className="petition-progress-track"
                    role="progressbar"
                    aria-valuenow={Math.min(p.agree_count, p.agree_goal || AGREE_GOAL)}
                    aria-valuemin={0}
                    aria-valuemax={p.agree_goal || AGREE_GOAL}
                    aria-label="청원 동의 진행률"
                  >
                    <div
                      className="petition-progress-fill"
                      style={{ width: `${p.progressPct}%` }}
                    />
                  </div>
                  <div className="petition-progress-meta">
                    <span>
                      동의{" "}
                      <strong>{p.agree_count.toLocaleString("ko-KR")}명</strong>{" "}
                      ({p.progressPct}%)
                    </span>
                    <span>
                      남은 동의{" "}
                      <strong>
                        {(p.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
                      </strong>
                      {p.agree_end_date
                        ? ` · 마감 ${formatDate(p.agree_end_date)}`
                        : ""}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="petition-ended-note">
                  동의 {p.agree_count.toLocaleString("ko-KR")}명 ·{" "}
                  {p.ended_date ? `${formatDate(p.ended_date)} 종료` : "기간 종료"}
                </p>
              )}

              {p.evidence_snippet ? (
                <p className="petition-evidence">
                  <span className="petition-evidence-label">
                    연결 근거 ({evidenceKind})
                  </span>
                  <span className="petition-evidence-text">
                    {p.evidence_snippet}
                  </span>
                </p>
              ) : null}

              <div className="petition-card-actions">
                <a
                  href={`/petitions/${encodeURIComponent(p.petit_id)}/`}
                  className="petition-detail-link"
                >
                  청원 상세 보기 →
                </a>
                {p.petition_url ? (
                  <a
                    href={p.petition_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="petition-ext-link"
                  >
                    국민동의청원 원문 ↗
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
