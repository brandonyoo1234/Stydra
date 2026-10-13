import Link from "next/link";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { rivalNamed } from "@/lib/comparison";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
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

const LINE = `1px solid ${S.border}`;
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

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
    body: "This is the whole difference, and everything below it is detail. Anki is a scheduler with an empty deck in it: the hours go into typing the cards, and most people who quit Anki quit there rather than at the reviewing. Stydra takes the PDF, the slides, the lecture’s YouTube link or the photographed page you already have and gives you the deck back, one idea per card, editable before you keep it.",
  },
  {
    title: "…and hands them to Anki if that’s where you want them",
    body: "Every pack exports as a CSV with Anki’s own import header on it — separator, columns, HTML off — so it opens as Question and Answer fields rather than one mangled column. Nothing here asks you to abandon a collection you have been building for years. Generate in Stydra, review in Anki, and you have skipped the only part of Anki that is genuinely tedious.",
  },
  {
    title: "It grades what you meant, not what you typed",
    body: "Anki does have typed answers — {{type:Field}} — and it is worth knowing that it compares your string to the field character by character, so a right answer in different words comes back red. Stydra’s Recall Mode hides the card, takes a couple of sentences in your own words, and grades their meaning against the answer on the card — right, partly right or wrong, with a sentence on what you missed. That is the difference between checking your spelling and checking your understanding.",
  },
  {
    title: "Wrong answers come back explained",
    body: "Miss a quiz question and you get the misconception behind it written out from the cards in your pack, rather than the correct option shown again. Anki shows you the back of the card; what the back of the card cannot tell you is why you thought the other thing.",
  },
  {
    title: "You can ask it questions — typed or out loud",
    body: "An AI chat with your packs’ cards in front of it, and a live voice tutor you can talk to about them. Explaining a topic in speech is how you find the holes in it; a deck of cards cannot answer a follow-up.",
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
    a: "For scheduling, yes, and it isn’t close — FSRS with a retention target you set yourself is the best scheduler in the category, it is free, it works offline, and your collection is a file you own. If you already have a deck you maintain and a habit of reviewing it, you do not have a problem Stydra solves. The problem Stydra solves is the deck not existing yet.",
  },
  {
    q: "Can I import my Anki deck into Stydra?",
    a: "No — there is no .apkg importer, and we would rather say so than imply one. It goes the other way: Stydra exports its cards as a CSV written with Anki’s import header, so a pack generated here drops into your collection in a few clicks. If your cards already live in Anki, keep them there.",
  },
  {
    q: "Doesn’t Anki already do weak spots?",
    a: "It does, and anyone telling you otherwise hasn’t opened the manual. Custom Study will build a filtered deck of “review forgotten cards” — everything you answered Again within a window you choose. Stydra’s weak-spots pool is the same idea with the setup removed: it is one tap and it is already filtered.",
  },
  {
    q: "Is Stydra free?",
    a: `There is a free plan, and it isn’t a trial — it doesn’t expire. It covers three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, five photo-solver questions a month, ${PLAN_CHAT_QUOTA.free} AI tutor replies a month — typed or spoken — and the social side in full. Unlimited tutor replies are on Pro; the audio recap is on Max. The demo needs no account at all. Anki is free in a stronger sense than that: free software, no plan, no account, forever.`,
  },
  {
    q: "Is Stydra affiliated with Anki?",
    a: "No. Anki is open-source software with its own authors and community, we have nothing to do with it, and nothing on this page is written or approved by them. It’s our reading of Anki’s own manual and download page as of August 2026 — tell us if any of it is out of date and we’ll correct it.",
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

      <main id="main" tabIndex={-1}>
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-12 sm:pb-20 sm:pt-20">
          <p className="label">Comparison · August 2026</p>
          <h1
            className="font-display mt-3 max-w-[14.5em] text-[2.5rem] font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
            style={{ color: S.text }}
          >
            Stydra vs Anki
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            We make one of these two, so read this with that in mind. Here is the part
            most pages like this won&rsquo;t say: Anki is better than us at the thing Anki
            does. Its scheduler is the best in the category, it&rsquo;s free software, it
            works offline, and your collection is a file you own rather than an account
            you rent. Nothing below asks you to give that up. The question this page is
            actually about is who types the cards — and what happens when you flip one
            over and think &ldquo;yeah, I knew that&rdquo;.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/try" className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline">
              Try the free demo
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
            <Link href="/#pricing" className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base no-underline">
              See pricing
            </Link>
          </div>
        </div>

        <section className="rise mx-auto max-w-6xl px-6 py-16 sm:py-20" style={{ borderTop: LINE }}>
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
                What both tools do
              </h2>
              <p className="mt-4 max-w-[28em] text-base leading-relaxed" style={{ color: S.prose }}>
                Anki got here first on all three, and on the first one it is still ahead.
              </p>
            </div>
            <ul className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {SAME.map((item) => (
                <li key={item} className="flex max-w-[var(--measure)] items-start gap-3 py-3.5 text-[15px] leading-relaxed" style={{ color: S.text }}>
                  <Icon name="check" size={16} weight={2.25} color="var(--primary)" className="mt-1 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="rise mx-auto max-w-6xl px-6 py-16 sm:py-20" style={{ borderTop: LINE }}>
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
                Where Stydra is actually different
              </h2>
              <p className="mt-4 max-w-[28em] text-base leading-relaxed" style={{ color: S.prose }}>
                All of it comes off one observation: Anki assumes the deck already exists,
                and for most students it never does.
              </p>
            </div>
            <div className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {DIFFERENT.map((item) => (
                <div key={item.title} className="py-6">
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>
                    {item.title}
                  </h3>
                  <p className="mt-2 max-w-[var(--measure)] text-[15px] leading-relaxed" style={{ color: S.prose }}>
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* One featured panel and one hairline column, the way the pricing
            cards on the landing page are laid out: the recommendation is the
            panel, and the honest alternative is not dressed down into a card. */}
        <section className="rise mx-auto max-w-6xl px-6 py-16 sm:py-20" style={{ borderTop: LINE }}>
          <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="pt-5 lg:col-span-5" style={{ borderTop: LINE }}>
              <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                Stick with Anki if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.prose }}>
                <li>You already have decks you maintain and a review habit that holds.</li>
                <li>You need it offline, free forever, and stored as a file you control.</li>
                <li>You want the scheduler tuned exactly your way — FSRS parameters, retention, the lot.</li>
              </ul>
            </div>
            <div className="panel p-6 sm:p-7 lg:col-span-7" style={{ borderColor: TINT_BORDER }}>
              <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                Try Stydra if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.text }}>
                <li>You&rsquo;ve installed Anki twice and never got past making the cards.</li>
                <li>You want to type the answer from memory and be told what you actually missed.</li>
                <li>You&rsquo;d happily keep Anki — you just want something else to write the deck first.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="rise mx-auto max-w-6xl px-6 py-16 sm:py-20" style={{ borderTop: LINE }}>
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <h2 className="font-display text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
                Questions
              </h2>
            </div>
            <dl className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {QA.map((f) => (
                <div key={f.q} className="grid gap-2 py-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-8">
                  <dt className="text-base font-semibold" style={{ color: S.text }}>
                    {f.q}
                  </dt>
                  <dd className="text-[15px] leading-relaxed" style={{ color: S.prose }}>
                    {f.a}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="rise mx-auto max-w-6xl px-6 pb-16 pt-20 sm:pt-28" style={{ borderTop: LINE }}>
          <h2
            className="font-display max-w-[13em] text-4xl font-bold leading-[1.04] sm:text-5xl"
            style={{ color: S.text }}
          >
            Let something else write the deck
          </h2>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            Paste a chapter and watch it become cards. No account, no card, nothing to
            cancel — and if you like them, export them straight into Anki.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/try" className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline">
              Try the free demo
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
            <Link href="/#pricing" className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base no-underline">
              See pricing
            </Link>
          </div>

          <p className="mt-12 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.muted }}>
            Written August 2026, from Anki&rsquo;s own manual and download page. Anki is
            independent open-source software; Stydra is not affiliated with, endorsed by,
            or connected to it, and product names and trademarks belong to their
            respective owners. Something out of date or unfair here? Tell us at{" "}
            <a href={SUPPORT_MAILTO} className="underline underline-offset-4" style={{ color: S.text }}>{SUPPORT_EMAIL}</a>{" "}
            and we&rsquo;ll correct it.
          </p>

          <SiblingLinks currentPath="/vs/anki" />
        </section>
      </main>
    </div>
  );
}
