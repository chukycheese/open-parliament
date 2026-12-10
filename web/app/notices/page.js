import ParticipateTabs from "@/components/ParticipateTabs";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getTodayKst } from "@/lib/billOpinion.mjs";
import { getLegislativeNotices, getOngoingNoticeItems } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { pageSeo } from "@/lib/pageSeo.mjs";
import NoticesExplorer from "./NoticesExplorer";

const seo = pageSeo({
  path: "/notices/",
  title: "진행 중 입법예고",
  description:
    "지금 국회입법예고에서 의견을 제출할 수 있는 진행 중 법안을 마감 임박(D-day) 순과 소관위원회별로 모아 봅니다.",
});

export const metadata = seo.metadata;

export default function NoticesPage() {
  const noticesPayload = getLegislativeNotices();
  const asOfDate = noticesPayload?.as_of || getTodayKst();
  const ongoingNotices = getOngoingNoticeItems(asOfDate);

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">의견·청원</p>
        <h1 className="page-title">
          지금 의견 낼 수 있는
          <br />
          진행 중 입법예고
        </h1>
        <p className="page-lead">
          소관위원회에 회부되어 입법예고가 진행 중인 법률안을 마감 임박(D-day)
          순으로 모았습니다. 각 법안 상세 페이지에서 소관위·발의 의원실 창구와
          의견 초안을 확인하고, 국회입법예고 공식 사이트에서 직접 의견을 제출할
          수 있습니다.
        </p>

        <ParticipateTabs active="notices" />

        <div className="meta-line">
          {noticesPayload?.as_of ? (
            <span>
              기준일 <strong>{formatDate(noticesPayload.as_of)}</strong>
            </span>
          ) : null}
          <span>
            진행 중 입법예고{" "}
            <strong>{ongoingNotices.length.toLocaleString("ko-KR")}건</strong>
          </span>
          <a
            href="https://pal.assembly.go.kr/napal/lgsltpa/lgsltpaOngoing/list.do?menuNo=1100026"
            target="_blank"
            rel="noopener noreferrer"
          >
            출처: 국회입법예고 ↗
          </a>
        </div>

        <NoticesExplorer initialNotices={ongoingNotices} asOfDate={asOfDate} />

        <section className="section" aria-labelledby="notices-guide-title">
          <h2 id="notices-guide-title">안내 및 기준</h2>
          <ul className="bullets">
            <li>
              남은 일수(D-day)는 브라우저의 한국 표준시(KST) 오늘 날짜를 기준으로
              다시 계산되며, 예고 기간이 끝난 법안은 진행 중 목록에 섞지 않고
              분리합니다.
            </li>
            <li>
              입법예고 의견 제출은 국회입법예고 공식 사이트에서 본인 인증을 거쳐
              직접 진행해야 하며, 이 사이트는 자동 제출 기능을 제공하지 않습니다.
            </li>
          </ul>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
