import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  BOOKMARK_KEY,
  bookmarkCount,
  isBillBookmarked,
  normalizeBookmarks,
  readBookmarks,
  removeBillBookmark,
  toBookmarkEntry,
  toggleBillBookmark,
  toggleKeywordBookmark,
  toggleMemberBookmark,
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

test("normalizeBookmarks: bills 없는 기존 저장분도 의원·키워드를 보존한다", () => {
  const legacy = {
    members: [{ mona_cd: "M1", hg_nm: "홍길동", poly_nm: "더불어민주당" }],
    keywords: [{ q: "노동" }],
  };
  const result = normalizeBookmarks(legacy);
  assert.equal(result.members.length, 1);
  assert.equal(result.keywords.length, 1);
  assert.deepEqual(result.bills, []);
});

test("normalizeBookmarks: 법안 중복은 첫 항목만 남기고 bill_id 없는 항목은 버린다", () => {
  const result = normalizeBookmarks({
    bills: [
      { bill_id: "B1", bill_name: "가", s: 1 },
      { bill_id: "B1", bill_name: "나" },
      { bill_name: "id 없음" },
      null,
    ],
  });
  assert.equal(result.bills.length, 1);
  assert.equal(result.bills[0].bill_name, "가");
  assert.equal(result.bills[0].s, 1);
});

test("normalizeBookmarks: 깨진 JSON 문자열은 빈 북마크", () => {
  const result = normalizeBookmarks("{not json");
  assert.deepEqual(result, { members: [], keywords: [], bills: [] });
});

test("toBookmarkEntry: staticDetail 이면 s=1, 아니면 0", () => {
  assert.equal(toBookmarkEntry({ bill_id: "B1" }, { staticDetail: true }).s, 1);
  assert.equal(toBookmarkEntry({ bill_id: "B1" }).s, 0);
  assert.equal(toBookmarkEntry({ bill_id: "B1", s: 1 }).s, 1);
  assert.equal(toBookmarkEntry(null), null);
});

test("법안 저장/해제가 의원·키워드 저장분을 건드리지 않는다", () => {
  toggleMemberBookmark({ mona_cd: "M1", hg_nm: "홍길동", poly_nm: "더불어민주당" });
  toggleKeywordBookmark("노동");
  const bill = { bill_id: "B1", bill_name: "노동조합법 개정안", s: 1 };

  assert.equal(toggleBillBookmark(bill), true);
  let stored = readBookmarks();
  assert.equal(stored.members.length, 1);
  assert.equal(stored.keywords.length, 1);
  assert.equal(stored.bills.length, 1);
  assert.equal(isBillBookmarked(stored, "B1"), true);
  assert.equal(bookmarkCount(stored), 3);

  assert.equal(toggleBillBookmark(bill), false);
  stored = readBookmarks();
  assert.equal(stored.members.length, 1);
  assert.equal(stored.keywords.length, 1);
  assert.equal(stored.bills.length, 0);
});

test("removeBillBookmark: 해당 법안만 지운다", () => {
  toggleBillBookmark({ bill_id: "B1", bill_name: "가" });
  toggleBillBookmark({ bill_id: "B2", bill_name: "나" });
  removeBillBookmark("B1");
  const stored = readBookmarks();
  assert.deepEqual(
    stored.bills.map((b) => b.bill_id),
    ["B2"],
  );
});

test("readBookmarks: v1 키에 저장된 법안 스냅샷을 읽는다", () => {
  writeBookmarks({
    bills: [
      {
        bill_id: "B1",
        bill_name: "인공지능 기본법",
        proposer: "홍길동의원 등 10인",
        propose_date: "2026-10-01",
        one_line_summary: "AI 안전성 강화",
        s: 1,
      },
    ],
  });
  const stored = readBookmarks();
  assert.equal(window.localStorage.getItem(BOOKMARK_KEY) !== null, true);
  assert.equal(stored.bills[0].bill_id, "B1");
  assert.equal(stored.bills[0].one_line_summary, "AI 안전성 강화");
  assert.equal(stored.bills[0].saved_proc_result, "");
  assert.equal(stored.bills[0].saved_notice_state, "");
  assert.equal(stored.bills[0].saved_has_alt, false);
});

test("toBookmarkEntry: noticeState 와 hasAlt 옵션을 스냅샷에 저장한다", () => {
  const entry = toBookmarkEntry(
    { bill_id: "B2", bill_name: "테스트법", proc_result: "" },
    { staticDetail: true, noticeState: "ongoing", hasAlt: false },
  );
  assert.equal(entry.s, 1);
  assert.equal(entry.saved_proc_result, "");
  assert.equal(entry.saved_notice_state, "ongoing");
  assert.equal(entry.saved_has_alt, false);
});
