import Link from "next/link";
import { notFound } from "next/navigation";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers, getAllVotes, getVote } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { partyColor } from "@/lib/parties";

export const dynamicParams = false;

const RESULTS = ["찬성", "반대", "기권", "불참"];

export function generateStaticParams() {
  return getAllVotes().map((v) => ({ id: v.bill_id }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = getVote(id);
  if (!data) return {};
  return {
    title: `표결 · ${data.vote.bill_name}`,
    description: `${formatDate(data.vote.proc_dt)} ${data.vote.proc_result} — 의원별 표결 명단`,
  };
}

/** 정당별 집계와, 투표 참여자 중 정당 다수와 다른 표결(사실 표시)을 계산한다. */
function buildPartyMatrix(roster) {
  const parties = {};
  for (const r of roster) {
    const p = (parties[r.poly_nm] ??= { 찬성: 0, 반대: 0, 기권: 0, 불참: 0, members: [] });
    if (RESULTS.includes(r.result_vote)) p[r.result_vote] += 1;
    p.members.push(r);
  }
  for (const p of Object.values(parties)) {
    // 당론 = 해당 정당 투표 참여자(불참 제외)의 최다 표결. 동수면 없음.
    const participating = ["찬성", "반대", "기권"].map((k) => [k, p[k]]);
    participating.sort((a, b) => b[1] - a[1]);
    const [top, topN] = participating[0];
    const tie = participating[1][1] === topN;
    p.majority = topN > 0 && !tie ? top : null;
    for (const m of p.members) {
      m.differs =
        p.majority !== null && m.result_vote !== "불참" && m.result_vote !== p.majority;
    }
  }
  return Object.entries(parties).sort((a, b) => b[1].members.length - a[1].members.length);
}

export default async function VotePage({ params }) {
  const { id } = await params;
  const data = getVote(id);
  if (!data) notFound();
  const { vote, roster } = data;
  const matrix = buildPartyMatrix(roster);
  const photos = Object.fromEntries(
    getAllMembers().map((m) => [m.mona_cd, m.photo_url]),
  );
  const byResult = Object.fromEntries(
    RESULTS.map((k) => [k, roster.filter((r) => r.result_vote === k)]),
  );

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <Link href="/votes" className="breadcrumb">
          ← 표결 목록으로
        </Link>

        <article>
          <header className="article-header">
            <p className="eyebrow">본회의 표결</p>
            <h1 className="article-title">{vote.bill_name}</h1>
            <div className="badges">
              <span className="badge">{formatDate(vote.proc_dt)} 의결</span>
              <span className="badge badge-accent">{vote.proc_result}</span>
              {vote.bill_no ? (
                <span className="badge">의안번호 {vote.bill_no}</span>
              ) : null}
              <span className="badge">재적 {vote.total_cnt}명</span>
            </div>
            <div className="vote-tally">
              <span className="vote-chip vote-yes">찬성 {vote.yes_cnt}</span>
              <span className="vote-chip vote-no">반대 {vote.no_cnt}</span>
              <span className="vote-chip vote-abstain">기권 {vote.abstain_cnt}</span>
              <span className="vote-chip vote-absent">불참 {vote.absent_cnt}</span>
            </div>
            {vote.alt_bill_id ? (
              <p className="subtle">
                이 의안의 본회의 표결 원기록은 의안ID {vote.alt_bill_id}로
                등록되어 있습니다.
              </p>
            ) : null}
          </header>

          <div className="article-body">
            <section className="section">
              <h2>정당별 표결</h2>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>정당</th>
                    <th>찬성</th>
                    <th>반대</th>
                    <th>기권</th>
                    <th>불참</th>
                    <th>계</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map(([party, p]) => (
                    <tr key={party}>
                      <td>
                        <span
                          className="party-dot"
                          style={{ background: partyColor(party) }}
                          aria-hidden="true"
                        />
                        {party}
                      </td>
                      <td>{p["찬성"]}</td>
                      <td>{p["반대"]}</td>
                      <td>{p["기권"]}</td>
                      <td>{p["불참"]}</td>
                      <td>{p.members.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="subtle">
                재적의원 수는 표결 시점 기준입니다. 집계는 표결정보 원문 기준 단순 합계입니다.
              </p>
            </section>

            {RESULTS.map((result) => (
              <section className="section" key={result}>
                <h2>
                  {result} ({byResult[result].length}명)
                </h2>
                <div className="member-grid">
                  {byResult[result].map((m) => (
                    <Link
                      href={`/members/${m.mona_cd}`}
                      className="member-chip member-chip-photo"
                      key={m.mona_cd}
                      style={{ borderLeftColor: partyColor(m.poly_nm) }}
                    >
                      {photos[m.mona_cd] ? (
                        <img
                          src={photos[m.mona_cd]}
                          alt=""
                          className="member-thumb"
                          loading="lazy"
                        />
                      ) : null}
                      <span className="member-chip-text">
                        <strong>{m.hg_nm}</strong>
                        <span className="subtle" style={{ color: partyColor(m.poly_nm) }}>
                          {m.poly_nm}
                          {m.differs ? " · 다수와 다른 표결" : ""}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            ))}

            {vote.detail_link ? (
              <div>
                <a
                  href={vote.detail_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="source-link"
                >
                  국회 의안 원문 보기 ↗
                </a>
              </div>
            ) : null}
          </div>
        </article>

        <p className="disclaimer">
          표결 명단은 국회 본회의 표결정보(열린국회정보 Open API)를 그대로 옮긴
          것입니다. &ldquo;정당 다수와 다른 표결&rdquo;은 해당 정당 투표 참여자의 최다
          표결과 다르다는 사실 표시일 뿐, 평가나 점수가 아닙니다. 정확한 명단은
          국회 의안정보시스템 원문에서 확인하세요.
        </p>
      </main>

      <SiteFooter />
    </>
  );
}