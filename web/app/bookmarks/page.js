import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { getAllBills } from "@/lib/data";
import BookmarksView from "./BookmarksView";

export const metadata = {
  title: "북마크",
  description: "관심 의원과 저장한 키워드로 최신 법안을 모아 봅니다.",
};

// 클라이언트로 넘길 법안은 화면에 필요한 필드만 추린다 (전체 6MB → 약 1MB).
const LIST_FIELDS = [
  "bill_id",
  "bill_name",
  "one_line_summary",
  "tags",
  "propose_date",
  "proposer",
  "proc_result",
  "proc_dt",
];

function pickBill(bill) {
  const picked = {};
  for (const field of LIST_FIELDS) picked[field] = bill[field] ?? null;
  return picked;
}

export default function BookmarksPage() {
  const bills = getAllBills().map(pickBill);

  return (
    <>
      <SiteHeader />

      <main className="shell page">
        <p className="eyebrow">내 북마크</p>
        <h1 className="page-title">관심 의원과 키워드</h1>
        <p className="page-lead">
          저장한 내용은 이 브라우저에만 남습니다(로그인 없음). 의원 상세에서 관심
          의원을, 법안 목록·상세에서 검색어나 태그를 저장하면 여기에 모입니다.
        </p>

        <BookmarksView bills={bills} />
      </main>

      <SiteFooter />
    </>
  );
}
