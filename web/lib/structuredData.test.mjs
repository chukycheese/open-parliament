import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "./seo.mjs";
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  datasetJsonLd,
  isoDate,
  jsonLdGraph,
  legislationJsonLd,
  personJsonLd,
  petitionJsonLd,
  serializeJsonLd,
  voteJsonLd,
  webPageJsonLd,
  websiteJsonLd,
} from "./structuredData.mjs";
import { pageSeo } from "./pageSeo.mjs";

const roundTrip = (data) => JSON.parse(serializeJsonLd(data));

describe("structured data — 홈", () => {
  it("WebSite 노드에 이름·부제·주소가 들어간다", () => {
    const node = websiteJsonLd();
    assert.equal(node["@type"], "WebSite");
    assert.equal(node.name, SITE_TITLE);
    assert.equal(node.url, `${SITE_URL}/`);
    assert.equal(node.description, SITE_DESCRIPTION);
    assert.equal(node.inLanguage, "ko-KR");
    assert.equal(node["@id"], `${SITE_URL}/#website`);
  });

  it("Dataset 노드는 확인된 값만 싣고 null 필드는 남기지 않는다", () => {
    const node = datasetJsonLd({ billCount: 1234, updated: "2026-12-09 13:15:50" });
    assert.equal(node["@type"], "Dataset");
    assert.equal(node.dateModified, "2026-12-09");
    assert.equal(node.variableMeasured[0].value, 1234);
    assert.ok(!JSON.stringify(node).includes("null"));

    const empty = datasetJsonLd();
    assert.equal(empty.dateModified, undefined);
    assert.equal(empty.variableMeasured, undefined);
  });

  it("홈 graph는 WebSite와 Dataset 두 노드를 담는다", () => {
    const data = roundTrip(jsonLdGraph([websiteJsonLd(), datasetJsonLd()]));
    assert.equal(data["@context"], "https://schema.org");
    assert.deepEqual(
      data["@graph"].map((node) => node["@type"]),
      ["WebSite", "Dataset"],
    );
  });
});

describe("structured data — 목록·도구 화면", () => {
  it("CollectionPage는 canonical과 같은 주소를 쓴다", () => {
    const node = collectionPageJsonLd({
      path: "/bills/",
      name: "전체 법안",
      description: "22대 국회 법안 목록.",
    });
    assert.equal(node["@type"], "CollectionPage");
    assert.equal(node.url, `${SITE_URL}/bills/`);
    assert.equal(node.isPartOf["@id"], `${SITE_URL}/#website`);
  });

  it("pageSeo는 metadata와 JSON-LD를 같은 값으로 만든다", () => {
    const seo = pageSeo({ path: "/votes/", title: "본회의 표결", description: "표결 목록." });
    assert.equal(seo.metadata.alternates.canonical, "/votes/");
    assert.equal(seo.jsonLd["@context"], "https://schema.org");
    const node = seo.jsonLd["@graph"][0];
    assert.equal(node.url, `${SITE_URL}/votes/`);
    assert.equal(node.name, "본회의 표결");

    const tool = pageSeo({ path: "/members/compare/", title: "의원 비교", kind: "webpage" });
    assert.equal(tool.jsonLd["@graph"][0]["@type"], "WebPage");
    assert.equal(tool.metadata.alternates.canonical, "/members/compare/");
  });

  it("WebPage는 도구 화면용 주소를 쓴다", () => {
    const node = webPageJsonLd({ path: "/bills/view/", name: "법안 상세" });
    assert.equal(node["@type"], "WebPage");
    assert.equal(node.url, `${SITE_URL}/bills/view/`);
  });
});

describe("structured data — 법안", () => {
  const bill = {
    bill_id: "PRC_TEST0001",
    bill_no: "2223102",
    bill_name: "산업안전보건법 일부개정법률안",
    one_line_summary: "가".repeat(400),
    propose_date: "2026-11-23",
    proc_result: null,
    proc_dt: null,
  };

  it("계류 법안에는 통과 표시(legislationPassedBy)를 붙이지 않는다", () => {
    const node = legislationJsonLd(bill, "/bills/PRC_TEST0001/");
    assert.equal(node["@type"], "Legislation");
    assert.equal(node.legislationIdentifier, "2223102");
    assert.equal(node.datePublished, "2026-11-23");
    assert.equal(node.legislationPassedBy, undefined);
    assert.equal(node.legislationDate, undefined);
    assert.equal(node.url, `${SITE_URL}/bills/PRC_TEST0001/`);
  });

  it("가결 법안에만 통과 기관과 처리일을 붙인다", () => {
    const node = legislationJsonLd(
      { ...bill, proc_result: "원안가결", proc_dt: "2026-12-02", committee: "환경노동위원회" },
      "/bills/PRC_TEST0001/",
    );
    assert.equal(node.legislationDate, "2026-12-02");
    assert.equal(node.legislationPassedBy.name, "대한민국 국회");
    assert.equal(node.legislationResponsible.name, "환경노동위원회");
  });

  it("요약은 300자로 자른다", () => {
    const node = legislationJsonLd(bill, "/bills/PRC_TEST0001/");
    assert.equal(node.description.length, 300);
  });
});

