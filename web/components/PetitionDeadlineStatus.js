"use client";

import { useMemo } from "react";
import { useKstToday } from "@/components/useKstToday";
import { formatDate } from "@/lib/format";
import { decoratePetition } from "@/lib/petitions.mjs";

/**
 * 정적 빌드 HTML의 청원 마감 표시를 브라우저의 KST 오늘 날짜로 다시 계산한다.
 * 첫 렌더에서는 `today`가 null이라 빌드 값(prop)을 그대로 그린다 → 하이드레이션 불일치 없음.
 */
function useLivePetition(petition) {
  const today = useKstToday();
  return useMemo(
    () => (today ? decoratePetition(petition, today) : petition),
    [petition, today],
  );
}

/** 청원 상세 머리말의 배지 줄. 마감 배지는 접속 시각(KST) 기준으로 다시 판정한다. */
export function PetitionDeadlineBadges({ petition }) {
  const live = useLivePetition(petition);
  const result = live.resultDisplay ?? {
    label: "",
    date: null,
    tone: "pending",
  };

  return (
    <div className="badges">
      <span className="badge">{live.stage}</span>
      {!live.ended ? (
        <span className="badge petition-badge-ongoing">{live.remainingDaysLabel}</span>
      ) : (
        <span className="badge petition-badge-ended">기간 종료</span>
      )}
      {live.committee ? <span className="badge">소관 {live.committee}</span> : null}
      {live.realm ? <span className="badge">{live.realm}</span> : null}
      <span className={`badge petition-result-badge tone-${result.tone}`}>
        {result.label}
        {result.date ? ` · ${formatDate(result.date)}` : ""}
      </span>
    </div>
  );
}

/** 청원 상세 `동의 현황` 안의 남은 동의 수·마감까지 패널. */
export function PetitionProgressPanels({ petition }) {
  const live = useLivePetition(petition);

  return (
    <>
      {!live.ended ? (
        <div className="panel">
          <h4>남은 동의 수</h4>
          <p className="petition-stat-num">
            {(live.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
          </p>
          <p className="subtle">계산식: max(0, 50,000 − 현재 동의 수)</p>
        </div>
      ) : (
        <div className="panel">
          <h4>동의 기간 상태</h4>
          <p className="petition-stat-num">기간 종료</p>
          <p className="subtle">종료된 청원은 남은 동의 수를 계산하지 않습니다.</p>
        </div>
      )}

      <div className="panel">
        <h4>{live.ended ? "마감·종료일" : "마감까지"}</h4>
        <p className="petition-stat-num">
          {live.ended
            ? formatDate(live.ended_date || live.agree_end_date)
            : live.remainingDaysLabel}
        </p>
        <p className="subtle">
          {live.agree_begin_date || live.agree_end_date
            ? `${formatDate(live.agree_begin_date)} ~ ${formatDate(live.agree_end_date)}`
            : "동의 기간 정보 없음"}
        </p>
      </div>
    </>
  );
}

/** 청원 상세 `처리 결과` 값. 마감이 지난 청원은 결과 상태도 접속 시각 기준으로 다시 본다. */
export function PetitionResultValue({ petition }) {
  const live = useLivePetition(petition);
  const result = live.resultDisplay ?? { label: "", date: null };

  return (
    <>
      {result.label}
      {result.date ? ` (${formatDate(result.date)})` : ""}
    </>
  );
}
