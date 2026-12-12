"use client";

import { useEffect, useState } from "react";
import { todayKst } from "@/lib/kstTime.mjs";

/**
 * 브라우저 기준 오늘 날짜(KST, `YYYY-MM-DD`).
 *
 * 정적 빌드 HTML에는 빌드 시점의 상대 마감 라벨이 박혀 있다. 이 훅은
 *   - 서버 렌더와 첫 클라이언트 렌더에서는 `null` → 서버가 만든 값을 그대로 그린다
 *     (하이드레이션 불일치 없음)
 *   - 마운트 뒤에 브라우저의 KST 오늘 날짜로 바꿔 준다
 *   - 탭으로 돌아왔을 때 날짜가 바뀌었으면 다시 갱신한다
 *
 * @returns {string|null} `YYYY-MM-DD` 또는 아직 모를 때 null
 */
export function useKstToday() {
  const [today, setToday] = useState(null);

  useEffect(() => {
    const update = () => {
      const next = todayKst();
      setToday((prev) => (next && next !== prev ? next : prev));
    };

    update();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") update();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return today;
}

export default useKstToday;
