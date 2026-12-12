import ParticipateLiveSections from "@/components/ParticipateLiveSections";
import ParticipateTabs from "@/components/ParticipateTabs";
import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getTodayKst } from "@/lib/billOpinion.mjs";
import {
  getLegislativeNotices,
  getOngoingNoticeItems,
  getPetitions,
  getPetitionsData,
} from "@/lib/data";
import { formatDate } from "@/lib/format";
import { DEADLINE_CANDIDATE_BUFFER } from "@/lib/liveDeadline.mjs";
import { partitionPetitions, todayKstIso } from "@/lib/petitions.mjs";
import { pageSeo } from "@/lib/pageSeo.mjs";

const PREVIEW_LIMIT = 5;

const seo = pageSeo({
  path: "/participate/",
  title: "의견·청원 허브",
  description:
    "진행 중인 국회입법예고(D-day)와 국민동의청원(마감 임박·남은 동의 수)을 한곳에서 모아 보고 공식 참여 창구로 연결합니다.",
});

export const metadata = seo.metadata;

export default function ParticipatePage() {
  const noticesPayload = getLegislativeNotices();
  const noticesAsOf = noticesPayload?.as_of || getTodayKst();
  const ongoingNotices = getOngoingNoticeItems(noticesAsOf);

  const petitionsData = getPetitionsData();
  const petitionsAsOf = petitionsData?.as_of_date || todayKstIso();
  const { ongoing: ongoingPetitions } = partitionPetitions(getPetitions(), {
    today: petitionsAsOf,
    sortBy: "deadline_asc",
  });

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">의견·청원</p>
        <h1 className="page-title">
          지금 참여할 수 있는
          <br />
          입법예고 · 국민동의청원
        </h1>
        <p className="page-lead">
          국회입법예고에서 의견을 낼 수 있는 법안과 국민동의청원에서 동의를 모으고
          있는 청원을 마감 임박 순으로 모았습니다. 이 사이트는 현황을 정리해 보여
          주며, 실제 의견 제출과 청원 동의는 국회 공식 사이트에서 직접 진행합니다.
        </p>

        <ParticipateTabs active="participate" />

        <div className="meta-line">
          <span>
            진행 중 입법예고{" "}
            <strong>{ongoingNotices.length.toLocaleString("ko-KR")}건</strong> · 진행 중
            국민동의청원{" "}
            <strong>{ongoingPetitions.length.toLocaleString("ko-KR")}건</strong>
          </span>
          {noticesPayload?.as_of ? (
            <span>
              입법예고 기준일 <strong>{formatDate(noticesPayload.as_of)}</strong>
            </span>
          ) : null}
          {petitionsData?.as_of_date ? (
            <span>
              청원 기준일 <strong>{formatDate(petitionsData.as_of_date)}</strong>
            </span>
          ) : null}
        </div>

        <ParticipateLiveSections
          notices={{
            items: ongoingNotices.slice(0, PREVIEW_LIMIT + DEADLINE_CANDIDATE_BUFFER),
            totalOngoingCount: ongoingNotices.length,
          }}
          petitions={{
            items: ongoingPetitions.slice(0, PREVIEW_LIMIT + DEADLINE_CANDIDATE_BUFFER),
            totalOngoingCount: ongoingPetitions.length,
          }}
          limit={PREVIEW_LIMIT}
        />

        <section className="section" aria-labelledby="participate-guide-title">
          <h2 id="participate-guide-title">안내 및 기준</h2>
          <ul className="bullets">
            <li>
              모든 입법예고 의견 제출과 국민동의청원 동의는 국회 공식 사이트에서
              본인 인증을 거쳐 직접 진행해야 하며, 이 사이트는 자동 제출·대리 동의
              기능을 제공하지 않습니다.
            </li>
            <li>
              기간이 지난 입법예고와 마감된 청원은 진행 중 목록에 섞지 않고
              분리해 표시합니다. 마감 표시(오늘 마감·N일 남음)는 접속 시각의
              한국 표준시(KST) 기준으로 다시 계산합니다.
            </li>
          </ul>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
