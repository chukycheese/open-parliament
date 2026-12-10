import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  SECRET_VOTES_FALLBACK_NOTE,
  buildSecretVotesFeed,
  buildTallyChips,
  collectSecretVotesProblems,
  formatSecretVoteDate,
  formatSecretVoteTimestamp,
  formatVoteBreakdown,
  formatVoteParticipation,
  loadSecretVotes,
  normalizeSecretVote,
  sortSecretVotes,
} from "./secretVotes.mjs";

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_DATA_FILE = path.join(WEB_DIR, "data", "secret-votes.json");

const SAMPLE = {
  id: "jo-heedae-impeachment-2026-12-10",
  title: "대법원장(조희대) 탄핵소추안",
  date: "2026-12-10",
  declared_at: "2026-12-10 18:01",
  vote_type: "무기명 투표",
  result: "가결",
  quorum_note: "재적 과반(150명) 찬성으로 가결",
  counts: {
    total_members: 299,
    voted: 180,
    yes: 169,
    no: 4,
    abstain: 3,
    invalid: 4,
  },
  party_notes: "국민의힘 전원 불참",
  aftermath: "직무 정지, 헌재 심판 개시",
  source_label: "연합뉴스",
  source_url: "https://www.yna.co.kr/view/AKR20261210177200001",
};

function writeTempJson(payload) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "secret-votes-"));
  const file = path.join(dir, "secret-votes.json");
  fs.writeFileSync(file, JSON.stringify(payload), "utf8");
  return file;
}

describe("secretVotes 표기", () => {
  it("날짜와 시각을 화면 표기로 바꾼다", () => {
    assert.equal(formatSecretVoteDate("2026-12-10"), "2026.12.10");
    assert.equal(formatSecretVoteDate("2026-12-10 18:01"), "2026.12.10");
    assert.equal(formatSecretVoteTimestamp("2026-12-10 18:01"), "2026.12.10 18:01");
    assert.equal(formatSecretVoteTimestamp("2026-12-10"), "2026.12.10");
    assert.equal(formatSecretVoteDate(null), null);
  });

  it("집계를 찬성·반대·기권·무효 순서로 만든다", () => {
    assert.equal(
      formatVoteBreakdown(SAMPLE.counts),
      "찬성 169 · 반대 4 · 기권 3 · 무효 4",
    );
  });

  it("참석 현황에 투표·재적을 함께 보여준다", () => {
    assert.equal(formatVoteParticipation(SAMPLE.counts), "투표 180 / 재적 299");
  });

  it("집계가 없으면 0이 아니라 –로 표시한다", () => {
    assert.equal(formatVoteBreakdown({}), "찬성 – · 반대 – · 기권 – · 무효 –");
  });

  it("chip 목록은 기존 vote-chip 색상 클래스를 그대로 쓴다", () => {
    const chips = buildTallyChips(SAMPLE.counts);
    assert.deepEqual(
      chips.map((chip) => [chip.label, chip.value, chip.className]),
      [
        ["찬성", 169, "vote-yes"],
        ["반대", 4, "vote-no"],
        ["기권", 3, "vote-abstain"],
        ["무효", 4, "vote-invalid"],
      ],
    );
  });
});

describe("secretVotes 항목 정리", () => {
  it("화면용 필드를 모두 채운다", () => {
    const vote = normalizeSecretVote(SAMPLE);
    assert.equal(vote.id, SAMPLE.id);
    assert.equal(vote.dateLabel, "2026.12.10");
    assert.equal(vote.declaredLabel, "2026.12.10 18:01");
    assert.equal(vote.breakdownLabel, "찬성 169 · 반대 4 · 기권 3 · 무효 4");
    assert.equal(vote.participationLabel, "투표 180 / 재적 299");
    assert.equal(vote.sourceUrl, SAMPLE.source_url);
    assert.equal(vote.counts.yes, 169);
  });

  it("id·제목·날짜가 없으면 항목을 버린다", () => {
    assert.equal(normalizeSecretVote({ ...SAMPLE, id: "" }), null);
    assert.equal(normalizeSecretVote({ ...SAMPLE, title: "  " }), null);
    assert.equal(normalizeSecretVote({ ...SAMPLE, date: undefined }), null);
    assert.equal(normalizeSecretVote(null), null);
  });

  it("최신 표결이 위로 온다", () => {
    const sorted = sortSecretVotes([
      { date: "2026-12-01", declaredAt: "2026-12-01 12:00" },
      { date: "2026-12-10", declaredAt: "2026-12-10 18:01" },
      { date: "2026-12-10", declaredAt: "2026-12-10 14:00" },
    ]);
    assert.deepEqual(
      sorted.map((vote) => vote.declaredAt),
      ["2026-12-10 18:01", "2026-12-10 14:00", "2026-12-01 12:00"],
    );
  });
});

