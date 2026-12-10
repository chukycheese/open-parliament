import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllVotes, getVote, staticParamsOrFallback } from "@/lib/data";
import VoteRoster from "@/components/VoteRoster";
import CitationCopyButton from "@/components/CitationCopyButton";
import { formatVoteCitation } from "@/lib/citation.mjs";
import { formatDate } from "@/lib/format";
import { partyColor } from "@/lib/parties";
import { OG_DEFAULTS, OG_IMAGE, SITE_URL } from "@/lib/seo";
import {
  breadcrumbJsonLd,
  jsonLdGraph,
  voteJsonLd,
} from "@/lib/structuredData.mjs";

export const dynamicParams = false;

const RESULTS = ["찬성", "반대", "기권", "불참"];
const EMPTY_PARAM = { id: "_empty" };

export function generateStaticParams() {
  // votes.json은 파이프라인 산출물이라 저장소에는 없다. 데이터가 없으면
  // output: export가 빈 배열을 거부하므로 안내용 경로 1개를 만든다.
  return staticParamsOrFallback(
    getAllVotes().map((v) => ({ id: v.bill_id })),
    EMPTY_PARAM,
  );
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = getVote(id);
  if (!data) return {};
  return {
    title: `표결 · ${data.vote.bill_name}`,
    description: `${formatDate(data.vote.proc_dt)} ${data.vote.proc_result} — 의원별 표결 명단`,
    alternates: { canonical: `/votes/${encodeURIComponent(id)}/` },
    openGraph: {
      title: `표결 · ${data.vote.bill_name}`,
      description: `${formatDate(data.vote.proc_dt)} ${data.vote.proc_result}`,
      type: "article",
      url: `${SITE_URL}/votes/${id}/`,
      ...OG_DEFAULTS,
    },
    twitter: {
      card: "summary_large_image",
      title: `표결 · ${data.vote.bill_name}`,
      description: `${formatDate(data.vote.proc_dt)} ${data.vote.proc_result}`,
      images: [OG_IMAGE.url],
    },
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
  // majority/differs는 VoteRoster 클라이언트 컴포넌트에서 computeMajority로 계산
  return Object.entries(parties).sort((a, b) => b[1].members.length - a[1].members.length);
}

export default async function VotePage({ params }) {
  const { id } = await params;
  const data = getVote(id);
  if (!data) {
    return (
      <>
        <SiteHeader />
        <main className="shell page">
          <a href="/votes/" className="breadcrumb">
            ← 표결 목록으로
          </a>
          <div className="empty">
            <p>
              표결 데이터가 아직 준비되지 않았습니다. 데이터 파이프라인이{" "}
              <code>web/data/votes.json</code>을 내보낸 뒤 다시 빌드하면 표결
              페이지가 생성됩니다.
            </p>
            <a className="empty-reset" href="/votes/">
              표결 목록으로
            </a>
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }
  const { vote, roster } = data;
  const matrix = buildPartyMatrix(roster);
  // photos는 roster JSON에 photo_url로 포함 (VoteRoster에서 m.photo_url 사용)

  const path = `/votes/${encodeURIComponent(id)}/`;

  return (
    <>
      <JsonLd
        data={jsonLdGraph([
          voteJsonLd(vote, path),
          breadcrumbJsonLd([
            { name: "국회 장부", path: "/" },
            { name: "본회의 표결", path: "/votes/" },
            { name: `표결 · ${vote.bill_name}` },
          ]),
        ])}
      />
      <SiteHeader />

      <main className="shell page">
        {/* RSC .txt 제거(CKCZ-78)로 인해 클라이언트 네비게이션이 404를 유발하므로
            일반 <a>로 전환 — 전체 리로드가 발생하지만 정적 사이트에서 안전한 선택 */}
        <a href="/votes/" className="breadcrumb">
          ← 표결 목록으로
        </a>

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
            <div className="article-bookmark-row">
              <CitationCopyButton text={formatVoteCitation(vote)} />
            </div>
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

            <VoteRoster billId={id} />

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