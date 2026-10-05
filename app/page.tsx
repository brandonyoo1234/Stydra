import type { Metadata } from "next";
import { Suspense } from "react";
import LandingPage from "./landing-page";
import { authFirstPaintStyle, landingFirstPaintScript, landingFirstPaintTable } from "@/lib/i18n/first-paint-script";
import { SITE_NAME, hreflangAlternates, shareMeta } from "@/lib/public-pages";
import { LANDING_FAQ } from "@/lib/faq";
import { homeJsonLd } from "@/lib/home-structured-data";
import { seoMeta } from "@/lib/i18n/seo-meta";

/**
 * The search-result line is the English row of lib/i18n/seo-meta.ts, the
 * table the nine translated landings read theirs from, so all ten name the
 * product — "AI flashcard maker" — rather than the layout's slogan default,
 * which is a headline nobody searches for. `absolute`, with the brand written
 * on: the root layout's `%s · Stydra` template applies to the segments below
 * it, not to the page in its own segment, so a plain string here would go out
 * without the brand a branded search matches. The share block is its own,
 * through the one builder — the homepage is a page like any other, and
 * `og:url` belonging to it is exactly why it may not sit in the layout above.
 *
 * The card is held to the rule the nine translated landings keep
 * (tests/share-head.test.ts): its title is the table's, without the suffix,
 * because `og:site_name` already says Stydra and a preview prints both; its
 * sentence is the search description, on X as everywhere else, with no shorter
 * `tweet` of its own to fall out of step; and it names `og:locale`, being the
 * English member of a set whose other nine name theirs.
 */
const seo = seoMeta("en");
const title = `${seo.title} · ${SITE_NAME}`;
const share = shareMeta({
  path: "/",
  title: seo.title,
  description: seo.description,
  locale: "en",
});

export const metadata: Metadata = {
  ...share,
  title: { absolute: title },
  description: seo.description,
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
 * Structured data for the landing page: the graph is built in
 * lib/home-structured-data.ts (SoftwareApplication, WebSite, FAQPage).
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

const jsonLd = homeJsonLd({ "@type": "FAQPage", mainEntity: faqs });

export default function Page() {
  // Rewrites the prerendered English hero and bar in the reader's language
  // before the JavaScript arrives (lib/i18n/first-paint.ts), as
  // app/try/layout.tsx does for /try. After the page, so the words it marks
  // have been parsed when it runs, and in a Suspense boundary of its own, so
  // its bytes come after the page's boundary rather than pushing that
  // boundary over React's inline-chunk budget (app/auth/layout.tsx).
  const script = landingFirstPaintScript(landingFirstPaintTable());
  return (
    <>
      {/* Escaping `<` guards against HTML injection if dictionary copy ever
          contains markup — see the Next.js JSON-LD guide. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <LandingPage />
      <Suspense fallback={null}>
        <style dangerouslySetInnerHTML={{ __html: authFirstPaintStyle() }} />
        <script dangerouslySetInnerHTML={{ __html: script }} />
      </Suspense>
    </>
  );
}
