import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllVotes } from "@/lib/data";
import { pageMetadata } from "@/lib/seo";
import { VOTE_PAGE_SIZE } from "@/lib/voteFilter.mjs";
import VotesExplorer from "./VotesExplorer";

export const metadata = pageMetadata({
  path: "/votes/",
  title: "본회의 표결",
  description:
    "22대 국회 본회의 표결 결과와 의원별 표결 명단.",
});

export default function VotesPage() {
  const votes = getAllVotes();
  const initialVotes = votes.slice(0, VOTE_PAGE_SIZE);

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">의정 모니터링</p>
        <h1 className="page-title">본회의 표결</h1>
        <p className="page-lead">
          22대 국회 본회의에서 표결된 의안과 결과입니다. 의원별 찬성·반대·기권·불참
          명단은 각 의안 페이지에서 확인할 수 있습니다.
        </p>

        <div className="meta-line">
          <span>
            표결 <strong>{votes.length}건</strong>
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        <VotesExplorer initialVotes={initialVotes} totalCount={votes.length} />
      </main>

      <SiteFooter />
    </>
  );
}