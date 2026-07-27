import Link from "next/link";
import Image from "next/image";
import { S } from "@/lib/theme-tokens";
import { SiblingLinks } from "@/components/UseCasePage";

/**
 * Deliberately English-only and hardcoded — this page exists to catch English
 * search intent ("turbolearn alternative", "turbolearn vs"), so routing it
 * through the i18n dictionaries would add 9 locales of maintenance for zero
 * additional traffic.
 *
 * Every claim here is checkable against both products' public pages as of
 * July 2026. Do NOT add a row claiming TurboLearn lacks something without
 * checking their site first — they ship fast, and one false claim discredits
 * the whole table (and is a legal problem).
 */
export const metadata = {
  title: "Stydra vs TurboLearn AI — an honest comparison",
  description:
    "An honest, dated comparison of Stydra and TurboLearn AI: what both tools do, where they actually differ, and which one fits how you study.",
  alternates: { canonical: "/vs/turbolearn" },
  openGraph: {
    title: "Stydra vs TurboLearn AI — an honest comparison",
    description:
      "What both tools do, where they actually differ, and which one fits how you study.",
    url: "/vs/turbolearn",
  },
  // See the note in app/free-flashcard-maker/page.tsx.
  twitter: {
    card: "summary_large_image",
    title: "Stydra vs TurboLearn AI — an honest comparison",
    description:
      "What both tools do, where they actually differ, and which one fits how you study.",
  },
};

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 25%, transparent)";

// Things both products genuinely do. Saying so out loud is what makes the
// second table believable.
const SAME = [
  "Turn notes, PDFs, slides and lecture recordings into study material",
  "Auto-generated flashcards and quizzes",
  "Spaced repetition scheduling",
  "An AI chat you can ask about your own uploaded material",
  "An audio version of your notes to listen to",
  "Web and mobile-friendly, works on a phone",
];

