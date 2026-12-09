import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  acknowledgeBillChanges,
  buildOngoingNoticesIndex,
  detectBillChanges,
  matchDistrictMembers,
} from "./bookmarkChanges.mjs";
import {
  normalizeBookmarks,
  readBookmarks,
  toggleBillBookmark,
  writeBookmarks,
} from "./bookmarks.js";

function installWindow() {
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
  };
  return store;
}

beforeEach(() => {
  installWindow();
});

test("legacy bookmark entries default saved_* snapshot fields gracefully from proc_result", () => {
  const normalized = normalizeBookmarks({
    bills: [
      { bill_id: "B1", bill_name: "계류 법안", proc_result: "" },
      { bill_id: "B2", bill_name: "대안 법안", proc_result: "대안반영폐기" },
    ],
  });
  assert.equal(normalized.bills[0].saved_proc_result, "");
  assert.equal(normalized.bills[0].saved_notice_state, "");
  assert.equal(normalized.bills[0].saved_has_alt, false);

  assert.equal(normalized.bills[1].saved_proc_result, "대안반영폐기");
  assert.equal(normalized.bills[1].saved_has_alt, true);

  // 기존 대안반영폐기 북마크는 대안 인덱스와 비교해도 중복 변동 배지가 뜨지 않는다.
  const badges = detectBillChanges(
    normalized.bills[1],
    { bill_id: "B2", proc_result: "대안반영폐기" },
    null,
    true,
  );
  assert.deepEqual(badges, []);
});

test("detectBillChanges detects processing status transition accurately", () => {
  const bookmark = {
    bill_id: "B1",
    proc_result: "",
    saved_proc_result: "",
    saved_notice_state: "none",
    saved_has_alt: false,
  };
  const badges = detectBillChanges(
    bookmark,
    { bill_id: "B1", proc_result: "원안가결" },
    null,
    false,
  );
  assert.equal(badges.length, 1);
  assert.equal(badges[0].type, "status");
  assert.equal(badges[0].label, "처리 상태 변경: 심사 중 → 원안가결");
  assert.equal(badges[0].tone, "status-passed");
});

test("detectBillChanges detects ongoing notice start, end, and committee alternative", () => {
  const bookmark = {
    bill_id: "B1",
    proc_result: "",
    saved_proc_result: "",
    saved_notice_state: "none",
    saved_has_alt: false,
  };
  const badges = detectBillChanges(
    bookmark,
    { bill_id: "B1", proc_result: "대안반영폐기" },
    { bill_no: "2223000", start_date: "2026-12-01", end_date: "2026-12-15" },
    true,
  );
  assert.deepEqual(
    badges.map((b) => b.type),
    ["status", "notice", "alternative"],
  );
  assert.equal(badges[1].label, "입법예고 진행 중");
  assert.equal(badges[1].detail, "~2026.12.15");
  assert.equal(badges[2].label, "위원회 대안 반영");

  // 입법예고가 진행 중이던 저장본이 종료된 경우
  const endedBadges = detectBillChanges(
    { ...bookmark, saved_notice_state: "ongoing" },
    { bill_id: "B1", proc_result: "" },
    null,
    false,
  );
  assert.equal(endedBadges.length, 1);
  assert.equal(endedBadges[0].type, "notice_ended");
  assert.equal(endedBadges[0].label, "입법예고 종료");
});

test("acknowledgeBillChanges refreshes baseline snapshot and clears change badges", () => {
  toggleBillBookmark(
    { bill_id: "B1", bill_name: "테스트법", proc_result: "", proc_dt: "" },
    { noticeState: "none", hasAlt: false },
  );

  const latestBill = {
    bill_id: "B1",
    proc_result: "대안반영폐기",
    proc_dt: "2026-12-09",
    committee: "정무위원회",
  };
  const latestNotice = {
    bill_no: "2223000",
    start_date: "2026-12-01",
    end_date: "2026-12-15",
  };

  const before = readBookmarks().bills[0];
  assert.equal(detectBillChanges(before, latestBill, latestNotice, true).length, 3);

  const updated = acknowledgeBillChanges("B1", {
    latestBill,
    latestNotice,
    hasAlt: true,
  });
  assert.equal(updated.saved_proc_result, "대안반영폐기");
  assert.equal(updated.saved_notice_state, "ongoing");
  assert.equal(updated.saved_has_alt, true);

  const after = readBookmarks().bills[0];
  assert.deepEqual(detectBillChanges(after, latestBill, latestNotice, true), []);
});

test("buildOngoingNoticesIndex keeps only active ongoing notices without closed bloat", () => {
  const index = buildOngoingNoticesIndex({
    as_of: "2026-12-09",
    by_bill_id: {
      B_ONGOING: {
        bill_id: "B_ONGOING",
        bill_no: "2223529",
        status: "ongoing",
        start_date: "2026-12-07",
        end_date: "2026-12-21",
        link_url: "https://example.com",
      },
      B_EXPIRED: {
        bill_id: "B_EXPIRED",
        bill_no: "2223001",
        status: "ongoing",
        start_date: "2026-11-01",
        end_date: "2026-12-08",
      },
      B_CLOSED: {
        bill_id: "B_CLOSED",
        bill_no: "2221000",
        status: "closed",
        start_date: "2026-10-01",
        end_date: "2026-10-15",
      },
    },
  });

  assert.equal(index.as_of, "2026-12-09");
  assert.deepEqual(Object.keys(index.by_bill_id), ["B_ONGOING"]);
  assert.deepEqual(index.by_bill_id.B_ONGOING, {
    bill_no: "2223529",
    start_date: "2026-12-07",
    end_date: "2026-12-21",
  });
});

test("matchDistrictMembers resolves unique members and refuses to guess ambiguous homonyms", () => {
  const membersIndex = [
    { id: "M1", name: "이강일", party: "더불어민주당", district: "충북 청주시상당구" },
    { id: "M2", name: "박지원", party: "더불어민주당", district: "전남 해남군완도군진도군" },
    { id: "M3", name: "박지원", party: "조국혁신당", district: "비례대표" },
  ];
  const matched = matchDistrictMembers(
    {
      sido: "전남",
      district: "전남 해남군완도군진도군",
      label: "해남군완도군진도군",
      members: ["이강일", "박지원"],
    },
    membersIndex,
  );
  assert.equal(matched[0].member.id, "M1");
  assert.equal(matched[1].member.id, "M2");

  const ambiguous = matchDistrictMembers(
    { sido: "서울", district: "서울 강남구갑", label: "강남구갑", members: ["박지원"] },
    membersIndex,
  );
  assert.equal(ambiguous[0].member, null);
});
