import test from "node:test";
import assert from "node:assert/strict";
import { auditHtmlUi, auditSourceFile } from "./uiLint.mjs";

test("auditSourceFile: formatProposer 누락 JSX .proposer 출력을 잡는다", () => {
  const bad = auditSourceFile({
    file: "components/Example.js",
    content: [
      "<span>{bill.proposer}</span>",
      "<strong>{notice.proposer}</strong>",
      "<span>{item.proposer || '없음'}</span>",
    ].join("\n"),
  });
  assert.equal(bad.length, 3);

  const ok = auditSourceFile({
    file: "components/Example.js",
    content: [
      "<span>{formatProposer(bill.proposer)}</span>",
      "<strong>{formatProposer(notice.proposer)}</strong>",
      "<span>{formatProposer(item.proposer) || '없음'}</span>",
      "{effectiveBill.proposer ? <span className='badge'>{formatProposer(effectiveBill.proposer)}</span> : null}",
      "{notice.proposer && <span>{formatProposer(notice.proposer)}</span>}",
      "<ChildComponent proposer={bill.proposer} />",
      "<span>{bill.proposer}</span> // ui-lint-ignore",
    ].join("\n"),
  });
  assert.deepEqual(ok, []);
});

test("auditSourceFile: 템플릿 '${...}의원' 공백 누락과 formatDate UTC 오용을 잡는다", () => {
  const templateBad = auditSourceFile({
    file: "lib/sample.mjs",
    content: "const label = `${member.hg_nm}의원`;",
  });
  assert.equal(templateBad.length, 1);

  const templateOk = auditSourceFile({
    file: "lib/sample.mjs",
    content: "const label = `${member.hg_nm} 의원`;",
  });
  assert.deepEqual(templateOk, []);

  const utcBad = auditSourceFile({
    file: "components/Meta.js",
    content: "<span>{formatDate(bill.created_at)}</span>\n<span>{formatDate(meta.exported_at)}</span>",
  });
  assert.equal(utcBad.length, 2);

  const utcOk = auditSourceFile({
    file: "components/Meta.js",
    content: "<span>{formatDate(bill.propose_date)}</span>\n<span>{formatKstDate(bill.created_at)}</span>",
  });
  assert.deepEqual(utcOk, []);
});

test("auditHtmlUi: 깨진 값, 빈 구분자, 구조화 영역 미띄어쓰기/ISO 날짜를 잡는다", () => {
  const broken = auditHtmlUi({
    path: "/trials/",
    html: `<main><span class="timeline-date">2024.undefined</span><p>NaN</p><p>[object Object]</p></main>`,
  });
  assert.ok(broken.some((m) => m.includes("undefined")));

  const dotSep = auditHtmlUi({
    path: "/bills/B1/",
    html: `<main><p>발의 · · 소관</p></main>`,
  });
  assert.equal(dotSep.length, 1);

  const koreanEllipsis = auditHtmlUi({
    path: "/trials/",
    html: `<main><p>항소 포기···‘빠루 공방’</p></main>`,
  });
  assert.deepEqual(koreanEllipsis, []);

  const unspacedBadge = auditHtmlUi({
    path: "/bills/B1/",
    html: `<main><span class="badge">김석기의원 등 11인</span></main>`,
  });
  assert.equal(unspacedBadge.length, 1);
  assert.match(unspacedBadge[0], /띄어쓰기 누락/);

  const spacedAndNonPerson = auditHtmlUi({
    path: "/bills/B1/",
    html: `<main><span class="badge">김석기 의원 등 11인</span><span class="badge">국회의원</span></main><script>{"proposer":"김석기의원 등 11인"}</script>`,
  });
  assert.deepEqual(spacedAndNonPerson, []);

  const isoInTimeline = auditHtmlUi({
    path: "/trials/",
    html: `<main><span class="timeline-detail">변론종결 2027-02-01, 선고 2027-02-15 지정</span></main>`,
  });
  assert.equal(isoInTimeline.length, 1);
  assert.match(isoInTimeline[0], /ISO 날짜/);

  const normalizedTimeline = auditHtmlUi({
    path: "/trials/",
    html: `<main><span class="timeline-detail">변론종결 2027.02.01, 선고 2027.02.15 지정</span></main>`,
  });
  assert.deepEqual(normalizedTimeline, []);
});
