import { notFound } from "next/navigation";
import BillArticle from "@/components/BillArticle";
import RelatedPetitionsBlock from "@/components/RelatedPetitionsBlock";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import {
  getAllMembers,
  getAllVotes,
  getBill,
  getBillAlternatives,
  getBillMap,
  getBillRelations,
  getCommitteeContacts,
  getLegislativeNotices,
  getMemberContacts,
  getMemberProposalsReverseMap,
  getPetitionsForBill,
  getStaticBillIds,
  getStaticBills,
  staticParamsOrFallback,
} from "@/lib/data";
import { alternativeContext } from "@/lib/billAlternatives.mjs";
import { buildBillOpinionContext } from "@/lib/billOpinion.mjs";
import { OG_DEFAULTS, OG_IMAGE, SITE_URL } from "@/lib/seo";
import {
  breadcrumbJsonLd,
  jsonLdGraph,
  legislationJsonLd,
} from "@/lib/structuredData.mjs";
import JsonLd from "@/components/JsonLd";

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
    alternates: { canonical: `/bills/${encodeURIComponent(id)}/` },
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

  const alternative = alternativeContext(getBillAlternatives(), id, {
    staticIds: getStaticBillIds(),
    knownIds: getBillMap(),
  });
  const opinion = buildBillOpinionContext(bill, {
    noticesPayload: getLegislativeNotices(),
    committeeContactsPayload: getCommitteeContacts(),
    memberContactsPayload: getMemberContacts(),
    members: getAllMembers(),
    memberProposalsReverse: getMemberProposalsReverseMap(),
    votes: getAllVotes(),
    alternative,
  });
  const relatedPetitions = getPetitionsForBill(id);
  const path = `/bills/${encodeURIComponent(id)}/`;

  return (
    <>
      <JsonLd
        data={jsonLdGraph([
          legislationJsonLd(bill, path),
          breadcrumbJsonLd([
            { name: "국회 장부", path: "/" },
            { name: "전체 법안", path: "/bills/" },
            { name: bill.bill_name },
          ]),
        ])}
      />
      <SiteHeader />
      <main className="shell page">
        <BillArticle
          bill={bill}
          staticDetail
          alternative={alternative}
          opinion={opinion}
          relations={getBillRelations(id)}
        />
        <RelatedPetitionsBlock petitions={relatedPetitions} />
      </main>
      <SiteFooter />
    </>
  );
}
