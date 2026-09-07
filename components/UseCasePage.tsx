import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { SITE_ORIGIN, canonicalUrl } from "@/lib/public-pages";
import { S } from "@/lib/theme-tokens";
import { uploadHref, type UploadMode } from "@/lib/upload-mode";
import { signupPath } from "@/lib/auth-intent";
import { Icon } from "@/components/Icon";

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
  { href: "/free-flashcard-maker", label: "Free flashcard maker" },
  { href: "/pdf-to-flashcards", label: "PDF to flashcards" },
  { href: "/youtube-to-notes", label: "YouTube lecture to notes" },
  { href: "/powerpoint-to-flashcards", label: "PowerPoint to flashcards" },
  { href: "/handwritten-notes-to-flashcards", label: "Handwritten notes to flashcards" },
  { href: "/vs/turbolearn", label: "Stydra vs TurboLearn AI" },
  { href: "/vs/anki", label: "Stydra vs Anki" },
  { href: "/vs/solvely", label: "Stydra vs Solvely" },
];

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
    <nav className="mt-14 flex flex-wrap gap-x-6 text-sm" aria-label="More about Stydra">
      {SIBLINGS.filter((l) => l.href !== currentPath).map((l) => (
        <Link key={l.href} href={l.href} className="py-1.5 no-underline" style={{ color: S.primary }}>
          {l.label}
        </Link>
      ))}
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
 * The padding on the two links is hit area, not spacing. At phone width "Try it
 * free" was an 80x20 target — the single conversion action these pages exist to
 * offer, at under half the 44px both mobile platforms ask for and under WCAG
 * 2.2's 24px floor in the vertical. Both links are now 44px tall, and the row's
 * own padding drops from `py-5` to `py-3.5` to absorb it, so the bar is the same
 * height and everything in it sits on the same pixel it did before; the only
 * thing that changed is how much of it you can hit.
 */
export function MarketingNav() {
  return (
    <nav style={{ borderBottom: `1px solid ${S.border}` }}>
      <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-3.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 py-1.5 no-underline">
          <NavLogo size={32} />
          <span className="text-lg font-semibold" style={{ color: S.text }}>Stydra</span>
        </Link>
        {/* `-mr-3` puts the added padding back into the container's gutter, so
            the label stays flush with the body copy below it. */}
        <Link
          href="/try"
          className="-mr-3 px-3 py-3 text-sm font-medium no-underline"
          style={{ color: S.primary }}
        >
          Try it free →
        </Link>
      </div>
    </nav>
  );
}

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 25%, transparent)";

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
    note: "No credit card. The demo doesn't even need an account.",
  },
  pdf: {
    primary: { href: signUpFor("pdf"), label: "Upload a PDF — it's free" },
    secondary: { href: "/try", label: "Or paste text, no account" },
    note: "Uploading a PDF, slides or a Word file needs a free account, no card. The demo takes pasted text — or a photo of a page — and needs no account at all.",
  },
  youtube: {
    primary: { href: signUpFor("youtube"), label: "Paste a link — it's free" },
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

export default function UseCasePage({ content }: { content: UseCaseContent }) {
  const c = content;
  const hero = HERO[c.input];
  const primaryLabel = c.heroLabel ?? hero.primary.label;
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

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-5 pb-24 pt-14 sm:px-6">
        <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em]" style={{ color: S.primary }}>
          {c.eyebrow}
        </p>
        <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl" style={{ color: S.text }}>
          {c.h1}
        </h1>
        <p className="mt-5 text-base leading-relaxed" style={{ color: S.muted }}>
          {c.intro}
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link href={hero.primary.href} className="btn-glow rounded-full px-6 py-3 text-sm font-semibold no-underline">
            {primaryLabel}
          </Link>
          <Link href={hero.secondary.href} className="btn-ghost rounded-full px-6 py-3 text-sm font-semibold no-underline">
            {hero.secondary.label}
          </Link>
        </div>
        <p className="mt-3 text-xs leading-relaxed" style={{ color: S.muted }}>
          {hero.note}
        </p>

        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            How it works
          </h2>
          <ol className="mt-7 space-y-4">
            {c.steps.map((s, i) => (
              <li
                key={s.title}
                className="rounded-2xl p-6"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
              >
                <div className="flex items-baseline gap-3">
                  {/* --accent, not --primary: this is 14px text on a card, and
                      --primary only clears 4.5:1 against the page background —
                      on the lighter --surface it drops to 4.37:1 in dusk. See
                      the note in tests/theme-contrast.test.ts. */}
                  <span className="font-display text-sm font-bold" style={{ color: S.accent }}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="font-display text-base font-semibold" style={{ color: S.text }}>
                    {s.title}
                  </h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
                  {s.body}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            What you get
          </h2>
          <ul className="mt-6 space-y-3">
            {c.outputs.map((item) => (
              <li
                key={item.text}
                className="flex items-start gap-3 text-sm leading-relaxed"
                style={{ color: S.text }}
              >
                <Icon name="check" size={16} weight={2.25} className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-bold" />
                <span>
                  {item.text}
                  {item.plan && (
                    <span
                      className="ml-2 whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide"
                      style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}
                    >
                      {item.plan} plan
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {c.outputs.some((o) => o.plan) && (
            <p className="mt-5 text-xs leading-relaxed" style={{ color: S.muted }}>
              Everything without a tag is on the free plan. See{" "}
              <Link href="/#pricing" className="no-underline" style={{ color: S.primary }}>
                pricing
              </Link>{" "}
              for what the paid ones cost.
            </p>
          )}
        </section>

        <section className="mt-16 rounded-2xl p-6 sm:p-8" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
          <h2 className="font-display text-xl font-bold" style={{ color: S.text }}>
            {c.why.heading}
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.text }}>
            {c.why.body}
          </p>
        </section>

        <section className="mt-16">
          <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
            Questions
          </h2>
          <div className="mt-6 space-y-5">
            {c.faqs.map((f) => (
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

        <section
          className="mt-16 rounded-2xl p-6 sm:p-8"
          style={{ background: S.surface, border: `1px solid ${S.border}` }}
        >
          <h2 className="font-display text-xl font-bold" style={{ color: S.text }}>
            {c.cta.heading}
          </h2>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
            {c.cta.body}
          </p>
          {/* The same pair as the hero. This used to offer the demo and a
              pricing link, which on the two file pages meant the closing ask —
              after the FAQ has answered "does it work on scans" — was still the
              one screen that can't open a file. Pricing keeps its link below,
              quieter: someone who reads this far wants to start, not compare. */}
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href={hero.primary.href} className="btn-glow rounded-full px-6 py-3 text-sm font-semibold no-underline">
              {primaryLabel}
            </Link>
            <Link href={hero.secondary.href} className="btn-ghost rounded-full px-6 py-3 text-sm font-semibold no-underline">
              {hero.secondary.label}
            </Link>
          </div>
          <p className="mt-4 text-xs" style={{ color: S.muted }}>
            <Link href="/#pricing" className="no-underline" style={{ color: S.primary }}>
              See pricing
            </Link>{" "}
            for what the paid plans add.
          </p>
        </section>

        {/* Internal links: these pages are entry points, so they have to offer a
            next step other than the back button. */}
        <SiblingLinks currentPath={c.path} />
      </main>
    </div>
  );
}
