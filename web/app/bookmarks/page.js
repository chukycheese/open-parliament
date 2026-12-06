import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BookmarksView from "./BookmarksView";
import { pageMetadata } from "@/lib/seo";


export const metadata = pageMetadata({
  path: "/bookmarks/",
  title: "북마크",
  description:
    "저장한 법안과 관심 의원, 저장한 키워드로 최신 법안을 모아 봅니다.",
});

export default function BookmarksPage() {
  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">내 북마크</p>
        <h1 className="page-title">저장한 법안·관심 의원·키워드</h1>
        <p className="page-lead">
          저장한 내용은 이 브라우저에만 남습니다(로그인 없음). 법안 목록·상세에서
          법안을 저장하고, 의원 상세에서 관심 의원을, 법안 목록·상세에서 검색어나
          태그를 저장하면 여기에 모입니다.
        </p>

        <BookmarksView />
      </main>

      <SiteFooter />
    </>
  );
}
