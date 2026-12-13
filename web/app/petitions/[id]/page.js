import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import CitationCopyButton from "@/components/CitationCopyButton";
import {
  PetitionDeadlineBadges,
  PetitionProgressPanels,
  PetitionResultValue,
} from "@/components/PetitionDeadlineStatus";
import { billHref } from "@/lib/billPartition.mjs";
import { formatPetitionCitation } from "@/lib/citation.mjs";
import {
  getBillMap,
  getPetition,
  getPetitions,
  getPetitionsData,
  getStaticBillIds,
  staticParamsOrFallback,
} from "@/lib/data";
import { formatDate } from "@/lib/format";
import {
  AGREE_GOAL,
  EMPTY_DATA_LABEL,
  decoratePetition,
  todayKstIso,
} from "@/lib/petitions.mjs";
import { OG_DEFAULTS, OG_IMAGE, SITE_URL } from "@/lib/seo";
import {
  breadcrumbJsonLd,
  jsonLdGraph,
  petitionJsonLd,
} from "@/lib/structuredData.mjs";

export const dynamicParams = false;

const EMPTY_PARAM = { id: "_empty" };

export function generateStaticParams() {
  return staticParamsOrFallback(
    getPetitions().map((p) => ({ id: p.petit_id })),
    EMPTY_PARAM,
  );
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const raw = getPetition(id);
  if (!raw) {
    return { title: "국민동의청원" };
  }
  const description = raw.summary
    ? raw.summary.slice(0, 140)
    : `${raw.stage} · 동의 ${(raw.agree_count ?? 0).toLocaleString("ko-KR")}명`;
  return {
    title: raw.title,
    description,
    alternates: { canonical: `/petitions/${encodeURIComponent(id)}/` },
    openGraph: {
      title: raw.title,
      description,
      type: "article",
      url: `${SITE_URL}/petitions/${id}/`,
      ...OG_DEFAULTS,
    },
    twitter: {
      card: "summary_large_image",
      title: raw.title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function PetitionDetailPage({ params }) {
  const { id } = await params;
  const raw = getPetition(id);

  if (!raw) {
    return (
      <>
        <SiteHeader />
        <main className="shell page">
          <a href="/petitions/" className="breadcrumb">
            ← 청원 목록으로
          </a>
          <div className="empty" role="status" aria-live="polite">
            <p>{EMPTY_DATA_LABEL}</p>
            <p className="subtle">
              요청한 청원 정보를 찾을 수 없거나 아직 데이터가 준비되지 않았습니다.
            </p>
            <a className="empty-reset" href="/petitions/">
              청원 목록으로
            </a>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  const data = getPetitionsData();
  const today = data?.as_of_date || todayKstIso();
  const petition = decoratePetition(raw, today);
  const staticBillIds = getStaticBillIds();
  const billMap = getBillMap();
  const linkedBills = Array.isArray(petition.linked_bills)
    ? petition.linked_bills
    : [];

  const path = `/petitions/${encodeURIComponent(id)}/`;
  // 청원 상세의 마감 표시는 마운트 뒤 브라우저의 KST 오늘 날짜로 다시 계산하므로,
  // 원천 필드와 빌드 시점 표시값을 함께 넘긴다 (첫 렌더는 빌드 값 그대로).
  const petitionStatus = {
    stage: petition.stage,
    committee: petition.committee,
    realm: petition.realm,
    is_ongoing: petition.is_ongoing,
    agree_count: petition.agree_count,
    agree_goal: petition.agree_goal,
    agree_begin_date: petition.agree_begin_date,
    agree_end_date: petition.agree_end_date,
    ended_date: petition.ended_date,
    result_label: petition.result_label,
    result_date: petition.result_date,
    step_label: petition.step_label,
    ended: petition.ended,
    remainingDaysLabel: petition.remainingDaysLabel,
    remainingAgrees: petition.remainingAgrees,
    resultDisplay: petition.resultDisplay,
    progressPct: petition.progressPct,
  };

  return (
    <>
      <JsonLd
        data={jsonLdGraph([
          petitionJsonLd(petition, path),
          breadcrumbJsonLd([
            { name: "국회 장부", path: "/" },
            { name: "국민동의청원", path: "/petitions/" },
            { name: petition.title },
          ]),
        ])}
      />
      <SiteHeader />

      <main className="shell page">
        <a href="/petitions/" className="breadcrumb">
          ← 청원 목록으로
        </a>

        <article>
          <header className="article-header">
            <p className="eyebrow">국민동의청원</p>
            <h1 className="article-title">{petition.title}</h1>
            <PetitionDeadlineBadges petition={petitionStatus} />
            <div className="article-bookmark-row">
              <CitationCopyButton text={formatPetitionCitation(petition)} />
            </div>
          </header>

          <div className="article-body">
            <section className="section petition-detail-progress">
              <h2>동의 현황</h2>
              <div
                className="petition-progress-track petition-progress-track-lg"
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

              <div className="petition-stat-grid">
                <div className="panel">
                  <h4>현재 동의 수</h4>
                  <p className="petition-stat-num">
                    {petition.agree_count.toLocaleString("ko-KR")}명
                  </p>
                  <p className="subtle">
                    목표 {(petition.agree_goal || AGREE_GOAL).toLocaleString("ko-KR")}명
                    대비 {petition.progressPct}%
                  </p>
                </div>

                <PetitionProgressPanels petition={petitionStatus} />
              </div>

              <div className="petition-cta-row">
                {petition.petition_url ? (
                  <a
                    href={petition.petition_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="source-link"
                  >
                    국회 국민동의청원 사이트에서 원문 보기·동의하기 ↗
                  </a>
                ) : null}
                {petition.likms_url ? (
                  <a
                    href={petition.likms_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="petition-ext-link"
                  >
                    의안정보시스템 청원 원문 보기 ↗
                  </a>
                ) : null}
              </div>
              <p className="subtle petition-auth-note">
                실제 청원 동의는 국회 국민동의청원 공식 사이트에서 본인 인증을 거쳐
                직접 진행합니다.
              </p>
            </section>

            <section className="section">
              <h2>청원 취지 · 요지</h2>
              <p className="lead-summary">
                {petition.summary || EMPTY_DATA_LABEL}
              </p>
              {petition.body_excerpt ? (
                <div className="petition-excerpt-box">
                  <p>{petition.body_excerpt}</p>
                </div>
              ) : null}
            </section>

            <section className="section">
              <h2>처리 결과 및 경과</h2>
              <dl className="petition-meta-list">
                <div>
                  <dt>진행 단계</dt>
                  <dd>
                    {petition.stage}
                    {petition.step_label ? ` (${petition.step_label})` : ""}
                  </dd>
                </div>
                <div>
                  <dt>소관위원회</dt>
                  <dd>{petition.committee || "미확정"}</dd>
                </div>
                <div>
                  <dt>처리 결과</dt>
                  <dd>
                    <PetitionResultValue petition={petitionStatus} />
                  </dd>
                </div>
                {petition.registered_date ? (
                  <div>
                    <dt>청원 등록일</dt>
                    <dd>{formatDate(petition.registered_date)}</dd>
                  </div>
                ) : null}
                {petition.referred_date ? (
                  <div>
                    <dt>위원회 회부일</dt>
                    <dd>{formatDate(petition.referred_date)}</dd>
                  </div>
                ) : null}
                {petition.bill_no ? (
                  <div>
                    <dt>청원번호</dt>
                    <dd>{petition.bill_no}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <section className="section">
              <h2>연결된 법안 ({linkedBills.length}건)</h2>
              {linkedBills.length === 0 ? (
                <p className="subtle">
                  청원 원문에 의안번호 또는 정확한 법률안명이 직접 언급된 연결
                  법안이 없습니다.
                </p>
              ) : (
                <ul className="petition-linked-bills">
                  {linkedBills.map((link) => {
                    const billObj = billMap.get(link.bill_id);
                    const href = billHref({
                      bill_id: link.bill_id,
                      s: staticBillIds.has(link.bill_id) ? 1 : 0,
                    });
                    const evidenceKind =
                      link.match_type === "bill_no"
                        ? "의안번호 일치"
                        : "법안명 일치";
                    return (
                      <li key={link.bill_id} className="petition-linked-bill-card">
                        <div className="petition-card-badges">
                          <span className="badge">{evidenceKind}</span>
                          {link.bill_no ? (
                            <span className="badge">의안번호 {link.bill_no}</span>
                          ) : null}
                        </div>
                        <p className="petition-linked-bill-title">
                          <a href={href}>{link.bill_name} →</a>
                        </p>
                        {link.evidence_snippet ? (
                          <p className="petition-evidence">
                            <span className="petition-evidence-label">
                              원문 근거
                            </span>
                            <span className="petition-evidence-text">
                              {link.evidence_snippet}
                            </span>
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </article>

        <p className="disclaimer">
          청원 정보는 국회 국민동의청원 및 열린국회정보 공개 자료를 바탕으로
          정리했습니다. 정확한 최신 진행 현황과 동의 참여는 국회 국민동의청원
          원문을 확인하세요.
        </p>
      </main>

      <SiteFooter />
    </>
  );
}
