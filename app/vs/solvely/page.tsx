import Link from "next/link";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { rivalNamed } from "@/lib/comparison";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
import { Icon } from "@/components/Icon";

/**
 * English-only and hardcoded, same reasoning as the other two comparison
 * pages: this catches English search intent ("solvely alternative",
 * "solvely vs"), and nine locales of it would be maintenance for no traffic.
 *
 * This is the hardest of the three pages to write honestly, and the August
 * 2026 re-check is why. Solvely's own home page advertises eight of the ten
 * capabilities in lib/comparison.ts — including two, wrong-answer explanations
 * and weak-spot targeting, that this site used to claim it lacked. So the
 * parity list below is long and the differences list is short, and that is the
 * correct shape for it: a page claiming a near-peer does nothing is a page
 * that gets checked and discarded. The two rows that are genuinely ours are
 * worth more stated plainly than a sweep would be.
 *
 * Note what the `recall` row does and does not say. Solvely's quiz generator
 * does produce short-answer questions. The claim here is about what the
 * grading does — marking a couple of sentences on their meaning and naming what
 * you missed — not that they have no text box. Do not shorten that into
 * "Solvely can't test recall"; it isn't true and it's the sentence a Solvely
 * user would catch. And say what it is marked against: the answer on the card.
 * app/api/grade/route.ts is handed `correctAnswer` and never the notes, so
 * "against the source" or "against your material" is a claim about Stydra the
 * code does not back — tests/claims-match-product.test.ts holds that line.
 */

/** Named so the `WebPage` node can reuse the exact meta description string. */
const DESCRIPTION =
  "An honest, dated comparison of Stydra and Solvely: what both tools do — and Solvely does most of it — where the two genuinely differ, and which one fits how you study.";

export const metadata = {
  title: "Stydra vs Solvely — an honest comparison",
  description: DESCRIPTION,
  ...shareMeta({
    path: "/vs/solvely",
    title: "Stydra vs Solvely — an honest comparison",
    description:
      "Solvely does most of what Stydra does. Here is the short list of what it doesn’t, checked against their own pages.",
  }),
};

const LINE = `1px solid ${S.border}`;
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

const SOLVELY = rivalNamed("Solvely");

// Long, and that is the point: this list is read off lib/comparison.ts, and it
// got two entries longer at the August re-check because Solvely's own home
// page advertises them.
const SAME = SOLVELY.parity.map((p) => p.text);

// The short list. Everything here was checked against solvely.ai's own pages —
// their /tools index, their 234-URL sitemap and their home page — in August
// 2026, and everything here maps to a route that exists in this app.
const DIFFERENT: { title: string; body: string }[] = [
  {
    title: "It grades what you recall, not what you recognise",
    body: "Recall Mode hides the card, asks for the answer in your own words, and grades the meaning of what you wrote against the answer on the card — right, partly right or wrong, with a sentence on what you missed. Solvely generates short-answer questions too, so the distinction is what happens after you type — a multiple-choice option you can recognise, or a paragraph you had to produce. Producing it is the thing the exam asks for, and it is the only way to find out you can’t.",
  },
  {
    title: "You can talk to it out loud",
    body: "A live voice tutor with your pack in front of it — you explain a topic, it pushes back where you’re vague. Solvely has voice explanations on its topic breakdowns, which is narration; this is a conversation, and explaining something aloud is how you find the parts you only half have.",
  },
  {
    title: "Your cards leave with you",
    body: "Every pack exports as a CSV written with Anki’s own import header, which a spreadsheet opens too. We couldn’t find an export anywhere on Solvely’s site. This matters less than it sounds until the term you want to keep something, and then it matters a lot.",
  },
  {
    title: "It’s a memory tool, not a homework service",
    body: "Solvely’s own front page leads with a multi-model homework solver, a mock exam and a cheat sheet — it is very good at getting you an answer. Stydra’s photo solver deliberately hints before it solves, and the quiz explains a misconception rather than handing over the option to submit. If what you want is the answer to tonight’s problem set, be honest with yourself and use theirs.",
  },
  {
    title: "It speaks ten languages, not four",
    body: "The whole interface is translated into English, Spanish, French, Brazilian Portuguese, German, Hindi, Simplified Chinese, Japanese, Korean and Sinhala, and the packs, quiz explanations, recall feedback and tutor answer in whichever of those you pick, even when your notes are in English. Solvely’s site publishes English, Spanish, German and Italian. If you study in a language outside that four, this is not a small difference.",
  },
  {
    title: "You can see all of it before you have an account",
    body: "Paste something you’re studying into the demo and get real cards back with no sign-up, no email and no card. The free plan afterwards is a plan and not a trial — it doesn’t expire and there is nothing to cancel.",
  },
];

