import SiteFooter from "@/components/SiteFooter";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import BookmarksView from "./BookmarksView";
import { pageSeo } from "@/lib/pageSeo.mjs";

const seo = pageSeo({
  path: "/bookmarks/",
  title: "내 장부",
  description:
    "저장한 지역구 의원과 관심 법안의 상태 변동, 관심 의원·키워드를 한곳에서 확인합니다.",
});

export const metadata = seo.metadata;

export default function BookmarksPage() {
  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />

      <main className="shell page">
        <p className="eyebrow">내 장부</p>
        <h1 className="page-title">저장한 법안·지역구 의원·키워드</h1>
        <p className="page-lead">
          저장한 내역과 지역구는 이 브라우저에만 남습니다(로그인 없음). 다시
          방문하면 저장한 법안의 처리 상태·입법예고·위원회 대안 반영 여부를
          최신 국회 기록과 비교해 알려 드립니다.
        </p>

        <BookmarksView />
      </main>

      <SiteFooter />
    </>
  );
}
