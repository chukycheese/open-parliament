import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllVotes } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";


export const metadata = pageMetadata({
  path: "/votes/",
  title: "본회의 표결",
  description:
    "22대 국회 본회의 표결 결과와 의원별 표결 명단.",
});

export default function VotesPage() {
  const votes = getAllVotes();

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">본회의 표결</h1>
        <p className="page-lead">
          22대 국회 본회의에서 가결된 의안의 표결 결과입니다. 의원별 찬성·반대·기권·불참
          명단은 각 의안 페이지에서 확인할 수 있습니다.
        </p>

        <div className="meta-line">
          <span>
            표결 <strong>{votes.length}건</strong>
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        <div className="bill-list">
          {votes.map((v) => (
            <div className="card" key={v.bill_id}>
              <h3 className="card-title">
                <a href={`/votes/${v.bill_id}/`}>{v.bill_name}</a>
              </h3>
              <div className="badges">
                <span className="badge">{formatDate(v.proc_dt)} 의결</span>
                <span className="badge badge-accent">{v.proc_result}</span>
                {v.bill_no ? (
                  <span className="badge">의안번호 {v.bill_no}</span>
                ) : null}
              </div>
              <div className="vote-tally">
                <span className="vote-chip vote-yes">찬성 {v.yes_cnt}</span>
                <span className="vote-chip vote-no">반대 {v.no_cnt}</span>
                <span className="vote-chip vote-abstain">기권 {v.abstain_cnt}</span>
                <span className="vote-chip vote-absent">불참 {v.absent_cnt}</span>
              </div>
            </div>
          ))}
        </div>
      </main>

      <SiteFooter />
    </>
  );
}