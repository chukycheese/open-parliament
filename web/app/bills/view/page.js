import JsonLd from "@/components/JsonLd";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { pageSeo } from "@/lib/pageSeo.mjs";
import BillDetailClient from "./BillDetailClient";

const seo = pageSeo({
  path: "/bills/view/",
  title: "법안 상세",
  description: "국회에 발의된 법안의 핵심 요약과 심사 경과를 확인합니다.",
  kind: "webpage",
});

export const metadata = seo.metadata;

export default function BillViewPage() {
  return (
    <>
      <SiteHeader />
      <JsonLd data={seo.jsonLd} />
      <main className="shell page">
        <BillDetailClient />
      </main>
      <SiteFooter />
    </>
  );
}
