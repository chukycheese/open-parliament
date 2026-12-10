import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import CitationCopyButton from "@/components/CitationCopyButton";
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
            <div className="badges">
              <span className="badge">{petition.stage}</span>
              {!petition.ended ? (
                <span className="badge petition-badge-ongoing">
                  {petition.remainingDaysLabel}
                </span>
              ) : (
                <span className="badge petition-badge-ended">기간 종료</span>
              )}
              {petition.committee ? (
                <span className="badge">소관 {petition.committee}</span>
              ) : null}
              {petition.realm ? (
                <span className="badge">{petition.realm}</span>
              ) : null}
              <span
                className={`badge petition-result-badge tone-${petition.resultDisplay.tone}`}
              >
                {petition.resultDisplay.label}
                {petition.resultDisplay.date
                  ? ` · ${formatDate(petition.resultDisplay.date)}`
                  : ""}
              </span>
            </div>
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

                {!petition.ended ? (
                  <div className="panel">
                    <h4>남은 동의 수</h4>
                    <p className="petition-stat-num">
                      {(petition.remainingAgrees ?? 0).toLocaleString("ko-KR")}명
                    </p>
                    <p className="subtle">
                      계산식: max(0, 50,000 − 현재 동의 수)
                    </p>
                  </div>
                ) : (
                  <div className="panel">
                    <h4>동의 기간 상태</h4>
                    <p className="petition-stat-num">기간 종료</p>
                    <p className="subtle">
                      종료된 청원은 남은 동의 수를 계산하지 않습니다.
                    </p>
                  </div>
                )}

                <div className="panel">
                  <h4>{petition.ended ? "마감·종료일" : "마감까지"}</h4>
                  <p className="petition-stat-num">
                    {petition.ended
                      ? formatDate(petition.ended_date || petition.agree_end_date)
                      : petition.remainingDaysLabel}
                  </p>
                  <p className="subtle">
                    {petition.agree_begin_date || petition.agree_end_date
                      ? `${formatDate(petition.agree_begin_date)} ~ ${formatDate(petition.agree_end_date)}`
                      : "동의 기간 정보 없음"}
                  </p>
                </div>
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
                    {petition.resultDisplay.label}
                    {petition.resultDisplay.date
                      ? ` (${formatDate(petition.resultDisplay.date)})`
                      : ""}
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
