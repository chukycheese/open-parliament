"use client";

import { useEffect, useState } from "react";
import BillArticle from "@/components/BillArticle";
import { alternativeContext } from "@/lib/billAlternatives.mjs";
import {
  loadBillAlternatives,
  loadBillChunkMap,
  loadBillDetail,
} from "@/lib/billsClient";

function knownBills(chunkMap) {
  return {
    has: (id) => Boolean(id) && Object.prototype.hasOwnProperty.call(chunkMap ?? {}, id),
  };
}

export default function BillDetailClient() {
  const [state, setState] = useState({ status: "loading", bill: null, error: null });

  useEffect(() => {
    let cancelled = false;
    const id = new URLSearchParams(window.location.search).get("id")?.trim();

    if (!id) {
      setState({ status: "missing-id", bill: null, error: null });
      return () => {
        cancelled = true;
      };
    }

    loadBillDetail(id)
      .then(async (bill) => {
        if (cancelled) return;
        if (!bill) {
          setState({ status: "not-found", bill: null, error: null });
          return;
        }
        document.title = `${bill.bill_name} · 국회 법안 브리프`;
        // 대안 연결은 덤으로 읽는다 — 실패해도 상세 화면은 정상으로 보여 준다.
        const [alternatives, chunkMap] = await Promise.all([
          loadBillAlternatives().catch(() => null),
          loadBillChunkMap().catch(() => null),
        ]);
        if (cancelled) return;
        setState({
          status: "ready",
          bill,
          alternative: alternativeContext(alternatives, bill.bill_id, {
            knownIds: knownBills(chunkMap),
          }),
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({ status: "error", bill: null, error: err?.message || "오류가 발생했습니다." });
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
        <a className="empty-reset" href="/">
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
        <a className="empty-reset" href="/">
          법안 목록으로 돌아가기
        </a>
      </div>
    );
  }

  return <BillArticle bill={state.bill} alternative={state.alternative} />;
}
