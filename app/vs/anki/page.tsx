import Link from "next/link";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { rivalNamed } from "@/lib/comparison";
import { Icon } from "@/components/Icon";

/**
 * English-only and hardcoded, for the same reason as /vs/turbolearn: this page
 * exists to catch English search intent ("anki alternative", "anki vs", "app
 * that makes anki cards for you"), and routing it through the dictionaries
 * would be nine locales of maintenance for no additional traffic.
 *
 * The angle is different from the other two comparison pages, and deliberately
 * so. Anki is free, open source, offline, and its scheduler is better than
 * ours; an Anki user reading a page that says otherwise closes it, and they
 * are the most sceptical audience this site has. So this page does not ask
 * anyone to leave Anki. It says what Anki is best at, then makes the one
 * argument that is actually true — that Stydra writes the deck and hands it
 * back as a file Anki imports — and lets a reader who wants both have both.
 * lib/export.ts is what makes that claim checkable: the CSV it produces
 * carries Anki's own `#separator` / `#columns` header.
 *
 * Do NOT add a claim that Anki lacks something without opening the manual at
 * docs.ankiweb.net first. It is twenty years old, it has an add-on for
 * everything, and one false claim discredits the rest of the page.
 */

/**
 * Named rather than inlined so the `WebPage` node below can read the same
 * string the `<meta name="description">` carries — see the note on the same
 * const in app/vs/turbolearn/page.tsx.
 */
const DESCRIPTION =
  "An honest, dated comparison of Stydra and Anki: what Anki does better, what Stydra adds on top, and how to use both together.";

export const metadata = {
  title: "Stydra vs Anki — an honest comparison",
  description: DESCRIPTION,
  ...shareMeta({
    path: "/vs/anki",
    title: "Stydra vs Anki — an honest comparison",
    description:
      "What Anki does better, what Stydra adds, and how to use both — Stydra writes the deck and exports a file Anki imports.",
  }),
};

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 25%, transparent)";

const ANKI = rivalNamed("Anki");

// Things both tools genuinely do, from lib/comparison.ts so this page and the
// landing page's table cannot say different things about the same product.
const SAME = ANKI.parity.map((p) => p.text);

// Things Stydra does that Anki does not. Every one of these was checked
// against docs.ankiweb.net, not against what we assumed a flashcard program
// from 2006 does.
const DIFFERENT: { title: string; body: string }[] = [
  {
    title: "It writes the cards for you",
    body: "This is the whole difference, and everything below it is detail. Anki is a scheduler with an empty deck in it: the hours go into typing the cards, and most people who quit Anki quit there rather than at the reviewing. Stydra takes the PDF, the slides, the lecture recording or the photographed page you already have and gives you the deck back, one idea per card, editable before you keep it.",
  },
  {
    title: "…and hands them to Anki if that's where you want them",
    body: "Every pack exports as a CSV with Anki's own import header on it — separator, columns, HTML off — so it opens as Question and Answer fields rather than one mangled column. Nothing here asks you to abandon a collection you have been building for years. Generate in Stydra, review in Anki, and you have skipped the only part of Anki that is genuinely tedious.",
  },
  {
    title: "It grades what you meant, not what you typed",
    body: "Anki does have typed answers — {{type:Field}} — and it is worth knowing that it compares your string to the field character by character, so a right answer in different words comes back red. Stydra's Recall Mode hides the card, takes a couple of sentences in your own words, and marks them against the source material: which parts you had, which you missed, and what you said that isn't right. That is the difference between checking your spelling and checking your understanding.",
  },
  {
    title: "Wrong answers come back explained",
    body: "Miss a quiz question and you get the misconception behind it written out from your own material, rather than the correct option shown again. Anki shows you the back of the card; what the back of the card cannot tell you is why you thought the other thing.",
  },
  {
    title: "You can ask it questions — typed or out loud",
    body: "An AI chat that has read your material, and a live voice tutor you can talk to about it. Explaining a topic in speech is how you find the holes in it; a deck of cards cannot answer a follow-up.",
  },
  {
    title: "An audio recap, a photo solver, and a plan for the exam",
    body: "Your material read back to you for the walk to campus, a camera that hints at a problem before it solves it, and a schedule worked backwards from the date of the exam. Anki has media inside cards and a very good scheduler; none of these three are things it sets out to do.",
  },
];

