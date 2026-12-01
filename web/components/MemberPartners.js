"use client";

import { useMemo, useState } from "react";
import { partyColor } from "@/lib/parties";

const FILTERS = [
  { key: "all", label: "전체" },
  { key: "cross", label: "교차정당만" },
  { key: "same", label: "같은 정당만" },
];

/**
 * 자주 함께 발의한 의원 목록.
 * 목록 자체는 빌드 시점에 계산된 partners를 그대로 쓰고, 여기서는
 * 같은 정당/교차정당 필터와 막대 너비만 계산한다 (추가 fetch 없음).
 */
export default function MemberPartners({
  partners,
  selfId,
  selfParty,
  partnerTotal,
}) {
  const [filter, setFilter] = useState("all");

  const max = useMemo(
    () => partners.reduce((top, p) => Math.max(top, p.count), 0) || 1,
    [partners],
  );

  const crossCount = partners.filter((p) => !p.same_party).length;
  const shown = partners.filter((p) =>
    filter === "cross"
      ? !p.same_party
      : filter === "same"
        ? p.same_party
        : true,
  );

  return (
    <div className="partners">
      <div className="partners-toolbar">
        <div className="filter-row" role="group" aria-label="공동발의 파트너 필터">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-chip${filter === f.key ? " is-active" : ""}`}
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="subtle partners-count">
          함께 발의한 의원 {partnerTotal}명 중 상위 {partners.length}명 표시 ·
          교차정당 {crossCount}명
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="subtle">
          {filter === "cross"
            ? "상위 파트너 중 교차정당 의원이 없습니다."
            : "같은 정당 파트너가 없습니다."}
        </p>
      ) : (
        <ol className="partner-list">
          {shown.map((p) => (
            <li className="partner-item" key={p.mona_cd}>
              <a className="partner-head" href={`/members/${p.mona_cd}/`}>
                <strong className="partner-name">{p.hg_nm || "이름 미상"}</strong>
                {p.poly_nm ? (
                  <span
                    className="badge badge-party"
                    style={{
                      color: partyColor(p.poly_nm),
                      borderColor: partyColor(p.poly_nm),
                    }}
                  >
                    {p.poly_nm}
                  </span>
                ) : (
                  <span className="badge badge-muted">정당 정보 없음</span>
                )}
                {p.orig_nm ? (
                  <span className="subtle partner-district">{p.orig_nm}</span>
                ) : null}
                <span
                  className={`badge ${p.same_party ? "badge-muted" : "badge-accent"}`}
                >
                  {p.same_party ? "같은 정당" : "교차정당"}
                </span>
              </a>

              <div className="partner-metrics">
                <div className="partner-bar" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.round((p.count / max) * 100)}%`,
                      background: partyColor(p.poly_nm || selfParty),
                    }}
                  />
                </div>
                <span className="partner-count">함께 {p.count}건</span>
              </div>

              <div className="partner-links">
                {p.recent?.length ? (
                  <span className="subtle partner-recent">
                    최근 함께 발의:{" "}
                    {p.recent.map((bill, i) => (
                      <span key={bill.bill_id}>
                        {i > 0 ? " · " : ""}
                        <a
                          href={bill.detail_link || `/bills/${bill.bill_id}/`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {bill.bill_name}
                        </a>
                      </span>
                    ))}
                  </span>
                ) : null}
                <a
                  className="partner-compare"
                  href={`/members/compare/?a=${selfId}&b=${p.mona_cd}`}
                >
                  두 의원 비교 →
                </a>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
