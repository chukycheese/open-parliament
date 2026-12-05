import test from "node:test";
import assert from "node:assert/strict";
import {
  CAST_VOTES,
  MIN_MEMBER_SAMPLE,
  buildVoteParticipation,
  isThinSample,
  participationOf,
  rateOf,
  sampleNote,
} from "./voteParticipation.mjs";

const member = (over) => {
  const base = {
    mona_cd: over.mona_cd,
    hg_nm: over.hg_nm ?? over.mona_cd,
    poly_nm: over.poly_nm ?? "테스트당",
    orig_nm: over.orig_nm ?? "비례대표",
    status: over.status ?? "재직",
    vote_counts: over.vote_counts ?? { 찬성: 0, 반대: 0, 기권: 0, 불참: 0 },
  };
  if (over.vote_total !== undefined) base.vote_total = over.vote_total;
  if (over.vote_participation !== undefined) base.vote_participation = over.vote_participation;
  return base;
};

test("CAST_VOTES는 찬성·반대·기권만 센다", () => {
  assert.deepEqual([...CAST_VOTES], ["찬성", "반대", "기권"]);
});

test("rateOf는 소수 1자리로 반올림하고 분모 0이면 null", () => {
  assert.equal(rateOf(59, 60), 98.3);
  assert.equal(rateOf(1, 3), 33.3);
  assert.equal(rateOf(0, 0), null);
  assert.equal(rateOf(5, 5), 100);
});

test("participationOf: 불참은 참여에서 빼고 분모에는 넣는다", () => {
  const p = participationOf(
    member({ mona_cd: "A", vote_counts: { 찬성: 50, 반대: 3, 기권: 2, 불참: 5 }, vote_total: 60 }),
  );
  assert.deepEqual(p, { total: 60, cast: 55, absent: 5, rate: 91.7 });
});

test("participationOf: vote_total이 없으면 결과 합계로 분모를 만든다", () => {
  const p = participationOf(member({ mona_cd: "B", vote_counts: { 찬성: 8, 반대: 1, 기권: 1, 불참: 10 } }));
  assert.equal(p.total, 20);
  assert.equal(p.cast, 10);
  assert.equal(p.rate, 50);
});

test("participationOf: 새 export의 vote_participation을 우선 쓴다", () => {
  const p = participationOf(
    member({
      mona_cd: "C",
      vote_counts: { 찬성: 1, 반대: 0, 기권: 0, 불참: 0 },
      vote_total: 1,
      vote_participation: { total: 60, cast: 48, absent: 12, rate: 80 },
    }),
  );
  assert.deepEqual(p, { total: 60, cast: 48, absent: 12, rate: 80 });
});

test("participationOf: 표결 집계가 없는 의원은 null", () => {
  assert.equal(participationOf({ mona_cd: "D", hg_nm: "무자료" }), null);
  assert.equal(participationOf(null), null);
});

test("participationOf: 대상 표결이 0건이면 rate는 null", () => {
  const p = participationOf(member({ mona_cd: "E" }));
  assert.deepEqual(p, { total: 0, cast: 0, absent: 0, rate: null });
});

test("isThinSample은 최소 표본 미만을 걸러 낸다", () => {
  assert.equal(isThinSample({ total: MIN_MEMBER_SAMPLE - 1, cast: 3, absent: 0 }), true);
  assert.equal(isThinSample({ total: MIN_MEMBER_SAMPLE, cast: 3, absent: 0 }), false);
  assert.equal(isThinSample(null), true);
});

