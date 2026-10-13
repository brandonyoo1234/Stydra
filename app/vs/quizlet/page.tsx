import Link from "next/link";
import { SITE_ORIGIN, canonicalUrl, shareMeta } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from "@/lib/support";
import { MarketingNav, SiblingLinks } from "@/components/UseCasePage";
import { rivalNamed } from "@/lib/comparison";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
import { Icon } from "@/components/Icon";

/**
 * English-only and hardcoded, same reasoning as the other comparison pages:
 * this catches English search intent ("quizlet alternative", "quizlet vs"),
 * and nine locales of it would be maintenance for no traffic.
 *
 * Quizlet is the tool most of the students reading this already have open in
 * another tab, which makes this the comparison most likely to be read by
 * someone who can check it. So every sentence about Quizlet below was read on
 * Quizlet's own help centre on 2026-09-24 — the article numbers are in
 * lib/comparison.ts — and where we didn't find something the page says "we
 * couldn't find", not "it doesn't".
 *
 * The shape follows from what the help centre says. Quizlet generates study
 * guides, practice tests and flashcards from notes, schedules reviews, grades
 * typed answers on meaning, and has a chat and podcasts: eight of the ten
 * things we compare on. What is left is two capabilities (a voice tutor and an
 * explanation of a wrong answer) and a set of access questions — what is on
 * the free plan, which languages the AI features work in, and where the chat
 * is open. Do not turn an access point into a capability claim. "Quizlet can't
 * grade meaning" is false, and it is the first sentence a Quizlet user would
 * catch.
 *
 * Two claims about Stydra are deliberately narrow. Recall Mode grades against
 * the answer on the card, which was written from your notes, not against the
 * notes themselves (see app/api/grade/route.ts), so this page says "the card".
 * And the tutor reads the cards in your packs, so this page says it has your
 * packs in front of it, not your source document.
 */

/** Named so the `WebPage` node can reuse the exact meta description string. */
const DESCRIPTION =
  "An honest, dated comparison of Stydra and Quizlet: what both tools do — which is most of it — where the two genuinely differ, and which one fits how you study.";

export const metadata = {
  title: "Stydra vs Quizlet — an honest comparison",
  description: DESCRIPTION,
  ...shareMeta({
    path: "/vs/quizlet",
    title: "Stydra vs Quizlet — an honest comparison",
    description:
      "Quizlet does most of what Stydra does. Here is where the two differ, checked against Quizlet’s own help centre.",
  }),
};

const LINE = `1px solid ${S.border}`;
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

const QUIZLET = rivalNamed("Quizlet");

// The longest parity list on the site, read off lib/comparison.ts. Quizlet's
// help centre describes eight of the ten things the landing table compares,
// and the list says so before the page says anything else.
const SAME = QUIZLET.parity.map((p) => p.text);