// Things Stydra does that TurboLearn does not advertise. Each one maps to a
// route that actually exists in this app.
const DIFFERENT: { title: string; body: string }[] = [
  {
    title: "It makes you answer from memory, then grades you",
    body: "Recall Mode hides the card and asks you to type the answer in your own words. The AI compares what you wrote to the real answer and tells you which parts you actually had. Flipping a card and thinking “yeah, I knew that” is the single most common way students revise for hours and still blank in the exam.",
  },
  {
    title: "It tells you why your wrong answer was wrong",
    body: "Miss a quiz question and you get an explanation of the specific misconception, written from your own material — not a restatement of the correct option.",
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
    a: "There is a free plan, and it isn't a trial — it doesn't expire. It covers three study packs a month, unlimited flashcard review, quizzes with explanations of your wrong answers, Recall Mode grading, the AI chat on your own material, and five photo-solver questions a month. Deep dives, the live voice tutor and study groups are on Pro; the audio recap of your notes is on Max. The demo needs no account at all.",
  },
  {
    q: "Can I move my TurboLearn notes into Stydra?",
    a: "Not directly — there's no importer between the two. What you do instead is re-upload the source material: the PDF, slide deck, lecture recording or notes you made the original from. That takes a couple of minutes per subject and gives you a cleaner pack than a converted one would.",
  },
  {
    q: "What does Stydra do that TurboLearn doesn't?",
    a: "The short version: Stydra tests you rather than only producing material. Recall Mode makes you type the answer from memory and grades what you wrote, wrong quiz answers come back with an explanation of the specific misconception, a weak-spots pool builds sessions from just the cards you keep missing, the photo solver hints before it solves, and a study plan works backwards from your exam date.",
  },
  {
    q: "Is Stydra affiliated with TurboLearn AI?",
    a: "No. We make Stydra, TurboLearn is a separate company, and there is no partnership between them. Nothing on this page is written or approved by TurboLearn — it's our reading of their public product pages as of July 2026, and we'll correct anything that's out of date if you tell us.",
  },
  {
    q: "Which one should I actually pick?",
    a: "If your problem is that turning lectures into usable notes takes you too long, both tools solve it and you should pick on price and interface. If your problem is that you revise for hours and still blank in the exam, that's a testing problem rather than a materials problem, and it's the one Stydra is built around. Try the free demo on a topic you already studied and see whether you can actually recall it.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "Stydra vs TurboLearn AI",
      url: "https://stydra.xyz/vs/turbolearn",
      description: metadata.description,
      datePublished: "2026-07-01",
      isPartOf: { "@type": "WebSite", name: "Stydra", url: "https://stydra.xyz" },
      about: [
        { "@type": "SoftwareApplication", name: "Stydra", applicationCategory: "EducationalApplication" },
        { "@type": "SoftwareApplication", name: "TurboLearn AI", applicationCategory: "EducationalApplication" },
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

      <nav style={{ borderBottom: `1px solid ${S.border}` }}>
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <Link href="/" className="flex items-center gap-2.5 no-underline">
            <Image src="/logo.png" alt="Stydra" width={32} height={32} style={{ borderRadius: 8 }} />
            <span className="text-lg font-semibold" style={{ color: S.text }}>Stydra</span>
          </Link>
          <Link href="/try" className="text-sm font-medium no-underline" style={{ color: S.primary }}>
            Try it free →
          </Link>
        </div>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-14">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em]" style={{ color: S.primary }}>
          Comparison · July 2026
        </p>
        <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl" style={{ color: S.text }}>
          Stydra vs TurboLearn AI
        </h1>
        <p className="mt-5 text-base leading-relaxed" style={{ color: S.muted }}>
          We make one of these two, so read this with that in mind. What follows is
          still the comparison we&apos;d want to read: TurboLearn is a good product and
          most of what it does, Stydra does too. The honest question isn&apos;t which
          one has more features — it&apos;s whether you want a tool that turns your
          notes into study material, or one that also forces you to prove you&apos;ve
          learned it.
        </p>

        <section className="mt-14">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            What both tools do
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            If you only need the following, either tool will serve you — pick on price
            and on which interface you prefer.
          </p>
          <ul className="mt-6 space-y-3">
            {SAME.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm leading-relaxed" style={{ color: S.text }}>
                <span
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}
                  aria-hidden
                >
                  ✓
                </span>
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
            These are the parts TurboLearn doesn&apos;t advertise. They all come from the
            same idea: generating material is the easy half, and testing yourself
            against it is the half that moves a grade.
          </p>
          <div className="mt-7 space-y-4">
            {DIFFERENT.map((item, i) => (
              <div
                key={item.title}
                className="rounded-2xl p-6"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
              >
                <div className="flex items-baseline gap-3">
                  <span className="font-display text-sm font-bold" style={{ color: S.primary }}>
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
              Stick with TurboLearn if…
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed" style={{ color: S.muted }}>
              <li>You mainly want clean notes and summaries out of long lectures.</li>
              <li>You already have a revision routine and just need the material produced.</li>
              <li>You&apos;re happy with it. Switching tools mid-term costs you time you don&apos;t have.</li>
            </ul>
          </div>
          <div className="rounded-2xl p-6" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <h2 className="font-display text-base font-semibold" style={{ color: S.text }}>
              Try Stydra if…
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed" style={{ color: S.text }}>
              <li>You revise for hours and still freeze when the question is phrased differently.</li>
              <li>You want to be told where you&apos;re weak instead of guessing.</li>
              <li>You have an exam date and no plan for the weeks between now and it.</li>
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
            See it on your own notes
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            Paste anything you&apos;re studying and watch it become flashcards. No account,
            no card, nothing to cancel — then judge for yourself.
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
          Written July 2026, based on features each product lists publicly. Both tools
          ship often — check TurboLearn&apos;s own site for their current feature set. Stydra
          is not affiliated with, endorsed by, or connected to TurboLearn AI; product
          names and trademarks belong to their respective owners. Something out of date
          or unfair here? Tell us at{" "}
          <a href="mailto:brandonyoo3147@gmail.com" style={{ color: S.primary }}>brandonyoo3147@gmail.com</a>{" "}
          and we&apos;ll correct it.
        </p>

        <SiblingLinks currentPath="/vs/turbolearn" />
      </main>
    </div>
  );
}
