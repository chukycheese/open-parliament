"use client";

import { useCallback, useEffect, useState } from "react";
import { partyColor } from "@/lib/parties";
import { computeMajority } from "@/lib/voteMajority";

const RESULTS = ["찬성", "반대", "기권", "불참"];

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
  const [roster, setRoster] = useState(null);
  const [photos, setPhotos] = useState(null);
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
    RESULTS.map((k) => [k, roster.filter((m) => m.result_vote === k)]),
  );

  return (
    <>
      {RESULTS.map((result) => (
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
      ))}
    </>
  );
}
