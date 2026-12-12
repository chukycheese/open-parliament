import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isKstDateString,
  liveDeadlineNote,
  liveNoticePanel,
  livePetitionPanel,
  panelCandidates,
} from "./liveDeadline.mjs";

const notice = (billId, endDate, extra = {}) => ({
  bill_id: billId,
  bill_name: `${billId} 법안`,
  status: "ongoing",
  start_date: "2026-12-01",
  end_date: endDate,
  daysRemaining: 0,
  ddayLabel: "D-Day · 오늘 마감",
  href: `/bills/${billId}/`,
  link_url: "https://pal.assembly.go.kr/",
  ...extra,
});

const petition = (petitId, endDate, extra = {}) => ({
  petit_id: petitId,
  title: `${petitId} 청원`,
  stage: "성립 전",
  is_ongoing: true,
  agree_count: 1000,
  agree_goal: 50000,
  agree_begin_date: "2026-11-20",
  agree_end_date: endDate,
  daysLeft: 0,
  remainingDaysLabel: "오늘 마감",
  remainingAgrees: 49000,
  progressPct: 2,
  href: `/petitions/${petitId}/`,
  ...extra,
});

describe("liveDeadline helpers", () => {
  it("isKstDateString은 YYYY-MM-DD만 받는다", () => {
    assert.equal(isKstDateString("2026-12-13"), true);
    assert.equal(isKstDateString("2026-12-13T00:00:00Z"), false);
    assert.equal(isKstDateString(""), false);
    assert.equal(isKstDateString(null), false);
  });

  it("panelCandidates는 후보 여유분(candidates)을 우선한다", () => {
    const panel = { items: [{ bill_id: "B1" }], candidates: [{ bill_id: "B1" }, { bill_id: "B2" }] };
    assert.equal(panelCandidates(panel).length, 2);
    assert.equal(panelCandidates({ items: [{ bill_id: "B1" }] }).length, 1);
    assert.deepEqual(panelCandidates(null), []);
  });

  it("빌드 다음 날이면 어제 마감한 입법예고를 빼고, 남은 건은 다시 센 D-day로 보여 준다", () => {
    const panel = {
      items: [notice("B1", "2026-12-12"), notice("B2", "2026-12-13"), notice("B3", "2026-12-16")],
      asOf: "2026-12-12",
      totalOngoingCount: 3,
    };

    const result = liveNoticePanel(panel, "2026-12-13", 5);

    assert.equal(result.droppedCount, 1);
    assert.deepEqual(
      result.items.map((item) => [item.bill_id, item.ddayLabel, item.daysRemaining]),
      [
        ["B2", "D-Day · 오늘 마감", 0],
        ["B3", "D-3 · 3일 남음", 3],
      ],
    );
  });

  it("마감이 지난 후보를 빼도 다음 후보로 limit을 채운다", () => {
    const panel = {
      items: [notice("B1", "2026-12-12")],
      candidates: [
        notice("B1", "2026-12-12"),
        notice("B2", "2026-12-14"),
        notice("B3", "2026-12-15"),
        notice("B4", "2026-12-16"),
      ],
    };

    const result = liveNoticePanel(panel, "2026-12-13", 3);

    assert.equal(result.droppedCount, 1);
    assert.deepEqual(
      result.items.map((item) => item.bill_id),
      ["B2", "B3", "B4"],
    );
  });

  it("오늘 날짜를 모르면 빌드 값 그대로 돌려준다 (하이드레이션 첫 렌더)", () => {
    const panel = {
      items: [notice("B1", "2026-12-12"), notice("B2", "2026-12-16")],
      candidates: [notice("B1", "2026-12-12"), notice("B2", "2026-12-16")],
      totalOngoingCount: 2,
    };

    const result = liveNoticePanel(panel, null, 1);

    assert.equal(result.droppedCount, 0);
    assert.equal(result.totalOngoingCount, 2);
    assert.deepEqual(
      result.items.map((item) => item.ddayLabel),
      ["D-Day · 오늘 마감"],
    );
  });

  it("빌드 다음 날이면 어제 마감한 청원을 빼고 남은 동의 수를 그대로 계산한다", () => {
    const panel = {
      items: [
        petition("P1", "2026-12-12"),
        petition("P2", "2026-12-13", { agree_count: 45000, remainingAgrees: 5000 }),
        petition("P3", "2026-12-20"),
      ],
      asOf: "2026-12-12",
      totalOngoingCount: 3,
    };

    const result = livePetitionPanel(panel, "2026-12-13", 5);

    assert.equal(result.droppedCount, 1);
    assert.deepEqual(
      result.items.map((item) => [item.petit_id, item.remainingDaysLabel, item.remainingAgrees]),
      [
        ["P2", "오늘 마감", 5000],
        ["P3", "7일 남음", 49000],
      ],
    );
  });

  it("이미 성립이 끝난 청원(is_ongoing=false)은 후보에 있어도 진행 중으로 세지 않는다", () => {
    const panel = {
      items: [petition("P1", "2026-12-30", { is_ongoing: false })],
      candidates: [petition("P1", "2026-12-30", { is_ongoing: false })],
    };

    const result = livePetitionPanel(panel, "2026-12-13", 5);

    assert.equal(result.items.length, 0);
    assert.equal(result.droppedCount, 1);
  });

  it("liveDeadlineNote는 제외 건수와 기준일을 함께 적는다", () => {
    assert.equal(liveDeadlineNote(2, "2026-12-13"), "기간이 지난 2건 제외 · 기준일 2026.12.13 (KST)");
    assert.equal(liveDeadlineNote(0, "2026-12-13"), "기준일 2026.12.13 (KST)");
    assert.equal(liveDeadlineNote(0, null), "");
  });
});
