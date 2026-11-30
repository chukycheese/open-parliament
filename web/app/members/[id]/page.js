import { notFound } from "next/navigation";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers, getMember } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { partyColor } from "@/lib/parties";
import { getTrialsByMemberName } from "@/lib/trials";
import { statusTone } from "@/lib/trialConstants";

export const dynamicParams = false;

const RECENT_LIMIT = 30;

export function generateStaticParams() {
  return getAllMembers().map((m) => ({ id: m.mona_cd }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = getMember(id);
  if (!data) return {};
  return {
    title: `${data.member.hg_nm} 의원`,
    description: `${data.member.poly_nm} · ${data.member.orig_nm} · 표결 참여 현황`,
  };
}

export default async function MemberPage({ params }) {
  const { id } = await params;
  const data = getMember(id);
  if (!data) notFound();
  const { member, votes, proposals = [] } = data;
  const trials = getTrialsByMemberName(member.hg_nm);
  const counts = member.vote_counts;
  const recent = votes.slice(0, RECENT_LIMIT);
  const proposeCounts = member.propose_counts ?? { 대표발의: 0, 공동발의: 0 };

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <a href="/members" className="breadcrumb">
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
                <span className="badge">{member.orig_nm}</span>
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
              </div>
            </div>
          </header>

          <div className="article-body">
            <section className="section">
              <h2>소속 위원회</h2>
              <p>{member.cmits || "정보 없음"}</p>
              <p className="subtle">
                위원회·정당 정보는 수집 시점 기준이며, 임기 중 변동될 수 있습니다.
              </p>
            </section>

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
                          <span className="badge">{trial.status_detail}</span>
                        </div>
                        <h3>{trial.charges}</h3>
                        <p>{trial.summary}</p>
                      </article>
                    );
                  })}
                </div>
                <p className="subtle">
                  사건의 전체 경과와 출처는{" "}
                  <a href={`/trials/#m-${encodeURIComponent(member.hg_nm)}`}>
                    재판 탭의 {member.hg_nm} 의원 사건
                  </a>
                  에서 확인하세요. 기준일 2026-11-30.
                </p>
              </section>
            ) : null}

            <section className="section">
              <h2>발의 현황</h2>
              <div className="vote-tally">
                <span className="vote-chip">
                  대표발의 {proposeCounts["대표발의"] ?? 0}건
                </span>
                <span className="vote-chip">
                  공동발의 {proposeCounts["공동발의"] ?? 0}건
                </span>
              </div>
              {proposals.length ? (
                <>
                  <h3 className="block-title">최근 대표발의</h3>
                  <ul className="bullets">
                    {proposals.map((p, i) => (
                      <li key={`${p.bill_name}-${i}`}>
                        {p.bill_name}
                        <span className="subtle">
                          {" "}
                          · {formatDate(p.propose_dt)}
                          {p.proc_result ? ` · ${p.proc_result}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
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

            <section className="section">
              <h2>본회의 표결 참여 ({member.vote_total}건)</h2>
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