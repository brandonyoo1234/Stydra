import type { Metadata } from "next";
import LandingPage from "./landing-page";
import en from "@/lib/i18n/dictionaries/en";
import { canonicalUrl } from "@/lib/public-pages";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * Structured data for the landing page.
 *
 * The FAQ answers are pulled from the English dictionary rather than retyped,
 * so the markup can't drift from the copy on the page — Google penalises
 * FAQPage markup that doesn't match visible content. Crawlers see the English
 * render (the locale switch is client-side), so English is the right source.
 */
const faqs = [1, 2, 3, 4, 5].map((n) => ({
  "@type": "Question",
  name: en.landing.faq[`q${n}` as "q1"],
  acceptedAnswer: { "@type": "Answer", text: en.landing.faq[`a${n}` as "a1"] },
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
