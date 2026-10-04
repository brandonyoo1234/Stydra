/**
 * Structured data for the landing page at `/`.
 *
 * Out of app/page.tsx so a test can call it — a page module may export only
 * what Next allows a page to export — and read the graph `/` emits rather than
 * a scrape of its source. The FAQPage node stays in app/page.tsx, mapped from
 * `LANDING_FAQ` where tests/faq.test.ts holds both landing surfaces to it; it
 * is passed in and goes into the graph as it comes.
 */
import en from "@/lib/i18n/dictionaries/en";
import { SITE_NAME, SITE_ORIGIN, canonicalUrl } from "@/lib/public-pages";

export function homeJsonLd(faqPage: object) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        // The same call `alternates.canonical: "/"` in app/page.tsx resolves to.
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
      /**
       * The site itself, under the name Google's site-name system reads for the
       * results header of a branded search — most of the clicks this site gets.
       * Facts only: the name, the domain people type, the address, the language
       * of this page's words. No ratings, no search action.
       */
      {
        "@type": "WebSite",
        name: SITE_NAME,
        // The bare domain, as people type it and as it appears in a results URL.
        alternateName: new URL(SITE_ORIGIN).host,
        url: canonicalUrl("/"),
        inLanguage: "en",
      },
      faqPage,
    ],
  };
}
