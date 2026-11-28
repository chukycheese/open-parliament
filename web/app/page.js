"use client";

import { useEffect, useState } from "react";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BillExplorer from "./BillExplorer";

export default function HomePage() {
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/data/bills/index.json")
      .then((r) => {
        if (!r.ok) throw new Error("fetch failed");
        return r.json();
      })
      .then((data) => {
        setBills(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <>
        <SiteHeader />
        <main className="shell page">
          <p className="subtle" role="status" aria-live="polite">법안 목록을 불러오는 중…</p>
        </main>
        <SiteFooter />
      </>
    );
  }

  if (error) {
    return (
      <>
        <SiteHeader />
        <main className="shell page">
          <p className="subtle" role="alert">법안 목록을 불러오지 못했습니다.</p>
        </main>
        <SiteFooter />
      </>
    );
  }

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">국회 법안 브리프</h1>
        <p className="page-lead">
          22대 국회에 발의된 법안 {bills.length.toLocaleString()}건의 AI 요약과 표결 정보입니다.
        </p>

        <div className="meta-line">
          <span>
            전체 법안 <strong>{bills.length.toLocaleString()}건</strong>
          </span>
          <span>출처 국회 의안정보시스템</span>
        </div>

        <BillExplorer bills={bills} />
      </main>

      <SiteFooter />
    </>
  );
}