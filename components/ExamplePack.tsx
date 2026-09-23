"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/app/language-provider";
import type { StudyPack } from "@/lib/pack-shape";
import en from "@/lib/demo-packs/en";
import { EN_SAMPLE_NOTES, sampleNotes } from "@/lib/demo-packs/sample-notes";

/**
 * The finished pack a stranger can read without an account.
 *
 * Every other proof this site offers is a claim about output: the landing page
 * describes what comes back, `/try` promises it, the FAQ dates it. Nothing
 * showed it. A visitor who wasn't ready to paste their own notes — and the
 * measured majority isn't — had no way to see a single finished card, so the
 * only evidence the product works sat behind the demo they hadn't started.
 *
 * So this renders the canned pack that already exists in all ten languages
 * (lib/demo-packs), next to the notes it was written from. The notes are the
 * point: the claim is that it read *this text*, and the reader can check that
 * themselves by looking at both. Nothing here is generated at request time and
 * nothing is invented — it is the same pack `/try`'s "use sample notes" button
 * reveals, and the same one a new account's library is seeded with.
 *
 * Deliberately NOT a testimonial, a user count, or a rating. The landing page
 * says out loud that Stydra is new and carries no invented reviews, and that
 * sentence has to stay true; a finished artifact is the one kind of proof that
 * doesn't contradict it.
 *
 * English loads eagerly so the server-rendered HTML a crawler (and a slow
 * phone) receives is the real pack rather than a spinner. The visitor's own
 * language, when it isn't English, is fetched after hydration — the same
 * one-chunk-per-locale rule lib/demo-pack.ts exists to keep.
 */
/**
 * Where the one button on this page goes.
 *
 * Tagged so the funnel log can tell a visitor who read a finished pack first
 * from one who landed straight on the demo — the whole question this page was
 * built to answer. Written as a literal beginning `/try` because
 * tests/demo-reachable.test.ts reads this file as text and checks that a page
 * a stranger can land on offers the demo.
 */
const CTA = "/try?utm_source=example&utm_medium=sample";

