import type { Metadata } from "next";
import { PAID_PLANS } from "@mailvanta/backend/plans";

export const SITE_URL = "https://mailvayu.com";
export const SITE_NAME = "MailVayu";

/** Metadata for a public page: canonical link plus Open Graph and Twitter cards that match its title. */
export function pageMeta(path: string, title: string, description: string, extra: Metadata = {}): Metadata {
  const full = title.startsWith(SITE_NAME) ? title : `${title} | ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_IN", url: path, title: full, description },
    twitter: { card: "summary_large_image", title: full, description },
    ...extra,
  };
}

/** A schema.org block for search engines. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export const organizationLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/brand/icon-512.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "en-IN",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export const softwareLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  url: SITE_URL,
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "Email marketing software",
  operatingSystem: "Web",
  description: "Email campaign software that sends one campaign from many Gmail and Outlook email IDs, with daily limits per ID, paced sending and one shared inbox for replies.",
  publisher: { "@id": `${SITE_URL}/#organization` },
  offers: PAID_PLANS.map((p) => ({
    "@type": "Offer",
    name: `${p.name} plan`,
    price: p.monthly,
    priceCurrency: "INR",
    url: `${SITE_URL}/pricing`,
    description: `Up to ${p.maxAccounts} email IDs, billed monthly.`,
  })),
};

export function faqLd(items: [string, string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

export function breadcrumbLd(name: string, path: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name, item: `${SITE_URL}${path}` },
    ],
  };
}
