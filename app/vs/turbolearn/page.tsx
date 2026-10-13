import Link from "next/link";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { TURBO_PARITY, rivalNamed } from "@/lib/comparison";
import { checkedMonth } from "@/lib/comparison-date";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
import { Icon } from "@/components/Icon";

/**
 * Deliberately English-only and hardcoded — this page exists to catch English
 * search intent ("turbolearn alternative", "turbolearn vs"), so routing it
 * through the i18n dictionaries would add 9 locales of maintenance for zero
 * additional traffic.
 *
 * Every claim here is checkable against both products' public pages as of
 * the matrix's `checked` date. Do NOT add a row claiming Turbo AI lacks
 * something without checking their site first — they ship fast, and one false
 * claim discredits the whole table (and is a legal problem).
 */
/**
 * The rival's name and the date it was checked both come from the matrix. This
 * page said only "TurboLearn" and named a month by hand while the landing table
 * two clicks away had a "Turbo AI" column checked a month later, so a visitor
 * arrived at a differently named product with an older date. The name people
 * still search for sits beside the matrix's in the title, the h1, the
 * description and one question; the URL keeps it too. Nothing here says how
 * the two names are related, because nothing in this repo sources that.
 *
 * In running prose the name is written out rather than interpolated: the built
 * page rendered `{TURBO.name} is a good product` as "Turbo AIis a good
 * product", the space after the expression gone. tests/comparison.test.ts
 * holds the written name to the matrix's instead.
 */
const TURBO = rivalNamed("Turbo AI");
const SEARCHED_AS = "TurboLearn";
const HEADING = `Stydra vs ${TURBO.name} (${SEARCHED_AS})`;
const TITLE = `${HEADING} — honest comparison`;
const CHECKED_MONTH = checkedMonth(TURBO.checked);

/**
 * Named rather than inlined so the `WebPage` node below can read the same
 * string the `<meta name="description">` carries — `metadata` is untyped here,
 * and spreading a helper into it would widen `metadata.description` away from
 * `string`.
 */
const DESCRIPTION =
  `An honest, dated comparison of Stydra and ${TURBO.name} (${SEARCHED_AS}): what both tools do, where they actually differ, and which one fits how you study.`;

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // See the note in app/free-flashcard-maker/page.tsx: a child's `openGraph` and
  // `twitter` blocks replace the root layout's rather than merging with them,
  // which is why both come off the one path through `shareMeta`.
  ...shareMeta({
    path: "/vs/turbolearn",
    title: TITLE,
    description:
      "What both tools do, where they actually differ, and which one fits how you study.",
  }),
};

const LINE = `1px solid ${S.border}`;
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

// Things both products genuinely do. Saying so out loud is what makes the
// second table believable — and it lives in lib/comparison.ts next to the
// landing page's table, because for a while the two disagreed and the table
// was the one that was wrong.
const SAME = TURBO_PARITY.map((p) => p.text);

// Things Stydra does that Turbo AI does not advertise. Each one maps to a
// route that actually exists in this app.
const DIFFERENT: { title: string; body: string }[] = [
  {
    title: "It makes you answer from memory, then grades you",
    body: "Recall Mode hides the card and asks you to type the answer in your own words. The AI compares what you wrote to the real answer and tells you which parts you actually had. Flipping a card and thinking “yeah, I knew that” is the single most common way students revise for hours and still blank in the exam.",
  },
  {
    title: "It tells you why your wrong answer was wrong",
    body: "Miss a quiz question and you get an explanation of the specific misconception, written from the cards in your pack — not a restatement of the correct option.",
  },
  {
    title: "A session made only of your weak spots",
    body: "Every rating you give feeds a weak-spots pool. One tap builds a session out of nothing but the cards you keep fumbling, instead of another pass over the whole deck.",
  },
  {
    title: "A photo solver that hints before it solves",
    body: "Photograph a problem and you get a nudge in the right direction first. The full worked solution is one tap away when you want it — but you get the chance to solve it yourself, which is the part that has to happen before the exam.",
  },
  {
    title: "A live voice tutor",
    body: "Talk out loud with a tutor that has your pack in front of it. Explaining a topic in speech is how you find the holes in it — silently re-reading never surfaces them.",
  },
  {
    title: "A study plan built from your exam dates",
    body: "Tell Stydra when the exam is and it works backwards into what to review each day, rather than leaving you to guess how to spread the material.",
  },
];