function FlipCard({ question, answer }: { question: string; answer: string }) {
  const { t } = useI18n();
  const [flipped, setFlipped] = useState(false);
  return (
    // Both faces stay mounted for the 3D flip, so without aria-hidden a screen
    // reader reads the answer straight after the question and the card stops
    // being a flashcard at all. Same rule as SharePackView's card.
    <button
      type="button"
      onClick={() => setFlipped((prev) => !prev)}
      aria-expanded={flipped}
      className="w-full [perspective:1000px] text-left"
    >
      <div
        className={`relative grid min-h-52 w-full rounded-xl transition-transform duration-base ease-out [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        style={{ border: `1px solid ${S.border}` }}
      >
        <div
          aria-hidden={flipped}
          className="col-start-1 row-start-1 flex flex-col justify-between gap-2 rounded-xl p-5 [backface-visibility:hidden]"
          style={{ background: S.surface }}
        >
          <span className="label">{t("pack.question")}</span>
          <p className="text-base font-medium leading-relaxed" style={{ color: S.text }}>{question}</p>
          <span className="label">{t("pack.clickToReveal")}</span>
        </div>
        <div
          aria-hidden={!flipped}
          className="col-start-1 row-start-1 flex flex-col justify-between gap-2 rounded-xl p-5 [backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{
            background: "color-mix(in srgb, var(--primary) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--primary) 35%, transparent)",
          }}
        >
          <span className="label" style={{ color: S.primary }}>{t("pack.answer")}</span>
          <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
          <span className="label">{t("share.clickToSeeQuestion")}</span>
        </div>
      </div>
    </button>
  );
}

export default function ExamplePack() {
  const { t, locale } = useI18n();
  const [pack, setPack] = useState<StudyPack>(en);
  const [notes, setNotes] = useState<string>(EN_SAMPLE_NOTES);

  useEffect(() => {
    if (locale === "en") return;
    let alive = true;
    // One await for the pack and one for the notes, but they resolve to the
    // same already-fetched chunk — both live in lib/demo-packs/<locale>.
    (async () => {
      const [{ demoPack }, translated] = await Promise.all([
        import("@/lib/demo-pack"),
        sampleNotes(locale),
      ]);
      const localised = await demoPack(locale);
      if (!alive) return;
      setPack(localised);
      // `null` means "English is the honest answer here" — a locale with no
      // translated notes shows the English ones rather than nothing, which is
      // the same call lib/demo-packs/sample-notes.ts makes for /try.
      if (translated) setNotes(translated);
    })();
    return () => {
      alive = false;
    };
  }, [locale]);

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 sm:py-16">
      <span className="label" style={{ color: S.primary }}>{t("example.eyebrow")}</span>
      <h1 className="mt-3 text-3xl font-semibold leading-tight sm:text-4xl" style={{ color: S.text }}>
        {t("example.title")}
      </h1>
      <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
        {t("example.intro")}
      </p>

      <section className="mt-12" aria-labelledby="example-notes">
        <h2 id="example-notes" className="text-xl font-semibold" style={{ color: S.text }}>
          {t("example.notesHeading")}
        </h2>
        <p className="mt-2 text-sm" style={{ color: S.muted }}>{t("example.notesCaption")}</p>
        {/* Four paragraphs in an 80-unit box, so it scrolls — and a box that
            scrolls has to be reachable by tab, not only by a thumb. Named off
            the heading above it so landing on it announces what it holds
            rather than "group". tests/wrapping.test.ts holds this. */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="example-notes"
          className="mt-4 max-h-80 overflow-y-auto rounded-xl p-5 text-sm leading-relaxed whitespace-pre-line"
          style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.prose }}
        >
          {notes}
        </div>
      </section>

      <div className="mt-8 flex justify-center" aria-hidden>
        <Icon name="arrowRight" size={28} weight={2} className="rotate-90" style={{ color: S.primary }} />
      </div>

      <section className="mt-8" aria-labelledby="example-pack">
        <h2 id="example-pack" className="text-xl font-semibold" style={{ color: S.text }}>
          {t("example.packHeading")}
        </h2>
        <p className="mt-2 text-sm" style={{ color: S.muted }}>{t("example.packCaption")}</p>

        <div className="mt-5 rounded-xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <h3 className="text-lg font-semibold" style={{ color: S.text }}>{pack.title}</h3>
          <p className="tnum mt-1 text-sm" style={{ color: S.muted }}>
            {t("example.counts", {
              steps: pack.study_guide.length,
              concepts: pack.key_concepts.length,
              cards: pack.flashcards.length,
            })}
          </p>
        </div>

        <h3 className="mt-10 text-base font-semibold" style={{ color: S.text }}>{t("example.cardsHeading")}</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {pack.flashcards.map((card, i) => (
            <FlipCard key={i} question={card.question} answer={card.answer} />
          ))}
        </div>

        <h3 className="mt-12 text-base font-semibold" style={{ color: S.text }}>{t("example.guideHeading")}</h3>
        <ol className="mt-4 space-y-5">
          {pack.study_guide.map((step) => (
            <li key={step.step} className="rounded-xl p-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <p className="font-medium" style={{ color: S.text }}>{step.heading}</p>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: S.prose }}>{step.content}</p>
            </li>
          ))}
        </ol>

        <h3 className="mt-12 text-base font-semibold" style={{ color: S.text }}>{t("example.conceptsHeading")}</h3>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          {pack.key_concepts.map((concept) => (
            <div key={concept.term} className="rounded-xl p-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <dt className="font-medium" style={{ color: S.text }}>{concept.term}</dt>
              <dd className="mt-1.5 text-sm leading-relaxed" style={{ color: S.prose }}>{concept.definition}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-16 rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
        <h2 className="text-2xl font-semibold" style={{ color: S.text }}>{t("example.ctaHeading")}</h2>
        <Link
          href={CTA}
          className="btn-glow mt-6 inline-flex min-h-11 items-center justify-center gap-2 px-6 py-3 text-base"
        >
          {t("example.cta")}
          <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
        </Link>
        <p className="mt-4 text-sm" style={{ color: S.muted }}>{t("example.ctaNote")}</p>
      </section>
    </div>
  );
}
