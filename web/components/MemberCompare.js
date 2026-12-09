"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { partyColor } from "@/lib/parties";
import { formatDate } from "@/lib/format";
import { cleanDistrictText } from "@/lib/memberDisplay.mjs";

const CAST = new Set(["찬성", "반대", "기권"]);
const DIVERGENCE_LIMIT = 12;

// 같은 파일을 두 번 받지 않도록 모듈 수준에서 캐시한다 (클라이언트 전용).
const fileCache = new Map();
function loadJson(path) {
  if (!fileCache.has(path)) {
    fileCache.set(
      path,
      fetch(path, { cache: "force-cache" }).then((res) => {
        if (!res.ok) throw new Error(`${path} ${res.status}`);
        return res.json();
      }),
    );
  }
  return fileCache.get(path).catch((err) => {
    fileCache.delete(path);
    throw err;
  });
}

export default function MemberCompare() {
  const params = useSearchParams();
  const [index, setIndex] = useState(null); // null = 로딩 중
  const [indexError, setIndexError] = useState(false);
  const [a, setA] = useState(params.get("a") || "");
  const [b, setB] = useState(params.get("b") || "");
  const [sides, setSides] = useState({ a: null, b: null });
  const [voteNames, setVoteNames] = useState({});
  const autoFilled = useRef(false);

  // 의원 목록
  useEffect(() => {
    let alive = true;
    loadJson("/data/members-index.json")
      .then((data) => {
        if (!alive) return;
        setIndex(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!alive) return;
        setIndex([]);
        setIndexError(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 선택된 의원의 표결·파트너 데이터
  const loadSide = useCallback((key, id) => {
    if (!id) {
      setSides((prev) => ({ ...prev, [key]: null }));
      return () => {};
    }
    let alive = true;
    setSides((prev) => ({ ...prev, [key]: { loading: true, id } }));
    loadJson(`/data/members/${encodeURIComponent(id)}.json`)
      .then((data) => {
        if (!alive) return;
        setSides((prev) => ({ ...prev, [key]: { loading: false, id, data } }));
      })
      .catch(() => {
        if (!alive) return;
        setSides((prev) => ({ ...prev, [key]: { loading: false, id, error: true } }));
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => loadSide("a", a), [a, loadSide]);
  useEffect(() => loadSide("b", b), [b, loadSide]);

  // 한 명만 지정했으면 최다 공동발의 의원을 비교 대상으로 자동 지정
  useEffect(() => {
    if (autoFilled.current) return;
    const side = sides.a;
    if (!a || b || !side || side.loading || !side.data) return;
    const top = side.data.partners?.[0]?.[0];
    if (top) {
      autoFilled.current = true;
      setB(top);
    }
  }, [a, b, sides.a]);

  // 공유 가능한 URL 유지
  useEffect(() => {
    if (!a && !b) return;
    const query = new URLSearchParams();
    if (a) query.set("a", a);
    if (b) query.set("b", b);
    window.history.replaceState(null, "", `?${query.toString()}`);
  }, [a, b]);

  const needNames = Boolean(sides.a?.data && sides.b?.data);
  useEffect(() => {
    if (!needNames) return;
    let alive = true;
    loadJson("/data/vote-names.json")
      .then((data) => {
        if (alive) setVoteNames(data || {});
      })
      .catch(() => {
        if (alive) setVoteNames({});
      });
    return () => {
      alive = false;
    };
  }, [needNames]);

  const byId = useMemo(() => {
    const map = new Map();
    for (const m of index ?? []) map.set(m.id, m);
    return map;
  }, [index]);

  if (indexError) {
    return (
      <div className="empty">
        <p>
          비교용 의원 데이터를 찾지 못했습니다. 파이프라인이{" "}
          <code>public/data/members-index.json</code>을 내보낸 뒤 다시
          배포되면 이 화면이 채워집니다.
        </p>
        <a className="empty-reset" href="/members/">
          의원 목록으로
        </a>
      </div>
    );
  }
  if (index === null) {
    return (
      <p className="subtle" role="status">
        의원 목록을 불러오는 중…
      </p>
    );
  }
  if (index.length === 0) {
    return (
      <div className="empty">
        <p>아직 수집된 의원 데이터가 없습니다.</p>
        <a className="empty-reset" href="/members/">
          의원 목록으로
        </a>
      </div>
    );
  }

  const bothReady =
    sides.a?.data && sides.b?.data && !sides.a.loading && !sides.b.loading;
  const sameMember = a && b && a === b;

  return (
    <div className="compare">
      <div className="compare-pickers">
        <MemberPicker
          label="의원 1"
          value={a}
          onChange={(id) => {
            autoFilled.current = false;
            setA(id);
          }}
          index={index}
          byId={byId}
        />
        <span className="compare-vs" aria-hidden="true">
          vs
        </span>
        <MemberPicker
          label="의원 2"
          value={b}
          onChange={(id) => {
            autoFilled.current = false;
            setB(id);
          }}
          index={index}
          byId={byId}
        />
      </div>

      {sameMember ? (
        <p className="empty">
          서로 다른 두 의원을 선택해 주세요.
        </p>
      ) : !a || !b ? (
        <p className="subtle compare-hint">
          두 의원을 선택하면 비교 결과가 표시됩니다. 의원 상세 페이지의
          &ldquo;다른 의원과 비교하기&rdquo;로 들어오면 한쪽은 자주 함께 발의한
          의원으로 자동 지정됩니다.
        </p>
      ) : (
        <CompareResult
          left={sides.a}
          right={sides.b}
          voteNames={voteNames}
        />
      )}
    </div>
  );
}

function MemberPicker({ label, value, onChange, index, byId }) {
  const inputId = useId();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = value ? byId.get(value) : null;

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    const list = index.filter(
      (m) =>
        (m.name || "").includes(q) ||
        (m.party || "").includes(q) ||
        (m.district || "").includes(q),
    );
    list.sort((x, y) => {
      // 이름이 검색어로 시작하는 의원을 먼저
      const xs = x.name?.startsWith(q) ? 0 : 1;
      const ys = y.name?.startsWith(q) ? 0 : 1;
      return xs - ys || (x.name || "").localeCompare(y.name || "", "ko");
    });
    return list.slice(0, 8);
  }, [index, query]);

  function choose(member) {
    onChange(member.id);
    setQuery("");
    setOpen(false);
  }

  function onKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      if (open && matches[active]) {
        event.preventDefault();
        choose(matches[active]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="field compare-picker">
      <label htmlFor={inputId}>{label}</label>
      {selected ? (
        <div className="picked-member">
          <a href={`/members/${selected.id}/`}>
            <strong>{selected.name}</strong>
          </a>
          <span
            className="badge badge-party"
            style={{
              color: partyColor(selected.party),
              borderColor: partyColor(selected.party),
            }}
          >
            {selected.party}
          </span>
          <span className="subtle">{selected.district}</span>
        </div>
      ) : (
        <span className="subtle">아직 선택하지 않았습니다</span>
      )}
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="이름·정당·지역구로 찾기"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
      />
      {open && query.trim() ? (
        <ul className="picker-list" id={listId} role="listbox">
          {matches.length === 0 ? (
            <li className="picker-empty subtle">검색 결과가 없습니다.</li>
          ) : (
            matches.map((m, i) => (
              <li key={m.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  className={`picker-option${i === active ? " is-active" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(m)}
                >
                  <strong>{m.name}</strong>
                  <span
                    className="badge badge-party"
                    style={{
                      color: partyColor(m.party),
                      borderColor: partyColor(m.party),
                    }}
                  >
                    {m.party}
                  </span>
                  <span className="subtle">{m.district}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

function CompareResult({ left, right, voteNames }) {
  if (left?.error || right?.error) {
    return (
      <p className="empty" role="alert">
        선택한 의원의 비교 데이터를 불러오지 못했습니다. 잠시 후 다시
        시도해 주세요.
      </p>
    );
  }
  if (!left?.data || !right?.data) {
    return (
      <p className="subtle" role="status">
        표결 기록을 불러오는 중…
      </p>
    );
  }

  const A = left.data;
  const B = right.data;
  const ma = A.member;
  const mb = B.member;

  // 표결 일치율: 두 사람 모두 표를 던진 표결만 모은다 (불참 제외).
  const votesB = new Map(B.votes);
  let comparable = 0;
  let same = 0;
  const differing = [];
  for (const [billId, vote] of A.votes) {
    const other = votesB.get(billId);
    if (!other || !CAST.has(vote) || !CAST.has(other)) continue;
    comparable += 1;
    if (vote === other) {
      same += 1;
    } else {
      differing.push({ billId, a: vote, b: other });
    }
  }
  const rate = comparable ? Math.round((same / comparable) * 1000) / 10 : null;

  // 공동발의 겹침: 같은 의안에 함께 이름을 올린 횟수
  const partnersB = new Map(B.partners);
  const overlap = partnersB.get(ma.id) ?? 0;

  // 찬성↔반대가 갈린 표결을 먼저, 그다음 최근 순
  const rank = (d) =>
    (d.a === "찬성" && d.b === "반대") || (d.a === "반대" && d.b === "찬성")
      ? 0
      : 1;
  differing.sort((x, y) => {
    const rx = rank(x) - rank(y);
    if (rx !== 0) return rx;
    const dx = voteNames[x.billId]?.[1] || "";
    const dy = voteNames[y.billId]?.[1] || "";
    return dy.localeCompare(dx);
  });

  const rows = [
    ["소속 정당", ma.party, mb.party],
    ["지역구", ma.district || "-", mb.district || "-"],
    [
      "대표발의",
      `${ma.propose?.["대표발의"] ?? 0}건`,
      `${mb.propose?.["대표발의"] ?? 0}건`,
    ],
    [
      "공동발의",
      `${ma.propose?.["공동발의"] ?? 0}건`,
      `${mb.propose?.["공동발의"] ?? 0}건`,
    ],
    [
      "정당 일치율",
      ma.party_line?.rate != null ? `${ma.party_line.rate}%` : "-",
      mb.party_line?.rate != null ? `${mb.party_line.rate}%` : "-",
    ],
    [
      "본회의 표결 참여",
      `${(ma.votes?.["찬성"] ?? 0) + (ma.votes?.["반대"] ?? 0) + (ma.votes?.["기권"] ?? 0)}건`,
      `${(mb.votes?.["찬성"] ?? 0) + (mb.votes?.["반대"] ?? 0) + (mb.votes?.["기권"] ?? 0)}건`,
    ],
  ];

  return (
    <>
      <div className="compare-head">
        <MemberCard member={ma} />
        <div className="compare-stats" aria-label="비교 요약">
          <div className="stat-card">
            <span className="stat-label">공동발의 겹침</span>
            <span className="stat-value">
              {overlap}
              <span className="stat-unit">건</span>
            </span>
            <span className="stat-note">같은 의안에 함께 발의</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">표결 일치율</span>
            <span className="stat-value">
              {rate != null ? rate : "-"}
              {rate != null ? <span className="stat-unit">%</span> : null}
            </span>
            <span className="stat-note">
              {comparable
                ? `두 의원 모두 표결한 ${comparable}건 중 ${same}건 일치`
                : "함께 표결한 본회의 기록이 없습니다"}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">엇갈린 표결</span>
            <span className="stat-value">
              {differing.length}
              <span className="stat-unit">건</span>
            </span>
            <span className="stat-note">선택이 달랐던 본회의 표결</span>
          </div>
        </div>
        <MemberCard member={mb} />
      </div>

      <div className="table-wrap">
        <table className="data-table compare-table">
          <caption className="sr-only">두 의원의 기본 정보와 발의·표결 지표</caption>
          <thead>
            <tr>
              <th scope="col">항목</th>
              <th scope="col">{ma.name}</th>
              <th scope="col">{mb.name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, av, bv]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{av}</td>
                <td>{bv}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="section">
        <h2>엇갈린 표결 {differing.length}건</h2>
        {differing.length === 0 ? (
          <p className="subtle">
            두 의원이 함께 표결한 본회의에서 선택이 갈린 기록이 없습니다.
          </p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">의결일</th>
                    <th scope="col">의안</th>
                    <th scope="col">{ma.name}</th>
                    <th scope="col">{mb.name}</th>
                  </tr>
                </thead>
                <tbody>
                  {differing.slice(0, DIVERGENCE_LIMIT).map((d) => {
                    const [billName, procDt] = voteNames[d.billId] || [];
                    return (
                      <tr key={d.billId}>
                        <td className="nowrap">{formatDate(procDt)}</td>
                        <td>
                          <a href={`/votes/${d.billId}/`}>
                            {billName || d.billId}
                          </a>
                        </td>
                        <td>
                          <VoteMark value={d.a} />
                        </td>
                        <td>
                          <VoteMark value={d.b} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {differing.length > DIVERGENCE_LIMIT ? (
              <p className="subtle">
                최근·쟁점 순으로 {DIVERGENCE_LIMIT}건만 표시합니다. (전체{" "}
                {differing.length}건)
              </p>
            ) : null}
          </>
        )}
        <p className="subtle">
          표결 일치율과 엇갈린 표결은 두 의원이 모두 찬성·반대·기권으로 표를
          던진 본회의 표결만 셉니다. 정당 일치율은 소속 정당 다수 의견과 같은
          표를 던진 비율이며, 정당은 수집 시점 기준입니다.
        </p>
      </section>
    </>
  );
}

function MemberCard({ member }) {
  return (
    <div className="compare-card">
      {member.photo ? (
        <img
          src={member.photo}
          alt=""
          className="compare-photo"
          style={{ borderColor: partyColor(member.party) }}
        />
      ) : null}
      <div>
        <a className="compare-name" href={`/members/${member.id}/`}>
          {member.name}
        </a>
        <div className="badges">
          <span
            className="badge badge-party"
            style={{
              color: partyColor(member.party),
              borderColor: partyColor(member.party),
            }}
          >
            {member.party}
          </span>
          <span className="badge">{cleanDistrictText(member.district) ?? "지역구 정보 없음"}</span>
          {member.status === "이탈" ? (
            <span className="badge badge-muted">이탈</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function VoteMark({ value }) {
  const cls =
    value === "찬성"
      ? "vote-yes"
      : value === "반대"
        ? "vote-no"
        : value === "기권"
          ? "vote-abstain"
          : "vote-absent";
  return <span className={`vote-chip ${cls}`}>{value}</span>;
}
