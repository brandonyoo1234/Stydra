import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { SITE_ORIGIN, canonicalUrl } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { uploadHref, type UploadMode } from "@/lib/upload-mode";
import { signupPath } from "@/lib/auth-intent";
import { Icon } from "@/components/Icon";
import UseCaseDemo, { type UseCaseDemoCopy } from "@/components/UseCaseDemo";
import type { ReactNode } from "react";

/**
 * Shared layout for the non-branded search landing pages (`/pdf-to-flashcards`,
 * `/youtube-to-notes`, `/free-flashcard-maker`).
 *
 * Those pages exist to catch intent that never types "Stydra" — someone
 * searching "turn pdf into flashcards" has the exact problem this app solves
 * but no idea it exists. The landing page can't rank for all of them at once:
 * one page ranks for one primary intent, so each intent needs its own page
 * with its own H1 and its own answer.
 *
 * They are deliberately English-only and hardcoded, for the same reason
 * `/vs/turbolearn` is: they target English search strings, so translating them
 * would mean nine locales of maintenance for zero extra traffic.
 *
 * Two rules for anything added through here:
 *  - Every claim must be something the app actually does today. A landing page
 *    that oversells is worse than no landing page — the visitor lands on /try,
 *    finds it isn't true, and leaves for good.
 *  - The FAQ text passed in is rendered visibly AND emitted as FAQPage
 *    structured data from the same array, so the two can't drift. Google
 *    penalises markup that doesn't match what's on the page.
 */

/** Public pages worth linking to from the bottom of every use-case page. */
const SIBLINGS = [
  { href: "/", label: "What Stydra is" },
  { href: "/example", label: "A finished pack, no signup" },
  { href: "/free-flashcard-maker", label: "Free flashcard maker" },
  { href: "/pdf-to-flashcards", label: "PDF to flashcards" },
  { href: "/youtube-to-notes", label: "YouTube lecture to notes" },
  { href: "/powerpoint-to-flashcards", label: "PowerPoint to flashcards" },
  { href: "/handwritten-notes-to-flashcards", label: "Handwritten notes to flashcards" },
  { href: "/vs/turbolearn", label: "Stydra vs TurboLearn AI" },
  { href: "/vs/anki", label: "Stydra vs Anki" },
  { href: "/vs/solvely", label: "Stydra vs Solvely" },
  { href: "/vs/quizlet", label: "Stydra vs Quizlet" },
];

const LINE = `1px solid ${S.border}`;
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";

/**
 * Internal links for the bottom of any landing page, including `/vs/turbolearn`,
 * which doesn't use this layout but belongs to the same cluster. Exported rather
 * than duplicated so a page added to SIBLINGS is linked from every sibling at
 * once — a one-way link list is how these pages quietly stop being crawled.
 *
 * `currentPath` is filtered out: a link to the page you're already on is dead
 * weight for a reader and a wasted crawl for a bot.
 */
