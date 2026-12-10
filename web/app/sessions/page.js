import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SessionActivity from "@/components/SessionActivity";
import { getStats } from "@/lib/data";
import { pageSeo } from "@/lib/pageSeo.mjs";


const seo = pageSeo({
  path: "/sessions/",
  title: "회기 활동",
  description:
    "22대 국회의 회기(정기회·임시회)별 개회일수, 본회의·상임위 전체회의 개최 일수, 회기별 법안 발의·처리 건수를 정리했습니다. 출처 국회 열린국회정보.",
});

export const metadata = seo.metadata;

export default function SessionsPage() {
  const stats = getStats();
  const sessions = stats?.sessions;

  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />
      <main className="shell page">
        <p className="eyebrow">국회 장부</p>
        <h1 className="page-title">회기 활동</h1>
        <p className="page-lead">
          국회는 정기회와 임시회로 나뉘어 열립니다. 회기마다 며칠 동안 문을 열었고
          본회의와 상임위 전체회의가 몇 번 열렸는지, 그 사이 법안이 얼마나 발의되고
          처리됐는지를 한 화면에 모았습니다.
        </p>

        <SessionActivity sessions={sessions} />
      </main>
      <SiteFooter />
    </>
  );
}
