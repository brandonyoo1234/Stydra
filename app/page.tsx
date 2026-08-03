import type { Metadata } from "next";
import LandingPage from "./landing-page";
import en from "@/lib/i18n/dictionaries/en";
import { LANDING_FAQ } from "@/lib/faq";
import { canonicalUrl } from "@/lib/public-pages";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * Structured data for the landing page.
 *
 * The questions come from `LANDING_FAQ`, which is also the list the page below
 * renders — one array, mapped twice. It used to be `[1, 2, 3, 4, 5]` here and
 * five `t("landing.faq.q…")` calls in `app/landing-page.tsx`, which is two
 * lists that had to agree with nothing making them: Google penalises FAQPage
 * markup that doesn't match visible content, and a sixth question would have
 * reached the page and not the markup.
 */
const faqs = LANDING_FAQ.map((f) => ({
  "@type": "Question",
  name: f.q,
  acceptedAnswer: { "@type": "Answer", text: f.a },
}));

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "Stydra",
      // The same call `alternates.canonical: "/"` above resolves to.
      url: canonicalUrl("/"),
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      description: en.landing.hero.subtitle,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Free plan — create study packs with no credit card.",
      },
    },
    { "@type": "FAQPage", mainEntity: faqs },
  ],
};

export default function Page() {
  return (
    <>
      {/* Escaping `<` guards against HTML injection if dictionary copy ever
          contains markup — see the Next.js JSON-LD guide. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <LandingPage />
    </>
  );
}
