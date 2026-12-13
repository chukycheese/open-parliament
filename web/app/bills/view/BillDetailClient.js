"use client";

import { useEffect, useState } from "react";
import BillArticle from "@/components/BillArticle";
import RelatedPetitionsBlock from "@/components/RelatedPetitionsBlock";
import { loadBillDetail, loadBillPetitions } from "@/lib/billsClient";
import { decoratePetition, todayKstIso } from "@/lib/petitions.mjs";
import { SITE_TITLE } from "@/lib/seo";

export default function BillDetailClient() {
  const [state, setState] = useState({
    status: "loading",
    bill: null,
    relatedPetitions: [],
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    const id = new URLSearchParams(window.location.search).get("id")?.trim();

    if (!id) {
      setState({ status: "missing-id", bill: null, relatedPetitions: [], error: null });
      return () => {
        cancelled = true;
      };
    }

    Promise.all([loadBillDetail(id), loadBillPetitions()])
      .then(([bill, petitionsData]) => {
        if (cancelled) return;
        if (!bill) {
          setState({ status: "not-found", bill: null, relatedPetitions: [], error: null });
          return;
        }
        // 이 화면은 브라우저에서 데이터를 받아 그리므로, 마감 라벨은 접속 시각(KST)으로 바로 센다.
        const today = todayKstIso();
        const rawRelated = petitionsData?.by_bill?.[id] ?? [];
        const relatedPetitions = rawRelated
          .map((p) => decoratePetition(p, today))
          .sort((a, b) => (a.ended === b.ended ? 0 : a.ended ? 1 : -1));
        document.title = `${bill.bill_name} · ${SITE_TITLE}`;
        setState({
          status: "ready",
          bill,
          alternative: bill.alt ?? null,
          opinion: bill.opinion ?? null,
          relations: bill.relations ?? null,
          relatedPetitions,
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({
          status: "error",
          bill: null,
          relatedPetitions: [],
          error: err?.message || "오류가 발생했습니다.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <p className="subtle" role="status" aria-live="polite">
        법안 상세 정보를 불러오는 중…
      </p>
    );
  }

  if (state.status === "missing-id" || state.status === "not-found") {
    return (
      <div className="empty" role="status" aria-live="polite">
        요청한 법안을 찾을 수 없습니다.
        <br />
        <a className="empty-reset" href="/bills/">
          법안 목록으로 돌아가기
        </a>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="empty" role="status" aria-live="polite">
        법안 정보를 불러오는 중 문제가 발생했습니다.
        <br />
        {state.error}
        <br />
        <a className="empty-reset" href="/bills/">
          법안 목록으로 돌아가기
        </a>
      </div>
    );
  }

  return (
    <>
      <BillArticle
        bill={state.bill}
        alternative={state.alternative}
        opinion={state.opinion}
        relations={state.relations}
      />
      <RelatedPetitionsBlock petitions={state.relatedPetitions} />
    </>
  );
}