// What an Anki user actually types after "anki alternative" — and the two
// questions they ask that no marketing page answers honestly. Rendered
// visibly AND emitted as FAQPage below from this same array; Google penalises
// markup that doesn't match the page, and two copies is how that starts.
const QA: { q: string; a: string }[] = [
  {
    q: "Is Anki better than Stydra?",
    a: "For scheduling, yes, and it isn't close — FSRS with a retention target you set yourself is the best scheduler in the category, it is free, it works offline, and your collection is a file you own. If you already have a deck you maintain and a habit of reviewing it, you do not have a problem Stydra solves. The problem Stydra solves is the deck not existing yet.",
  },
  {
    q: "Can I import my Anki deck into Stydra?",
    a: "No — there is no .apkg importer, and we would rather say so than imply one. It goes the other way: Stydra exports its cards as a CSV written with Anki's import header, so a pack generated here drops into your collection in a few clicks. If your cards already live in Anki, keep them there.",
  },
  {
    q: "Doesn't Anki already do weak spots?",
    a: "It does, and anyone telling you otherwise hasn't opened the manual. Custom Study will build a filtered deck of “review forgotten cards” — everything you answered Again within a window you choose. Stydra's weak-spots pool is the same idea with the setup removed: it is one tap and it is already filtered.",
  },
  {
    q: "Is Stydra free?",
    a: "There is a free plan, and it isn't a trial — it doesn't expire. It covers three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, five photo-solver questions a month, and the social side in full. The AI tutor — typed or spoken — is on Pro; the audio recap is on Max. The demo needs no account at all. Anki is free in a stronger sense than that: free software, no plan, no account, forever.",
  },
  {
    q: "Is Stydra affiliated with Anki?",
    a: "No. Anki is open-source software with its own authors and community, we have nothing to do with it, and nothing on this page is written or approved by them. It's our reading of Anki's own manual and download page as of August 2026 — tell us if any of it is out of date and we'll correct it.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "Stydra vs Anki",
      url: canonicalUrl("/vs/anki"),
      description: DESCRIPTION,
      datePublished: "2026-08-31",
      isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
      about: [
        { "@type": "SoftwareApplication", name: "Stydra", applicationCategory: "EducationalApplication" },
        { "@type": "SoftwareApplication", name: "Anki", applicationCategory: "EducationalApplication" },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: QA.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function VsAnkiPage() {
  return (
    <div style={{ background: S.bg, color: S.text, minHeight: "100vh" }}>
      {/* Escaping `<` guards against HTML injection if copy ever contains
          markup — same precaution as the landing page's JSON-LD. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <MarketingNav />

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-5 pb-24 pt-14 sm:px-6">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em]" style={{ color: S.primary }}>
          Comparison · August 2026
        </p>
        <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl" style={{ color: S.text }}>
          Stydra vs Anki
        </h1>
        <p className="mt-5 text-base leading-relaxed" style={{ color: S.muted }}>
          We make one of these two, so read this with that in mind. Here is the part
          most pages like this won&apos;t say: Anki is better than us at the thing Anki
          does. Its scheduler is the best in the category, it&apos;s free software, it
          works offline, and your collection is a file you own rather than an account
          you rent. Nothing below asks you to give that up. The question this page is
          actually about is who types the cards — and what happens when you flip one
          over and think &ldquo;yeah, I knew that&rdquo;.
        </p>

        <section className="mt-14">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            What both tools do
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            Anki got here first on all three, and on the first one it is still ahead.
          </p>
          <ul className="mt-6 space-y-3">
            {SAME.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm leading-relaxed" style={{ color: S.text }}>
                <Icon name="check" size={16} weight={2.25} className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-bold" />
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            Where Stydra is actually different
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            All of it comes off one observation: Anki assumes the deck already exists,
            and for most students it never does.
          </p>
          <div className="mt-7 space-y-4">
            {DIFFERENT.map((item, i) => (
              <div
                key={item.title}
                className="rounded-2xl p-6"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
              >
                <div className="flex items-baseline gap-3">
                  {/* --accent, not --primary: 14px text on --surface, where
                      --primary drops to 4.37:1 in dusk. See the note in
                      tests/theme-contrast.test.ts. */}
                  <span className="font-display text-sm font-bold" style={{ color: S.accent }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="font-display text-base font-semibold" style={{ color: S.text }}>
                    {item.title}
                  </h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-16 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <h2 className="font-display text-base font-semibold" style={{ color: S.text }}>
              Stick with Anki if…
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed" style={{ color: S.muted }}>
              <li>You already have decks you maintain and a review habit that holds.</li>
              <li>You need it offline, free forever, and stored as a file you control.</li>
              <li>You want the scheduler tuned exactly your way — FSRS parameters, retention, the lot.</li>
            </ul>
          </div>
          <div className="rounded-2xl p-6" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <h2 className="font-display text-base font-semibold" style={{ color: S.text }}>
              Try Stydra if…
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed" style={{ color: S.text }}>
              <li>You&apos;ve installed Anki twice and never got past making the cards.</li>
              <li>You want to type the answer from memory and be told what you actually missed.</li>
              <li>You&apos;d happily keep Anki — you just want something else to write the deck first.</li>
            </ul>
          </div>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            Questions
          </h2>
          <div className="mt-6 space-y-5">
            {QA.map((f) => (
              <div key={f.q}>
                <h3 className="font-display text-base font-semibold" style={{ color: S.text }}>
                  {f.q}
                </h3>
                <p className="mt-2 text-sm leading-relaxed" style={{ color: S.muted }}>
                  {f.a}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-16 rounded-2xl p-8" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <h2 className="font-display text-xl font-bold" style={{ color: S.text }}>
            Let something else write the deck
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            Paste a chapter and watch it become cards. No account, no card, nothing to
            cancel — and if you like them, export them straight into Anki.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/try" className="btn-glow rounded-full px-6 py-3 text-sm font-semibold no-underline">
              Try the free demo
            </Link>
            <Link href="/#pricing" className="btn-ghost rounded-full px-6 py-3 text-sm font-semibold no-underline">
              See pricing
            </Link>
          </div>
        </section>

        <p className="mt-12 text-xs leading-relaxed" style={{ color: S.muted }}>
          Written August 2026, from Anki&apos;s own manual and download page. Anki is
          independent open-source software; Stydra is not affiliated with, endorsed by,
          or connected to it, and product names and trademarks belong to their
          respective owners. Something out of date or unfair here? Tell us at{" "}
          <a href="mailto:brandonyoo3147@gmail.com" style={{ color: S.primary }}>brandonyoo3147@gmail.com</a>{" "}
          and we&apos;ll correct it.
        </p>

        <SiblingLinks currentPath="/vs/anki" />
      </main>
    </div>
  );
}
