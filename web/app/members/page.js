import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import { getAllMembers } from "@/lib/data";
import { summarizeTrialsByMember } from "@/lib/memberTrial";
import { getTrials } from "@/lib/trials";
import MembersExplorer from "./MembersExplorer";
import { pageSeo } from "@/lib/pageSeo.mjs";


const seo = pageSeo({
  path: "/members/",
  title: "국회의원",
  description:
    "22대 국회의원 목록과 지역구·정당, 표결 참여 현황.",
});

export const metadata = seo.metadata;

export default function MembersPage() {
  const all = getAllMembers();
  const members = all.filter((m) => !m.status || m.status === "재직");
  const departed = all
    .filter((m) => m.status === "이탈")
    .sort((a, b) => (a.hg_nm || "").localeCompare(b.hg_nm || "", "ko"));

  // lib/trials는 fs를 읽으므로 서버에서 요약해 직렬화 가능한 객체로 넘긴다.
  const trialInfo = summarizeTrialsByMember(getTrials());

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">국회의원</h1>
        <p className="page-lead">
          22대 국회의원의 기본 정보와 본회의 표결 참여 기록을 확인하세요. 표결
          기록은 국회 본회의 표결정보를 그대로 옮긴 것입니다. 수사·재판 중인
          의원에게는 <a href="/trials/">재판</a> 탭의 사건 상태 배지가 함께
          표시됩니다.
        </p>

        <div className="meta-line">
          <span>
            재직 의원 <strong>{members.length}명</strong>
            {departed.length ? (
              <>
                {" "}· 임기 중 이탈 <strong>{departed.length}명</strong>
              </>
            ) : null}
          </span>
          <span>출처 국회 열린국회정보</span>
        </div>

        <div className="members-actions">
          <a className="link-button" href="/members/compare/">
            두 의원 비교하기 →
          </a>
          <span className="subtle">
            정당·지역구·발의 건수·공동발의 겹침·표결 일치율을 나란히 봅니다.
          </span>
        </div>

        <MembersExplorer members={members} departed={departed} trialInfo={trialInfo} />
      </main>

      <SiteFooter />
    </>
  );
}
