"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { billHref } from "@/lib/billPartition.mjs";
import { formatProposer } from "@/lib/format";
import {
  loadBillsIndex,
  loadBillsIndexLite,
  loadBudgetIndex,
  loadLawsIndex,
  loadMembersIndex,
  loadPetitionsIndex,
  loadVotesIndex,
} from "@/lib/billsClient";
import { searchEntities } from "@/lib/globalSearch.mjs";
import { lawEntryHref } from "@/lib/laws.mjs";
import { buildBillsFilterHref } from "@/lib/urlFilters.mjs";

const QUICK_SHORTCUTS = [
  { href: "/members/", label: "의원 찾기" },
  { href: "/members/compare/", label: "의원 비교" },
  { href: "/bills/", label: "전체 법안" },
  { href: "/laws/", label: "법률별 개정안" },
  { href: "/votes/", label: "본회의 표결" },
  { href: "/budget/", label: "예산·결산" },
  { href: "/participate/", label: "참여 허브" },
  { href: "/notices/", label: "진행 중 입법예고" },
  { href: "/petitions/", label: "국민동의청원" },
  { href: "/stats/", label: "통계" },
  { href: "/sessions/", label: "회기" },
  { href: "/seminars/", label: "행사" },
  { href: "/trials/", label: "재판" },
  { href: "/bookmarks/", label: "북마크" },
];

