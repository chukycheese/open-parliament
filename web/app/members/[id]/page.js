import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import MemberBookmarkButton from "@/components/MemberBookmarkButton";
import CitationCopyButton from "@/components/CitationCopyButton";
import MemberActivitySummary from "@/components/MemberActivitySummary";
import MemberPartners from "@/components/MemberPartners";
import MemberProfileSection from "@/components/MemberProfileSection";
import {
  MemberBillList,
  MemberSeminarSection,
  MemberTopicProfile,
  MemberTopicSummary,
} from "@/components/MemberSeminarTopics";
import {
  getAllMembers,
  getBillAlternatives,
  getBillMap,
  getMember,
  getMemberContacts,
  getMemberDonation,
  getMemberDonations,
  getMemberProfile,
  getMemberProposalIds,
  getSeminarTopics,
  getStaticBillIds,
  staticParamsOrFallback,
} from "@/lib/data";
import { alternativeForProposal } from "@/lib/billAlternatives.mjs";
import { formatDate, normalizeDateText } from "@/lib/format";
import {
  cleanSourceName,
  formatDonationEmpty,
  formatDonationView,
  safeHttpUrl,
  shortUrlLabel,
  telHref,
  telNumber,
} from "@/lib/memberDonations.mjs";
import {
  countProposalOutcomes,
  enrichMemberProposal,
  selectKeyProposals,
} from "@/lib/memberBills.mjs";
import { cleanCommitteeText, cleanDistrictText } from "@/lib/memberDisplay.mjs";
import { formatMemberCitation } from "@/lib/citation.mjs";
import { partyColor } from "@/lib/parties";
import { getTrialsByMemberName, getTrialsData } from "@/lib/trials";
import { statusTone } from "@/lib/trialConstants";
import { MIN_MEMBER_SAMPLE, participationOf, rateOf } from "@/lib/voteParticipation.mjs";
import { OG_DEFAULTS, OG_IMAGE, SITE_URL } from "@/lib/seo";
import {
  breadcrumbJsonLd,
  jsonLdGraph,
  personJsonLd,
} from "@/lib/structuredData.mjs";

export const dynamicParams = false;

const RECENT_LIMIT = 30;
const EMPTY_PARAM = { id: "_empty" };

