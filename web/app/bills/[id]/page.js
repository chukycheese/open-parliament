import { notFound } from "next/navigation";
import BillArticle from "@/components/BillArticle";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import {
  getBill,
  getBillAlternativeRelation,
  getStaticBills,
  staticParamsOrFallback,
} from "@/lib/data";
import { OG_DEFAULTS, OG_IMAGE, SITE_URL } from "@/lib/seo";

export const dynamicParams = false;

export function generateStaticParams() {
  return staticParamsOrFallback(
    getStaticBills().map((bill) => ({ id: bill.bill_id })),
    { id: "_empty" },
  );
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const bill = getBill(id);
  if (!bill) return {};
  return {
    title: bill.bill_name,
    description: bill.one_line_summary,
    openGraph: {
      title: bill.bill_name,
      description: bill.one_line_summary,
      type: "article",
      url: `${SITE_URL}/bills/${id}/`,
      ...OG_DEFAULTS,
    },
    twitter: {
      card: "summary_large_image",
      title: bill.bill_name,
      description: bill.one_line_summary,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function BillPage({ params }) {
  const { id } = await params;
  const bill = getBill(id);
  if (!bill) notFound();
  const altRelation = getBillAlternativeRelation(id);

  return (
    <>
      <SiteHeader />
      <main className="shell page">
        <BillArticle bill={bill} staticDetail altRelation={altRelation} />
      </main>
      <SiteFooter />
    </>
  );
}
