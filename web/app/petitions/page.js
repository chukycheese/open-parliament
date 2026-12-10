import ParticipateTabs from "@/components/ParticipateTabs";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getPetitions, getPetitionsData } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { EMPTY_DATA_LABEL, partitionPetitions, todayKstIso } from "@/lib/petitions.mjs";
import { pageSeo } from "@/lib/pageSeo.mjs";
import PetitionsExplorer from "./PetitionsExplorer";

const seo = pageSeo({
  path: "/petitions/",
  title: "국민동의청원",
  description:
    "진행 중인 국회 국민동의청원의 남은 동의 수, 마감일, 소관위원회 회부와 처리 결과를 추적하고 원문 근거로 연결된 법안을 함께 보여 줍니다.",
});

export const metadata = seo.metadata;

export default function PetitionsPage() {
  const data = getPetitionsData();
  const petitions = getPetitions();
  const asOfDate = data?.as_of_date || todayKstIso();
  const { ongoing, ended } = partitionPetitions(petitions, { today: asOfDate });
  const beforeCount = ongoing.filter((p) => p.stage === "성립 전").length;
  const afterCount = ongoing.filter((p) => p.stage === "성립 후").length;
  const linkedCount = petitions.reduce(
    (sum, p) => sum + (Array.isArray(p.linked_bills) ? p.linked_bills.length : 0),
    0,
  );

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국민동의청원</p>
        <h1 className="page-title">
          지금 동의할 수 있는
          <br />
          국민동의청원
        </h1>
        <p className="page-lead">
          공개일로부터 30일 이내 5만 명의 동의를 받으면 소관위원회에 회부됩니다.
          진행 중인 청원은 남은 동의 수(50,000 − 현재 동의 수)와 마감일을 함께
          보여 주고, 기간이 지난 청원은 분리해 심사·처리 결과만 추적합니다.
        </p>

        <ParticipateTabs active="petitions" />

        <div className="meta-line">
          {data?.as_of_date ? (
            <span>
              기준일 <strong>{formatDate(data.as_of_date)}</strong>
            </span>
          ) : null}
          <span>
            진행 중 <strong>{ongoing.length.toLocaleString("ko-KR")}건</strong>
            {ongoing.length > 0
              ? ` (성립 전 ${beforeCount} · 성립 후 ${afterCount})`
              : ""}
          </span>
          <span>
            기간 종료 <strong>{ended.length.toLocaleString("ko-KR")}건</strong>
          </span>
          <span>
            법안 연결 <strong>{linkedCount.toLocaleString("ko-KR")}건</strong>
          </span>
          <a
            href="https://petitions.assembly.go.kr/"
            target="_blank"
            rel="noopener noreferrer"
          >
            출처: 국회 국민동의청원 ↗
          </a>
        </div>

        {petitions.length === 0 ? (
          <div className="empty" role="status" aria-live="polite">
            <p>{EMPTY_DATA_LABEL}</p>
            <p className="subtle">
              국민동의청원 데이터를 아직 불러오지 못했습니다. 수집 파이프라인이
              실행되면 이 화면에 채워집니다.
            </p>
          </div>
        ) : (
          <PetitionsExplorer petitions={petitions} asOfDate={asOfDate} />
        )}

        <section className="section" aria-labelledby="petitions-guide-title">
          <h2 id="petitions-guide-title">안내 및 기준</h2>
          <ul className="bullets">
            <li>
              남은 동의 수는 <code>max(0, 50,000 − 현재 동의 수)</code>로
              계산하며, 동의 기간이 끝난 청원은 더 이상 남은 동의 수를 세지
              않습니다.
            </li>
            <li>
              법안 연결은 청원 원문에 의안번호 또는 정확한 법률안명이 직접
              명시된 경우에만 연결 근거 문구와 함께 표시합니다.
            </li>
            <li>
              청원 동의는 국회 국민동의청원 공식 사이트에서 본인 인증을 거쳐
              직접 진행해야 하며, 이 사이트는 대리 동의 기능을 제공하지 않습니다.
            </li>
          </ul>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