export function SiblingLinks({ currentPath }: { currentPath: string }) {
  return (
    // `py-1.5` on each link with no row gap: a 20px-tall link is a poor thumb
    // target, and the padding turns each one into a 32px row that still can't
    // overlap its neighbour above. Spacing, not padding, because overlapping hit
    // areas would mean a thumb aimed at one row landing on another.
    <nav className="mt-16 pt-6" aria-label="More about Stydra" style={{ borderTop: LINE }}>
      <p className="label">More about Stydra</p>
      <div className="mt-2 flex flex-wrap gap-x-6 text-sm">
        {SIBLINGS.filter((l) => l.href !== currentPath).map((l) => (
          <Link key={l.href} href={l.href} className="py-1.5 no-underline hover:underline" style={{ color: S.prose }}>
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/**
 * The header on every marketing page outside the app.
 *
 * Extracted because it had been copied verbatim into app/vs/turbolearn/page.tsx
 * and the copies had already drifted apart on their gutter. A nav is the last
 * thing you want two of: a fix to the one link that asks for the sale lands on
 * one page, not the other, and nothing says so.
 *
 * "Try it free" is the single conversion action these pages exist to offer,
 * and at phone width it was once an 80x20 target — under half the 44px both
 * mobile platforms ask for. The button's own padding gets it to 33px and `tap`
 * extends the hit area 6px past each edge, so the target is 44px tall without
 * the bar growing; the logo link's `py-2` does the same for the way home.
 */
export function MarketingNav() {
  return (
    <nav style={{ borderBottom: LINE }}>
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6 sm:h-16">
        <Link href="/" className="flex min-w-0 items-center gap-2 py-2 no-underline">
          <NavLogo size={30} />
          <span className="truncate font-display text-lg font-bold" style={{ color: S.text }}>Stydra</span>
        </Link>
        <Link
          href="/try"
          className="btn-glow tap relative inline-flex items-center gap-2 px-4 py-2 text-sm no-underline"
        >
          Try it free
          <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
        </Link>
      </div>
    </nav>
  );
}

/**
 * What this page's headline promises you can hand over.
 *
 * This exists because the demo at `/try` is a single textarea — no file picker,
 * no URL field — and every one of these pages pointed its main button at it. A
 * page headlined "Turn a PDF into flashcards", whose first step reads "Upload
 * the PDF — drag it in", was sending someone holding a PDF to a screen that
 * cannot take one. The tell was in the closing copy: both file pages had
 * already been reworded to ask for "a few paragraphs from it" pasted in by
 * hand, which is the page apologising for its own button.
 *
 * `/upload` takes all three — files (PDF, .pptx, .docx, photos) and a YouTube
 * link as well as text — and sits behind the sign-in gate. So on those two
 * pages the button that keeps the headline's promise is the account one, and it
 * leads; pasting stays on offer, second, as the thing needing no signup. On the
 * notes page the demo does exactly what the headline says, so it keeps the lead.
 */
export type UseCaseInput = UploadMode;

type Cta = { href: string; label: string };

/**
 * Signing up here means to upload something, so say what and where.
 *
 * Without `?redirect=` this dropped a visitor who came to convert a PDF onto a
 * generic empty dashboard, one navigation short of the thing the page had spent
 * eight hundred words persuading them to do. Without the `?mode=` inside it they
 * arrived at /upload's text tab — a textarea — which is the same
 * page-can't-take-what-you-brought failure one screen further down, and the
 * harder one to spot, because by then they have an account and it looks like
 * they simply changed their mind.
 *
 * Through `signupPath`, which encodes, so the whole path including its own
 * query survives being carried as one parameter of another URL — through
 * /auth's `safeInternalPath`, then through `signupDestination`'s `?next=`,
 * then onboarding's replace. It also marks the link as the signup it is:
 * these four pages spend eight hundred words on somebody who has never heard
 * of us, and /auth used to open by telling them "Welcome back".
 *
 * Two different `mode` parameters end up in that URL and they are unrelated:
 * /auth's says which of its two jobs this visit is, /upload's says what the
 * visitor is bringing. The inner one is encoded inside `?redirect=`, so
 * neither can be read for the other.
 */
function signUpFor(mode: UploadMode): Cta["href"] {
  return signupPath(uploadHref(mode));
}

/**
 * The buttons, and the sentence under them.
 *
 * The note states the limit rather than letting the visitor find it: "No credit
 * card" was true and beside the point on a page whose real friction is an
 * account, not a card.
 */
const HERO: Record<UseCaseInput, { primary: Cta; secondary: Cta; note: string }> = {
  text: {
    primary: { href: "/try", label: "Try it on your own notes" },
    secondary: { href: signUpFor("text"), label: "Create a free account" },
    note: "No credit card. The demo doesn’t even need an account.",
  },
  pdf: {
    primary: { href: signUpFor("pdf"), label: "Upload a PDF — it’s free" },
    secondary: { href: "/try", label: "Or paste text, no account" },
    note: "Uploading a PDF, slides or a Word file needs a free account, no card. The demo takes pasted text — or a photo of a page — and needs no account at all.",
  },
  youtube: {
    primary: { href: signUpFor("youtube"), label: "Paste a link — it’s free" },
    secondary: { href: "/try", label: "Or paste text, no account" },
    note: "Pasting a YouTube link needs a free account, no card. The demo takes pasted text and needs no account at all.",
  },
};

export type UseCaseStep = { title: string; body: string };
export type UseCaseFaq = { q: string; a: string };
/**
 * `plan` tags an output that isn't on the free plan. Set it — a "what you get"
 * list that quietly includes paid features on a page whose headline says
 * "free" is exactly the bait-and-switch these pages are supposed to avoid.
 */
export type UseCaseOutput = { text: string; plan?: "Pro" | "Max" };

export type UseCaseContent = {
  /** Canonical path, e.g. "/pdf-to-flashcards". */
  path: string;
  /** What the headline promises. Picks the buttons — see UseCaseInput. */
  input: UseCaseInput;
  /**
   * What the primary button says, when the mode's own label names the wrong
   * thing.
   *
   * `input` answers two questions that had always had the same answer and stop
   * having it as soon as a fourth page exists: *where does this visitor go*,
   * and *what are they holding*. `/upload?mode=pdf` is the right destination
   * for a .pptx, a .docx and a photographed page as well as a PDF — one screen
   * takes all four — but "Upload a PDF — it's free" is the wrong sentence to
   * put in front of somebody who searched for how to convert their slides.
   * That is the same class of miss the docblock above `HERO` describes, one
   * step earlier: not a button that goes somewhere useless, but a button whose
   * label reads as "we don't do the thing you came for".
   *
   * The href stays derived from `input`, so an override can restate the noun
   * and cannot invent a destination.
   */
  heroLabel?: string;
  /**
   * What the second button says, when the mode's own label undersells it.
   *
   * The same miss as `heroLabel`, on the other button. "Or paste text, no
   * account" is true of every page that leads with the signup, but beside a
   * primary about photographing a page it reads as "a photo needs the account"
   * — and the demo reads a photographed page with none. Same rule too: the
   * href stays derived from `input`, so this can only restate what's behind it.
   */
  secondaryLabel?: string;
  /** Small line above the H1. */
  eyebrow: string;
  h1: string;
  /** One paragraph under the H1 — the promise, in plain language. */
  intro: string;
  steps: UseCaseStep[];
  /** Bullets under "What you get". */
  outputs: UseCaseOutput[];
  /** Rendered as prose after the outputs — the "why this works" argument. */
  why: { heading: string; body: string };
  faqs: UseCaseFaq[];
  cta: { heading: string; body: string };
  /**
   * The demo box, in this page's own words.
   *
   * Required, not optional. These pages exist to catch someone who has never
   * heard of us and has the problem in front of them right now, and the whole
   * argument for the box is that it does the thing rather than linking away to
   * it — so a page that renders without one is a regression, and the type is
   * what says so. Writing the four strings is also the moment a new page has
   * to decide what it can honestly ask for: the demo reads pasted text, so a
   * page about files says which half of its own headline still needs the free
   * account. See components/UseCaseDemo.tsx.
   */
  demo: UseCaseDemoCopy;
};

/**
 * FAQPage structured data built from the same array the page renders.
 *
 * Not `useCaseJsonLd`, which is what this was called: `use`-prefixed reads as a
 * React hook to eslint and to anyone skimming, and this is a pure function that
 * takes an argument and returns an object. The rules-of-hooks rule enforces the
 * reading — a call inside a loop or a branch is an error — so the name would
 * have cost someone a false positive on their first conditional call.
 */
export function jsonLdForUseCase(c: UseCaseContent) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: c.h1,
        // Built by the call each page's own `alternates.canonical` resolves
        // through, off the same `path`. Structured data whose url disagrees
        // with the canonical Google picked is structured data Google drops.
        url: canonicalUrl(c.path),
        description: c.intro,
        isPartOf: { "@type": "WebSite", name: "Stydra", url: SITE_ORIGIN },
      },
      {
        "@type": "HowTo",
        name: c.h1,
        step: c.steps.map((s, i) => ({
          "@type": "HowToStep",
          position: i + 1,
          name: s.title,
          text: s.body,
        })),
      },
      {
        "@type": "FAQPage",
        mainEntity: c.faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };
}

/**
 * One section of the page, in the landing page's shape: a 4/8 split with the
 * heading on the left and the material on the right, a hairline above. The
 * heading is the label — no kicker, no numeral, no icon in a box.
 */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rise mx-auto max-w-6xl px-6 py-16 sm:py-20" style={{ borderTop: LINE }}>
      <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-4">
          <h2 className="font-display text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
            {title}
          </h2>
        </div>
        <div className="lg:col-span-8">{children}</div>
      </div>
    </section>
  );
}

export default function UseCasePage({ content }: { content: UseCaseContent }) {
  const c = content;
  const hero = HERO[c.input];
  const primaryLabel = c.heroLabel ?? hero.primary.label;
  const secondaryLabel = c.secondaryLabel ?? hero.secondary.label;
  return (
    <div style={{ background: S.bg, color: S.text, minHeight: "100vh" }}>
      {/* Escaping `<` guards against HTML injection if copy ever contains
          markup — same precaution as the landing page's JSON-LD. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLdForUseCase(c)).replace(/</g, "\\u003c"),
        }}
      />

      <MarketingNav />

      <main id="main" tabIndex={-1}>
        <div className="mx-auto max-w-6xl px-6 pb-16 pt-12 sm:pb-20 sm:pt-20">
          <p className="label">{c.eyebrow}</p>
          <h1
            className="font-display mt-3 max-w-[14.5em] text-[2.5rem] font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
            style={{ color: S.text }}
          >
            {c.h1}
          </h1>
          <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            {c.intro}
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={hero.primary.href}
              className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline"
            >
              {primaryLabel}
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
            <Link
              href={hero.secondary.href}
              className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base no-underline"
            >
              {secondaryLabel}
            </Link>
          </div>
          <p className="mt-4 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.muted }}>
            {hero.note}
          </p>

          {/* Above the fold on a laptop and one scroll down on a phone, which
              is as high as it goes without pushing the H1 — the sentence that
              tells a searcher they are on the right page — off the screen that
              decides whether they stay. The buttons above it keep their jobs:
              `/upload` is still where a file or a link goes, and this box is
              the half of the promise that needs nothing at all. */}
          <UseCaseDemo copy={c.demo} />
        </div>

        <Section title="How it works">
          <ol className="rows" style={{ borderTop: LINE, borderBottom: LINE }}>
            {c.steps.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 py-6">
                {/* --primary on the page background clears 4.5:1 in every
                    theme; it is the lighter --surface it fell short on, and
                    these rows no longer sit on a card. See the note in
                    tests/theme-contrast.test.ts. */}
                <span className="mono tnum pt-1.5 text-xs" style={{ color: S.primary }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>
                    {s.title}
                  </h3>
                  <p className="mt-2 max-w-[var(--measure)] text-[15px] leading-relaxed" style={{ color: S.prose }}>
                    {s.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section title="What you get">
          <ul className="rows" style={{ borderTop: LINE, borderBottom: LINE }}>
            {c.outputs.map((item) => (
              <li
                key={item.text}
                className="flex max-w-[var(--measure)] items-start gap-3 py-3.5 text-[15px] leading-relaxed"
                style={{ color: S.text }}
              >
                <Icon name="check" size={16} weight={2.25} color="var(--primary)" className="mt-1 shrink-0" />
                <span>
                  {item.text}
                  {item.plan && (
                    <span
                      className="ml-2 inline-block rounded px-1.5 py-0.5 align-middle text-[11px] font-medium leading-none"
                      style={{ background: TINT, color: S.primary }}
                    >
                      {item.plan} plan
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {c.outputs.some((o) => o.plan) && (
            <p className="mt-5 text-sm leading-relaxed" style={{ color: S.muted }}>
              Everything without a tag is on the free plan. See{" "}
              <Link href="/#pricing" className="font-medium underline underline-offset-4" style={{ color: S.text }}>
                pricing
              </Link>{" "}
              for what the paid ones cost.
            </p>
          )}
        </Section>

        <Section title={c.why.heading}>
          <p className="max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            {c.why.body}
          </p>
        </Section>

        <Section title="Questions">
          <dl className="rows" style={{ borderTop: LINE, borderBottom: LINE }}>
            {c.faqs.map((f) => (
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
        </Section>

        <section className="rise mx-auto max-w-6xl px-6 pb-16 pt-20 sm:pt-28" style={{ borderTop: LINE }}>
          <h2
            className="font-display max-w-[13em] text-4xl font-bold leading-[1.04] sm:text-5xl"
            style={{ color: S.text }}
          >
            {c.cta.heading}
          </h2>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            {c.cta.body}
          </p>
          {/* The same pair as the hero. This used to offer the demo and a
              pricing link, which on the two file pages meant the closing ask —
              after the FAQ has answered "does it work on scans" — was still the
              one screen that can't open a file. Pricing keeps its link below,
              quieter: someone who reads this far wants to start, not compare. */}
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={hero.primary.href}
              className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline"
            >
              {primaryLabel}
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
            <Link
              href={hero.secondary.href}
              className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base no-underline"
            >
              {secondaryLabel}
            </Link>
          </div>
          <p className="mt-4 text-sm" style={{ color: S.muted }}>
            <Link href="/#pricing" className="font-medium underline underline-offset-4" style={{ color: S.text }}>
              See pricing
            </Link>{" "}
            for what the paid plans add.
          </p>

          {/* Internal links: these pages are entry points, so they have to offer a
              next step other than the back button. */}
          <SiblingLinks currentPath={c.path} />
        </section>
      </main>
    </div>
  );
}
