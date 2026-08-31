import type { Metadata } from "next";
import LandingPage from "./landing-page";
import en from "@/lib/i18n/dictionaries/en";
import { LANDING_FAQ } from "@/lib/faq";
import { canonicalUrl, hreflangAlternates, shareMeta } from "@/lib/public-pages";

/**
 * No `title` or `description`: the homepage's are the root layout's defaults,
 * and restating them here would put them through the `%s · Stydra` template.
 * The share block is its own, through the one builder — the homepage is a page
 * like any other, and `og:url` belonging to it is exactly why it may not sit in
 * the layout above.
 */
const share = shareMeta({
  path: "/",
  title: "Stydra — Stop re-reading. Start remembering.",
  description:
    "Turn your notes into flashcards, quizzes and study guides in seconds. Spaced repetition, an AI tutor that knows your material, and audio recaps.",
  tweet:
    "Turn your notes into flashcards, quizzes and study guides in seconds — and actually remember them on exam day.",
});

export const metadata: Metadata = {
  ...share,
  /**
   * The English page is a member of the translated cluster, not its parent, so
   * it carries the same `languages` map the other nine do. hreflang is only
   * honoured when it is reciprocal: `/es` naming `/` as its English alternate
   * is ignored unless `/` names `/es` back. Missing it here would therefore
   * void every annotation on all nine — the one page whose omission costs the
   * whole set.
   */
  alternates: { ...share.alternates, languages: hreflangAlternates() },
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