// Two capabilities, then access. Each line about Quizlet was checked against
// its help centre in September 2026, and each line about Stydra maps to a
// route that exists in this app.
const DIFFERENT: { title: string; body: string }[] = [
  {
    title: "It explains why your answer was wrong",
    body: "Miss a quiz question and Stydra tells you why the answer you picked is wrong and why the right one is right, using the cards in your pack. We looked for the same thing in Quizlet’s help centre and couldn’t find it: Ask Quizlet explains a concept when you ask, and Expert Solutions walks through textbook answers — both useful, and neither is feedback on the answer you gave.",
  },
  {
    title: "You can talk it through out loud",
    body: "A live voice tutor with your packs in front of it: you explain a topic aloud and it pushes back where you’re vague. We couldn’t find a voice conversation anywhere in Quizlet’s help centre — its voice features read your cards aloud and let you record your own audio. Explaining something out loud is the quickest way to find the part you only half know.",
  },
  {
    title: "Meaning-graded recall is on the free plan",
    body: "Recall Mode hides the card, you type the answer from memory, and it comes back marked right, partly right or wrong, with one sentence on what you missed — graded against the answer on the card, which was written from your notes. Quizlet does this too, and well: smart grading in Write mode gives credit for the concept rather than the exact wording. Its help centre lists smart grading for paying subscribers, with one free Learn session, and Learn is free for students a teacher has added to a class. On Stydra it’s part of the free plan.",
  },
  {
    title: "The tutor already has your packs open",
    body: `Ask it about something you’ve made a pack from and it answers from those cards, with nothing to upload again. ${PLAN_CHAT_QUOTA.free} replies a month are free, typed or spoken. Quizlet’s chat, Ask Quizlet, answers from up to three files you upload, and its help centre says it is currently available only to users in the United States.`,
  },
  {
    title: "Ten languages, all the way through",
    body: "The interface is in English, Spanish, French, Brazilian Portuguese, German, Hindi, Simplified Chinese, Japanese, Korean and Sinhala, and the packs, quiz explanations, recall feedback and tutor all answer in the one you pick — even from notes written in English. Quizlet’s help centre sets narrower limits on its AI features: study guides for people using Quizlet in English, French or German, AI practice tests for subscribers using it in English, and meaning-based grading in Learn for sets in English, French, German or Spanish.",
  },
  {
    title: "You can see all of it before you have an account",
    body: "Paste something you’re studying into the demo and get real cards back with no sign-up, no email and no card. The free plan afterwards is a plan and not a trial — it doesn’t expire and there is nothing to cancel.",
  },
];

