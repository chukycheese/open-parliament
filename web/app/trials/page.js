import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers } from "@/lib/data";
import {
  getSeatLossOverview,
  getTrialStats,
  getTrials,
  getTrialsData,
} from "@/lib/trials";
import { CATEGORIES } from "@/lib/trialConstants";
import { formatDate, normalizeDateText } from "@/lib/format";
import SeatLossRisk from "./SeatLossRisk";
import TrialsExplorer from "./TrialsExplorer";
import { pageSeo } from "@/lib/pageSeo.mjs";


const seo = pageSeo({
  path: "/trials/",
  title: "재판",
  description:
    "22대 국회의원의 수사·재판 현황을 사건별로 정리했습니다. 공적 보도와 법원 판결 보도를 기준으로 최신 경과를 반영했습니다.",
});

export const metadata = seo.metadata;

export default function TrialsPage() {
  const { updated_at: updatedAt, baseline, note } = getTrialsData();
  const cases = getTrials();
  const stats = getTrialStats(cases);

  // 의원 목록 데이터와 이름으로 매칭해 상세 페이지로 연결
  const memberIdByName = new Map(
    getAllMembers().map((member) => [member.hg_nm, member.mona_cd]),
  );
  const withLinks = cases.map((trial) => ({
    ...trial,
    member_id: memberIdByName.get(trial.member) ?? null,
  }));

  // 선고 후 확정 대기(의원직 상실 위기) — 같은 의원의 사건은 카드 하나로 묶는다.
  const seatLoss = getSeatLossOverview(withLinks);

  const cards = [
    { label: "전체 사건", value: stats.total, unit: "건", note: `${stats.members}명` },
    { label: "재판 진행 중", value: stats.byGroup.get("재판중") ?? 0, unit: "건" },
    { label: "수사 중", value: stats.byGroup.get("수사중") ?? 0, unit: "건" },
    { label: "유죄 확정", value: stats.byGroup.get("유죄확정") ?? 0, unit: "건" },
    { label: "무죄·불기소", value: stats.byGroup.get("무죄·불기소") ?? 0, unit: "건" },
    { label: "의원직 상실", value: stats.seatLost, unit: "명", note: `사건 ${stats.byGroup.get("의원직 상실") ?? 0}건` },
  ];

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">
          수사와 재판을
          <br />
          받고 있는 의원
        </h1>
        <p className="page-lead">
          22대 국회의원의 수사·재판 사건을 사건별로 정리했습니다. 참여연대
          〈의원님은 재판중〉이 2025년 10월 14일까지 공개한 54건을 출발점으로 삼아,
          각 사건의 사실관계와 그 뒤의 경과를 공적 보도·법원 판결 보도로 다시
          확인했습니다. 확인되지 않은 항목은 미확인으로 표시했습니다.
        </p>

        <div className="meta-line">
          <span>
            기준일 <strong>{formatDate(updatedAt)}</strong>
          </span>
          <span>
            정리한 사건 <strong>{stats.total}건</strong> · 의원{" "}
            <strong>{stats.members}명</strong>
          </span>
          {baseline ? (
            <a href={baseline.url} target="_blank" rel="noopener noreferrer">
              출발 목록: 참여연대 〈의원님은 재판중〉 ↗
            </a>
          ) : null}
        </div>

        <SeatLossRisk overview={seatLoss} />

        <div className="stat-grid">
          {cards.map((card) => (
            <div className="stat-card" key={card.label}>
              <span className="stat-label">{card.label}</span>
              <span className="stat-value">
                {card.value}
                <span className="stat-unit">{card.unit}</span>
              </span>
              {card.note ? <span className="stat-note">{card.note}</span> : null}
            </div>
          ))}
        </div>

        <TrialsExplorer cases={withLinks} updatedAt={updatedAt} />

        <section className="section">
          <h2>어떻게 정리했나</h2>
          <p className="subtle">{normalizeDateText(note)}</p>
          <ul className="bullets">
            <li>
              유형은 {CATEGORIES.map((c) => c.label).join(" · ")} 네 가지로 나눴습니다.
              선거·정치자금 사건과 부정부패·일반형사 사건, 2019년 패스트트랙 충돌
              사건, 내란·특검 사건입니다.
            </li>
            <li>
              상태는 재판중·수사중·유죄확정·무죄·불기소·의원직 상실로 묶었고, 카드에는
              실제 심급과 형량을 그대로 적었습니다.
            </li>
            <li>
              출처는 연합뉴스·뉴시스·KBS·MBC·SBS·YTN·중앙일보·한겨레·경향신문·서울신문
              등 정론지 보도와 법원 공개 자료만 사용했습니다. 표 문장을 그대로 옮기지
              않고 사실관계를 새로 정리했습니다.
            </li>
            <li>
              기준일 이후 공개 보도로 확인되지 않은 처분·선고는 추정하지 않고 미확인으로
              남겼습니다. 정확한 내용은 각 사건의 법원·수사기관 기록에서 확인하세요.
            </li>
          </ul>
        </section>

        <p className="disclaimer">
          이 페이지는 공개된 보도와 법원 판결 보도를 정리한 참고 자료이며, 유죄 여부에
          대한 평가나 판단이 아닙니다. 확정되지 않은 사건의 혐의는 법원의 최종 판단
          전까지 추정되지 않습니다.
        </p>
      </main>

      <SiteFooter />
    </>
  );
}
