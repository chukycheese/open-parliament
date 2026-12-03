import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import BillDetailClient from "./BillDetailClient";

export const metadata = {
  title: "법안 상세",
  description: "국회에 발의된 법안의 핵심 요약과 심사 경과를 확인합니다.",
};

export default function BillViewPage() {
  return (
    <>
      <SiteHeader />
      <main className="shell page">
        <BillDetailClient />
      </main>
      <SiteFooter />
    </>
  );
}
