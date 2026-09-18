import type { Metadata } from "next";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import ExamplePack from "@/components/ExamplePack";
import { shareMeta } from "@/lib/public-pages";

/**
 * A finished study pack, at a permanent address, with nothing asked for first.
 *
 * The measured problem this answers: of the visitors an ad brought in, none
 * built a pack, and the only evidence on the site that the product produces
 * anything good sat on the far side of the demo they never started. A page can
 * claim "flashcards in about 20 seconds" in ten languages and still never show
 * one. This shows sixteen, plus the study guide and the concept list, plus the
 * notes all of it was written out of.
 *
 * It costs no new content and makes no new claim: the pack is
 * lib/demo-packs/<locale>, already translated, already shipped, already the
 * thing a new account's library is seeded with. See components/ExamplePack.tsx
 * for why the proof had to be an artifact rather than a testimonial.
 *
 * Indexable on purpose. It is ~2,500 words of real subject prose, it is the
 * page a "what do stydra flashcards look like" search wants, and its subject
 * (photosynthesis) is nowhere near the `/vs` pages or the four use-case pages,
 * so it cannibalises none of them.
 */
const TITLE = "See a finished Stydra pack — no account needed";
const DESCRIPTION =
  "The notes, and the study pack Stydra wrote from them: sixteen flashcards, a seven-step guide and ten key concepts. Read the whole thing without signing up.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // `openGraph` and `twitter` are replaced by a child rather than merged, so
  // both come off the one path through `shareMeta` — see lib/public-pages.ts.
  ...shareMeta({
    path: "/example",
    title: TITLE,
    description: "A real study pack — the notes that went in and the cards that came out. No signup.",
  }),
};

export default function ExamplePage() {
  return (
    <>
      <MarketingNav />
      <main id="main" tabIndex={-1}>
        <ExamplePack />
        <div className="mx-auto max-w-5xl px-5 pb-16">
          <SiblingLinks currentPath="/example" />
        </div>
      </main>
    </>
  );
}
