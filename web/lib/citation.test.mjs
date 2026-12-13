import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalUrl,
  formatBillCitation,
  formatMemberCitation,
  formatPetitionCitation,
  formatVoteCitation,
} from "./citation.mjs";

test("canonicalUrl joins SITE_URL cleanly", () => {
  assert.equal(
    canonicalUrl("/votes/PRC_1/"),
    "https://open-parliament.inkstone.workers.dev/votes/PRC_1/",
  );
  assert.equal(
    canonicalUrl("members/M1/"),
    "https://open-parliament.inkstone.workers.dev/members/M1/",
  );
});

test("formatBillCitation formats factual bill summary and canonical URL", () => {
  const staticText = formatBillCitation(
    {
      bill_id: "PRC_ABC",
      bill_no: "2220001",
      bill_name: "개인정보 보호법 일부개정법률안",
      propose_date: "2026-10-12",
      proposer: "홍길동의원 등 10인",
      committee: "정무위원회",
      proc_result: "원안가결",
      proc_dt: "2026-12-01",
    },
    { staticDetail: true },
  );
  assert.match(staticText, /\[법안\] 개인정보 보호법 일부개정법률안 \(의안번호 2220001\)/);
  assert.match(staticText, /2026\.10\.12 발의/);
  assert.match(staticText, /홍길동 의원 등 10인/);
  assert.match(staticText, /소관 정무위원회/);
  assert.match(staticText, /상태 원안가결 \(2026\.12\.01\)/);
  assert.match(
    staticText,
    /출처: https:\/\/open-parliament\.inkstone\.workers\.dev\/bills\/PRC_ABC\//,
  );

  const dynamicText = formatBillCitation({
    bill_id: "PRC_DYN",
    bill_name: "동적 법안",
    propose_date: "2026-11-01",
    s: 0,
  });
  assert.match(
    dynamicText,
    /출처: https:\/\/open-parliament\.inkstone\.workers\.dev\/bills\/view\/\?id=PRC_DYN/,
  );
  assert.match(dynamicText, /상태 계류/);
});

test("formatVoteCitation formats factual plenary tally and canonical URL", () => {
  const text = formatVoteCitation({
    bill_id: "PRC_VOTE1",
    bill_no: "2220100",
    bill_name: "민생안정 특별법안",
    proc_dt: "2026-12-03",
    proc_result: "수정가결",
    total_cnt: 298,
    yes_cnt: 190,
    no_cnt: 50,
    abstain_cnt: 10,
    absent_cnt: 48,
  });
  assert.match(text, /\[본회의 표결\] 민생안정 특별법안 \(의안번호 2220100\)/);
  assert.match(text, /2026\.12\.03 의결 · 수정가결 · 재적 298명/);
  assert.match(text, /찬성 190 · 반대 50 · 기권 10 · 불참 48/);
  assert.match(
    text,
    /출처: https:\/\/open-parliament\.inkstone\.workers\.dev\/votes\/PRC_VOTE1\//,
  );
});

test("formatMemberCitation formats factual member record and handles missing district safely", () => {
  const text = formatMemberCitation(
    {
      mona_cd: "M123",
      hg_nm: "김국회",
      poly_nm: "더불어민주당",
      orig_nm: "서울 종로구",
      units: "제22대",
      propose_counts: { 대표발의: 14, 공동발의: 88 },
    },
    { participation: { cast: 40, total: 50, rate: 80 }, passedCount: 3 },
  );
  assert.match(text, /\[국회의원\] 김국회 \(더불어민주당\)/);
  assert.match(text, /제22대 · 서울 종로구 · 대표발의 14건 \(가결 3건\) · 본회의 표결 참여 40\/50건 \(80%\)/);
  assert.match(
    text,
    /출처: https:\/\/open-parliament\.inkstone\.workers\.dev\/members\/M123\//,
  );

  const proportional = formatMemberCitation({
    mona_cd: "M999",
    hg_nm: "박비례",
    poly_nm: "",
    orig_nm: "",
  });
  assert.match(proportional, /선거구 정보 없음/);
});

test("formatPetitionCitation formats factual petition metadata and canonical URL", () => {
  const text = formatPetitionCitation({
    petit_id: "PET123",
    bill_no: "2200370",
    title: "교육 환경 개선에 관한 청원",
    agree_begin_date: "2026-11-09",
    agree_end_date: "2026-12-09",
    stage: "성립 후",
    committee: "교육위원회",
    agree_count: 51094,
    resultDisplay: { label: "위원회심사", date: null },
  });
  assert.match(text, /\[국민동의청원\] 교육 환경 개선에 관한 청원 \(청원번호 2200370\)/);
  assert.match(text, /동의 기간 2026\.11\.09 ~ 2026\.12\.09/);
  assert.match(text, /성립 후 · 소관 교육위원회 · 동의 51,094명 · 처리 위원회심사/);
  assert.match(
    text,
    /출처: https:\/\/open-parliament\.inkstone\.workers\.dev\/petitions\/PET123\//,
  );
});
