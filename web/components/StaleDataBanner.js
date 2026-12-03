"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { checkDataStaleness } from "@/lib/freshness.mjs";
import { formatDate } from "@/lib/format";

export default function StaleDataBanner({ updated }) {
  const [staleness, setStaleness] = useState(null);

  useEffect(() => {
    setStaleness(checkDataStaleness(updated));
  }, [updated]);

  if (!staleness?.isStale) return null;

  return (
    <aside className="stale-banner" role="status" aria-live="polite">
      <AlertTriangle className="stale-banner-icon" size={18} aria-hidden="true" />
      <p className="stale-banner-text">
        <strong>데이터 갱신 지연 안내</strong> · 최근 데이터 기준일(
        {formatDate(updated)})로부터 {staleness.ageDays}일 이상 지났습니다. 국회 Open
        API 점검이나 일일 수집 작업 지연으로 최신 법안 반영이 늦어질 수 있습니다.
      </p>
    </aside>
  );
}
