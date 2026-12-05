"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { partyColor } from "@/lib/parties";
import { statusTone } from "@/lib/trialConstants";
import { participationOf } from "@/lib/voteParticipation.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const ALL_PARTIES = "전체";
const NO_MEMBERS = [];
const MEMBER_URL_SCHEMA = {
  q: { default: "" },
  party: { default: ALL_PARTIES },
  trials: { default: false },
  departed: { default: true },
};

const byName = (a, b) => (a.hg_nm || "").localeCompare(b.hg_nm || "", "ko");

function tokensOf(query) {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/** 지역구(orig_nm)·의원명(hg_nm) 부분 일치. 공백으로 나눈 토큰을 모두 만족해야 통과. */
function matchesMember(member, tokens) {
  if (!tokens.length) return true;
  const haystack = `${member.hg_nm ?? ""} ${member.orig_nm ?? ""}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function groupByParty(list) {
  const byParty = new Map();
  for (const member of list) {
    if (!byParty.has(member.poly_nm)) byParty.set(member.poly_nm, []);
    byParty.get(member.poly_nm).push(member);
  }
  return [...byParty.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ko"))
    .map(([name, items]) => [name, [...items].sort(byName)]);
}

function MemberChip({ member, trialInfo }) {
  const departed = member.status === "이탈";
  const info = trialInfo[member.hg_nm];
  const participation = participationOf(member);
  return (
    <a
      href={`/members/${member.mona_cd}/`}
      className={`member-chip member-chip-photo${departed ? " member-chip-departed" : ""}`}
      style={{ borderLeftColor: partyColor(member.poly_nm) }}
    >
      {member.photo_url ? (
        <img src={member.photo_url} alt="" className="member-thumb" loading="lazy" />
      ) : null}
      <span className="member-chip-text">
        <strong className="member-chip-name">
          {member.hg_nm}
          {departed ? <span className="member-departed-badge">이탈</span> : null}
        </strong>
        <span className="subtle">
          {departed
            ? [member.poly_nm, member.active_period].filter(Boolean).join(" · ")
            : member.orig_nm}
        </span>
        {info ? (
          <span className={`member-trial-badge status-${statusTone(info.group)}`}>
            수사·재판 {info.count}건 · {info.group}
          </span>
        ) : null}
        {!departed && participation && participation.total ? (
          <span
            className="member-chip-vote"
            title={`수집된 본회의 표결 ${participation.total}건 중 ${participation.cast}건 참여, 불참 ${participation.absent}건`}
          >
            참여 {participation.rate}% <em>· 불참 {participation.absent}</em>
          </span>
        ) : null}
      </span>
    </a>
  );
}

export default function MembersExplorer({ members = [], departed = [], trialInfo = {} }) {
  const [query, setQuery] = useState("");
  const [party, setParty] = useState(ALL_PARTIES);
  const [trialsOnly, setTrialsOnly] = useState(false);
  const [includeDeparted, setIncludeDeparted] = useState(true);
  const [urlReady, setUrlReady] = useState(false);
  const searchRef = useRef(null);

  // output: "export"라 서버 쿼리 처리가 없다. 마운트 후 window.location에서 읽는다.
  useEffect(() => {
    const readQuery = () => {
      const next = parseFilterParams(window.location.search, MEMBER_URL_SCHEMA);
      setQuery(next.q);
      setParty(next.party);
      setTrialsOnly(next.trials);
      setIncludeDeparted(next.departed);
      setUrlReady(true);
    };
    readQuery();
    window.addEventListener("popstate", readQuery);
    return () => window.removeEventListener("popstate", readQuery);
  }, []);

  // 필터/검색어가 바뀌면 주소를 갱신해 공유·뒤로가기·새로고침에 대응한다.
  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams(
      { q: query, party, trials: trialsOnly, departed: includeDeparted },
      MEMBER_URL_SCHEMA,
    );
  }, [urlReady, query, party, trialsOnly, includeDeparted]);

  const tokens = useMemo(() => tokensOf(query), [query]);

  const parties = useMemo(() => {
    const counts = new Map();
    for (const member of [...members, ...(includeDeparted ? departed : [])]) {
      counts.set(member.poly_nm, (counts.get(member.poly_nm) ?? 0) + 1);
    }
    const list = [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"),
    );
    // 이탈 포함을 끄면 이탈 의원만 있던 정당 칩이 사라진다. 선택된 칩은 0명으로 남겨
    // 필터가 보이지 않는 상태로 걸려 있지 않게 한다.
    if (party !== ALL_PARTIES && !counts.has(party)) list.push([party, 0]);
    return list;
  }, [members, departed, includeDeparted, party]);

  const { activeMatches, departedMatches } = useMemo(() => {
    const keep = (member) => {
      if (party !== ALL_PARTIES && member.poly_nm !== party) return false;
      if (trialsOnly && !trialInfo[member.hg_nm]) return false;
      return matchesMember(member, tokens);
    };
    return {
      activeMatches: members.filter(keep).sort(byName),
      departedMatches: departed.filter(keep).sort(byName),
    };
  }, [members, departed, party, trialsOnly, trialInfo, tokens]);

  const hasFilter =
    query.trim() !== "" || party !== ALL_PARTIES || trialsOnly || !includeDeparted;

  const visibleDeparted = includeDeparted ? departedMatches : NO_MEMBERS;

  // 검색·필터 중에는 재직+이탈을 한 목록(정당 섹션)으로 보여 준다.
  const groups = useMemo(
    () => groupByParty(hasFilter ? [...activeMatches, ...visibleDeparted] : activeMatches),
    [hasFilter, activeMatches, visibleDeparted],
  );

  const total = activeMatches.length + visibleDeparted.length;
  const hasData = members.length + departed.length > 0;

  const reset = () => {
    setQuery("");
    setParty(ALL_PARTIES);
    setTrialsOnly(false);
    setIncludeDeparted(true);
    searchRef.current?.focus();
  };

  return (
    <>
      <div className="toolbar members-toolbar">
        <div className="field">
          <label htmlFor="member-search">검색</label>
          <input
            id="member-search"
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                reset();
              }
            }}
            placeholder="지역구·의원명 (예: 용인, 강남, 비례대표)"
            autoComplete="off"
          />
        </div>
      </div>

      <div className="members-filters">
        <div className="filter-block">
          <span className="filter-label" id="member-party-label">
            정당
          </span>
          <div className="filter-row" role="group" aria-labelledby="member-party-label">
            {[
              [ALL_PARTIES, members.length + (includeDeparted ? departed.length : 0)],
              ...parties,
            ].map(
              ([name, count]) => (
                <button
                  key={name}
                  type="button"
                  className={`filter-chip${party === name ? " is-active" : ""}`}
                  aria-pressed={party === name}
                  onClick={() => setParty(name)}
                >
                  {name}
                  <span className="filter-chip-count">{count}</span>
                </button>
              ),
            )}
          </div>
        </div>

        <div className="filter-block">
          <span className="filter-label" id="member-option-label">
            옵션
          </span>
          <div className="filter-row" role="group" aria-labelledby="member-option-label">
            <button
              type="button"
              className={`filter-chip${trialsOnly ? " is-active" : ""}`}
              aria-pressed={trialsOnly}
              onClick={() => setTrialsOnly((value) => !value)}
            >
              수사·재판 중인 의원만
            </button>
            <button
              type="button"
              className={`filter-chip${includeDeparted ? " is-active" : ""}`}
              aria-pressed={includeDeparted}
              onClick={() => setIncludeDeparted((value) => !value)}
            >
              임기 중 이탈 포함
              {departed.length ? (
                <span className="filter-chip-count">{departed.length}</span>
              ) : null}
            </button>
          </div>
        </div>
      </div>

      <div className="members-result-line">
        <p className="result-count" role="status" aria-live="polite">
          {hasFilter ? `검색 결과 ${total}명` : `전체 ${total}명`}
          {hasFilter && includeDeparted && departedMatches.length
            ? ` · 임기 중 이탈 ${departedMatches.length}명 포함`
            : null}
        </p>
        {hasFilter ? (
          <button
            type="button"
            className="result-reset"
            onClick={reset}
            aria-label="검색·필터 초기화"
            title="검색·필터 초기화"
          >
            ×
          </button>
        ) : null}
      </div>

      {!hasData ? (
        <div className="empty" role="status">
          <strong>의원 목록 데이터가 아직 준비되지 않았습니다.</strong>
          <p className="empty-hint">
            국회 데이터 수집 파이프라인이 실행되면 목록이 표시됩니다.
          </p>
        </div>
      ) : total === 0 ? (
        <div className="empty" role="status" aria-live="polite">
          {query.trim() ? (
            <strong>&ldquo;{query.trim()}&rdquo;에 해당하는 의원이 없습니다.</strong>
          ) : (
            <strong>조건에 맞는 의원이 없습니다.</strong>
          )}
          <p className="empty-hint">
            지역구는 &ldquo;용인&rdquo;, &ldquo;강남구&rdquo;, &ldquo;비례대표&rdquo;처럼
            시·군·구 단위로 입력해 보세요.
          </p>
          {!includeDeparted && departedMatches.length ? (
            <p className="empty-hint">
              임기 중 이탈 의원에서 {departedMatches.length}명을 찾았습니다. 위의
              &ldquo;임기 중 이탈 포함&rdquo;을 켜면 함께 볼 수 있습니다.
            </p>
          ) : null}
          <button type="button" className="empty-reset" onClick={reset}>
            검색 초기화
          </button>
        </div>
      ) : (
        <>
          {groups.map(([partyName, list]) => (
            <section className="section" key={partyName}>
              <h2>
                <span
                  className="party-dot"
                  style={{ background: partyColor(partyName) }}
                  aria-hidden="true"
                />
                {partyName} ({list.length})
              </h2>
              <div className="member-grid">
                {list.map((member) => (
                  <MemberChip key={member.mona_cd} member={member} trialInfo={trialInfo} />
                ))}
              </div>
            </section>
          ))}

          {!hasFilter && includeDeparted && visibleDeparted.length ? (
            <section className="section">
              <h2>임기 중 이탈한 의원 ({visibleDeparted.length})</h2>
              <p className="subtle">
                사퇴·제명·의원직 상실 등으로 재직이 끝난 22대 의원입니다. 표결 기록은 재직
                당시 기준으로 남아 있습니다.
              </p>
              <div className="member-grid">
                {visibleDeparted.map((member) => (
                  <MemberChip key={member.mona_cd} member={member} trialInfo={trialInfo} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
