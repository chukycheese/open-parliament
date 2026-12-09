"use client";

import { useEffect, useState } from "react";
import { clearMyDistrict, myDistrictHref, readMyDistrict } from "@/lib/myDistrict.mjs";

/**
 * 첫 화면의 "내 지역구 의원" 진입점 (이슈 #103).
 *
 * 마지막으로 고른 지역구는 브라우저에만 저장되어 있다. 없으면 지역구 탐색으로 보낸다.
 * 서버 렌더와 첫 클라이언트 렌더는 항상 "저장값 없음"으로 같고, 마운트 후에만 바뀐다.
 */
export default function MyDistrictEntry() {
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    setSaved(readMyDistrict());
  }, []);

  const memberLine = saved?.members?.length ? `${saved.members.join(", ")} 의원` : "";

  return (
    <section className="my-district" aria-label="내 지역구 의원">
      {saved ? (
        <>
          <a className="my-district-link" href={myDistrictHref(saved)}>
            <span className="my-district-label">내 지역구</span>
            <strong className="my-district-name">{saved.label}</strong>
            {memberLine ? <span className="my-district-member">{memberLine}</span> : null}
            <span className="my-district-go" aria-hidden="true">
              →
            </span>
          </a>
          <button
            type="button"
            className="district-clear"
            onClick={() => {
              clearMyDistrict();
              setSaved(null);
            }}
          >
            지우기
          </button>
        </>
      ) : (
        <a className="my-district-link" href="/members/#district-browse">
          <span className="my-district-label">내 지역구 의원</span>
          <span className="my-district-member">
            시·도를 고르면 선거구와 의원을 바로 찾을 수 있습니다
          </span>
          <span className="my-district-go" aria-hidden="true">
            →
          </span>
        </a>
      )}
    </section>
  );
}