describe("secretVotes 스키마 검증", () => {
  it("정상 항목은 문제가 없다", () => {
    assert.deepEqual(collectSecretVotesProblems([SAMPLE]), []);
  });

  it("필수 필드가 빠지면 알려준다", () => {
    const { title, ...rest } = SAMPLE;
    const problems = collectSecretVotesProblems([rest]);
    assert.ok(problems.some((problem) => problem.includes("title")));
  });

  it("집계 합이 투표 수와 다르면 알려준다", () => {
    const problems = collectSecretVotesProblems([
      { ...SAMPLE, counts: { ...SAMPLE.counts, yes: 160 } },
    ]);
    assert.ok(problems.some((problem) => problem.includes("찬성+반대+기권+무효")));
  });

  it("투표 수가 재적보다 많으면 알려준다", () => {
    const problems = collectSecretVotesProblems([
      { ...SAMPLE, counts: { ...SAMPLE.counts, voted: 300 } },
    ]);
    assert.ok(problems.some((problem) => problem.includes("재적")));
  });

  it("id가 중복되면 알려준다", () => {
    const problems = collectSecretVotesProblems([SAMPLE, SAMPLE]);
    assert.ok(problems.some((problem) => problem.includes("중복")));
  });

  it("출처 주소가 http(s)가 아니면 알려준다", () => {
    const problems = collectSecretVotesProblems([
      { ...SAMPLE, source_url: "www.yna.co.kr/view/1" },
    ]);
    assert.ok(problems.some((problem) => problem.includes("source_url")));
  });

  it("date·declared_at 형식을 검사한다", () => {
    const problems = collectSecretVotesProblems([
      { ...SAMPLE, date: "2026.12.10", declared_at: "18:01" },
    ]);
    assert.ok(problems.some((problem) => problem.includes(".date")));
    assert.ok(problems.some((problem) => problem.includes(".declared_at")));
  });
});

describe("secretVotes 로더", () => {
  it("파일을 읽어 정렬된 피드를 만든다", () => {
    const file = writeTempJson({ note: "안내", items: [SAMPLE] });
    const feed = loadSecretVotes(file);
    assert.equal(feed.note, "안내");
    assert.equal(feed.items.length, 1);
    assert.equal(feed.items[0].declaredLabel, "2026.12.10 18:01");
    assert.deepEqual(feed.problems, []);
  });

  it("updated_at을 화면 표기로도 준다", () => {
    const file = writeTempJson({ updated_at: "2026-12-10", items: [SAMPLE] });
    const feed = loadSecretVotes(file);
    assert.equal(feed.updatedAt, "2026-12-10");
    assert.equal(feed.updatedLabel, "2026.12.10");
  });

  it("파일이 없으면 빈 피드와 기본 안내 문구를 돌려준다", () => {
    const feed = loadSecretVotes(path.join(os.tmpdir(), "없는-파일-secret-votes.json"));
    assert.deepEqual(feed.items, []);
    assert.deepEqual(feed.problems, []);
    assert.equal(feed.note, SECRET_VOTES_FALLBACK_NOTE);
    assert.equal(feed.updatedLabel, null);
  });

  it("항목 배열만 있는 파일도 받는다", () => {
    const feed = buildSecretVotesFeed([SAMPLE]);
    assert.equal(feed.items.length, 1);
    assert.equal(feed.note, SECRET_VOTES_FALLBACK_NOTE);
  });
});

describe("저장소의 web/data/secret-votes.json", () => {
  it("스키마 검증을 통과한다", () => {
    const feed = loadSecretVotes(REPO_DATA_FILE);
    assert.deepEqual(feed.problems, []);
    assert.ok(feed.items.length >= 1);
    assert.equal(feed.updatedLabel, "2026.12.10");
  });

  it("조희대 대법원장 탄핵소추안 표결을 담고 있다", () => {
    const feed = loadSecretVotes(REPO_DATA_FILE);
    const vote = feed.items.find(
      (item) => item.id === "jo-heedae-impeachment-2026-12-10",
    );
    assert.ok(vote, "조희대 탄핵소추안 항목이 없습니다");
    assert.equal(vote.title, "대법원장(조희대) 탄핵소추안");
    assert.equal(vote.date, "2026-12-10");
    assert.equal(vote.declaredLabel, "2026.12.10 18:01");
    assert.equal(vote.voteType, "무기명 투표");
    assert.equal(vote.result, "가결");
    assert.deepEqual(vote.counts, {
      total_members: 299,
      voted: 180,
      yes: 169,
      no: 4,
      abstain: 3,
      invalid: 4,
    });
    assert.equal(vote.breakdownLabel, "찬성 169 · 반대 4 · 기권 3 · 무효 4");
    assert.equal(vote.participationLabel, "투표 180 / 재적 299");
    assert.equal(vote.sourceLabel, "연합뉴스");
    assert.match(vote.sourceUrl, /^https:\/\/www\.yna\.co\.kr\/view\//);
    assert.ok(vote.partyNotes.includes("국민의힘"));
    assert.ok(vote.aftermath.includes("천대엽"));
    assert.ok(vote.quorumNote.includes("150"));
  });
});
