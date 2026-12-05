"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { billHref } from "@/lib/billPartition.mjs";
import {
  loadBillsIndex,
  loadMembersIndex,
  loadVotesIndex,
} from "@/lib/billsClient";
import { searchEntities } from "@/lib/globalSearch.mjs";

export default function GlobalSearchModal({ open, onClose, onToggle }) {
  const [query, setQuery] = useState("");
  const [data, setData] = useState({ bills: null, members: null, votes: null });
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const handleGlobalKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onToggle();
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [open, onClose, onToggle]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    if (data.bills !== null) return;

    let cancelled = false;
    setLoading(true);
    Promise.all([loadBillsIndex(), loadMembersIndex(), loadVotesIndex()])
      .then(([bills, members, votes]) => {
        if (cancelled) return;
        setData({
          bills: Array.isArray(bills) ? bills : [],
          members: Array.isArray(members) ? members : [],
          votes: Array.isArray(votes) ? votes : [],
        });
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, data.bills]);

  const grouped = useMemo(
    () =>
      searchEntities(query, {
        bills: data.bills ?? [],
        members: data.members ?? [],
        votes: data.votes ?? [],
      }),
    [query, data],
  );

  const flatItems = useMemo(() => {
    const items = [];
    for (const m of grouped.members) {
      items.push({
        key: `member-${m.mona_cd}`,
        group: "의원",
        href: `/members/${encodeURIComponent(m.mona_cd)}/`,
        title: m.hg_nm,
        meta: [m.poly_nm, m.orig_nm].filter(Boolean).join(" · "),
      });
    }
    for (const b of grouped.bills) {
      items.push({
        key: `bill-${b.bill_id}`,
        group: "법안",
        href: billHref(b),
        title: b.bill_name,
        meta: [b.proposer, b.committee, b.proc_result || "계류"].filter(Boolean).join(" · "),
      });
    }
    for (const v of grouped.votes) {
      items.push({
        key: `vote-${v.bill_id}`,
        group: "표결",
        href: `/votes/${encodeURIComponent(v.bill_id)}/`,
        title: v.bill_name,
        meta: [v.proc_dt, v.proc_result, `찬성 ${v.yes_cnt ?? 0}`].filter(Boolean).join(" · "),
      });
    }
    return items;
  }, [grouped]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  if (!open) return null;

  const trimmed = query.trim();

  function handleKeyDown(event) {
    if (flatItems.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIdx((i) => (i + 1) % flatItems.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIdx((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (event.key === "Enter" && flatItems[activeIdx]) {
      event.preventDefault();
      onClose();
      window.location.assign(flatItems[activeIdx].href);
    }
  }

  return (
    <div
      className="global-search-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="global-search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="전체 검색"
      >
        <div className="global-search-input-row">
          <Search size={18} className="global-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="global-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="법안명, 의원명, 지역구, 표결, #키워드 검색…"
            autoComplete="off"
          />
          <button
            type="button"
            className="global-search-close"
            onClick={onClose}
            aria-label="검색 닫기"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="global-search-body">
          {loading ? (
            <p className="global-search-empty">검색 인덱스를 불러오는 중…</p>
          ) : !trimmed ? (
            <p className="global-search-empty">
              법안명, 의원명, 상임위 또는 표결명을 입력해 바로 이동하세요. (ESC로 닫기)
            </p>
          ) : flatItems.length === 0 ? (
            <p className="global-search-empty">
              &ldquo;{trimmed}&rdquo;에 일치하는 법안·의원·표결이 없습니다.
            </p>
          ) : (
            <ul className="global-search-list" role="listbox">
              {flatItems.map((item, idx) => (
                <li key={item.key}>
                  <a
                    href={item.href}
                    className={`global-search-item${idx === activeIdx ? " is-active" : ""}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => onClose()}
                  >
                    <span className="global-search-badge">{item.group}</span>
                    <span className="global-search-text">
                      <strong>{item.title}</strong>
                      {item.meta ? <span className="global-search-meta">{item.meta}</span> : null}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="global-search-footer">
          <span>↑↓ 이동 · Enter 열기</span>
          <a
            href={trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/"}
            onClick={() => onClose()}
          >
            전체 법안 목록에서 보기 →
          </a>
        </div>
      </div>
    </div>
  );
}
