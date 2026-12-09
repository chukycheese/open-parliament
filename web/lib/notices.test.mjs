import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EMPTY_NOTICES_LABEL,
  buildOngoingNoticeItems,
  extractNoticeCommitteeOptions,
  filterNotices,
  formatNoticeDdayLabel,
  partitionNoticesByDate,
  sortOngoingNotices,
} from "./notices.mjs";

const SAMPLE_BILLS = [
  {
    bill_id: "PRC_001",
    bill_no: "2200001",
    bill_name: "국가시험 공정성 보호에 관한 법률안",
    proposer: "홍길동의원 등 10인",
    committee: "교육위원회",
    propose_date: "2026-11-20",
    one_line_summary: "국가시험 부정행위 처벌을 강화한다.",
  },
  {
    bill_id: "PRC_002",
    bill_no: "2200002",
    bill_name: "기후위기 대응 특별법안",
    proposer: "김영희의원 등 12인",
    committee: "환경노동위원회",
    propose_date: "2026-11-21",
    one_line_summary: "온실가스 감축 목표를 상향한다.",
  },
  {
    bill_id: "PRC_003",
    bill_no: "2200003",
    bill_name: "종료된 법안",
    proposer: "이철수의원 등 11인",
    committee: "법제사법위원회",
    propose_date: "2026-11-10",
    one_line_summary: "이미 예고가 종료된 법안이다.",
  },
  {
    bill_id: "PRC_004",
    bill_no: "2200004",
    bill_name: "마감일 미확인 법안",
    proposer: "박민수의원 등 10인",
    committee: null,
    propose_date: "2026-11-22",
    one_line_summary: "",
  },
];

const SAMPLE_NOTICES = {
  as_of: "2026-12-09",
  by_bill_id: {
    PRC_001: {
      bill_id: "PRC_001",
      bill_no: "2200001",
      status: "ongoing",
      start_date: "2026-12-01",
      end_date: "2026-12-12",
      link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_001",
    },
    PRC_002: {
      bill_id: "PRC_002",
      bill_no: "2200002",
      status: "ongoing",
      start_date: "2026-12-05",
      end_date: "2026-12-09",
      link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_002",
    },
    PRC_003: {
      bill_id: "PRC_003",
      bill_no: "2200003",
      status: "closed",
      start_date: "2026-11-20",
      end_date: "2026-12-01",
    },
    PRC_004: {
      bill_id: "PRC_004",
      bill_no: "2200004",
      status: "ongoing",
      start_date: "2026-12-09",
      end_date: null,
      link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_004",
    },
    PRC_999_UNMATCHED: {
      bill_id: "PRC_999_UNMATCHED",
      bill_no: "2299999",
      status: "ongoing",
      start_date: "2026-12-07",
      end_date: "2026-12-21",
      link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_999_UNMATCHED",
    },
  },
};

