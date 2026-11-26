import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BookmarksList from "@/components/BookmarksList";
import { getAllBills } from "@/lib/data";

export const metadata = {
  title: "북마크",
  description: "북마크(즐겨찾기)한 법안 목록",
};

export default function BookmarksPage() {
  // 정적 export: 빌드 시 전체 법안을 클라이언트에 내려주고,
  // 북마크 ID(localStorage)로 클라이언트에서 필터링한다.
  const bills = getAllBills();

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">내 북마크</p>
        <h1 className="page-title">북마크한 법안</h1>
        <p className="page-lead">
          별(★)을 눌러 저장한 법안입니다. 북마크는 이 브라우저에만 저장되며,
          서버로 전송되지 않습니다.
        </p>

        <BookmarksList bills={bills} />
      </main>

      <SiteFooter />
    </>
  );
}
