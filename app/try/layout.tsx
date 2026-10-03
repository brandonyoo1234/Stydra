import type { Metadata } from "next";
import { Suspense } from "react";
import { authFirstPaintStyle, tryFirstPaintScript, tryFirstPaintTable } from "@/lib/i18n/first-paint-script";
import en from "@/lib/i18n/dictionaries/en";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";

/**
 * `/try` is a client component, so it can't export `metadata` itself. This
 * server layout supplies it instead.
 *
 * Worth getting right: the sitemap ranks /try at 0.9 — the highest-intent
 * public page we have — but without this it inherited the generic site-wide
 * title, so every search result for it read exactly like the homepage. The copy
 * here targets the actual query behind that intent ("no signup", "free",
 * "flashcards from notes") rather than restating the brand tagline.
 */
export const metadata: Metadata = {
  title: "Try it free — flashcards from your notes, no signup",
  description:
    "Paste any notes and watch Stydra build real flashcards in seconds. No account, no card, no email — see the actual output before you sign up for anything.",
  // The canonical, `og:url`, `og:site_name` and `og:type` all come off the one
  // path — see `shareMeta` in lib/public-pages.ts. Written out here, this block
  // carried a title, a description and a url and nothing else, and since Next
  // replaces an inherited `openGraph` rather than merging into it, the page went
  // out with no site name and no type at all.
  ...shareMeta({
    path: "/try",
    title: "Try Stydra free — flashcards from your notes, no signup",
    description:
      "Paste your notes, get real flashcards in seconds. No account needed — see the output first.",
    tweet: "Paste your notes, get real flashcards in seconds. No account needed.",
  }),
};

/**
 * Structured data. It lives here rather than in page.tsx for the same reason the
 * metadata does — the page is a client component.
 *
 * Three nodes, and deliberately only three:
 *
 * - `WebPage` names what this URL is and ties it to the site, so /try isn't read
 *   as a loose duplicate of the homepage. Its description comes from the
 *   dictionary rather than being retyped, so markup can't drift from the copy a
 *   crawler actually renders (the locale switch is client-side, so English is
 *   what gets crawled).
 * - `BreadcrumbList` is the one node here that still earns a visible SERP
 *   change: Google replaces the raw URL with the trail.
 * - `SoftwareApplication` carries the free `Offer`. This is the page whose whole
 *   pitch is "no card, no signup", and price 0 is the machine-readable form of
 *   exactly that.
 *
 * No `FAQPage` and no `HowTo`, though both would have been easy to write. /try
 * has no visible Q&A — marking up questions that aren't on the page is the
 * mismatch Google penalises — and HowTo rich results were retired in 2023, so it
 * would be markup that renders nothing and still has to be kept true.
 */
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "Try Stydra free — flashcards from your notes, no signup",
      url: canonicalUrl("/try"),
      description: en.growth.try.sub,
      isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Stydra", item: SITE_ORIGIN },
        { "@type": "ListItem", position: 2, name: "Try it free", item: canonicalUrl("/try") },
      ],
    },
    {
      "@type": "SoftwareApplication",
      name: "Stydra",
      url: SITE_ORIGIN,
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: "Free demo — no account and no card required.",
      },
    },
  ],
};

export default function TryLayout({ children }: { children: React.ReactNode }) {
  // Rewrites the prerendered English in the advert's language before the
  // JavaScript arrives (lib/i18n/first-paint.ts). After the page, so the words
  // it marks have been parsed when it runs, and in a Suspense boundary of its
  // own, so its bytes are sent after the page's boundary rather than pushing
  // that boundary over React's inline-chunk budget: app/auth/layout.tsx says
  // what that cost /auth before it was done this way.
  const script = tryFirstPaintScript(tryFirstPaintTable());
  return (
    <>
      {/* Escaping `<` guards against HTML injection if dictionary copy ever
          contains markup — same precaution as the landing page's JSON-LD. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      {children}
      <Suspense fallback={null}>
        <style dangerouslySetInnerHTML={{ __html: authFirstPaintStyle() }} />
        <script dangerouslySetInnerHTML={{ __html: script }} />
      </Suspense>
    </>
  );
}