describe("structured data — 의원·표결·청원", () => {
  it("Person은 정당과 지역구를 담고 값이 없으면 비운다", () => {
    const node = personJsonLd(
      { hg_nm: "홍길동", poly_nm: "무소속", orig_nm: "경기 용인시병", mona_cd: "ABC123" },
      "/members/ABC123/",
    );
    assert.equal(node["@type"], "Person");
    assert.equal(node.name, "홍길동");
    assert.equal(node.jobTitle, "국회의원");
    assert.equal(node.affiliation.name, "무소속");
    assert.equal(node.description, "무소속 · 경기 용인시병");
    assert.equal(node.memberOf.name, "대한민국 국회");

    const bare = personJsonLd({ hg_nm: "홍길동" }, "/members/X/");
    assert.equal(bare.affiliation, undefined);
    assert.equal(bare.description, undefined);
  });

  it("이탈한 의원은 현직으로 적지 않는다", () => {
    const node = personJsonLd({ hg_nm: "홍길동", status: "이탈" }, "/members/X/");
    assert.equal(node.jobTitle, "전직 국회의원");
  });

  it("의원실 연락처가 있으면 telephone·email을 싣고, 형식이 틀린 값은 비운다", () => {
    const withContact = personJsonLd({ hg_nm: "홍길동" }, "/members/X/", {
      telephone: "02-784-5601",
      email: "office@example.kr",
    });
    assert.equal(withContact.telephone, "02-784-5601");
    assert.equal(withContact.email, "office@example.kr");

    const badEmail = personJsonLd({ hg_nm: "홍길동" }, "/members/X/", { email: "없음" });
    assert.equal(badEmail.email, undefined);
    assert.equal(badEmail.telephone, undefined);
  });

  it("표결 WebPage는 처리일과 법안을 about으로 잇는다", () => {
    const node = voteJsonLd(
      { bill_id: "PRC_TEST0001", bill_name: "산업안전보건법 일부개정법률안", proc_dt: "2026-12-02", proc_result: "가결" },
      "/votes/PRC_TEST0001/",
    );
    assert.equal(node["@type"], "WebPage");
    assert.equal(node.datePublished, "2026-12-02");
    assert.equal(node.about["@type"], "Legislation");
    assert.equal(node.about.identifier, "PRC_TEST0001");
  });

  it("청원은 동의 수를 InteractionCounter로 싣는다", () => {
    const node = petitionJsonLd(
      { title: "청원 제목", summary: "청원 요약", agree_count: 51094, registered_date: "2026-11-02" },
      "/petitions/ABC/",
    );
    assert.equal(node.datePublished, "2026-11-02");
    assert.equal(node.interactionStatistic.userInteractionCount, 51094);
    assert.equal(node.interactionStatistic.interactionType, "https://schema.org/EndorseAction");

    const noCount = petitionJsonLd({ title: "청원" }, "/petitions/ABC/");
    assert.equal(noCount.interactionStatistic, undefined);
  });
});

describe("structured data — 공통", () => {
  it("isoDate는 날짜 형식만 통과시킨다", () => {
    assert.equal(isoDate("2026-12-02 10:00:00"), "2026-12-02");
    assert.equal(isoDate("2026-12-02"), "2026-12-02");
    assert.equal(isoDate("2026.12.02"), null);
    assert.equal(isoDate(null), null);
  });

  it("isoDate는 타임스탬프를 KST 날짜로 옮긴다 (UTC 자정 경계)", () => {
    assert.equal(isoDate("2026-12-02 14:59:59"), "2026-12-02");
    assert.equal(isoDate("2026-12-02 15:00:00"), "2026-12-03");
    assert.equal(isoDate("2026-12-11T22:20:37Z"), "2026-12-12");
  });

  it("breadcrumb은 위치를 1부터 매긴다", () => {
    const node = breadcrumbJsonLd([
      { name: "국회 장부", path: "/" },
      { name: "전체 법안", path: "/bills/" },
      { name: "산업안전보건법 일부개정법률안" },
    ]);
    assert.equal(node.itemListElement.length, 3);
    assert.deepEqual(
      node.itemListElement.map((item) => item.position),
      [1, 2, 3],
    );
    assert.equal(node.itemListElement[2].item, undefined);
  });

  it("serializeJsonLd는 </script>로 끊기지 않게 <를 이스케이프한다", () => {
    const json = serializeJsonLd({ name: "</script><b>x</b>" });
    assert.ok(!json.includes("</script>"));
    assert.equal(JSON.parse(json).name, "</script><b>x</b>");
  });
});