test("buildVoteParticipation: 전체·정당·랭킹을 표 수 합계 기준으로 집계한다", () => {
  const members = [
    member({ mona_cd: "A1", hg_nm: "가", poly_nm: "가당", vote_counts: { 찬성: 18, 반대: 1, 기권: 1, 불참: 0 }, vote_total: 20 }),
    member({ mona_cd: "A2", hg_nm: "나", poly_nm: "가당", vote_counts: { 찬성: 10, 반대: 0, 기권: 0, 불참: 10 }, vote_total: 20 }),
    member({ mona_cd: "B1", hg_nm: "다", poly_nm: "나당", vote_counts: { 찬성: 5, 반대: 0, 기권: 0, 불참: 15 }, vote_total: 20 }),
  ];
  const out = buildVoteParticipation(members, { sampleVotes: 20 });

  assert.equal(out.available, true);
  assert.equal(out.memberTotal, 3);
  assert.deepEqual(out.overall, { cast: 35, absent: 25, total: 60, rate: 58.3 });

  const ga = out.parties.find((p) => p.name === "가당");
  assert.deepEqual(ga, { name: "가당", members: 2, cast: 30, absent: 10, total: 40, rate: 75 });
  assert.equal(out.parties[0].name, "가당"); // 의원 수 많은 정당이 먼저

  assert.equal(out.absentTop[0].id, "B1"); // 불참 15
  assert.equal(out.absentTop[1].id, "A2"); // 불참 10
  assert.equal(out.absentTop.length, 2); // 불참 0인 A1은 빠진다
  assert.equal(out.presentFullCount, 1);
});

test("buildVoteParticipation: 최소 표본 미만 의원은 랭킹에서 빼고 thinSample로 센다", () => {
  const members = [
    member({ mona_cd: "A", vote_counts: { 찬성: 40, 반대: 0, 기권: 0, 불참: 0 }, vote_total: 40 }),
    member({ mona_cd: "B", vote_counts: { 찬성: 1, 반대: 0, 기권: 0, 불참: 4 }, vote_total: 5 }),
  ];
  const out = buildVoteParticipation(members, { sampleVotes: 40, minSample: 20 });
  assert.equal(out.memberTotal, 2);
  assert.equal(out.thinSample, 1);
  assert.deepEqual(out.absentTop, []); // 불참 0건은 랭킹에 올리지 않는다
  assert.deepEqual(out.presentTop.map((r) => r.id), ["A"]);
  // 랭킹에서 빠져도 의원별 값은 남는다 (의원 상세에서 '표본 부족'으로 표시)
  assert.equal(out.members.B.rate, 20);
});

test("buildVoteParticipation: 이탈 의원은 랭킹·정당 평균에서 제외하되 명단에는 남긴다", () => {
  const members = [
    member({ mona_cd: "A", vote_counts: { 찬성: 20, 반대: 0, 기권: 0, 불참: 0 }, vote_total: 20 }),
    member({ mona_cd: "Z", status: "이탈", vote_counts: { 찬성: 1, 반대: 0, 기권: 0, 불참: 0 }, vote_total: 3 }),
  ];
  const out = buildVoteParticipation(members, { sampleVotes: 20 });
  assert.equal(out.memberTotal, 1);
  assert.equal(out.members.Z.total, 3);
  assert.equal(out.parties.reduce((sum, p) => sum + p.members, 0), 1);
});

test("buildVoteParticipation: 표결이 없으면 available:false와 안내 문구", () => {
  const out = buildVoteParticipation([member({ mona_cd: "A" })], { sampleVotes: 0 });
  assert.equal(out.available, false);
  assert.match(out.reason, /표결/);
  assert.equal(out.overall.rate, null);
});

test("buildVoteParticipation: 표본이 LOW_COVERAGE_VOTES 미만이면 low_coverage", () => {
  const members = [member({ mona_cd: "A", vote_counts: { 찬성: 5, 반대: 0, 기권: 0, 불참: 0 }, vote_total: 5 })];
  assert.equal(buildVoteParticipation(members, { sampleVotes: 5 }).lowCoverage, true);
  assert.equal(buildVoteParticipation(members, { sampleVotes: 60 }).lowCoverage, false);
});

test("sampleNote는 표본 건수와 수집 범위 한계를 문구에 담는다", () => {
  const out = buildVoteParticipation(
    [member({ mona_cd: "A", vote_counts: { 찬성: 20, 반대: 0, 기권: 0, 불참: 0 }, vote_total: 20 })],
    { sampleVotes: 20 },
  );
  const note = sampleNote(out);
  assert.match(note, /20건/);
  assert.match(note, /표결/);
  assert.match(note, /정부 제출/);
});
