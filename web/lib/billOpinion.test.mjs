import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBillOpinionContext,
  buildMemberProposalsReverseMap,
  buildOpinionDraft,
  diffIsoDays,
  evaluateLegislativeNotice,
  extractLeadProposerName,
  matchesCommittee,
  resolveCommitteeContact,
  resolveLeadProposerContact,
  summarizeVoteEvidence,
} from "./billOpinion.mjs";

describe("diffIsoDays", () => {
  it("computes exact UTC calendar day differences", () => {
    assert.equal(diffIsoDays("2026-12-18", "2026-12-09"), 9);
    assert.equal(diffIsoDays("2026-12-09", "2026-12-09"), 0);
    assert.equal(diffIsoDays("2026-12-06", "2026-12-09"), -3);
    assert.equal(diffIsoDays("invalid", "2026-12-09"), null);
  });
});

describe("evaluateLegislativeNotice", () => {
  const sampleBill = {
    bill_id: "PRC_TEST1",
    bill_no: "2223643",
    committee: "정무위원회",
    committee_dt: "2026-12-08",
  };
  const activeNotice = {
    bill_id: "PRC_TEST1",
    bill_no: "2223643",
    status: "ongoing",
    start_date: "2026-12-09",
    end_date: "2026-12-18",
    link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_TEST1",
  };

  it("returns ongoing state with accurate remaining days based on referenceDate", () => {
    const res = evaluateLegislativeNotice(activeNotice, sampleBill, "2026-12-09");
    assert.equal(res.state, "ongoing");
    assert.equal(res.daysRemaining, 9);
    assert.equal(res.showSubmissionGuide, true);
    assert.equal(res.linkUrl, activeNotice.link_url);

    const lastDay = evaluateLegislativeNotice(activeNotice, sampleBill, "2026-12-18");
    assert.equal(lastDay.state, "ongoing");
    assert.equal(lastDay.daysRemaining, 0);
  });

  it("transitions to closed when referenceDate passes end_date and hides submission guide", () => {
    const closedByDate = evaluateLegislativeNotice(activeNotice, sampleBill, "2026-12-19");
    assert.equal(closedByDate.state, "closed");
    assert.equal(closedByDate.endDate, "2026-12-18");
    assert.equal(closedByDate.showSubmissionGuide, false);
    assert.equal(closedByDate.linkUrl, null);

    const closedByStatus = evaluateLegislativeNotice(
      { ...activeNotice, status: "closed", start_date: null },
      sampleBill,
      "2026-12-09",
    );
    assert.equal(closedByStatus.state, "closed");
    assert.equal(closedByStatus.startDate, null);
    assert.equal(closedByStatus.showSubmissionGuide, false);
  });

  it("returns none state with accurate stage guidance when no notice exists", () => {
    const beforeCmt = evaluateLegislativeNotice(null, { bill_id: "PRC_A" }, "2026-12-09");
    assert.equal(beforeCmt.state, "none");
    assert.match(beforeCmt.stageGuide, /회부 전/);
    assert.equal(beforeCmt.showSubmissionGuide, false);

    const inCmt = evaluateLegislativeNotice(null, sampleBill, "2026-12-09");
    assert.equal(inCmt.state, "none");
    assert.match(inCmt.stageGuide, /정무위원회/);
  });
});

describe("matchesCommittee & resolveCommitteeContact", () => {
  const committeePayload = {
    source: { name: "국회입법예고 · 국회 위원회 포털", phone_url: "https://pal.assembly.go.kr/..." },
    as_of: "2026-12-09",
    committees: {
      정무위원회: { name: "정무위원회", phone: "02-6788-5116", phone_source_name: "정무위원회", homepage: "https://policy.na.go.kr" },
      재정경제기획위원회: { name: "재정경제기획위원회", phone: "02-6788-5144", phone_source_name: "기획재정위원회", homepage: "https://finance.na.go.kr" },
    },
  };

  it("resolves committee contacts including 22nd renamed committee aliases", () => {
    const res = resolveCommitteeContact(committeePayload, "재정경제기획위원회");
    assert.equal(res.phone, "02-6788-5144");
    assert.equal(res.phoneSourceName, "기획재정위원회");
    assert.equal(res.homepage, "https://finance.na.go.kr");
    assert.equal(res.membersHref, "/members/?committee=%EC%9E%AC%EC%A0%95%EA%B2%BD%EC%A0%9C%EA%B8%B0%ED%9A%8D%EC%9C%84%EC%9B%90%ED%9A%8C");
  });

  it("does not fabricate phone for unmapped special committees", () => {
    const special = resolveCommitteeContact(committeePayload, "기후위기 특별위원회");
    assert.equal(special.phone, null);
    assert.equal(special.homepage, null);
    assert.ok(special.membersHref.includes("committee="));
  });

  it("matches member cmits symmetrically across renamed committees", () => {
    assert.equal(matchesCommittee("교육위원회, 예산결산특별위원회", "교육위원회"), true);
    assert.equal(matchesCommittee("재정경제기획위원회", "기획재정위원회"), true);
    assert.equal(matchesCommittee("기획재정위원회", "재정경제기획위원회"), true);
    assert.equal(matchesCommittee("교육위원회", "정무위원회"), false);
  });
});