describe("notices helpers", () => {
  it("handles missing or empty legislative-notices payload gracefully", () => {
    assert.deepEqual(buildOngoingNoticeItems(null, SAMPLE_BILLS), []);
    assert.deepEqual(buildOngoingNoticeItems({}, SAMPLE_BILLS), []);
    assert.deepEqual(buildOngoingNoticeItems({ by_bill_id: {} }, SAMPLE_BILLS), []);
    assert.equal(EMPTY_NOTICES_LABEL, "진행 중인 입법예고 자료가 없습니다");
  });

  it("extracts only ongoing paired notices, sets static/dynamic href, and sorts by D-day ascending", () => {
    const staticIds = new Set(["PRC_002"]);
    const items = buildOngoingNoticeItems(SAMPLE_NOTICES, SAMPLE_BILLS, {
      staticIds,
      today: "2026-12-09",
    });

    assert.equal(items.length, 3);
    // PRC_002: D-0 (오늘 마감) -> PRC_001: D-3 -> PRC_004: end_date null last
    assert.deepEqual(
      items.map((x) => x.bill_id),
      ["PRC_002", "PRC_001", "PRC_004"],
    );

    assert.equal(items[0].s, 1);
    assert.equal(items[0].href, "/bills/PRC_002/");
    assert.equal(items[0].daysRemaining, 0);
    assert.equal(items[0].ddayLabel, "D-Day · 오늘 마감");
    assert.equal(
      items[0].link_url,
      "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_002",
    );

    assert.equal(items[1].s, 0);
    assert.equal(items[1].href, "/bills/view/?id=PRC_001");
    assert.equal(items[1].daysRemaining, 3);
    assert.equal(items[1].ddayLabel, "D-3 · 3일 남음");

    assert.equal(items[2].daysRemaining, null);
    assert.equal(items[2].ddayLabel, "기간 확인 중");
  });

  it("re-evaluates ongoing items against browser KST today and separates newly ended notices", () => {
    const items = buildOngoingNoticeItems(SAMPLE_NOTICES, SAMPLE_BILLS, {
      today: "2026-12-09",
    });
    assert.equal(items.length, 3);

    // 2026-12-10이면 2026-12-09 마감이었던 PRC_002는 종료로 분리된다.
    const next = partitionNoticesByDate(items, "2026-12-10");
    assert.deepEqual(
      next.ongoing.map((x) => x.bill_id),
      ["PRC_001", "PRC_004"],
    );
    assert.equal(next.ongoing[0].daysRemaining, 2);
    assert.equal(next.ongoing[0].ddayLabel, "D-2 · 2일 남음");

    assert.deepEqual(
      next.ended.map((x) => x.bill_id),
      ["PRC_002"],
    );
    assert.equal(next.ended[0].ended, true);
    assert.equal(next.ended[0].ddayLabel, "기간 종료");
  });

  it("extracts sorted committee options and filters by committee (including aliases) and search query", () => {
    const items = buildOngoingNoticeItems(SAMPLE_NOTICES, SAMPLE_BILLS, {
      today: "2026-12-09",
    });

    assert.deepEqual(extractNoticeCommitteeOptions(items), [
      "전체",
      "교육위원회",
      "환경노동위원회",
    ]);

    assert.deepEqual(
      filterNotices(items, { committee: "교육위원회" }).map((x) => x.bill_id),
      ["PRC_001"],
    );
    // 개편 후 위원회명 별칭도 일치한다.
    assert.deepEqual(
      filterNotices(items, { committee: "기후에너지환경노동위원회" }).map((x) => x.bill_id),
      ["PRC_002"],
    );

    assert.deepEqual(
      filterNotices(items, { query: "국가시험 홍길동" }).map((x) => x.bill_id),
      ["PRC_001"],
    );
    assert.deepEqual(
      filterNotices(items, { query: "2200004" }).map((x) => x.bill_id),
      ["PRC_004"],
    );
  });

  it("formats D-day labels and sorts deterministically", () => {
    assert.equal(formatNoticeDdayLabel(0, false), "D-Day · 오늘 마감");
    assert.equal(formatNoticeDdayLabel(5, false), "D-5 · 5일 남음");
    assert.equal(formatNoticeDdayLabel(2, true), "기간 종료");
    assert.equal(formatNoticeDdayLabel(null, false), "기간 확인 중");

    const sorted = sortOngoingNotices([
      { bill_id: "B", bill_name: "나", daysRemaining: 5, end_date: "2026-12-14" },
      { bill_id: "A", bill_name: "가", daysRemaining: 5, end_date: "2026-12-14" },
      { bill_id: "C", bill_name: "다", daysRemaining: null, end_date: null },
      { bill_id: "D", bill_name: "라", daysRemaining: 1, end_date: "2026-12-10" },
    ]);
    assert.deepEqual(
      sorted.map((x) => x.bill_id),
      ["D", "A", "B", "C"],
    );
  });
});
