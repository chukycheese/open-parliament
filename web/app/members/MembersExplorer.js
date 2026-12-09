"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { partyColor } from "@/lib/parties";
import { statusTone } from "@/lib/trialConstants";
import { participationOf } from "@/lib/voteParticipation.mjs";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";
import {
  ALL as ALL_DISTRICTS,
  PROPORTIONAL,
  buildDistrictFilter,
  buildDistrictIndex,
  describeDistrictSelection,
  districtsOfSido,
  resolveDistrictSelection,
} from "@/lib/districts.mjs";
import { clearMyDistrict, readMyDistrict, writeMyDistrict } from "@/lib/myDistrict.mjs";
import { extractCommitteeOptions, matchesCommittee } from "@/lib/billOpinion.mjs";

const ALL_PARTIES = "전체";
const ALL_COMMITTEES = "전체";
const NO_MEMBERS = [];
const MEMBER_URL_SCHEMA = {
  q: { default: "" },
  party: { default: ALL_PARTIES },
  committee: { default: ALL_COMMITTEES },
  sido: { default: ALL_DISTRICTS },
  district: { default: ALL_DISTRICTS },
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

function MemberChip({ member, trialInfo, district }) {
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
        {departed ? (
          <span className="member-chip-district">
            {[member.poly_nm, member.active_period].filter(Boolean).join(" · ")}
          </span>
        ) : (
          <span className="member-chip-district">
            {district && !district.proportional ? <span className="sr-only">지역구 </span> : null}
            {district ? district.display : "지역구 정보 없음"}
          </span>
        )}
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
  const [committee, setCommittee] = useState(ALL_COMMITTEES);
  const [sido, setSido] = useState(ALL_DISTRICTS);
  const [district, setDistrict] = useState(ALL_DISTRICTS);
  const [trialsOnly, setTrialsOnly] = useState(false);
  const [includeDeparted, setIncludeDeparted] = useState(true);
  const [savedDistrict, setSavedDistrict] = useState(null);
  const [noteDismissed, setNoteDismissed] = useState(false);
  const [urlReady, setUrlReady] = useState(false);
  const searchRef = useRef(null);

  // 지역구 색인은 재직 의원 기준으로 한 번만 만든다(299명 규모라 비용이 작다).
  const districtIndex = useMemo(() => buildDistrictIndex(members), [members]);
  const selection = useMemo(
    () => resolveDistrictSelection(districtIndex, { sido, district }),
    [districtIndex, sido, district],
  );
  const selectedDistrict =
    selection.district === ALL_DISTRICTS ? null : districtIndex.byFull.get(selection.district);
  const selectedSidoGroup =
    selection.sido === ALL_DISTRICTS
      ? null
      : districtIndex.groups.find((group) => group.key === selection.sido);

  // output: "export"라 서버 쿼리 처리가 없다. 마운트 후 window.location에서 읽는다.
  useEffect(() => {
    const readQuery = () => {
      const next = parseFilterParams(window.location.search, MEMBER_URL_SCHEMA);
      const restored = resolveDistrictSelection(districtIndex, {
        sido: next.sido,
        district: next.district,
      });
      setQuery(next.q);
      setParty(next.party);
      setCommittee(next.committee);
      setSido(restored.sido);
      setDistrict(restored.district);
      setTrialsOnly(next.trials);
      setIncludeDeparted(next.departed);
      setSavedDistrict(readMyDistrict());
      setUrlReady(true);
    };
    readQuery();
    window.addEventListener("popstate", readQuery);
    return () => window.removeEventListener("popstate", readQuery);
  }, [districtIndex]);

  // 필터/검색어가 바뀌면 주소를 갱신해 공유·뒤로가기·새로고침에 대응한다.
  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams(
      {
        q: query,
        party,
        committee,
        sido: selection.sido,
        district: selection.district,
        trials: trialsOnly,
        departed: includeDeparted,
      },
      MEMBER_URL_SCHEMA,
    );
  }, [urlReady, query, party, committee, selection.sido, selection.district, trialsOnly, includeDeparted]);

  // 특정 선거구를 고르면 "내 지역구"로 기억한다(첫 화면 진입점이 이 값을 읽는다).
  useEffect(() => {
    if (!urlReady || !selectedDistrict) return;
    setNoteDismissed(false);
    setSavedDistrict(
      writeMyDistrict({
        sido: selection.sido,
        district: selectedDistrict.full,
        label: selectedDistrict.display,
        members: selectedDistrict.members.map((member) => member.hg_nm),
      }),
    );
  }, [urlReady, selectedDistrict, selection.sido]);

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

  const committeeOptions = useMemo(() => {
    const opts = extractCommitteeOptions(members);
    if (committee !== ALL_COMMITTEES && !opts.includes(committee)) {
      return [committee, ...opts];
    }
    return opts;
  }, [members, committee]);

  const { activeMatches, departedMatches } = useMemo(() => {
    const inDistrict = buildDistrictFilter(districtIndex, selection);
    const keep = (member) => {
      if (party !== ALL_PARTIES && member.poly_nm !== party) return false;
      if (committee !== ALL_COMMITTEES && !matchesCommittee(member.cmits, committee)) {
        return false;
      }
      if (trialsOnly && !trialInfo[member.hg_nm]) return false;
      if (!inDistrict(member)) return false;
      return matchesMember(member, tokens);
    };
    return {
      activeMatches: members.filter(keep).sort(byName),
      departedMatches: departed.filter(keep).sort(byName),
    };
  }, [members, departed, party, committee, trialsOnly, trialInfo, tokens, districtIndex, selection]);

  const hasFilter =
    query.trim() !== "" ||
    party !== ALL_PARTIES ||
    committee !== ALL_COMMITTEES ||
    selection.sido !== ALL_DISTRICTS ||
    trialsOnly ||
    !includeDeparted;

  const visibleDeparted = includeDeparted ? departedMatches : NO_MEMBERS;

  // 검색·필터 중에는 재직+이탈을 한 목록(정당 섹션)으로 보여 준다.
  const groups = useMemo(
    () => groupByParty(hasFilter ? [...activeMatches, ...visibleDeparted] : activeMatches),
    [hasFilter, activeMatches, visibleDeparted],
  );

  const total = activeMatches.length + visibleDeparted.length;
  const hasData = members.length + departed.length > 0;
  const districtLabel = describeDistrictSelection(districtIndex, selection);

  const reset = () => {
    setQuery("");
    setParty(ALL_PARTIES);
    setCommittee(ALL_COMMITTEES);
    setSido(ALL_DISTRICTS);
    setDistrict(ALL_DISTRICTS);
    setTrialsOnly(false);
    setIncludeDeparted(true);
    searchRef.current?.focus();
  };

  const chooseSido = (nextSido) => {
    setSido(nextSido);
    setDistrict(ALL_DISTRICTS);
  };

  const districtOptionLabel = (entry) => {
    const names = entry.members.map((member) => member.hg_nm);
    const shown = names.length <= 3 ? names : [...names.slice(0, 3), `외 ${names.length - 3}명`];
    return shown.length ? `${entry.label} · ${shown.join(", ")}` : entry.label;
  };

  return (
    <>
      <section className="district-browse" id="district-browse" aria-labelledby="district-browse-title">
        <div className="district-browse-head">
          <h2 className="district-browse-title" id="district-browse-title">
            지역구로 찾기
          </h2>
          <p className="subtle district-browse-hint">
            시·도를 고르면 그 안의 선거구를 고를 수 있습니다.
          </p>
        </div>
        <div className="filter-grid district-grid">
          <div className="field">
            <label htmlFor="member-sido">시·도</label>
            <select
              id="member-sido"
              value={selection.sido}
              onChange={(event) => chooseSido(event.target.value)}
            >
              <option value={ALL_DISTRICTS}>
                전체 지역 ({members.length}명)
              </option>
              {districtIndex.groups.map((group) => (
                <option key={group.key} value={group.key}>
                  {group.key === PROPORTIONAL ? "비례대표 의원" : group.label} ({group.count})
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="member-district">선거구</label>
            <select
              id="member-district"
              value={selection.district}
              disabled={selection.sido === ALL_DISTRICTS}
              onChange={(event) => setDistrict(event.target.value)}
            >
              {selection.sido === ALL_DISTRICTS ? (
                <option value={ALL_DISTRICTS}>시·도를 먼저 고르세요</option>
              ) : (
                <>
                  <option value={ALL_DISTRICTS}>
                    {selection.sido} 전체 ({selectedSidoGroup?.count ?? 0})
                  </option>
                  {districtsOfSido(districtIndex, selection.sido).map((entry) => (
                    <option key={entry.full} value={entry.full}>
                      {districtOptionLabel(entry)}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>
        </div>
        {selectedDistrict && !noteDismissed ? (
          <p className="district-saved-note">
            <span>
              내 지역구로 기억했습니다: <strong>{selectedDistrict.display}</strong>
              {selectedDistrict.members.length
                ? ` · ${selectedDistrict.members.map((member) => member.hg_nm).join(", ")} 의원`
                : null}
            </span>
            {savedDistrict ? (
              <button
                type="button"
                className="district-clear"
                onClick={() => {
                  clearMyDistrict();
                  setSavedDistrict(null);
                  setNoteDismissed(true);
                }}
              >
                기억 지우기
              </button>
            ) : null}
          </p>
        ) : null}
      </section>

      <div className="toolbar members-toolbar members-toolbar-split">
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
        <div className="field">
          <label htmlFor="member-committee">소관위원회</label>
          <select
            id="member-committee"
            value={committee}
            onChange={(event) => setCommittee(event.target.value)}
          >
            <option value={ALL_COMMITTEES}>전체 위원회</option>
            {committeeOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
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
          {districtLabel
            ? `${districtLabel} 의원 ${total}명`
            : committee !== ALL_COMMITTEES
              ? `${committee} 소속 의원 ${total}명`
              : hasFilter
                ? `검색 결과 ${total}명`
                : `전체 ${total}명`}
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
            시·군·구 단위로 입력해 보세요. 위의 &ldquo;지역구로 찾기&rdquo;에서 시·도를
            고르면 선거구 목록을 볼 수 있습니다.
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
                  <MemberChip
                    key={member.mona_cd}
                    member={member}
                    trialInfo={trialInfo}
                    district={districtIndex.byMemberId.get(member.mona_cd)}
                  />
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
                  <MemberChip
                    key={member.mona_cd}
                    member={member}
                    trialInfo={trialInfo}
                    district={districtIndex.byMemberId.get(member.mona_cd)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </>
  );
}
