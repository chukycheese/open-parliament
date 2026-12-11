import assert from "node:assert/strict";
import test from "node:test";

import {
  DONATION_CENTER_URL,
  DONATION_TAX_NOTE,
  cleanSourceName,
  donationStateTone,
  formatDonationEmpty,
  formatDonationView,
  safeHttpUrl,
  shortUrlLabel,
  telHref,
  telNumber,
} from "./memberDonations.mjs";

test("모금가능 후원회는 온라인 후원 링크와 세액공제 안내를 보여 준다", () => {
  const view = formatDonationView({
    support_name: "국회의원강경숙후원회",
    representative: "김상곤",
    party: "조국혁신당",
    district: "비례대표",
    state: "모금가능",
    state_code: "OK",
    support_no: 27765,
    url: "https://www.give.go.kr/portal/give.do?supportNo=27765",
  });
  assert.equal(view.has, true);
  assert.equal(view.stateLabel, "모금가능");
  assert.equal(view.tone, "ok");
  assert.equal(view.canDonateOnline, true);
  assert.equal(view.href, "https://www.give.go.kr/portal/give.do?supportNo=27765");
  assert.match(view.linkLabel, /온라인 후원하기/);
  assert.equal(view.stateNote, null);
  assert.equal(view.taxNote, DONATION_TAX_NOTE);
  assert.deepEqual([view.supportName, view.representative], ["국회의원강경숙후원회", "김상곤"]);
});

test("모금중지·온라인결제불가는 온라인 후원 링크 대신 안내 문구를 붙인다", () => {
  const stopped = formatDonationView({
    support_name: "국회의원강명구후원회",
    state: "모금중지",
    state_code: "STOP",
    support_no: 27726,
    url: "https://www.give.go.kr/portal/give.do?supportNo=27726",
  });
  assert.equal(stopped.tone, "stopped");
  assert.equal(stopped.canDonateOnline, false);
  assert.equal(stopped.href, DONATION_CENTER_URL);
  assert.match(stopped.linkLabel, /후원회 정보 확인/);
  assert.match(stopped.stateNote, /모금이 중지/);

  const unavailable = formatDonationView({
    support_name: "국회의원강승규후원회",
    state: "온라인결제불가",
    state_code: "NOPAY",
  });
  assert.equal(unavailable.tone, "unavailable");
  assert.equal(unavailable.canDonateOnline, false);
  assert.match(unavailable.stateNote, /온라인으로 기부할 수 없는/);
  assert.equal(unavailable.href, DONATION_CENTER_URL);
});

test("모금상태 표기를 모르면 확인 필요로 두고 온라인 후원으로 안내하지 않는다", () => {
  assert.equal(donationStateTone("모금가능"), "ok");
  assert.equal(donationStateTone("모금중지"), "stopped");
  assert.equal(donationStateTone(undefined), "unavailable");
  const view = formatDonationView({ support_name: "국회의원테스트후원회", state: "알수없음" });
  assert.equal(view.stateLabel, "알수없음");
  assert.equal(view.canDonateOnline, false);
});

test("후원회 정보가 없으면 빈 상태 안내를 돌려준다", () => {
  assert.equal(formatDonationView(null), null);
  assert.equal(formatDonationView({ state: "모금가능" }), null);
  const empty = formatDonationEmpty();
  assert.equal(empty.has, false);
  assert.match(empty.message, /선관위 정치후원금센터에서 최신 등록 여부를 확인/);
  assert.equal(empty.href, DONATION_CENTER_URL);
  assert.equal(empty.taxNote, DONATION_TAX_NOTE);
});

test("전화번호에서 tel: 링크 값과 표시용 번호를 뽑는다", () => {
  assert.equal(telHref("02-784-5601"), "tel:027845601");
  assert.equal(telHref("02-784-2747~9"), "tel:027842747");
  assert.equal(telHref("02-784-8630(국회) 053-476-9563(지역)"), "tel:027848630");
  assert.equal(telHref("027849241"), "tel:027849241");
  assert.equal(telHref(""), null);
  assert.equal(telHref("문의 없음"), null);
  assert.equal(telNumber("02-784-2747~9"), "02-784-2747");
  // 지역번호가 빠진 조각에 지역번호를 지어 붙이지 않는다 (링크를 만들지 않음)
  assert.equal(telNumber("국회) 784-6396 광명) 2682-0415"), null);
  assert.equal(telHref("국회) 784-6396 광명) 2682-0415"), null);
});

test("홈페이지 링크는 http/https일 때만 만든다", () => {
  assert.equal(safeHttpUrl("https://blog.naver.com/grace6752"), "https://blog.naver.com/grace6752");
  assert.equal(safeHttpUrl("blog.naver.com/grace6752"), null);
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(shortUrlLabel("http://www.facebook.com/minkukkang"), "facebook.com/minkukkang");
  assert.equal(shortUrlLabel("https://blog.naver.com/dulipapa/"), "blog.naver.com/dulipapa");
});

test("출처 표기에서 기술 문구를 걘어낸다", () => {
  assert.equal(
    cleanSourceName("열린국회정보 Open API (국회의원 인적사항)"),
    "열린국회정보 국회의원 인적사항",
  );
  assert.equal(cleanSourceName(null), null);
});
