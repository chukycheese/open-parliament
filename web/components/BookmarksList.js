"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDate } from "@/lib/format";
import { BOOKMARKS_CHANGED_EVENT, clear, list, remove } from "@/lib/bookmarks";

function statusOf(bill) {
  const result = bill.proc_result || "";
  if (result.includes("가결")) return { label: result, tone: "vote-yes" };
  if (result.includes("부결")) return { label: result, tone: "vote-no" };
  if (result) return { label: result, tone: "vote-abstain" };
  return { label: "계류", tone: "vote-absent" };
}

/**
 * 북마크된 법안 목록. localStorage의 북마크 ID로 빌드 시 전달받은
 * 전체 법안 목록을 필터링한다. 각 항목에서 북마크 해제 가능.
 *
 * SSR 안전: 서버 렌더링에서는 빈 목록, 클라이언트 마운트 후 동기화.
 */
export default function BookmarksList({ bills }) {
  const [ids, setIds] = useState([]);
  const [mounted, setMounted] = useState(false);

  const sync = useCallback(() => {
    setIds(list());
  }, []);

  useEffect(() => {
    setMounted(true);
    sync();
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [sync]);

  const bookmarkedBills = useMemo(() => {
    if (!Array.isArray(bills)) return [];
    const order = new Map(ids.map((id, index) => [id, index]));
    return bills
      .filter((bill) => order.has(bill.bill_id))
      .sort((a, b) => order.get(a.bill_id) - order.get(b.bill_id));
  }, [bills, ids]);

  const onRemove = useCallback((billId) => {
    remove(billId);
  }, []);

  const onClear = useCallback(() => {
    clear();
  }, []);

  if (!mounted) {
    return (
      <p className="subtle" role="status">
        북마크를 불러오는 중…
      </p>
    );
  }

  if (bookmarkedBills.length === 0) {
    return (
      <div className="empty">
        아직 북마크한 법안이 없습니다.
        <br />
        법안의 별(☆)을 눌러 북마크에 추가해 보세요.{" "}
        <Link href="/">법안 보러 가기 →</Link>
      </div>
    );
  }

  return (
    <>
      <div className="bookmarks-toolbar">
        <p className="result-count" role="status" aria-live="polite">
          북마크한 법안 {bookmarkedBills.length}건
        </p>
        <button type="button" className="bookmark-clear" onClick={onClear}>
          북마크 모두 지우기
        </button>
      </div>

      <ul className="bill-list">
        {bookmarkedBills.map((bill) => {
          const status = statusOf(bill);
          return (
            <li key={bill.bill_id} className="card">
              <div className="card-header">
                <h2 className="card-title">
                  <Link href={`/bills/${bill.bill_id}/`}>{bill.bill_name}</Link>
                </h2>
                <button
                  type="button"
                  className="bookmark-remove"
                  onClick={() => onRemove(bill.bill_id)}
                >
                  북마크 해제
                </button>
              </div>

              <div className="badges">
                <span className={`badge vote-badge ${status.tone}`}>
                  {status.label}
                  {bill.proc_result && bill.proc_dt
                    ? ` · ${formatDate(bill.proc_dt)}`
                    : ""}
                </span>
                <span className="badge">{formatDate(bill.propose_date)} 발의</span>
                <span className="badge">{bill.proposer}</span>
                {bill.bill_no ? (
                  <span className="badge">의안번호 {bill.bill_no}</span>
                ) : null}
              </div>

              {bill.one_line_summary ? (
                <p className="summary">{bill.one_line_summary}</p>
              ) : null}

              <div className="card-footer">
                <Link href={`/bills/${bill.bill_id}/`}>상세 보기 →</Link>
                {bill.detail_link ? (
                  <a
                    href={bill.detail_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="subtle"
                  >
                    국회 원문 ↗
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