export function generateStaticParams() {
  // members.json은 파이프라인 산출물이라 저장소에는 없다. 데이터가 없으면
  // output: export가 빈 배열을 거부하므로 안내용 경로 1개를 만든다.
  return staticParamsOrFallback(
    getAllMembers().map((m) => ({ id: m.mona_cd })),
    EMPTY_PARAM,
  );
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = getMember(id);
  if (!data) return { title: "의원 정보 없음" };
  const origLabel = cleanDistrictText(data.member.orig_nm);
  const description = [data.member.poly_nm, origLabel, "표결 참여 현황"]
    .filter(Boolean)
    .join(" · ");
  return {
    title: `${data.member.hg_nm} 의원`,
    description,
    alternates: { canonical: `/members/${encodeURIComponent(id)}/` },
    openGraph: {
      title: `${data.member.hg_nm} 의원`,
      description,
      type: "profile",
      url: `${SITE_URL}/members/${id}/`,
      ...OG_DEFAULTS,
    },
    twitter: {
      card: "summary_large_image",
      title: `${data.member.hg_nm} 의원`,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function MemberPage({ params }) {
  const { id } = await params;
  const data = getMember(id);
  if (!data) {
    return (
      <>
        <SiteHeader />
        <main className="shell page">
          <a href="/members/" className="breadcrumb">
            ← 의원 목록으로
          </a>
          <div className="empty">
            <p>
              의원 데이터가 아직 준비되지 않았습니다. 데이터 파이프라인이{" "}
              <code>web/data/members.json</code>을 내보낸 뒤 다시 빌드하면 의원
              페이지가 생성됩니다.
            </p>
            <a className="empty-reset" href="/members/">
              의원 목록으로
            </a>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }
  const { member, votes, proposals = [], partners = [] } = data;
  const trials = getTrialsByMemberName(member.hg_nm);
  // 재판 데이터 기준일은 trials.json의 updated_at을 쓴다 (하드코딩하면 데이터와 어긋난다).
  const trialsUpdatedAt = getTrialsData()?.updated_at ?? null;
  const seminarStats = getSeminarTopics();
  const profile = getMemberProfile(member.mona_cd);
  const billMap = getBillMap();
  const staticBillIds = getStaticBillIds();
  const alternatives = getBillAlternatives();
  const altOptions = { staticIds: staticBillIds, knownIds: billMap };
  const withAlternative = (proposal) =>
    proposal
      ? {
          ...proposal,
          alternative: alternativeForProposal(alternatives, proposal.bill_id, altOptions),
        }
      : proposal;

  const enrichedRecent = proposals
    .map((p) => enrichMemberProposal(p, billMap, staticBillIds))
    .map(withAlternative)
    .filter(Boolean);

  const needsProposalFallback =
    member.proposal_outcomes === undefined || data.key_proposals === undefined;
  const fallbackIds = needsProposalFallback ? getMemberProposalIds(member.mona_cd) : null;
  const fallbackBills = fallbackIds
    ? fallbackIds.map((bid) => billMap.get(bid)).filter(Boolean)
    : null;

  const keyProposals = (
    data.key_proposals !== undefined
      ? data.key_proposals
      : selectKeyProposals(fallbackBills ?? proposals, 5)
  )
    .map((p) => enrichMemberProposal(p, billMap, staticBillIds))
    .map(withAlternative)
    .filter(Boolean);

  const outcomeCounts =
    member.proposal_outcomes ?? countProposalOutcomes(fallbackBills ?? proposals);

  const rawTopicBills = seminarStats?.members?.[member.mona_cd]?.proposals?.top_bills_by_topic ?? {};
  const topicBills = Object.fromEntries(
    Object.entries(rawTopicBills).map(([topicId, billIds]) => [
      topicId,
      (billIds ?? [])
        .map((bid) => billMap.get(bid))
        .filter(Boolean)
        .map((b) => enrichMemberProposal(b, billMap, staticBillIds))
        .map(withAlternative)
        .filter(Boolean),
    ]),
  );

  const counts = member.vote_counts;
  const recent = votes.slice(0, RECENT_LIMIT);
  const proposeCounts = member.propose_counts ?? { 대표발의: 0, 공동발의: 0 };
  const partyLine = member.party_line ?? null;
  const participation = participationOf(member);
  const thinSample = !participation || participation.total < MIN_MEMBER_SAMPLE;
  const districtText = cleanDistrictText(member.orig_nm);
  const committeeText = cleanCommitteeText(member.cmits);

  // 의원실 연락처 (이슈 #134) — 열린국회정보가 준 값만 보여 준다.
  const memberId = member.mona_cd ?? id;
  const contactsPayload = getMemberContacts();
  const contacts = contactsPayload?.members?.[memberId] ?? null;
  const telLink = contacts ? telHref(contacts.tel) : null;
  const telDisplay = contacts ? telNumber(contacts.tel) : null;
  const emailLink = contacts?.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contacts.email)
    ? contacts.email
    : null;
  const homepageUrl = contacts ? safeHttpUrl(contacts.homepage) : null;
  const hasContacts = Boolean(contacts?.tel || contacts?.email || contacts?.office || homepageUrl);

  // 정치후원금 안내 — 등록 후원회가 없거나 동명이인으로 확정하지 못한 의원은 빈 상태로 둔다.
  const donationsPayload = getMemberDonations();
  const donationEntry = getMemberDonation(memberId);
  const donation = donationEntry
    ? formatDonationView({ ...donationEntry, as_of: donationsPayload?.as_of })
    : formatDonationEmpty();
  const donationAsOf = donationsPayload?.as_of ?? null;

  const path = `/members/${encodeURIComponent(id)}/`;

  return (
    <>
      <JsonLd
        data={jsonLdGraph([
          personJsonLd(member, path, {
            telephone: telDisplay,
            email: emailLink,
          }),
          breadcrumbJsonLd([
            { name: "국회 장부", path: "/" },
            { name: "국회의원", path: "/members/" },
            { name: member.hg_nm },
          ]),
        ])}
      />
      <SiteHeader />

      <main className="shell page">
        <a href="/members/" className="breadcrumb">
          ← 의원 목록으로
        </a>

        <article>
          <header className="article-header member-header">
            {member.photo_url ? (
              <img
                src={member.photo_url}
                alt={`${member.hg_nm} 의원 사진`}
                className="member-photo"
                style={{ borderColor: partyColor(member.poly_nm) }}
              />
            ) : null}
            <div>
              <p className="eyebrow">국회의원</p>
              <h1 className="article-title">{member.hg_nm}</h1>
              <div className="badges">
                <span
                  className="badge badge-party"
                  style={{
                    color: partyColor(member.poly_nm),
                    borderColor: partyColor(member.poly_nm),
                  }}
                >
                  {member.poly_nm}
                </span>
                <span className="badge">{districtText ?? "선거구 정보 없음"}</span>
                {member.reele_gbn_nm ? (
                  <span className="badge">{member.reele_gbn_nm}</span>
                ) : null}
                <span className="badge">{member.units}</span>
                {member.status === "이탈" ? (
                  <span className="badge badge-muted">
                    이탈 · {member.active_period}
                  </span>
                ) : null}
                {trials.map((trial) => (
                  <span
                    key={`badge-${trial.id}`}
                    className={`badge status-badge status-${statusTone(
                      trial.status_group,
                    )}`}
                  >
                    {trial.status_group} · {trial.charges.split("(")[0].trim()}
                  </span>
                ))}
                {participation && !thinSample ? (
                  <span className="badge badge-accent">
                    표결 참여 {rateOf(participation.cast, participation.total)}%
                  </span>
                ) : null}
              </div>
              <div className="member-compare-cta">
                <MemberBookmarkButton
                  member={{
                    mona_cd: member.mona_cd ?? id,
                    hg_nm: member.hg_nm,
                    poly_nm: member.poly_nm,
                  }}
                />
                <CitationCopyButton
                  text={formatMemberCitation(member, {
                    participation: thinSample ? null : participation,
                    passedCount: outcomeCounts.passed,
                  })}
                />
                <a href={`/members/compare/?a=${member.mona_cd}`}>
                  다른 의원과 비교하기 →
                </a>
              </div>
            </div>
          </header>

          <div className="article-body">
            <MemberActivitySummary
              member={member}
              participation={participation}
              thinSample={thinSample}
              trialCount={trials.length}
              passedCount={outcomeCounts.passed}
            />

            <MemberTopicSummary memberId={member.mona_cd} stats={seminarStats} />

            <section className="section" id="contact">
              <h2>의원실 연락처·정치후원금</h2>
              <p className="section-lead">
                의견을 전달하거나 후원하려는 시민이 의원실과 선거관리위원회 정치후원금센터로
                바로 닿을 수 있게 공개된 연락처와 등록 후원회를 한곳에 두었습니다.
              </p>
              <div className="opinion-channels">
                <div className="panel opinion-channel-card">
                  <h3>의원실 연락처</h3>
                  <div className="opinion-channel-body">
                    {hasContacts ? (
                      <ul className="opinion-contact-list">
                        {contacts.tel ? (
                          <li>
                            <span className="opinion-contact-label">전화</span>
                            {telLink ? (
                              <a href={telLink}>{contacts.tel}</a>
                            ) : (
                              <span>{contacts.tel}</span>
                            )}
                          </li>
                        ) : null}
                        {contacts.email ? (
                          <li>
                            <span className="opinion-contact-label">이메일</span>
                            {emailLink ? (
                              <a href={`mailto:${emailLink}`}>{contacts.email}</a>
                            ) : (
                              <span>{contacts.email}</span>
                            )}
                          </li>
                        ) : null}
                        {contacts.office ? (
                          <li>
                            <span className="opinion-contact-label">의원회관</span>
                            <span>{contacts.office}</span>
                          </li>
                        ) : null}
                        {homepageUrl ? (
                          <li>
                            <a href={homepageUrl} target="_blank" rel="noopener noreferrer">
                              {shortUrlLabel(homepageUrl)} ↗
                            </a>
                          </li>
                        ) : null}
                      </ul>
                    ) : (
                      <p className="subtle opinion-channel-empty">
                        국회 공개 명단에 {member.status === "이탈" ? "남아 있는" : "등록된"}{" "}
                        의원실 연락처가 없습니다. 국회 의원 정보에서 확인할 수 있습니다.
                      </p>
                    )}
                    {contactsPayload?.as_of ? (
                      <p className="subtle opinion-source">
                        출처 {cleanSourceName(contactsPayload?.source?.name) ?? "열린국회정보"} ·
                        기준일 {formatDate(contactsPayload.as_of)}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="panel opinion-channel-card">
                  <h3>정치후원금</h3>
                  <div className="opinion-channel-body">
                    {donation.has ? (
                      <>
                        <p className="opinion-channel-name donation-title">
                          <span className={`donation-state donation-state-${donation.tone}`}>
                            {donation.stateLabel}
                          </span>
                          {donation.supportName}
                        </p>
                        <ul className="opinion-contact-list">
                          {donation.representative ? (
                            <li>
                              <span className="opinion-contact-label">대표자</span>
                              <span>{donation.representative}</span>
                            </li>
                          ) : null}
                          <li>
                            <span className="opinion-contact-label">지정권자</span>
                            <span>{member.hg_nm}</span>
                          </li>
                          {donation.party || donation.district ? (
                            <li>
                              <span className="opinion-contact-label">등록 정보</span>
                              <span>
                                {[donation.party, donation.district].filter(Boolean).join(" · ")}
                              </span>
                            </li>
                          ) : null}
                        </ul>
                        <a
                          className="donation-link"
                          href={donation.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {donation.linkLabel} ↗
                        </a>
                        {donation.stateNote ? (
                          <p className="subtle donation-state-note">{donation.stateNote}</p>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <p className="opinion-channel-empty">{donation.message}</p>
                        <a
                          className="donation-link"
                          href={donation.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {donation.linkLabel} ↗
                        </a>
                      </>
                    )}
                    <p className="donation-tax">{donation.taxNote}</p>
                    {donation.has && donationAsOf ? (
                      <p className="subtle opinion-source">
                        출처 {donation.sourceName} · 기준일 {formatDate(donationAsOf)}. 등록·모금
                        상태는 이후 바뀔 수 있습니다.
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>

            <section className="section" id="committee">
              <h2>소속 위원회</h2>
              <p>{committeeText ?? "정보 없음"}</p>
              <p className="subtle">
                {member.status === "이탈" && !committeeText
                  ? "임기 중 이탈한 의원은 국회 공개 명단에 소속 위원회 기록이 남아 있지 않습니다."
                  : "위원회·정당 정보는 수집 시점 기준이며, 임기 중 변동될 수 있습니다."}
              </p>
            </section>

            <MemberProfileSection profile={profile} />

            {trials.length ? (
              <section className="section" id="trials">
                <h2>수사·재판 현황 ({trials.length}건)</h2>
                <div className="member-trials">
                  {trials.map((trial) => {
                    return (
                      <article className="member-trial-item" key={trial.id}>
                        <div className="member-trial-meta">
                          <span
                            className={`badge status-badge status-${statusTone(
                              trial.status_group,
                            )}`}
                          >
                            {trial.status_group}
                          </span>
                          <span className="badge">{normalizeDateText(trial.status_detail)}</span>
                        </div>
                        <h3>{trial.charges}</h3>
                        <p>{normalizeDateText(trial.summary)}</p>
                      </article>
                    );
                  })}
                </div>
                <p className="subtle">
                  사건의 전체 경과와 출처는{" "}
                  <a href={`/trials/#m-${encodeURIComponent(member.hg_nm)}`}>
                    재판 탭의 {member.hg_nm} 의원 사건
                  </a>
                  에서 확인하세요. {trialsUpdatedAt ? `기준일 ${formatDate(trialsUpdatedAt)}.` : null}
                </p>
              </section>
            ) : null}

            <section className="section" id="bills">
              <h2>발의 현황</h2>
              <div className="vote-tally">
                <span className="vote-chip">
                  대표발의 {proposeCounts["대표발의"] ?? 0}건
                </span>
                <span className="vote-chip">
                  공동발의 {proposeCounts["공동발의"] ?? 0}건
                </span>
                {outcomeCounts.passed > 0 ? (
                  <span className="vote-chip vote-yes">
                    가결 {outcomeCounts.passed}건
                  </span>
                ) : null}
                {outcomeCounts.alternative > 0 ? (
                  <span className="vote-chip">
                    대안반영 {outcomeCounts.alternative}건
                  </span>
                ) : null}
              </div>
              {keyProposals.length ? (
                <>
                  <h3 className="block-title">주요 통과·대안반영 법안</h3>
                  <MemberBillList bills={keyProposals} />
                  <p className="subtle">
                    대표발의 중 본회의 가결(원안·수정가결) 법안을 우선하고, 다음으로
                    위원회 대안·수정안 반영 법안을 최신순으로 최대 5건 표시합니다.
                  </p>
                </>
              ) : null}
              {enrichedRecent.length ? (
                <>
                  <h3 className="block-title">최근 대표발의</h3>
                  <MemberBillList bills={enrichedRecent} />
                  <p className="subtle">
                    제22대 전체 발의법률안 기준 최근 8건입니다. 전체 목록은{" "}
                    <a
                      href={`https://likms.assembly.go.kr/bill/main.do`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      국회 의안정보시스템
                    </a>
                    에서 확인하세요.
                  </p>
                </>
              ) : (
                <p className="subtle">수집된 대표발의 기록이 없습니다.</p>
              )}
            </section>

            <MemberSeminarSection memberId={member.mona_cd} stats={seminarStats} />

            <MemberTopicProfile
              memberId={member.mona_cd}
              stats={seminarStats}
              topicBills={topicBills}
            />

            <section className="section" id="partners">
              <h2>자주 함께 발의한 의원</h2>
              {partners.length ? (
                <MemberPartners
                  partners={partners}
                  selfId={member.mona_cd}
                  selfParty={member.poly_nm}
                  partnerTotal={member.partner_total ?? partners.length}
                />
              ) : (
                <p className="subtle">
                  공동발의 기록이 아직 없습니다. 발의자 명단을 수집하는
                  파이프라인이 실행되면 이곳에 함께 발의한 의원이 표시됩니다.
                </p>
              )}
              <p className="subtle">
                대표발의·공동발의로 같은 의안에 이름을 올린 횟수입니다. 같은 정당
                의원도 포함하며, 정당·지역구는 수집 시점 기준입니다.
              </p>
            </section>

            <section className="section" id="votes">
              <h2>본회의 표결 참여 ({member.vote_total}건)</h2>
              {participation && participation.total ? (
                <div className="party-line">
                  <div className="party-line-summary">
                    <span className="party-line-rate">
                      {thinSample ? "—" : participation.rate}
                      {thinSample ? null : <span className="party-line-unit">%</span>}
                    </span>
                    <span className="party-line-label">
                      본회의 표결 참여율
                      <span className="subtle">
                        {" "}
                        · 대상 {participation.total}건 중 {participation.cast}건 참여 · 불참{" "}
                        {participation.absent}건
                      </span>
                    </span>
                  </div>
                  {thinSample ? null : (
                    <div className="rate-bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(participation.rate ?? 0, 100)}%` }} />
                    </div>
                  )}
                  <p className="subtle">
                    {thinSample
                      ? `대상 표결이 ${participation.total}건뿐이라 비율을 보여 주지 않습니다. 표결이 더 수집되면 참여율이 계산됩니다.`
                      : "찬성·반대·기권을 참여로, 불참을 불참으로 세었습니다. 출석부 전체가 아니라 수집된 본회의 표결 기록 기준입니다. 아래 출석률은 다른 자료이므로 두 값을 섞어 읽지 마세요."}
                  </p>
                </div>
              ) : null}
              {member.attendance ? (
                <div className="party-line att-member" id="attendance">
                  <div className="party-line-summary">
                    <span className="party-line-rate">
                      {member.attendance.plenary?.rate ?? "—"}
                      {member.attendance.plenary?.rate == null ? null : (
                        <span className="party-line-unit">%</span>
                      )}
                    </span>
                    <span className="party-line-label">
                      본회의 출석률
                      <span className="subtle">
                        {" "}
                        · 회의 {member.attendance.plenary?.meetings ?? 0}일 중 출석{" "}
                        {member.attendance.plenary?.attended ?? 0}일 · 결석{" "}
                        {member.attendance.plenary?.absent ?? 0} · 청가{" "}
                        {member.attendance.plenary?.leave ?? 0} · 출장{" "}
                        {member.attendance.plenary?.trip ?? 0}
                      </span>
                    </span>
                  </div>
                  <div className="party-line-summary">
                    <span className="party-line-rate">
                      {member.attendance.committee?.rate ?? "—"}
                      {member.attendance.committee?.rate == null ? null : (
                        <span className="party-line-unit">%</span>
                      )}
                    </span>
                    <span className="party-line-label">
                      상임위·특위 출석률
                      <span className="subtle">
                        {" "}
                        · 회의 {member.attendance.committee?.meetings ?? 0}일 중 출석{" "}
                        {member.attendance.committee?.attended ?? 0}일
                      </span>
                    </span>
                  </div>
                  <p className="subtle">
                    회의 출결부(본회의 회기별·상임위 월별) 기준입니다. 위의 표결 참여율과는
                    다른 지표로, 표결 명단이 아니라 회의일수와 출석 일수를 셉니다. 출결 자료는
                    회기·월이 끝난 뒤 1~2개월 늦게 공개되며, 최신 기준일은{" "}
                    <a href="/stats/#stats-attendance">의정 통계의 출석률</a>에서 확인할 수 있습니다.
                  </p>
                </div>
              ) : null}
              {partyLine && partyLine.rate != null ? (
                <div className="party-line">
                  <div className="party-line-summary">
                    <span className="party-line-rate">
                      {partyLine.rate}
                      <span className="party-line-unit">%</span>
                    </span>
                    <span className="party-line-label">
                      정당 일치율
                      <span className="subtle">
                        {" "}
                        · 표를 던진 {partyLine.total}건 중 {partyLine.matched}건
                      </span>
                    </span>
                  </div>
                  <div className="rate-bar" aria-hidden="true">
                    <span style={{ width: `${Math.min(partyLine.rate, 100)}%` }} />
                  </div>
                  <p className="subtle">
                    소속 정당 다수 의견과 같은 표를 던진 비율입니다(찬성·반대·기권
                    기준, 불참은 제외). 정당은 수집 시점 기준입니다.
                  </p>
                </div>
              ) : null}
              <div className="vote-tally">
                <span className="vote-chip vote-yes">찬성 {counts["찬성"]}</span>
                <span className="vote-chip vote-no">반대 {counts["반대"]}</span>
                <span className="vote-chip vote-abstain">기권 {counts["기권"]}</span>
                <span className="vote-chip vote-absent">불참 {counts["불참"]}</span>
              </div>
              <p className="subtle">
                수집된 본회의 표결 기준 단순 집계입니다. 평가나 점수가 아닙니다.
              </p>
            </section>

            <section className="section">
              <h2>최근 표결 기록</h2>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>의결일</th>
                      <th>의안</th>
                      <th>결과</th>
                      <th>표결</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((v) => (
                      <tr key={v.bill_id}>
                        <td>{formatDate(v.proc_dt)}</td>
                        <td>
                          <a href={`/votes/${v.bill_id}/`}>{v.bill_name}</a>
                        </td>
                        <td>{v.proc_result}</td>
                        <td>
                          <VoteMark value={v.result_vote} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {votes.length > RECENT_LIMIT ? (
                <p className="subtle">
                  최근 {RECENT_LIMIT}건만 표시합니다. (전체 {votes.length}건)
                </p>
              ) : null}
            </section>

            <div>
              <a
                href={
                  member.profile_url ||
                  "https://open.assembly.go.kr/portal/assm/search/memberSchPage.do"
                }
                target="_blank"
                rel="noopener noreferrer"
                className="source-link"
              >
                국회 의원 정보 원문 확인 ↗
              </a>
            </div>
          </div>
        </article>

        <p className="disclaimer">
          표결 기록은 국회 본회의 표결정보(열린국회정보 Open API)를 그대로
          옮긴 것입니다. 정확한 내용은 국회 원문에서 확인하세요.
        </p>
      </main>

      <SiteFooter />
    </>
  );
}

function VoteMark({ value }) {
  const cls =
    value === "찬성"
      ? "vote-yes"
      : value === "반대"
        ? "vote-no"
        : value === "기권"
          ? "vote-abstain"
          : "vote-absent";
  return <span className={`vote-chip ${cls}`}>{value}</span>;
}
