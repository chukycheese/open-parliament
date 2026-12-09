"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

/**
 * 사실 기반 인용 문구 + 공식 장부 URL을 클립보드로 복사하는 버튼 (이슈 #118).
 * 버튼 라벨에는 내부 ID(PRC_, mona_cd 등)나 평가 문구를 노출하지 않는다.
 */
export default function CitationCopyButton({
  text,
  label = "근거 인용 복사",
  className = "",
}) {
  const [status, setStatus] = useState("idle"); // idle | copied | error
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!text) return null;

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }

    setStatus(ok ? "copied" : "error");
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setStatus("idle"), 2200);
  }

  const buttonText =
    status === "copied"
      ? "인용 복사됨"
      : status === "error"
        ? "복사 실패"
        : label;

  return (
    <>
      <button
        type="button"
        className={`citation-copy-btn${status === "copied" ? " is-copied" : ""}${
          className ? ` ${className}` : ""
        }`}
        onClick={handleCopy}
        aria-label={label}
        title="날짜·안건·결과와 출처 주소를 클립보드에 복사합니다"
      >
        {status === "copied" ? (
          <Check size={14} aria-hidden="true" />
        ) : (
          <Copy size={14} aria-hidden="true" />
        )}
        <span>{buttonText}</span>
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {status === "copied"
          ? "인용 문구와 출처 주소를 클립보드에 복사했습니다."
          : status === "error"
            ? "클립보드 복사에 실패했습니다."
            : ""}
      </span>
    </>
  );
}
