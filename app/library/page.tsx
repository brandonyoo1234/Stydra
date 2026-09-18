import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { S } from "@/lib/theme-tokens";
import { shareMeta } from "@/lib/public-pages";
import {
  CURATED,
  LIBRARY_LISTED,
  LIBRARY_PATH,
  libraryRobots,
  sharePath,
} from "@/lib/public-library";

/**
 * The public shelf: study packs a stranger can open, read and study with no
 * account, listed on one page a search engine can find.
 *
 * English-only and hardcoded, for the same reason as app/vs/anki/page.tsx: this
 * page exists to catch English search intent for the subjects on the shelf, and
 * routing a directory of English study packs through ten dictionaries is nine
 * locales of maintenance for no additional traffic. The packs themselves are in
 * whatever language they were written in, and each one's own page is the
 * already-translated /share/[share_id].
 *
 * **The shelf is empty and that is the feature working.** lib/public-library.ts
 * is the long version; the short one is that a pack may only be listed here if
 * the person whose notes are in it said it could be, the app has never asked
 * anyone that question, and this site's own FAQ promises the opposite. So the
 * page below has two states and today it renders the second one — which is not
 * a placeholder for missing work, but the answer to "why is there nothing
 * here?", written for the reader who asks it.
 */

const TITLE = "Study pack library";

const DESCRIPTION =
  "Hand-picked Stydra study packs — flashcards, a quiz and a study guide each, free to open with no account.";

export const metadata: Metadata = {
  // Bare title: the root layout appends " · Stydra" through its title template.
  title: TITLE,
  description: DESCRIPTION,
  ...shareMeta({
    path: LIBRARY_PATH,
    title: `${TITLE} · Stydra`,
    description: DESCRIPTION,
  }),
  // A value, not a literal: this page is indexable exactly when it has
  // something to list, and lib/public-pages.ts submits it on the same
  // condition. tests/crawl-contract.test.ts holds the two together.
  robots: libraryRobots(),
};

const LINE = `1px solid ${S.border}`;

/**
 * What the page says while nothing is listed.
 *
 * Not an apology and not a "coming soon". A reader who got here from a search
 * for study packs is owed the reason there are none, and the reason happens to
 * be the most reassuring sentence this product can say about itself: your notes
 * are not somebody else's content to publish. So the empty state is a privacy
 * statement, and the way out is the same button every other public page ends
 * with.
 */
function EmptyShelf() {
  return (
    <div className="mt-10 p-6 sm:p-8" style={{ border: LINE, borderRadius: 16 }}>
      <h2 className="font-display text-xl font-bold" style={{ color: S.text }}>
        Nothing is listed here yet
      </h2>
      <p className="mt-3 max-w-[var(--measure)] leading-relaxed" style={{ color: S.prose }}>
        Packs on Stydra are private. Sending one to a classmate creates a link for the people you
        send it to and nothing more — it does not publish the pack, and it never puts anybody&rsquo;s
        notes on a page like this one.
      </p>
      <p className="mt-4 max-w-[var(--measure)] leading-relaxed" style={{ color: S.prose }}>
        A pack appears on this shelf only when the person who made it has asked for it to be
        published. Until they have, the honest thing for this page to say is that there is nothing on
        it. Your own packs are not affected either way.
      </p>
    </div>
  );
}

/** The shelf itself, once there is something on it. */
function Shelf() {
  return (
    <ul className="mt-10 list-none p-0" style={{ borderTop: LINE }}>
      {CURATED.map((pack) => (
        <li key={pack.shareId} style={{ borderBottom: LINE }}>
          <Link
            href={sharePath(pack.shareId)}
            className="block px-1 py-5 no-underline"
            style={{ color: S.text }}
          >
            <h2 className="font-display text-lg font-bold">{pack.title}</h2>
            <p className="mt-1.5 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
              {pack.blurb}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function LibraryPage() {
  return (
    <div className="min-h-screen" style={{ background: S.bg, color: S.text }}>
      <MarketingNav />

      <main id="main" tabIndex={-1}>
        <div className="mx-auto max-w-4xl px-6 pb-16 pt-12 sm:pb-20 sm:pt-20">
          <p className="label">Library</p>
          <h1
            className="font-display mt-3 max-w-[14.5em] text-[2.5rem] font-bold leading-[1.04] sm:text-5xl"
            style={{ color: S.text }}
          >
            Study packs you can open right now
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            Every pack here is flashcards, a quiz and a step-by-step guide, built from real notes.
            No account, no card — open one and start studying.
          </p>

          {LIBRARY_LISTED ? <Shelf /> : <EmptyShelf />}

          <section className="mt-16 pt-8" style={{ borderTop: LINE }}>
            <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
              Make one from your own notes
            </h2>
            <p className="mt-3 max-w-[var(--measure)] leading-relaxed" style={{ color: S.prose }}>
              Paste your notes — or a lecture, a PDF, a photo of a page — and get a pack like these
              in about twenty seconds. Free, and nothing you make is published unless you say so.
            </p>
            <Link
              href="/try"
              className="btn-glow tap relative mt-6 inline-flex items-center gap-2 px-5 py-3 no-underline"
            >
              Make my own pack — free
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
          </section>

          <SiblingLinks currentPath={LIBRARY_PATH} />
        </div>
      </main>
    </div>
  );
}
