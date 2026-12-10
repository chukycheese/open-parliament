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
import { EMPTY_NOTICES_LABEL } from "@/lib/notices.mjs";
import { AGREE_GOAL, partitionPetitions, todayKstIso } from "@/lib/petitions.mjs";
import { pageSeo } from "@/lib/pageSeo.mjs";

const PREVIEW_LIMIT = 5;

const seo = pageSeo({
  path: "/participate/",
  title: "의견·청원 허브",
  description:
    "진행 중인 국회입법예고(D-day)와 국민동의청원(마감 임박·남은 동의 수)을 한곳에서 모아 보고 공식 참여 창구로 연결합니다.",
});

export const metadata = seo.metadata;

function formatNoticePeriod(startDate, endDate) {
  if (startDate && endDate) return `${formatDate(startDate)} ~ ${formatDate(endDate)}`;
  if (endDate) return `~ ${formatDate(endDate)} 마감`;
  if (startDate) return `${formatDate(startDate)} ~`;
  return null;
}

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

  const urgentNotices = ongoingNotices.slice(0, PREVIEW_LIMIT);
  const urgentPetitions = ongoingPetitions.slice(0, PREVIEW_LIMIT);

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

        <section className="participate-summary-grid" aria-label="참여 현황 요약">
          <a href="/notices/" className="stat-card participate-summary-card">
            <span className="stat-label">진행 중 입법예고</span>
            <strong className="participate-summary-num">
              {ongoingNotices.length.toLocaleString("ko-KR")}건
            </strong>
            <span className="subtle">
              소관위 회부 법안 D-day · 의견 제출 창구 보기 →
            </span>
          </a>
          <a href="/petitions/" className="stat-card participate-summary-card">
            <span className="stat-label">진행 중 국민동의청원</span>
            <strong className="participate-summary-num">
              {ongoingPetitions.length.toLocaleString("ko-KR")}건
            </strong>
            <span className="subtle">
              마감 임박순 · 5만 명 기준 남은 동의 수 보기 →
            </span>
          </a>
        </section>

        <section className="section participate-section" aria-labelledby="hub-notices-heading">
          <div className="participate-section-head">
            <div>
              <h2 id="hub-notices-heading">마감 임박 입법예고</h2>
              <p className="subtle">
                국회입법예고 진행 중 법안 중 마감이 가까운 순으로 최대 {PREVIEW_LIMIT}건입니다.
              </p>
            </div>
            <a href="/notices/" className="participate-more-link">
              진행 중 입법예고 전체 보기 ({ongoingNotices.length.toLocaleString("ko-KR")}건) →
            </a>
          </div>

          {urgentNotices.length === 0 ? (
            <div className="empty" role="status" aria-live="polite">
              <p>{EMPTY_NOTICES_LABEL}</p>
            </div>
          ) : (
            <ul className="notice-list">
              {urgentNotices.map((notice) => {
                const periodText = formatNoticePeriod(notice.start_date, notice.end_date);
                const isUrgent =
                  typeof notice.daysRemaining === "number" && notice.daysRemaining <= 3;
                return (
                  <li key={notice.bill_id} className="notice-card">
                    <div className="notice-card-badges">
                      <span
                        className={`badge ${
                          isUrgent ? "notice-badge-urgent" : "petition-badge-ongoing"
                        }`}
                      >
                        {notice.ddayLabel}
                      </span>
                      {notice.committee ? (
                        <span className="badge">{notice.committee}</span>
                      ) : null}
                      {notice.bill_no ? (
                        <span className="badge notice-billno-badge">
                          의안번호 {notice.bill_no}
                        </span>
                      ) : null}
                    </div>

                    <h3 className="notice-card-title">
                      <a href={notice.href}>{notice.bill_name}</a>
                    </h3>

                    <div className="notice-card-meta">
                      {periodText ? (
                        <span>
                          예고 기간 <strong>{periodText}</strong>
                        </span>
                      ) : null}
                      {notice.proposer ? (
                        <span>
                          발의 <strong>{notice.proposer}</strong>
                        </span>
                      ) : null}
                    </div>

                    <div className="notice-card-actions">
                      <a href={notice.href} className="notice-detail-link">
                        법안 상세 · 의견 초안 →
                      </a>
                      {notice.link_url ? (
                        <a
                          href={notice.link_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="notice-ext-link"
                        >
                          국회입법예고에서 의견 제출 ↗
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="section participate-section" aria-labelledby="hub-petitions-heading">
          <div className="participate-section-head">
            <div>
              <h2 id="hub-petitions-heading">마감 임박 국민동의청원</h2>
              <p className="subtle">
                공개 기간이 남은 청원을 마감 임박순과 남은 동의 수 기준으로 모았습니다.
              </p>
            </div>
            <a href="/petitions/" className="participate-more-link">
              국민동의청원 전체 보기 ({ongoingPetitions.length.toLocaleString("ko-KR")}건) →
            </a>
          </div>

          {urgentPetitions.length === 0 ? (
            <div className="empty" role="status" aria-live="polite">
              <p>진행 중인 국민동의청원이 없습니다.</p>
            </div>
          ) : (
            <ul className="petition-list">
              {urgentPetitions.map((petition) => (
                <li key={petition.petit_id} className="petition-card">
                  <div className="petition-card-badges">
                    <span className="badge">{petition.stage}</span>
                    <span className="badge petition-badge-ongoing">
                      {petition.remainingDaysLabel}
                    </span>
                    {petition.committee ? (
                      <span className="badge">{petition.committee}</span>
                    ) : null}
                    {petition.realm ? (
                      <span className="badge petition-realm-badge">{petition.realm}</span>
                    ) : null}
                  </div>

                  <h3 className="petition-card-title">
                    <a href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}>
                      {petition.title}
                    </a>
                  </h3>

                  <div className="petition-progress-wrap">
                    <div
                      className="petition-progress-track"
                      role="progressbar"
                      aria-valuenow={Math.min(
                        petition.agree_count,
                        petition.agree_goal || AGREE_GOAL,
                      )}
                      aria-valuemin={0}
                      aria-valuemax={petition.agree_goal || AGREE_GOAL}
                      aria-label="청원 동의 진행률"
                    >
                      <div
                        className="petition-progress-fill"
                        style={{ width: `${petition.progressPct}%` }}
                      />
                    </div>
                    <div className="petition-progress-meta">
                      <span>
                        동의{" "}
                        <strong>{petition.agree_count.toLocaleString("ko-KR")}명</strong> (
                        {petition.progressPct}%)
                      </span>
                      <span>
                        남은 동의{" "}
                        <strong>
                          {(petition.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
                        </strong>
                        {petition.agree_end_date
                          ? ` · ${formatDate(petition.agree_end_date)} 마감`
                          : ""}
                      </span>
                    </div>
                  </div>

                  <div className="petition-card-actions">
                    <a
                      href={`/petitions/${encodeURIComponent(petition.petit_id)}/`}
                      className="petition-detail-link"
                    >
                      상세 보기 →
                    </a>
                    {petition.petition_url ? (
                      <a
                        href={petition.petition_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="petition-ext-link"
                      >
                        원문 사이트 ↗
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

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
              분리해 표시합니다.
            </li>
          </ul>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
