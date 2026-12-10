import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getAllVotes, getSecretVotesFeed } from "@/lib/data";
import { pageSeo } from "@/lib/pageSeo.mjs";
import { VOTE_PAGE_SIZE } from "@/lib/voteFilter.mjs";
import SecretVotesSection from "./SecretVotes";
import VotesExplorer from "./VotesExplorer";

const seo = pageSeo({
  path: "/votes/",
  title: "본회의 표결",
  description:
    "22대 국회 본회의 표결 결과와 의원별 표결 명단.",
});

export const metadata = seo.metadata;

export default function VotesPage() {
  const votes = getAllVotes();
  const initialVotes = votes.slice(0, VOTE_PAGE_SIZE);
  const secretVotes = getSecretVotesFeed();

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">본회의 표결</h1>
        <p className="page-lead">
          22대 국회 본회의에서 표결된 의안과 결과입니다. 의원별 찬성·반대·기권·불참
          명단은 각 의안 페이지에서 확인할 수 있습니다.
        </p>

        <SecretVotesSection feed={secretVotes} />

        <div className="votes-explorer-head">
          <h2>의원별 표결 명단</h2>
          <div className="meta-line">
            <span>
              표결 <strong>{votes.length}건</strong>
            </span>
            <span>출처 국회 열린국회정보</span>
          </div>
        </div>

        <VotesExplorer initialVotes={initialVotes} totalCount={votes.length} />
      </main>

      <SiteFooter />
    </>
  );
}
