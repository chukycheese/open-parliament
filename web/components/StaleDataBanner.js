"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Clock, Info } from "lucide-react";
import { evaluateFreshness } from "@/lib/freshness.mjs";
import { formatKstDate } from "@/lib/kstTime.mjs";

export default function StaleDataBanner({ meta, updated }) {
  const resolvedMeta = meta ?? (updated ? { isRepoSnapshot: false, updated } : null);
  const [freshness, setFreshness] = useState(() =>
    evaluateFreshness(resolvedMeta, null),
  );

  useEffect(() => {
    setFreshness(evaluateFreshness(resolvedMeta, new Date()));
  }, [
    resolvedMeta?.isRepoSnapshot,
    resolvedMeta?.exportedAt,
    resolvedMeta?.latestCreatedAt,
    resolvedMeta?.updated,
    resolvedMeta?.latestProposeDate,
    resolvedMeta?.pendingCount,
    resolvedMeta?.blockedCount,
  ]);

  if (!freshness?.bannerKind) return null;

  if (freshness.bannerKind === "snapshot") {
    return (
      <aside
        className="stale-banner stale-banner--snapshot"
        role="status"
        aria-live="polite"
      >
        <Info className="stale-banner-icon" size={18} aria-hidden="true" />
        <p className="stale-banner-text">
          <strong>스냅샷 미리보기</strong> · 저장소에 포함된 기준 스냅샷 데이터(
          {freshness.updated ? `기준일 ${formatKstDate(freshness.updated)}` : "로컬 스냅샷"}
          )로 빌드되었습니다. 최신 데이터를 반영하려면 데이터 내보내기(
          <code>npm run export:data</code>) 후 다시 빌드하세요.
        </p>
      </aside>
    );
  }

  if (freshness.bannerKind === "backlog") {
    return (
      <aside
        className="stale-banner stale-banner--info"
        role="status"
        aria-live="polite"
      >
        <Clock className="stale-banner-icon" size={18} aria-hidden="true" />
        <p className="stale-banner-text">
          <strong>요약 대기 안내</strong> · 수집은 정상 반영되었으며, 신규·미요약
          법안 {freshness.pendingCount.toLocaleString("ko-KR")}건이 순차 요약 대기
          중입니다.
          {freshness.latestProposeDate
            ? ` (공개된 최신 발의일 ${formatKstDate(freshness.latestProposeDate)})`
            : ""}
        </p>
      </aside>
    );
  }

  const delayDate = freshness.exportedAt || freshness.updated;
  return (
    <aside className="stale-banner" role="status" aria-live="polite">
      <AlertTriangle className="stale-banner-icon" size={18} aria-hidden="true" />
      <p className="stale-banner-text">
        <strong>데이터 갱신 지연 안내</strong> · 최근 파이프라인 내보내기(
        {formatKstDate(delayDate)})로부터 {freshness.ageDays}일 이상 지났습니다.
        국회 Open API 점검이나 일일 수집 작업 지연으로 최신 법안 반영이 늦어질
        수 있습니다.
        {freshness.hasBacklog
          ? ` (요약 대기 ${freshness.pendingCount.toLocaleString("ko-KR")}건)`
          : ""}
      </p>
    </aside>
  );
}
