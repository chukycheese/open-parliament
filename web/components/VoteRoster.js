"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { partyColor } from "@/lib/parties";
import { computeMajority } from "@/lib/voteMajority";
import {
  buildVoteCsvFilename,
  downloadCsv,
  voteRosterToCsv,
} from "@/lib/csv";
import { parseFilterParams, syncUrlParams } from "@/lib/urlFilters.mjs";

const RESULTS = ["찬성", "반대", "기권", "불참"];
const VOTE_ROSTER_URL_SCHEMA = {
  result: { default: "전체", allowed: ["전체", ...RESULTS] },
  party: { default: "전체" },
};

// 사진 맵은 한 번만 fetch하여 모듈 레벨에 캐시
let photosCache = null;
let photosPromise = null;
function loadPhotos() {
  if (photosCache) return Promise.resolve(photosCache);
  if (photosPromise) return photosPromise;
  photosPromise = fetch("/data/photos.json")
    .then((r) => (r.ok ? r.json() : {}))
    .then((data) => {
      photosCache = data || {};
      return photosCache;
    })
    .catch(() => {
      photosCache = {};
      return photosCache;
    });
  return photosPromise;
}

export default function VoteRoster({ billId }) {
  const [voteInfo, setVoteInfo] = useState(null);
  const [roster, setRoster] = useState(null);
  const [photos, setPhotos] = useState(null);
  const [resultFilter, setResultFilter] = useState("전체");
  const [partyFilter, setPartyFilter] = useState("전체");
  const [urlReady, setUrlReady] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    Promise.all([
      fetch(`/data/votes/${encodeURIComponent(billId)}.json`).then((r) => {
        if (!r.ok) throw new Error("fetch failed");
        return r.json();
      }),
      loadPhotos(),
    ])
      .then(([data, photosData]) => {
        if (cancelled) return;
        setVoteInfo(data?.vote ?? null);
        setRoster(Array.isArray(data?.roster) ? data.roster : []);
        setPhotos(photosData || {});
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [billId, retryKey]);

  useEffect(() => {
    const cleanup = load();
    return cleanup;
  }, [load]);

  useEffect(() => {
    const readFromUrl = () => {
      const next = parseFilterParams(window.location.search, VOTE_ROSTER_URL_SCHEMA);
      setResultFilter(next.result);
      setPartyFilter(next.party);
      setUrlReady(true);
    };
    readFromUrl();
    window.addEventListener("popstate", readFromUrl);
    return () => window.removeEventListener("popstate", readFromUrl);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    syncUrlParams({ result: resultFilter, party: partyFilter }, VOTE_ROSTER_URL_SCHEMA);
  }, [urlReady, resultFilter, partyFilter]);

  const parties = useMemo(() => {
    const unique = new Set((roster ?? []).map((m) => m.poly_nm).filter(Boolean));
    return ["전체", ...Array.from(unique).sort((a, b) => a.localeCompare(b, "ko"))];
  }, [roster]);

  const filteredRoster = useMemo(
    () =>
      (roster ?? []).filter((m) => {
        if (resultFilter !== "전체" && m.result_vote !== resultFilter) return false;
        if (partyFilter !== "전체" && m.poly_nm !== partyFilter) return false;
        return true;
      }),
    [roster, resultFilter, partyFilter],
  );

  if (loading) {
    return <p className="subtle" role="status" aria-live="polite">명단을 불러오는 중…</p>;
  }
  if (error) {
    return (
      <p className="subtle" role="alert">
        명단을 불러오지 못했습니다.{" "}
        <button type="button" onClick={() => setRetryKey((k) => k + 1)}>
          다시 시도
        </button>
      </p>
    );
  }
  if (!roster || roster.length === 0) {
    return <p className="subtle">표결 명단이 없습니다.</p>;
  }

  const majorityByParty = computeMajority(roster);
  const byResult = Object.fromEntries(
    RESULTS.map((k) => [k, filteredRoster.filter((m) => m.result_vote === k)]),
  );
  const visibleResults = resultFilter === "전체" ? RESULTS : [resultFilter];
  const hasFilter = resultFilter !== "전체" || partyFilter !== "전체";

  function handleExportCsv() {
    if (filteredRoster.length === 0) return;
    const csv = voteRosterToCsv(filteredRoster, {
      billId,
      billName: voteInfo?.bill_name ?? "",
      majorityByParty,
    });
    downloadCsv(csv, buildVoteCsvFilename(billId));
    setAnnounce(`표결 명단 ${filteredRoster.length}명을 CSV 파일로 다운로드했습니다.`);
  }

  return (
    <>
      <div className="vote-roster-toolbar">
        <div className="vote-roster-controls">
          <div className="field">
            <label htmlFor="vote-result-filter">표결</label>
            <select
              id="vote-result-filter"
              value={resultFilter}
              onChange={(event) => setResultFilter(event.target.value)}
            >
              <option value="전체">전체</option>
              {RESULTS.map((res) => (
                <option key={res} value={res}>
                  {res}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="vote-party-filter">정당</label>
            <select
              id="vote-party-filter"
              value={partyFilter}
              onChange={(event) => setPartyFilter(event.target.value)}
            >
              {parties.map((party) => (
                <option key={party} value={party}>
                  {party}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="bills-result-actions">
          {hasFilter ? (
            <button
              type="button"
              className="filter-reset-inline"
              onClick={() => {
                setResultFilter("전체");
                setPartyFilter("전체");
              }}
            >
              필터 초기화
            </button>
          ) : null}
          <button
            type="button"
            className="csv-download-btn"
            onClick={handleExportCsv}
            disabled={filteredRoster.length === 0}
            aria-label={`필터된 표결 명단 ${filteredRoster.length}명 CSV 다운로드`}
          >
            <Download size={14} aria-hidden="true" />
            CSV 다운로드 ({filteredRoster.length.toLocaleString("ko-KR")}명)
          </button>
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>

      {filteredRoster.length === 0 ? (
        <p className="empty" role="status">
          선택한 조건에 해당하는 의원이 없습니다.
        </p>
      ) : (
        visibleResults.map((result) => (
          <section className="section" key={result}>
            <h2>
              {result} ({byResult[result].length}명)
            </h2>
            <div className="member-grid">
              {byResult[result].map((m) => {
                const differs =
                  majorityByParty[m.poly_nm] != null &&
                  m.result_vote !== "불참" &&
                  m.result_vote !== majorityByParty[m.poly_nm];
                return (
                  <a
                    href={`/members/${m.mona_cd}/`}
                    className="member-chip member-chip-photo"
                    key={m.mona_cd}
                    style={{ borderLeftColor: partyColor(m.poly_nm) }}
                  >
                    {photos?.[m.mona_cd] ? (
                      <img
                        src={photos[m.mona_cd]}
                        alt={m.hg_nm}
                        className="member-thumb"
                        loading="lazy"
                      />
                    ) : null}
                    <span className="member-chip-text">
                      <strong>{m.hg_nm}</strong>
                      <span className="subtle" style={{ color: partyColor(m.poly_nm) }}>
                        {m.poly_nm}
                        {differs ? " · 다수와 다른 표결" : ""}
                      </span>
                    </span>
                  </a>
                );
              })}
            </div>
          </section>
        ))
      )}
    </>
  );
}