describe("resolveLeadProposerContact", () => {
  const memberContacts = {
    source: { name: "열린국회정보 Open API" },
    as_of: "2026-12-09",
    members: {
      M1: { mona_cd: "M1", hg_nm: "이강일", tel: "02-784-1111", email: "lee@na.go.kr", office: "의원회관 101호" },
      M2: { mona_cd: "M2", hg_nm: "박지원", tel: "02-784-2222" },
      M3: { mona_cd: "M3", hg_nm: "박지원", tel: "02-784-3333" },
    },
  };
  const members = [
    { mona_cd: "M1", hg_nm: "이강일", poly_nm: "더불어민주당" },
    { mona_cd: "M2", hg_nm: "박지원", poly_nm: "더불어민주당" },
    { mona_cd: "M3", hg_nm: "박지원", poly_nm: "조국혁신당" },
    { mona_cd: "M4", hg_nm: "이탈자", poly_nm: "무소속", status: "이탈" },
  ];

  it("extracts lead proposer name safely without touching government/chair proposals", () => {
    assert.equal(extractLeadProposerName("이강일의원 등 13인"), "이강일");
    assert.equal(extractLeadProposerName("이강일 의원 등 13인"), "이강일");
    assert.equal(extractLeadProposerName("정부"), null);
    assert.equal(extractLeadProposerName("정무위원장"), null);
  });

  it("links explicit lead_proposer or unique name, but refuses to guess homonyms", () => {
    const resolved = resolveLeadProposerContact(
      { bill_id: "B1", proposer: "이강일의원 등 13인" },
      { memberContacts, members },
    );
    assert.equal(resolved.monaCd, "M1");
    assert.equal(resolved.tel, "02-784-1111");
    assert.equal(resolved.hasContacts, true);

    const homonymWithoutId = resolveLeadProposerContact(
      { bill_id: "B2", proposer: "박지원의원 등 10인" },
      { memberContacts, members },
    );
    assert.equal(homonymWithoutId.monaCd, null);
    assert.equal(homonymWithoutId.hasContacts, false);

    const homonymWithId = resolveLeadProposerContact(
      { bill_id: "B2", proposer: "박지원의원 등 10인", lead_proposer: { mona_cd: "M3", hg_nm: "박지원" } },
      { memberContacts, members },
    );
    assert.equal(homonymWithId.monaCd, "M3");
    assert.equal(homonymWithId.tel, "02-784-3333");

    const departed = resolveLeadProposerContact(
      { bill_id: "B3", proposer: "이탈자의원 등 10인", lead_proposer: { mona_cd: "M4", hg_nm: "이탈자" } },
      { memberContacts, members },
    );
    assert.equal(departed.monaCd, "M4");
    assert.equal(departed.hasContacts, false);
    assert.match(departed.fallbackUrl, /assembly\.go\.kr/);
  });
});

describe("buildBillOpinionContext & buildOpinionDraft", () => {
  it("builds full context and includes vote summary + user text in draft", () => {
    const reverse = buildMemberProposalsReverseMap({ M1: ["PRC_1"] });
    const ctx = buildBillOpinionContext(
      {
        bill_id: "PRC_1",
        bill_no: "2223000",
        bill_name: "테스트법 일부개정법률안",
        proposer: "이강일의원 등 10인",
        propose_date: "2026-12-01",
        committee: "정무위원회",
      },
      {
        noticesPayload: {
          as_of: "2026-12-09",
          by_bill_id: {
            PRC_1: {
              bill_id: "PRC_1",
              bill_no: "2223000",
              status: "ongoing",
              start_date: "2026-12-05",
              end_date: "2026-12-15",
              link_url: "https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/view.do?lgsltPaId=PRC_1",
            },
          },
          by_bill_no: { "2223000": "PRC_1" },
        },
        memberProposalsReverse: reverse,
        votes: [
          { bill_id: "PRC_1", yes_cnt: 180, no_cnt: 10, abstain_cnt: 5, total_cnt: 195, vote_date: "2026-12-08" },
        ],
      },
      "2026-12-09",
    );

    assert.equal(ctx.notice.state, "ongoing");
    assert.equal(ctx.notice.daysRemaining, 6);
    assert.equal(ctx.proposer.monaCd, "M1");
    assert.equal(ctx.proposer.displayProposer, "이강일 의원 등 10인");
    assert.equal(ctx.voteSummary.yes, 180);

    const draft = buildOpinionDraft({
      bill: {
        bill_name: "테스트법 일부개정법률안",
        bill_no: "2223000",
        proposer: "이강일의원 등 10인",
        propose_date: "2026-12-01",
        committee: "정무위원회",
      },
      stance: "반대",
      userOpinion: "소상공인 부담이 커집니다.",
      authorName: "김시민",
      voteSummary: ctx.voteSummary,
      statusLabel: "계류",
    });

    assert.match(draft.subject, /반대/);
    assert.match(draft.subject, /2223000/);
    assert.match(draft.body, /찬성 180 · 반대 10 · 기권 5/);
    assert.match(draft.body, /이강일 의원 등 10인/);
    assert.match(draft.body, /소상공인 부담이 커집니다\./);
    assert.match(draft.body, /김시민/);
  });

  it("summarizes vote from reflected alternative when direct vote is absent", () => {
    const summary = summarizeVoteEvidence(
      { bill_id: "PRC_ORIG" },
      [{ bill_id: "PRC_ALT", yes_cnt: 200, no_cnt: 0, abstain_cnt: 2, total_cnt: 202, proc_dt: "2026-11-30" }],
      { reflectedIn: { alt_bill_id: "PRC_ALT" } },
    );
    assert.equal(summary.isAlternativeVote, true);
    assert.equal(summary.yes, 200);
  });
});
