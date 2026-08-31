import type { Metadata } from "next";
import LocalizedLanding, { localeLandingMetadata } from "@/components/LocalizedLanding";

/**
 * The landing page in one language, at a URL that is that language.
 *
 * Nine files that differ by two characters, deliberately, rather than one
 * `app/[locale]/page.tsx`. A dynamic segment here would sit at the root and
 * catch every unmatched single-word path — `/pricing`, `/blog`, a typo — and
 * answer each of them with a landing page at a 200, which is how a site mints
 * unlimited duplicate URLs for a crawler to index. It would also break the
 * one-route-one-URL model that tests/crawl-contract.test.ts checks the whole
 * app against, for nine files' worth of savings. The list is generated from
 * `LOCALES` in tests/locale-pages.test.ts, so a language added without its
 * route fails rather than going quietly missing.
 *
 * Everything else is in components/LocalizedLanding.tsx.
 */
export function generateMetadata(): Promise<Metadata> {
  return localeLandingMetadata("ja");
}

export default function Page() {
  return <LocalizedLanding locale="ja" />;
}