// The questions someone types after "solvely alternative": whether it's worth
// switching at all, what it costs, and whether this page is trustworthy.
// Rendered visibly AND emitted as FAQPage from this same array — matching
// markup, one copy of the text.
const QA: { q: string; a: string }[] = [
  {
    q: "What does Stydra do that Solvely doesn’t?",
    a: "Two things, and the honest answer is that it’s a short list: Recall Mode, which makes you produce the answer from memory and grades the meaning of what you wrote against the answer on the card, and a live voice tutor you can actually talk to. Alongside those, Stydra exports your cards to a file Anki imports directly, and its interface is in ten languages rather than four.",
  },
  {
    q: "What does Solvely do that Stydra doesn’t?",
    a: "A multi-model cross-check that runs your homework past several models at once, browser extensions for Chrome and Edge, and a mock-exam generator with a predicted-topics angle. Their photo solver is also built to get you to the answer, where ours is built to make you try first — whether that’s a feature depends entirely on what you’re using it for.",
  },
  {
    q: "Is Stydra free?",
    a: `There is a free plan and it isn’t a trial — it doesn’t expire. Three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, five photo-solver questions a month, ${PLAN_CHAT_QUOTA.free} AI tutor replies a month — typed or spoken — and the social side in full: shared packs, study groups, friends and the leaderboard. Unlimited tutor replies and deep-dive articles are on Pro; the audio recap is on Max. The demo needs no account at all.`,
  },
  {
    q: "Can I move my Solvely material into Stydra?",
    a: "Not directly — there’s no importer between the two, and we’d rather say so than imply one. Re-upload the source instead: the PDF, the slide deck or the notes you made the original from, or paste the lecture’s YouTube link — there’s no audio or video upload. It takes a couple of minutes a subject and produces a cleaner pack than a conversion would.",
  },
  {
    q: "Is Stydra affiliated with Solvely?",
    a: "No. We make Stydra, Solvely is a separate company, and there is no partnership between them. Nothing here is written or approved by Solvely — it’s our reading of their public product pages as of August 2026, and we’ll correct anything out of date if you tell us. Two rows on our own comparison table moved in Solvely’s favour at that check, which is the direction corrections usually run.",
  },
  {
    q: "Which one should I actually pick?",
    a: "If your problem is getting through a problem set tonight, Solvely is built for that and it’s good at it. If your problem is that you understood it in the lecture and couldn’t produce it in the exam, that’s a retrieval problem rather than an explanation problem, and it’s the one Stydra is built around. Run the free demo on a topic you already revised and see whether you can actually recall it — that answer is more useful than this page.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "Stydra vs Solvely",
      url: canonicalUrl("/vs/solvely"),
      description: DESCRIPTION,
      datePublished: "2026-08-31",
      isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
      about: [
        { "@type": "SoftwareApplication", name: "Stydra", applicationCategory: "EducationalApplication" },
        { "@type": "SoftwareApplication", name: "Solvely", applicationCategory: "EducationalApplication" },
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

export default function VsSolvelyPage() {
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
            Stydra vs Solvely
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            We make one of these two, so read this with that in mind — and then read the
            next sentence, because it&rsquo;s the one that costs us something. Of the ten
            things we compare study tools on, Solvely advertises eight. Two of those
            eight we used to claim it didn&rsquo;t have, until we re-read their site in
            August and corrected our own table. This is a close comparison, and the
            useful question isn&rsquo;t which list is longer. It&rsquo;s whether you want a tool
            that gets you the answer or one that makes you produce it.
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
                This list is long on purpose. If everything you need is on it, either tool
                will serve you and you should pick on price and interface.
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
                Shorter than the list above, which is the honest shape of this comparison.
                Every line was checked against Solvely&rsquo;s own pages in August 2026.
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
                Stick with Solvely if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.prose }}>
                <li>Most of your week is problem sets you need worked through.</li>
                <li>You want the browser extension in the tab where the homework already is.</li>
                <li>You&rsquo;re happy with it. Switching tools mid-term costs time you don&rsquo;t have.</li>
              </ul>
            </div>
            <div className="panel p-6 sm:p-7 lg:col-span-7" style={{ borderColor: TINT_BORDER }}>
              <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                Try Stydra if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.text }}>
                <li>You understand it while you read it and can&rsquo;t produce it in the exam.</li>
                <li>You want to be graded on what you wrote, not on which option you clicked.</li>
                <li>You study in a language that isn&rsquo;t English, Spanish, German or Italian.</li>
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
            Find out if you can actually recall it
          </h2>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            Paste a topic you already revised, then try to type the answers from memory
            and see what comes back. No account, no card, nothing to cancel.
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
            Written August 2026, based on features each product lists publicly. Both tools
            ship often — check Solvely&rsquo;s own site for their current feature set. Stydra
            is not affiliated with, endorsed by, or connected to Solvely; product names and
            trademarks belong to their respective owners. Something out of date or unfair
            here? Tell us at{" "}
            <a href={SUPPORT_MAILTO} className="underline underline-offset-4" style={{ color: S.text }}>{SUPPORT_EMAIL}</a>{" "}
            and we&rsquo;ll correct it.
          </p>

          <SiblingLinks currentPath="/vs/solvely" />
        </section>
      </main>
    </div>
  );
}
