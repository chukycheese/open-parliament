import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBillRelationsIndex,
  buildEgoGraphLayout,
  extractBaseLawName,
  extractCitedLaws,
  hydrateBillRelations,
} from "./billRelations.mjs";

describe("extractBaseLawName & extractCitedLaws", () => {
  it("extracts normalized base law name from amendment titles and skips special bills", () => {
    assert.equal(
      extractBaseLawName("근로기준법 일부개정법률안(김석기의원 등 11인)"),
      "근로기준법",
    );
    assert.equal(
      extractBaseLawName("남녀고용평등과 일·가정 양립 지원에 관한 법률 전부개정법률안(대안)"),
      "남녀고용평등과 일·가정 양립 지원에 관한 법률",
    );
    assert.equal(
      extractBaseLawName("국가보안법 폐지법률안(민형배의원 등 31인)"),
      "국가보안법",
    );
    assert.equal(
      extractBaseLawName(
        "지방주도성장을 위한 초광역권전략산업특구 지정 및 운영에 관한 특별법안(박상혁의원 등 12인)",
      ),
      null,
    );
  });

  it("extracts cross-law citations from summaries and key articles excluding own base law", () => {
    const cited = extractCitedLaws(
      {
        one_line_summary: "「근로기준법」 적용 배제 및 「농지법」 특례를 둔다.",
        key_points: ["「환경영향평가법」 협의 기간 단축"],
        key_articles: [
          {
            title: "「근로기준법」에 관한 특례",
            text: "「근로기준법」 제50조에도 불구하고 근로시간을 달리 정한다.",
          },
        ],
      },
      "농지법",
    );
    assert.deepEqual(cited, ["근로기준법", "환경영향평가법"]);
  });
});

describe("buildBillRelationsIndex", () => {
  const SAMPLE_BILLS = [
    {
      bill_id: "B_SPEC_1",
      bill_no: "2221973",
      bill_name:
        "지방주도성장을 위한 초광역권전략산업특구 지정 및 운영에 관한 특별법안",
      proposer: "박상혁의원 등 12인",
      propose_date: "2026-10-15",
      committee: "산업통상자원중소벤처기업위원회",
      one_line_summary: "초광역권 전략산업 특구 지정과 근로시간 특례 도입",
      key_articles: [
        {
          id: "art-132",
          title: "「근로기준법」 특례",
          text: "「근로기준법」에도 불구하고 선택적 근로시간제를 확대한다.",
        },
      ],
      tags: ["#특구법", "#전략산업"],
    },
    {
      bill_id: "B_SPEC_2",
      bill_no: "2221990",
      bill_name: "초광역권 전략산업특구 지정 및 지원에 관한 특별법안",
      proposer: "최기상의원 등 10인",
      propose_date: "2026-10-16",
      committee: "산업통상자원중소벤처기업위원회",
      one_line_summary: "초광역권 전략산업특구 세제·규제 특례",
      tags: ["#특구법", "#균형발전"],
    },
    {
      bill_id: "B_SAME_1",
      bill_no: "2222001",
      bill_name: "근로기준법 일부개정법률안",
      proposer: "박상혁의원 등 12인",
      propose_date: "2026-10-15",
      committee: "환경노동위원회",
      one_line_summary: "연장근로 정산기간 개선",
      tags: ["#노동"],
    },
    {
      bill_id: "B_SAME_2",
      bill_no: "2222002",
      bill_name: "근로기준법 일부개정법률안",
      proposer: "이영희의원 등 11인",
      propose_date: "2026-11-01",
      committee: "환경노동위원회",
      one_line_summary: "직장 내 괴롭힘 보호 강화",
      tags: ["#노동"],
    },
    {
      bill_id: "B_GOV",
      bill_no: "2222003",
      bill_name: "예산회계법 일부개정법률안",
      proposer: "정부",
      propose_date: "2026-10-15",
      committee: "기획재정위원회",
      one_line_summary: "결산 보고 절차 정비",
      tags: ["#재정"],
    },
  ];

  it("links same_law siblings, similar special bills, package bills, and cited_laws", () => {
    const staticIds = new Set(["B_SPEC_1", "B_SPEC_2", "B_SAME_1"]);
    const index = buildBillRelationsIndex(SAMPLE_BILLS, { staticIds });

    // 1. 유사·경쟁 특별법 (초광역권 전략산업특구)
    const spec1 = hydrateBillRelations(index, "B_SPEC_1");
    assert.ok(spec1);
    assert.ok(spec1.similar.some((item) => item.bill_id === "B_SPEC_2"));
    assert.ok(spec1.cited_laws.some((c) => c.name === "근로기준법" && c.bill_count >= 3));

    // 2. 같은 날 같은 발의자 패키지 (박상혁 2026-10-15)
    assert.deepEqual(
      spec1.package.map((item) => item.bill_id),
      ["B_SAME_1"],
    );

    // 3. 동일 모법 개정안 (근로기준법)
    const same1 = hydrateBillRelations(index, "B_SAME_1");
    assert.equal(same1.base_law, "근로기준법");
    assert.deepEqual(
      same1.same_law.map((item) => item.bill_id),
      ["B_SAME_2"],
    );
    assert.equal(same1.same_law_total, 1);
    assert.equal(same1.same_law[0].href, "/bills/view/?id=B_SAME_2");
    assert.deepEqual(
      same1.package.map((item) => item.bill_id),
      ["B_SPEC_1"],
    );

    // 정부 발의안은 단독이면 관계 엔트리 미생성
    assert.equal(hydrateBillRelations(index, "B_GOV"), null);
  });
});

describe("buildEgoGraphLayout", () => {
  it("deduplicates nodes across edge types, respects maxNodes, and keeps coordinates inside bounds", () => {
    const bill = {
      bill_id: "B_CENTER",
      bill_name: "초광역권전략산업특구 지정 및 운영에 관한 특별법안",
    };
    const alternative = {
      reflectedIn: {
        alt_bill_id: "B_ALT",
        alt_bill_no: "2299000",
        alt_display_name: "초광역권전략산업특구 특별법(대안)",
        href: "/bills/B_ALT/",
      },
      reflected: [],
    };
    const relations = {
      same_law: [
        { bill_id: "B_ALT", bill_name: "중복 테스트", href: "/bills/B_ALT/" },
        { bill_id: "B_1", bill_name: "형제 법안 1", href: "/bills/B_1/" },
      ],
      similar: [
        { bill_id: "B_2", bill_name: "유사 경쟁 법안 2", href: "/bills/B_2/", shared: ["특구"] },
      ],
      package: Array.from({ length: 12 }, (_, idx) => ({
        bill_id: `P_${idx}`,
        bill_name: `패키지 법안 ${idx}`,
        href: `/bills/P_${idx}/`,
      })),
    };

    const layout = buildEgoGraphLayout(bill, relations, alternative, { maxNodes: 8 });
    assert.equal(layout.nodes.length, 8);
    assert.equal(layout.edges.length, 8);
    assert.equal(new Set(layout.nodes.map((n) => n.bill_id)).size, 8);
    assert.equal(layout.nodes[0].kind, "alternative");
    assert.equal(layout.nodes[0].bill_id, "B_ALT");

    for (const node of layout.nodes) {
      assert.ok(node.x >= 0 && node.x <= layout.width);
      assert.ok(node.y >= 0 && node.y <= layout.height);
    }
  });
});