export default function GlobalSearchModal({ open, onClose, onToggle }) {
  const [query, setQuery] = useState("");
  const [data, setData] = useState({
    bills: null,
    members: null,
    votes: null,
    budgets: null,
    laws: null,
    petitions: null,
  });
  const [billsLoading, setBillsLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);
  const mountedRef = useRef(true);
  const startedRef = useRef({
    bills: false,
    billsFull: false,
    members: false,
    votes: false,
    budgets: false,
    laws: false,
    petitions: false,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

    if (data.members === null && !startedRef.current.members) {
      startedRef.current.members = true;
      loadMembersIndex().then((members) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          members: Array.isArray(members) ? members : [],
        }));
      });
    }

    if (data.votes === null && !startedRef.current.votes) {
      startedRef.current.votes = true;
      loadVotesIndex().then((votes) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          votes: Array.isArray(votes) ? votes : [],
        }));
      });
    }

    if (data.budgets === null && !startedRef.current.budgets) {
      startedRef.current.budgets = true;
      loadBudgetIndex().then((budgets) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          budgets: Array.isArray(budgets) ? budgets : [],
        }));
      });
    }

    if (data.laws === null && !startedRef.current.laws) {
      startedRef.current.laws = true;
      loadLawsIndex().then((laws) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          laws: Array.isArray(laws) ? laws : [],
        }));
      });
    }

    if (data.petitions === null && !startedRef.current.petitions) {
      startedRef.current.petitions = true;
      loadPetitionsIndex().then((petitions) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          petitions: Array.isArray(petitions) ? petitions : [],
        }));
      });
    }

    if (data.bills === null && !startedRef.current.bills) {
      startedRef.current.bills = true;
      setBillsLoading(true);
      loadBillsIndexLite()
        .then((bills) => {
          if (!mountedRef.current) return;
          setData((prev) => ({
            ...prev,
            bills: Array.isArray(bills) ? bills : [],
          }));
          if (Array.isArray(bills) && bills[0] && !bills[0].lite) {
            startedRef.current.billsFull = true;
          }
          setBillsLoading(false);
        })
        .catch(() => {
          startedRef.current.bills = false;
          if (!mountedRef.current) return;
          setData((prev) => ({ ...prev, bills: prev.bills ?? [] }));
          setBillsLoading(false);
        });
    }
  }, [open, data.bills, data.members, data.votes, data.budgets, data.laws, data.petitions]);

  const quickLoading =
    data.members === null &&
    data.votes === null &&
    data.budgets === null &&
    data.laws === null &&
    data.petitions === null;

  const grouped = useMemo(
    () =>
      searchEntities(query, {
        bills: data.bills ?? [],
        members: data.members ?? [],
        votes: data.votes ?? [],
        budgets: data.budgets ?? [],
        laws: data.laws ?? [],
        petitions: data.petitions ?? [],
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
        meta: [formatProposer(b.proposer), b.committee, b.proc_result || "계류"].filter(Boolean).join(" · "),
      });
    }
    for (const law of grouped.laws) {
      const countParts = [`개정안 ${(law.total ?? 0).toLocaleString("ko-KR")}건`];
      if ((law.pending ?? 0) > 0) {
        countParts.push(`계류 ${law.pending.toLocaleString("ko-KR")}건`);
      }
      items.push({
        key: `law-${law.key}`,
        group: "법률",
        href: lawEntryHref(law),
        title: law.name,
        meta: countParts.join(" · "),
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
    for (const bg of grouped.budgets) {
      const params = new URLSearchParams();
      if (bg.budget_year != null) params.set("year", String(bg.budget_year));
      if (bg.kind) params.set("kind", String(bg.kind));
      const qs = params.toString();
      items.push({
        key: `budget-${bg.bill_id || bg.bill_name}`,
        group: "예산·결산",
        href: qs ? `/budget/?${qs}` : "/budget/",
        title: bg.bill_name,
        meta: [
          bg.budget_year != null ? `${bg.budget_year}년` : null,
          bg.kind,
          bg.plenary_result || "심사 중",
        ]
          .filter(Boolean)
          .join(" · "),
      });
    }
    for (const p of grouped.petitions) {
      items.push({
        key: `petition-${p.petit_id}`,
        group: "청원",
        href: `/petitions/${encodeURIComponent(p.petit_id)}/`,
        title: p.title,
        meta: [
          p.stage,
          p.is_ongoing ? `동의 ${(p.agree_count ?? 0).toLocaleString("ko-KR")}명` : "기간 종료",
          p.committee,
        ]
          .filter(Boolean)
          .join(" · "),
      });
    }
    return items;
  }, [grouped]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  // 경량 인덱스에서 제목·발의자·상임위로 못 찾은 경우(요약·태그 검색) 전체 인덱스로 보강
  useEffect(() => {
    if (!open || startedRef.current.billsFull || !data.bills?.length) return;
    if (!data.bills[0]?.lite) return;
    if (query.trim().length < 2 || grouped.bills.length > 0) return;

    startedRef.current.billsFull = true;
    setBillsLoading(true);
    loadBillsIndex()
      .then((full) => {
        if (!mountedRef.current) return;
        setData((prev) => ({
          ...prev,
          bills: Array.isArray(full) ? full : prev.bills,
        }));
        setBillsLoading(false);
      })
      .catch(() => {
        startedRef.current.billsFull = false;
        if (mountedRef.current) setBillsLoading(false);
      });
  }, [open, query, data.bills, grouped.bills.length]);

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
            placeholder="법안명, 법률명, 의원명, 지역구, 표결, 예산·결산, 청원, #키워드 검색…"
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
          {quickLoading ? (
            <p className="global-search-empty">검색 인덱스를 불러오는 중…</p>
          ) : !trimmed ? (
            <div className="global-search-empty">
              <p>
                법안명, 법률명, 의원명, 상임위, 표결, 예산·결산 또는 청원을 입력해 바로 이동하세요. (ESC로 닫기)
              </p>
              <div className="global-search-shortcuts" aria-label="주요 페이지 바로가기">
                {QUICK_SHORTCUTS.map((sc) => (
                  <a
                    key={sc.href}
                    href={sc.href}
                    className="global-search-shortcut"
                    onClick={() => onClose()}
                  >
                    {sc.label} →
                  </a>
                ))}
              </div>
              {billsLoading ? (
                <p className="global-search-status">
                  법안 검색 인덱스를 백그라운드에서 불러오는 중…
                </p>
              ) : null}
            </div>
          ) : flatItems.length === 0 ? (
            <p className="global-search-empty">
              {billsLoading
                ? "법안 검색 인덱스를 불러오는 중…"
                : `“${trimmed}”에 일치하는 법안·법률·의원·표결·예산안·청원이 없습니다.`}
            </p>
          ) : (
            <>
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
              {billsLoading ? (
                <p className="global-search-status">법안 검색 결과 불러오는 중…</p>
              ) : null}
            </>
          )}
        </div>

        <div className="global-search-footer">
          <span>↑↓ 이동 · Enter 열기</span>
          <a
            href={buildBillsFilterHref(trimmed ? { q: trimmed } : {})}
            onClick={() => onClose()}
          >
            전체 법안 목록에서 보기 →
          </a>
        </div>
      </div>
    </div>
  );
}