// The questions someone actually types after "turbolearn alternative": what it
// costs, whether their existing material moves over, and whether this page can
// be trusted at all. Rendered visibly AND emitted as FAQPage below from this
// same array — Google penalises markup that doesn't match the page, and two
// copies of the same text is exactly how that drift starts.
const QA: { q: string; a: string }[] = [
  {
    q: "Is Stydra free?",
    a: `There is a free plan, and it isn’t a trial — it doesn’t expire. It covers three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, five photo-solver questions a month, ${PLAN_CHAT_QUOTA.free} AI tutor replies a month — typed or spoken — and the social side in full: shared packs, study groups, friends and the XP leaderboard. Unlimited tutor replies and deep-dive articles are on Pro; the audio recap is on Max. The demo needs no account at all.`,
  },
  {
    q: "Can I move my Turbo AI notes into Stydra?",
    a: "Not directly — there’s no importer between the two. What you do instead is re-upload the source material: the PDF, slide deck or notes you made the original from, or paste the lecture’s YouTube link — there’s no audio or video upload. That takes a couple of minutes per subject and gives you a cleaner pack than a converted one would.",
  },
  {
    q: "What does Stydra do that Turbo AI doesn’t?",
    a: "The short version: Stydra tests you rather than only producing material. Recall Mode makes you type the answer from memory and grades what you wrote, wrong quiz answers come back with an explanation of the specific misconception, a weak-spots pool builds sessions from just the cards you keep missing, the photo solver hints before it solves, and a study plan works backwards from your exam date.",
  },
  {
    q: `Is Stydra affiliated with ${TURBO.name} (${SEARCHED_AS})?`,
    a: `No. We make Stydra, ${TURBO.name} is a separate company, and there is no partnership between them. Nothing on this page is written or approved by ${TURBO.name} — it’s our reading of their public product pages as of ${CHECKED_MONTH}, and we’ll correct anything that’s out of date if you tell us.`,
  },
  {
    q: "Which one should I actually pick?",
    a: "If your problem is that turning lectures into usable notes takes you too long, both tools solve it and you should pick on price and interface. If your problem is that you revise for hours and still blank in the exam, that’s a testing problem rather than a materials problem, and it’s the one Stydra is built around. Try the free demo on a topic you already studied and see whether you can actually recall it.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: HEADING,
      url: canonicalUrl("/vs/turbolearn"),
      description: DESCRIPTION,
      datePublished: "2026-07-01",
      dateModified: TURBO.checked,
      isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
      about: [
        { "@type": "SoftwareApplication", name: "Stydra", applicationCategory: "EducationalApplication" },
        { "@type": "SoftwareApplication", name: TURBO.name, alternateName: SEARCHED_AS, applicationCategory: "EducationalApplication" },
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

export default function VsTurbolearnPage() {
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
          <p className="label">Comparison · {CHECKED_MONTH}</p>
          <h1
            className="font-display mt-3 max-w-[14.5em] text-[2.5rem] font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
            style={{ color: S.text }}
          >
            {HEADING}
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            We make one of these two, so read this with that in mind. What follows is
            still the comparison we&rsquo;d want to read: Turbo AI is a good product and
            most of what it does, Stydra does too. The honest question isn&rsquo;t which
            one has more features — it&rsquo;s whether you want a tool that turns your
            notes into study material, or one that also forces you to prove you&rsquo;ve
            learned it.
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
                If you only need the following, either tool will serve you — pick on price
                and on which interface you prefer.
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
                These are the parts Turbo AI doesn&rsquo;t advertise. They all come from the
                same idea: generating material is the easy half, and testing yourself
                against it is the half that moves a grade.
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
                Stick with Turbo AI if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.prose }}>
                <li>You mainly want clean notes and summaries out of long lectures.</li>
                <li>You already have a revision routine and just need the material produced.</li>
                <li>You&rsquo;re happy with it. Switching tools mid-term costs you time you don&rsquo;t have.</li>
              </ul>
            </div>
            <div className="panel p-6 sm:p-7 lg:col-span-7" style={{ borderColor: TINT_BORDER }}>
              <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                Try Stydra if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.text }}>
                <li>You revise for hours and still freeze when the question is phrased differently.</li>
                <li>You want to be told where you&rsquo;re weak instead of guessing.</li>
                <li>You have an exam date and no plan for the weeks between now and it.</li>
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
            See it on your own notes
          </h2>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            Paste anything you&rsquo;re studying and watch it become flashcards. No account,
            no card, nothing to cancel — then judge for yourself.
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
            Checked {CHECKED_MONTH}, based on features each product lists publicly. Both tools
            ship often — check Turbo AI&rsquo;s own site for their current feature set. Stydra
            is not affiliated with, endorsed by, or connected to Turbo AI; product
            names and trademarks belong to their respective owners. Something out of date
            or unfair here? Tell us at{" "}
            <a href={SUPPORT_MAILTO} className="underline underline-offset-4" style={{ color: S.text }}>{SUPPORT_EMAIL}</a>{" "}
            and we&rsquo;ll correct it.
          </p>

          <SiblingLinks currentPath="/vs/turbolearn" />
        </section>
      </main>
    </div>
  );
}
