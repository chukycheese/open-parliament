"use client";

import { useEffect, useState } from "react";
import BookmarkButton from "@/components/BookmarkButton";
import { list, remove, subscribe } from "@/lib/bookmarks";
import { formatDate } from "@/lib/format";

function statusOf(entry) {
  const result = entry.result || "";
  if (result.includes("가결")) return { label: result, tone: "vote-yes" };
  if (result.includes("부결")) return { label: result, tone: "vote-no" };
  if (result) return { label: result, tone: "vote-abstain" };
  return { label: "계류", tone: "vote-absent" };
}

export default function BookmarksList() {
  // null: 아직 localStorage를 읽기 전 (SSR/첫 렌더)
  const [items, setItems] = useState(null);

  useEffect(() => {
    setItems(list());
    return subscribe(() => setItems(list()));
  }, []);

  if (items === null) {
    return (
      <p className="subtle" role="status" aria-live="polite">
        북마크를 불러오는 중…
      </p>
    );
  }

  if (items.length === 0) {
    return (
      <div className="empty" role="status" aria-live="polite">
        아직 북마크한 법안이 없습니다.
        <br />
        법안 카드나 상세 페이지에서 별표를 눌러 저장해 보세요.
        <br />
        <a className="empty-reset" href="/">
          법안 둘러보기
        </a>
      </div>
    );
  }

  return (
    <>
      <p className="result-count" role="status" aria-live="polite">
        {items.length}건
      </p>

      <ul className="bill-list">
        {items.map((entry) => {
          const status = statusOf(entry);
          return (
            <li key={entry.id} className="card">
              <div className="card-head">
                <h2 className="card-title">
                  <a href={`/bills/${entry.id}/`}>{entry.name || "제목 없음"}</a>
                </h2>
                <BookmarkButton bill={entry} />
              </div>

              <div className="badges">
                <span className={`badge vote-badge ${status.tone}`}>
                  {status.label}
                  {entry.result && entry.procDate
                    ? ` · ${formatDate(entry.procDate)}`
                    : ""}
                </span>
                {entry.date ? (
                  <span className="badge">{formatDate(entry.date)} 발의</span>
                ) : null}
                {entry.proposer ? (
                  <span className="badge">{entry.proposer}</span>
                ) : null}
                {entry.billNo ? (
                  <span className="badge">의안번호 {entry.billNo}</span>
                ) : null}
              </div>

              {entry.summary ? <p className="summary">{entry.summary}</p> : null}

              <div className="card-footer">
                <a href={`/bills/${entry.id}/`}>상세 보기 →</a>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => remove(entry.id)}
                >
                  북마크 삭제
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
