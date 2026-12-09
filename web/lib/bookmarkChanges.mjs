import {
  acknowledgeBillChanges,
  isOngoingNoticeEntry,
  normalizeNoticeState,
} from "./bookmarks.js";
import { buildOngoingNoticesIndex } from "./billOpinion.mjs";
import { procStatusGroup, procStatusTone } from "./billStatus.mjs";
import { formatDate } from "./format.js";

export { acknowledgeBillChanges, buildOngoingNoticesIndex };

/**
 * 저장한 법안 스냅샷과 최신 색인·입법예고·대안 데이터를 비교해
 * 사실 기반의 변동 배지 목록을 돌려준다.
 *
 * @param {object|null} bookmark 저장된 법안 스냅샷
 * @param {object|null} latestBill 최신 법안 색인 항목
 * @param {object|null} latestNotice 진행 중 입법예고 항목
 * @param {boolean|object|null} hasAlt 위원회 대안 반영 여부 (by_original 매칭)
 * @returns {Array<{type: string, label: string, detail?: string|null, tone: string}>}
 */
export function detectBillChanges(
  bookmark,
  latestBill = null,
  latestNotice = null,
  hasAlt = false,
) {
  if (!bookmark || typeof bookmark !== "object") return [];

  const prevRaw = String(
    bookmark.saved_proc_result ?? bookmark.proc_result ?? "",
  ).trim();
  const prevNoticeState = normalizeNoticeState(bookmark.saved_notice_state);
  const prevHasAlt =
    bookmark.saved_has_alt !== undefined && bookmark.saved_has_alt !== null
      ? Boolean(bookmark.saved_has_alt)
      : procStatusGroup(prevRaw).key === "alternative";

  const badges = [];

  if (latestBill && typeof latestBill === "object") {
    const nextRaw = String(latestBill.proc_result ?? "").trim();
    if (prevRaw !== nextRaw) {
      const fromLabel = prevRaw || "심사 중";
      const toLabel = nextRaw || "심사 중";
      badges.push({
        type: "status",
        label: `처리 상태 변경: ${fromLabel} → ${toLabel}`,
        from: fromLabel,
        to: toLabel,
        tone: procStatusTone(nextRaw),
      });
    }
  }

  const ongoingNow = isOngoingNoticeEntry(latestNotice);
  if (ongoingNow && prevNoticeState !== "ongoing") {
    const endDate =
      typeof latestNotice?.end_date === "string" && latestNotice.end_date.trim()
        ? latestNotice.end_date.trim()
        : typeof latestNotice?.endDate === "string" && latestNotice.endDate.trim()
          ? latestNotice.endDate.trim()
          : null;
    badges.push({
      type: "notice",
      label: "입법예고 진행 중",
      detail: endDate ? `~${formatDate(endDate)}` : null,
      endDate,
      tone: "status-alternative",
    });
  } else if (!ongoingNow && prevNoticeState === "ongoing") {
    badges.push({
      type: "notice_ended",
      label: "입법예고 종료",
      detail: null,
      endDate: null,
      tone: "status-pending",
    });
  }

  if (!prevHasAlt && Boolean(hasAlt)) {
    badges.push({
      type: "alternative",
      label: "위원회 대안 반영",
      detail: null,
      tone: "status-alternative",
    });
  }

  return badges;
}

/**
 * 저장된 내 지역구 의원 이름 목록을 `members-index.json` 항목과 안전하게 연결한다.
 * 동명이인은 지역구 텍스트가 일치할 때만 연결하고, 모호하면 추정하지 않는다.
 */
export function matchDistrictMembers(savedDistrict, membersIndex = []) {
  const names = Array.isArray(savedDistrict?.members) ? savedDistrict.members : [];
  const index = Array.isArray(membersIndex) ? membersIndex : [];
  const targetDistrict = String(savedDistrict?.district ?? "").replace(/\s+/g, "");
  const targetLabel = String(savedDistrict?.label ?? "").replace(/\s+/g, "");

  return names.map((name) => {
    const candidates = index.filter(
      (m) => m && (m.name === name || m.hg_nm === name),
    );
    if (candidates.length === 1) {
      return { name, member: candidates[0] };
    }
    if (candidates.length > 1 && (targetDistrict || targetLabel)) {
      const districtMatched = candidates.filter((m) => {
        const d = String(m.district ?? m.orig_nm ?? "").replace(/\s+/g, "");
        return (
          (targetDistrict && d.includes(targetDistrict)) ||
          (targetLabel && d.includes(targetLabel))
        );
      });
      if (districtMatched.length === 1) {
        return { name, member: districtMatched[0] };
      }
    }
    return { name, member: null };
  });
}