// The questions someone types after "quizlet alternative": whether it's worth
// switching at all, whether their sets come with them, what it costs, and
// whether this page is trustworthy. Rendered visibly AND emitted as FAQPage
// from this same array — matching markup, one copy of the text.
const QA: { q: string; a: string }[] = [
  {
    q: "What does Stydra do that Quizlet doesn’t?",
    a: "Less than you might expect, and we’d rather say so. Of the ten things we compare study tools on, the two we couldn’t find anywhere in Quizlet’s help centre are a live voice tutor you talk to and an explanation of why the answer you gave was wrong. The rest is access rather than capability: meaning-graded recall on the free plan, a tutor that isn’t limited to the United States, and every AI feature working in ten languages.",
  },
  {
    q: "What does Quizlet do that Stydra doesn’t?",
    a: "A lot. Sets that other students and teachers have made and shared, which is most of why people open it; classes for teachers, and classroom games like Quizlet Live, Match and Blast; and Expert Solutions — step-by-step answers to textbook exercises, written and checked by experts. If any of those is what you use Quizlet for, this page is not going to talk you out of it.",
  },
  {
    q: "Is Stydra free?",
    a: `There is a free plan and it isn’t a trial — it doesn’t expire. Three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, five photo-solver questions a month, ${PLAN_CHAT_QUOTA.free} AI tutor replies a month — typed or spoken — and the social side in full: shared packs, study groups, friends and the leaderboard. Unlimited tutor replies and deep-dive articles are on Pro; the audio recap is on Max. The demo needs no account at all.`,
  },
  {
    q: "Can I bring my Quizlet sets into Stydra?",
    a: "Yes, as text. Quizlet lets you export a set you created — Export, then Copy text, on its website — and you can paste that into Stydra as notes. Stydra writes its own cards, quiz and study guide from it rather than copying yours one for one. Quizlet’s help centre says a set you copied from another user can’t be exported, so for those, start from the notes or slides you studied.",
  },
  {
    q: "Can I use Stydra’s cards in Quizlet?",
    a: "Yes. Every pack downloads as a CSV. Open it in a spreadsheet, copy the cards — every row below the three lines that start with # — and paste them into Quizlet’s Import box: a spreadsheet copies as tab-separated text, and a tab is one of the separators Quizlet’s import accepts. Its help centre says importing works on the Quizlet website rather than in the app.",
  },
  {
    q: "Is Stydra affiliated with Quizlet?",
    a: "No. We make Stydra, Quizlet is a separate company, and there is no partnership between them. Nothing here is written or approved by Quizlet — it’s our reading of Quizlet’s own help centre as of September 2026, which is where we read it because quizlet.com asks automated readers to prove they’re human. We’ll correct anything out of date if you tell us.",
  },
  {
    q: "Which one should I actually pick?",
    a: "If your class already runs on Quizlet, or you mostly study from sets someone else made, stay — the sets are the point and switching costs something real. If you study from your own notes, in a language Quizlet’s AI features don’t cover, or you want recall graded on meaning without paying for it, Stydra is built for that. Run the free demo on a topic you already revised and see what comes back — that answer is more useful than this page.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "Stydra vs Quizlet",
      url: canonicalUrl("/vs/quizlet"),
      description: DESCRIPTION,
      datePublished: "2026-09-24",
      isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
      about: [
        { "@type": "SoftwareApplication", name: "Stydra", applicationCategory: "EducationalApplication" },
        { "@type": "SoftwareApplication", name: "Quizlet", applicationCategory: "EducationalApplication" },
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

export default function VsQuizletPage() {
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
          <p className="label">Comparison · September 2026</p>
          <h1
            className="font-display mt-3 max-w-[14.5em] text-[2.5rem] font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
            style={{ color: S.text }}
          >
            Stydra vs Quizlet
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            We make one of these two, so read this with that in mind. Quizlet&rsquo;s own
            help centre describes eight of the ten things we compare study tools on,
            including study guides and practice tests written from your notes, spaced
            repetition, an AI chat, podcasts, and typed answers graded on what they mean.
            So this isn&rsquo;t AI against flashcards. The two things we couldn&rsquo;t find
            there are a tutor you can talk to out loud and an explanation of why your
            answer was wrong. Everything else is about access: what&rsquo;s free, which
            languages the AI works in, and where it&rsquo;s available.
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
                Most of it. If everything you need is on this list, either tool will serve
                you, and the one your class already uses is probably the right one.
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
                Two capabilities, then a handful of access questions. Every line about
                Quizlet was checked against Quizlet&rsquo;s own help centre in September 2026.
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
                Stick with Quizlet if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.prose }}>
                <li>You mostly study from sets other students and teachers have already made.</li>
                <li>Your class runs on it — a teacher&rsquo;s class, games of Quizlet Live.</li>
                <li>You want expert-written, step-by-step solutions to the exercises in your textbook.</li>
                <li>You&rsquo;re happy with it. Switching tools mid-term costs time you don&rsquo;t have.</li>
              </ul>
            </div>
            <div className="panel p-6 sm:p-7 lg:col-span-7" style={{ borderColor: TINT_BORDER }}>
              <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                Try Stydra if…
              </h2>
              <ul className="mt-4 space-y-2.5 text-[15px] leading-relaxed" style={{ color: S.text }}>
                <li>You want typed answers graded on meaning without paying for it.</li>
                <li>You&rsquo;d rather talk a topic through out loud than type at a chat box.</li>
                <li>You want to know why the answer you picked was wrong, not only which one was right.</li>
                <li>You study in a language other than English, French, German or Spanish.</li>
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
            See what it makes from your own notes
          </h2>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            Paste a topic you already revised and see the cards that come back. No
            account, no card, nothing to cancel.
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
            Written September 2026, based on Quizlet&rsquo;s own help centre. Both tools
            ship often — check Quizlet&rsquo;s own site for their current feature set. Stydra
            is not affiliated with, endorsed by, or connected to Quizlet; product names and
            trademarks belong to their respective owners. Something out of date or unfair
            here? Tell us at{" "}
            <a href={SUPPORT_MAILTO} className="underline underline-offset-4" style={{ color: S.text }}>{SUPPORT_EMAIL}</a>{" "}
            and we&rsquo;ll correct it.
          </p>

          <SiblingLinks currentPath="/vs/quizlet" />
        </section>
      </main>
    </div>
  );
}
