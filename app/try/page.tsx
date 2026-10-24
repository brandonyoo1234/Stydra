"use client";

/**
 * PUBLIC no-signup demo. The whole point: a stranger sees real flashcards built
 * from their own notes BEFORE hitting an account wall. Every landing CTA used
 * to go straight to /auth, which asked for trust the product hadn't earned yet.
 *
 * Generation goes through /api/try (the pack generator's model, 6 cards, IP +
 * global daily caps).
 * The result is stashed via lib/pending-pack so /claim can save it to the
 * account the visitor creates on the way out.
 *
 * That stranger is the common case, not the only one. Four public pages link
 * here — /free-flashcard-maker, /pdf-to-flashcards and /youtube-to-notes
 * through components/UseCasePage.tsx, plus /vs/turbolearn — and a student who
 * already has an account finds those in search like anyone else. So this page
 * asks who is looking before it says anything about accounts. It used to ask
 * nobody, and the sentence it offered them ("create a free account and this
 * pack lands in your library") was one it could not keep: the stash has no
 * name on it, so lib/pending-pack refuses to hand a pack to an account that
 * existed before it was written, and /claim answers that refusal by replacing
 * to /upload. A student who watched six cards appear and pressed the button
 * that promised to save them landed on an empty upload form, with no message
 * and the pack gone.
 *
 * The same sentence had a second way to be false, and it did not need an
 * account at all. The stash is one `localStorage.setItem`, and this page's
 * visitors arrive through a link in a TikTok profile — an in-app webview,
 * where storage is partitioned, ephemeral, or refused. `savePendingPack` used
 * to swallow that and return nothing, so the promise was printed either way and
 * the visitor walked the same road to the same empty form. It reports now, and
 * when it reports false this page stops promising and hands them the cards
 * instead.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { loadSupabase } from "@/lib/supabase-lazy";
import { addressCarriesSignIn, authHint } from "@/lib/auth-hint";
import { useConsentReplay, useFunnelOnce } from "@/lib/use-funnel";
import { track } from "@/lib/pixel-boot";
import { readConsent } from "@/lib/funnel";
import { S } from "@/lib/theme-tokens";
import { PLAN_CARDS, PLAN_CHAT_QUOTA, PLAN_PACK_QUOTA } from "@/lib/plan";
import { loginPath, signupPath } from "@/lib/auth-intent";
import { useCampaignCarry } from "@/lib/use-campaign-carry";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { fpLang, fpPart, fpPlaceholder, fpSplit, fpText, settleFirstPaint } from "@/lib/i18n/first-paint";
import { savePendingPack, clearPendingPack } from "@/lib/pending-pack";
// A second line from the same module rather than a third name on the first:
// tests/pending-pack.test.ts pins that line verbatim as the proof that /try
// writes and clears through lib/pending-pack.ts, and the proof is worth more
// than the tidier import.
import { readStashedPack } from "@/lib/pending-pack";
// The input half of the same handoff — see lib/pending-notes.ts. The pack has
// carried across signup for a long time; the text it was built from had no way
// across at all, so a refused press threw the paste away with it.
import { savePendingNotes, readPendingNotes, clearPendingNotes } from "@/lib/pending-notes";
import { saveTryTopic, clearTryTopic } from "@/lib/try-topic";
import { demoSpent, markDemoSpent } from "@/lib/demo-spent";
import { EN_SAMPLE_NOTES, sampleNotes } from "@/lib/demo-packs/sample-notes";
import { sampleNotesLocale, samplePackLocale } from "@/lib/sample-match";
import { isLocale, shareLinkFor, type Locale } from "@/lib/i18n/config";
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { STOPPED_T } from "@/lib/pack-stream";
import { coerceCard, coerceTitle, flashcardsAsText, type Flashcard } from "@/lib/pack-shape";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { BrowserHint } from "@/components/BrowserHint";
import { NewTabLink } from "@/components/NewTabLink";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import { IMAGE_ACCEPT } from "@/lib/image-mime";
import { PartialAnswer } from "@/components/PartialAnswer";
import { ModelProse } from "@/components/ModelProse";
import {
  fetchWithDeadline,
  readWithStallDeadline,
  AI_REQUEST_DEADLINE_MS,
} from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { useSingleFlight } from "@/lib/single-flight";
import { demoRetryOffered } from "@/lib/demo-retry";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import {
  demoNotesHint,
  demoCharsToGo,
  demoTooShort,
  noticeSurvivingEdit,
  TRY_MAX_CHARS,
  type DemoNotice,
} from "@/lib/demo-limits";
// The browser's half of the topic rule, from the module the route's
// `checkTopic` reads too: the box refuses what the route would, on one number.
import { looksLikeTopic, TOPIC_MAX_CHARS, topicFits } from "@/lib/notes-limits";
import { isSubmitEnter } from "@/lib/keyboard";
import { prefersReducedMotion, scrollBehavior } from "@/lib/reduced-motion";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { downscalePhoto } from "@/lib/photo-downscale";

type GenItem =
  | { t: "title"; title: string }
  | { t: "card"; question: string; answer: string }
  // Always last when it comes: the provider went away before the model
  // finished, which is the connection dropping by another name, and gets the
  // same answer. See lib/pack-stream.
  | { t: typeof STOPPED_T };

/**
 * The notes "Use sample notes" pastes for an English reader.
 *
 * It lived here as a literal until /example needed the same paragraphs on a
 * page that isn't this one, and two copies of prose is two copies to keep in
 * step. It now sits beside the nine translations of itself, which is where a
 * reader looking for "the sample notes" would go first.
 */
const SAMPLE = EN_SAMPLE_NOTES;

/*
 * Whether the box holds the sample is lib/sample-match.ts: any locale's
 * sample, however a clipboard spaced it, and nothing a visitor edited. One
 * word changed and it is their own text, which is a real run — see
 * `runSample` for why the two are treated so differently. The route answers
 * the same text from the same pack, so a bundle that misses it costs nothing
 * either.
 */

/**
 * How many cards the demo writes — the "exactly 6" in app/api/try's prompt —
 * and so how many of the canned pack a sample run shows. The canned pack has
 * sixteen, and showing them all would make the sample a better deal than the
 * demo it stands in for.
 */
const DEMO_CARDS = 6;

/**
 * When the building screen's step line moves from reading the notes to finding
 * the facts, and from there to writing the cards, in ms after the press. The
 * second is about when the pack generator's model sends its first card, which
 * moves the line to the last step on its own if it comes sooner.
 */
const BUILD_STEP_MS = [1500, 3500] as const;

/**
 * Whether /auth will offer "Continue with Google" — the same switch, read the
 * same way, as app/auth/page.tsx. The save box's one line of reassurance names
 * Google only when the page it sends people to will show the button; a
 * promise of Google that lands on an email form is the wrong first impression.
 */
const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

/**
 * The store behind `mounted`, below: nothing in it, and nothing ever changes.
 *
 * `useSyncExternalStore` is asked one question here — has this component
 * hydrated — and it is the one hook that can answer it without a render the
 * server and the client disagree about. `onServer` is what the prerendered
 * HTML was built from and what the first client render matches; React reads
 * `onClient` when hydration commits and redraws whatever depends on it. The
 * subscribe is required and never fires, because the answer only moves once.
 */
const neverChanges = () => () => {};
const onClient = () => true;
const onServer = () => false;
// The cadence of a sample reveal, about a fast model's: the title first, then
// a card at a time. Both collapse to nothing under reduced motion.
const SAMPLE_TITLE_MS = 350;
const SAMPLE_CARD_MS = 550;

/**
 * Where the account offer goes when this page already knows the browser won't
 * carry the pack.
 *
 * `growth.try.carryBlocked` says it in as many words — "copy your cards first
 * … create your free account, then paste them straight in" — and the button
 * under that sentence went to a bare /auth. A bare /auth lands a new account
 * on /onboarding and then the dashboard (lib/safe-path.ts): no textarea, and
 * nothing on screen about the cards now sitting on their clipboard, which the
 * page told them to put there thirty seconds earlier.
 *
 * `/upload?carry=lost` is the screen that finishes the sentence. It is already
 * written and already reached — /claim sends the visitor whose stash turned out
 * to be empty there, and `upload.carryLost` reads "Paste your notes, or the
 * cards you copied, and it rebuilds in a few seconds". That sentence was
 * written for exactly this visitor. They were the only ones who couldn't get
 * to it: /claim discovers the failure after the account, and this page knows
 * before it.
 *
 * `signupPath` encodes it whole, so /upload's own `?carry=` survives being
 * carried as one parameter of /auth's — through `safeInternalPath`, then
 * `signupDestination`'s `?next=`, then onboarding's replace.
 * tests/claim-empty-handed.test.ts holds that chain.
 *
 * It also marks the link as signup, which is why the three buttons that make
 * an account use it and the nav's "log in" doesn't: /auth reads the mark to
 * pick its heading and which of its two buttons Enter presses.
 *
 * `&draft=try` because /claim's own lost landing carries it: whatever of the
 * paste this browser did keep goes back in the box, and a draft that isn't
 * there reads as nothing (app/upload/page.tsx `draftCarried`).
 */
const CARRY_LOST_SIGNUP = signupPath("/upload?carry=lost&draft=try");
// The same mark, for the line under the footnote that names what the demo
// can't read. /upload is where a PDF or a photo goes.
const UPLOAD_SIGNUP = signupPath("/upload");
/**
 * Where a refused visitor goes when their paste is coming with them.
 *
 * The refusals that raise the signup button under the alert — the one-per-
 * address cap, the global daily ceiling, an outage, a stream that dropped —
 * all happen with a real paste sitting in the box, and the button used to be a
 * bare /auth: an account, then /onboarding, then a dashboard, and the notes
 * gone. `?draft=try` is the mark /upload reads to put them back in its own box
 * (app/upload/page.tsx), so the visitor finishes the sentence the refusal
 * started instead of typing it twice.
 *
 * Only ever used when lib/pending-notes.ts says the draft is actually in this
 * browser — see `draftStashed`. A webview that refused the write gets the
 * plain signup it got before, because sending it here would land them on an
 * empty form with an explanation of something that didn't happen.
 */
const DRAFT_SIGNUP = signupPath("/upload?draft=try");

/**
 * How far down the screen the bottom of the signup row is pulled when the pack
 * finishes — see `revealPanel`.
 *
 * Not centred and not "just on screen". The button wants to be near the thumb
 * and everything above it wants to be cards, so the ask takes the bottom of
 * the screen and the proof takes the rest: at 375x600 this leaves the panel's
 * top around 340px, which is the finished card and part of the one before it
 * still standing over the ask instead of none.
 *
 * A fraction of `usableBottom()` rather than of `innerHeight`, which is not a
 * detail — see that function. Measured at 375x600 on the built page, against
 * `innerHeight` this put the ask row at 508-552 and the consent banner covers
 * 492-600: the row this whole scroll exists to deliver landed underneath it,
 * every pixel of it, on the first visit of every visitor an advert sends here.
 */
const ASK_BOTTOM_FRACTION = 0.92;

/**
 * The lowest point of the viewport that nothing is sitting on top of.
 *
 * `window.innerHeight` is the wrong number for placing anything a visitor has
 * to press. This page ships a fixed consent banner across the bottom — 108px
 * of a 600px webview, measured at 375x600 — and it is up for exactly the
 * people this scroll is for: a first visit, from an advert, before any choice
 * has been stored. Anything placed against `innerHeight` is placed behind it.
 *
 * Found by probing rather than by naming the banner: the sentence this asks is
 * "is something covering the bottom of the screen", and the honest way to ask
 * it is of the screen. A selector for a component in another file is a
 * measurement that silently stops measuring the day that file is renamed, and
 * the banner is not the only thing that can ever sit there.
 *
 * Bounded on both sides on purpose. Only a fixed or sticky element that
 * reaches the bottom edge counts, and only one whose top is in the lower half
 * — a full-screen fixed overlay is not a bar, and treating one as a bar would
 * collapse the usable screen to nothing. Anything else, and the whole viewport
 * is usable.
 */
/**
 * The page's notice, with the "add N more characters" count kept as a number.
 *
 * `text` is translated when the notice is raised. For every other notice that
 * is after a round trip or a stream, by which time the dictionary is in. The
 * count is raised the instant a press lands — and a press on an empty box made
 * before hydration lands with React, ahead of the reader's dictionary, so a
 * Sinhala reader was told in English. With `needMore` the alert translates the
 * count when it draws. `text` stays for the topic offer's comparison.
 */
type TryNotice = DemoNotice & { needMore?: number };

function usableBottom(): number {
  const height = window.innerHeight;
  const probe = document.elementFromPoint(Math.floor(window.innerWidth / 2), height - 8);
  for (let el: Element | null = probe; el; el = el.parentElement) {
    const position = window.getComputedStyle(el).position;
    if (position !== "fixed" && position !== "sticky") continue;
    const rect = el.getBoundingClientRect();
    return rect.bottom >= height - 1 && rect.top > height / 2 ? rect.top : height;
  }
  return height;
}

/**
 * Where a photo or a PDF goes, said in one sentence with the way there in it.
 *
 * A component rather than two copies of the split, because it is now rendered
 * twice and for two different readers. Under the finished pack it always was —
 * a student who watched the demo work on a paste and has a folder of lecture
 * PDFs. And under the button, before any press, which is the reader it was
 * missing: the demo takes a paste and nothing else, and the visitor whose
 * notes are a photo could only find that out by failing. `hasPack` gated the
 * only sentence on the page that named the limit, so it reached exactly the
 * people who had already got past it.
 *
 * Under the buttons rather than over them. Every line above the primary is
 * height taken off a 375x600 webview's first screen — see the note on the
 * trust line below it — and this sentence is read by someone who has just
 * looked at the box and found they have nothing to put in it, which is a look
 * that ends on the controls, not above them.
 *
 * `topic` says which sentence: the notes one says what the notes box reads
 * and asks where the notes are, and the topic one is for a reader who has
 * just said they have none. Under the button, before a press, the box is all
 * there is to describe, so it is `topicOpen`, as it is for the heading and
 * the trust line. Under a stranger's pack it is `fromTopic`, as it is for the
 * footnote: the box can be switched back to notes with a topic's cards still
 * on screen, and the notes sentence then offered a demo that reads what you
 * type, under six cards built from a word, to a visitor whose one demo was
 * already spent.
 *
 * Each arm is split at its own `t()` call, the way the trust lines are,
 * because the placeholder scan in tests/plan-quota reads a split only straight
 * after the call it splits.
 */
function UploadNudge({ className, topic }: { className: string; topic: boolean }) {
  const carry = useCampaignCarry();
  const { t } = useI18n();
  return (
    // Marked for the first-paint script in the notes arm, the one the HTML
    // carries; see TRY_FIRST_PAINT_KEYS.
    <p className={className} style={{ color: S.muted }} {...(topic ? {} : fpSplit("growth.try.uploadNudge"))}>
      {(topic
        ? t("growth.try.topicUploadNudge").split(/(\{signup\})/)
        : t("growth.try.uploadNudge").split(/(\{signup\})/)
      ).map((part, i) =>
        part === "{signup}" ? (
          <Link
            key={i}
            href={carry(UPLOAD_SIGNUP)}
            className="underline transition hover:opacity-70"
            style={{ color: S.accent }}
            {...fpText("growth.try.uploadNudgeCta")}
          >
            {t("growth.try.uploadNudgeCta")}
          </Link>
        ) : (
          <span key={i} {...fpPart()}>{part}</span>
        ),
      )}
    </p>
  );
}

/**
 * The primary button once a stranger's one demo is on screen.
 *
 * "Get my 6 flashcards" stayed pressable after the pack arrived, and a second
 * press could only be refused: the demo is one pack per visitor, so the route
 * answers `demo_ip_used` and the page puts a red line under a box that had
 * looked ready. This stands where that button stood and offers the way on.
 *
 * /claim, because the account carries the pack on screen into its library —
 * the same handoff as the save panel's button. A browser that refused the
 * stash has nothing for /claim to find, so there the press scrolls down to the
 * panel instead, which tells them to copy the cards before anything else.
 */
function MoreCta({ carryBlocked, onBlocked }: { carryBlocked: boolean; onBlocked: () => void }) {
  const carry = useCampaignCarry();
  const { t } = useI18n();
  if (carryBlocked) {
    return (
      <button type="button" onClick={onBlocked} className="btn-glow min-h-11 w-full sm:w-auto px-5 py-3 text-sm">
        {t("growth.try.moreCta")}
      </button>
    );
  }
  return (
    <Link
      href={carry(signupPath("/claim"))}
      className="btn-glow inline-flex min-h-11 w-full items-center justify-center sm:w-auto px-5 py-3 text-center text-sm"
    >
      {t("growth.try.moreCta")}
    </Link>
  );
}

/**
 * The same slot, for the stranger who came back after spending it.
 *
 * A component rather than four lines of JSX where it is rendered, and for the
 * reason MoreCta above is one: this is the page's only exit that offers an
 * account with no pack to hand over, and the guard that keeps such an exit off
 * a signed-in student's screen reads the question at the USE — `!accountId &&
 * spentSlot ? (` — not out of a derived const eleven hundred lines up. Written
 * inline, the nearest question above it is the one about a pack on screen, and
 * "a stranger" would be a fact only this file's author knows.
 *
 * The sentence is the route's own: `errIpUsed` is what a press would have been
 * answered with, said before the press instead of after it. It is right for
 * exactly the reader this component has — it names a free account, and the
 * student who has one is never shown it.
 */
function SpentCta({ draftStashed }: { draftStashed: boolean }) {
  const carry = useCampaignCarry();
  const { t } = useI18n();
  return (
    <>
      <p className="mb-3 text-sm leading-relaxed" style={{ color: S.text }}>
        {t("growth.try.errIpUsed")}
      </p>
      <Link
        /* The two destinations a stranger can have, decided the way the alert
           below decides them: notes this browser is holding go with them — see
           DRAFT_SIGNUP — and a browser that refused to hold them gets the
           plain signup, because /upload with an empty box and a notice about
           notes that aren't there is worse than no promise at all. */
        href={carry(draftStashed ? DRAFT_SIGNUP : signupPath())}
        className="btn-glow inline-flex min-h-11 w-full items-center justify-center px-5 py-3 text-sm sm:w-auto"
      >
        {t("growth.try.createAccount")}
      </Link>
    </>
  );
}

function DemoCard({
  card,
  index,
  revealAnswer,
}: {
  card: Flashcard;
  index: number;
  revealAnswer?: boolean;
}) {
  const { t } = useI18n();
  /**
   * The visitor's own answer to this card, or `null` while they haven't given
   * one — in which case `revealAnswer` speaks for them.
   *
   * Derived rather than an effect that flips the card after the fact. An
   * effect would be a second render whose only job is to undo the first, and
   * the tri-state says the thing the effect was trying to say: until this card
   * is tapped it follows the page, and from the first tap onwards it follows
   * the person. So the pack finishing can turn a card over, and the tap that
   * turns it back is final — the affordance the card is made of survives being
   * helped.
   */
  const [tapped, setTapped] = useState<boolean | null>(null);
  const flipped = tapped ?? Boolean(revealAnswer);
  return (
    <button
      onClick={() => setTapped(!flipped)}
      aria-expanded={flipped}
      className="flex w-full flex-col text-left rounded-xl p-5 transition"
      style={{
        background: S.surface,
        border: `1px solid ${flipped ? S.primary : S.border}`,
        animation: "splashRise var(--dur-base) var(--ease-out) both",
        animationDelay: `${Math.min(index * 45, 270)}ms`,
      }}
    >
      <div className="flex items-start justify-between gap-4">
        {/* Both faces as words, the way the pack page draws them after the
            signup this card is asking for: "\( x^2 \)" is x², "**x**" is x,
            and a two-line "- " list is two lines. One plain line is the same
            text node it always was. See components/ModelProse.tsx. */}
        <p className="min-w-0 text-sm font-medium leading-relaxed wrap-anywhere" style={{ color: S.text }}>
          <ModelProse text={card.question} />
        </p>
        <span className="mono shrink-0 text-xs leading-6" style={{ color: S.muted }}>
          {index + 1}
        </span>
      </div>
      {flipped ? (
        <p className="mt-3 text-sm leading-relaxed wrap-anywhere" style={{ color: S.accent }}>
          <ModelProse text={card.answer} />
        </p>
      ) : (
        <p className="mt-3 text-xs" style={{ color: S.muted }}>
          {t("growth.try.tapToReveal")}
        </p>
      )}
    </button>
  );
}

/**
 * The visitor's language as of this call, for a handler that may be older than
 * the page's answer to that question.
 *
 * `locale` from the provider is English on the render React hydrates with and
 * becomes the visitor's own only once their dictionary has arrived, a network
 * round trip later. A press replayed from before hydration runs the handler
 * that first render made, so a `locale` it closed over says English to a
 * Korean or Sinhala visitor for good — and the sample pasted English notes and
 * built an English deck inside a page that then turned Korean around them.
 *
 * `data-lang` on <html> has the answer the whole time: the head script in
 * lib/i18n/pre-hydration.ts writes it before first paint, from the same
 * evidence in the same order as the provider, and the provider keeps it equal
 * to `locale` from the moment it is ready. `fallback` is for a document that
 * says nothing we ship — the script threw, or this ran with no document.
 */
function readerLocale(fallback: Locale): Locale {
  try {
    const said = document.documentElement.getAttribute("data-lang");
    return isLocale(said) ? said : fallback;
  } catch {
    return fallback;
  }
}

export default function TryPage() {
  const leaveSignal = useLeaveSignal();
  const router = useRouter();
  const { locale, ready, t } = useI18n();
  // Once the page's language is known, the first-paint script's words go back
  // to English if that is what the page turned out to be in: a reader whose
  // dictionary never arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);
  /**
   * Puts the advert back on every link out of this page.
   *
   * This is the page the campaign pays to reach, and every exit from it built
   * a bare `/auth?mode=signup&…`. See lib/use-campaign-carry.ts: the parameters
   * were surviving the hop only inside localStorage, and this page is the one
   * that already proves, in `carryBlocked` below, that the jar can be dead.
   */
  const carry = useCampaignCarry();
  /**
   * /auth hides Google inside an in-app browser (Google refuses webviews with
   * `disallowed_useragent`), so the save box must not promise it there either.
   * False on the first render, like /auth's own copy of this read.
   */
  const inAppBrowser = useInAppBrowser();
  /**
   * The id of the account looking at this page, `null` for a stranger.
   *
   * `getSession`, not `getUser`: this reads what the browser already holds
   * rather than asking the network, and a public demo must not wait on a round
   * trip to draw itself. A read that fails, or one still in flight, leaves this
   * null — a stranger, which is what this page assumed before it asked at all,
   * so the worst an unanswered question can do is give back today's behaviour.
   */
  const [accountId, setAccountId] = useState<string | null>(null);
  /**
   * Whether the question above has been answered at all.
   *
   * `accountId` is null for a stranger and null for an account the page has
   * not asked about yet, and one thing on this page needs to tell those
   * apart: `view_content` is a stranger's event, and gated on null alone it
   * fired for every account and for the owner, in the tick before the
   * session had said who they were.
   */
  const [settled, setSettled] = useState(false);
  const [notes, setNotes] = useState("");
  const [streaming, setStreaming] = useState(false);
  /**
   * Which of the three "what it's doing" lines the heading shows while nothing
   * has arrived yet: reading the notes, finding the facts, writing the cards.
   *
   * The model spends about three and a half seconds before its first card (see
   * app/api/try), and all that screen said in that time was "writing…" over
   * one grey bar. The steps are the order the work actually happens in, moved
   * on by the clock (BUILD_STEP_MS) because the stream says nothing until a
   * card, and the first card jumps straight to the last step — see
   * `buildStepShown`. Reset where `streaming` goes up, not here: the timers
   * below only ever move it forward.
   */
  const [buildStep, setBuildStep] = useState(0);
  useEffect(() => {
    if (!streaming) return;
    const timers = BUILD_STEP_MS.map((ms, i) => window.setTimeout(() => setBuildStep(i + 1), ms));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [streaming]);
  /**
   * The sentence the last press left on screen, and what it is a verdict on.
   *
   * It used to be the sentence alone, and one of the two things it can say is a
   * count taken of the textarea — "add 50 more characters" — which stops being
   * true the moment the next character is typed. Nothing here dropped it: the
   * two controls that replace the notes wholesale both cleared it, and typing,
   * the way a visitor actually answers it, did not. So the alert kept quoting a
   * number from a string that no longer existed, next to a live hint quoting the
   * real one and a button that had already started accepting the press.
   *
   * See `noticeSurvivingEdit` in lib/demo-limits.ts for which half goes.
   */
  const [error, setError] = useState<TryNotice | null>(null);
  // Whether the failure on screen is one an account would get past. Set from
  // the status rather than from a single code: a 400 is something the visitor
  // can fix by editing what they pasted, and pushing a signup button at
  // someone who was told to write more is noise. Everything else — both daily
  // caps, an outage, a model that wouldn't answer — is ours, and the account
  // is the honest next step, not a consolation.
  const [offerAccount, setOfferAccount] = useState(false);
  // Whether that failure is also one the same press would get past a moment
  // later — see lib/demo-retry.ts. Read only beside `offerAccount`, which is
  // what every edit, every new run and every door already clears, so this is
  // written in the two places that can set that one and nowhere else.
  const [offerRetry, setOfferRetry] = useState(false);
  /**
   * The route's code for that failure, when it sent one. Read only beside
   * `offerAccount`, like `offerRetry`, and written in the same two places.
   *
   * It is what tells an outage from a cap. Both raise the account button, and
   * for a cap the button is the way on. For an outage it leads to /upload and
   * the same failure, and "Couldn't reach the AI just now" above it reads as
   * the visitor's own connection. So when the code is an outage code the
   * health route is asked once, and when it answers "down" the alert says
   * whose side this is on, that an account does not get past it, and that the
   * notes are still in the box. Nothing is asked before a failure, and a cap
   * (`demo_ip_used`, `demo_day_global`, a burst) never asks at all.
   */
  const [failCode, setFailCode] = useState<string | null>(null);
  const aiDown = useAiDown(isAiOutageCode(failCode) && offerAccount && error !== null);
  const [title, setTitle] = useState("");
  const [cards, setCards] = useState<Flashcard[]>([]);
  /**
   * Whether the first card has been turned over on the visitor's behalf.
   *
   * Set by `revealPanel`, which is to say at the one moment the ask arrives,
   * and never before: the point is that the account is asked for with a
   * finished card on the screen. Until the stream ends, six question sides and
   * "tap to reveal" are the whole of what a stranger has been shown, and
   * nothing anywhere prompts the tap — so the proof this demo exists to give
   * was, at the instant it was traded for an email, still behind a gesture
   * nobody had made.
   *
   * One card and no other. Flipping all six would answer a question nobody
   * asked and take the product's one interaction away; one turned card shows
   * what the other five are holding, and every one of them — this one
   * included — still answers a tap.
   *
   * The last one, which is not where this started. Turning the *first* card
   * over is the obvious reading, and measured at 375x600 on the built page it
   * reaches nobody: the scroll below lands the ask at the bottom of the
   * screen, and from there card one sits 514px above the top of it. A card
   * that is 514px off the screen cannot show anybody anything. The distance
   * from the top of card one to the bottom of the ask is two viewports, so
   * "the ask on screen" and "card one on screen" are not both available at
   * 600px — and the ask is the half this campaign is paid to deliver. The last
   * card is the one that comes to rest above it, so the last card is the one
   * that is worth turning over.
   */
  const [answerShown, setAnswerShown] = useState(false);
  const [saving, setSaving] = useState(false);
  // A flag, not a message: the string is looked up at render, so it follows the
  // language selector in the nav the way every other sentence here does.
  const [saveFailed, setSaveFailed] = useState(false);
  /**
   * Whether this browser refused to hold the pack across signup.
   *
   * False until the stash has actually been attempted, which is the honest
   * default and not an optimistic one: the panel this feeds only renders once
   * `hasPack` is true, and the effect that writes the stash runs off the same
   * condition, so there is no frame where the promise is shown before the write
   * that backs it was tried.
   */
  const [carryBlocked, setCarryBlocked] = useState(false);
  /**
   * Whether this browser is holding the paste itself, and not only the pack.
   *
   * The mirror of `carryBlocked` one line up, pointed at the input instead of
   * the output, and read by exactly one control: the signup button inside the
   * refusal alert. It sends the visitor to /upload with their notes when the
   * write landed, and to the plain signup when it didn't — an in-app webview
   * that refuses storage must not be told its notes are travelling.
   *
   * Set from the write's own return value on every edit, because that is the
   * only moment the answer is knowable, and false is the honest default: it
   * says "nothing stashed yet", which is true of a box nobody has typed in.
   */
  const [draftStashed, setDraftStashed] = useState(false);
  /**
   * That this browser's one demo is gone, and which visit learned it.
   *
   * Two states in one because they buy two different things, and telling them
   * apart is the whole of this. `"press"` is a refusal that just landed: the
   * alert is already on screen saying so and already carrying the way on, so
   * all this owes that visitor is a button that stops re-offering what was
   * just refused. `"mount"` is a refusal from an earlier visit, read back out
   * of lib/demo-spent.ts, where there is no alert, no pack — seven days is
   * longer than lib/pending-pack.ts keeps one — and nothing at all on the
   * screen to say the primary button is dead until it is pressed.
   *
   * Only the second one may move the page around, which is why this is not a
   * boolean. Putting the signup where the button was on a press would take the
   * offer out of the alert `revealError` scrolls to and leave that scroll
   * landing on a red sentence with nothing under it.
   */
  const [spent, setSpent] = useState<null | "mount" | "press">(null);
  /**
   * The topic path: whether the box is asking for a topic instead of notes, and
   * the topic.
   *
   * Most of the visitors an ad sends have no notes in their pocket. Until this,
   * what they could do here was photograph a page they did not have or watch
   * our sample, and neither is their subject. /upload has taken a topic for a
   * signed-in student since w17; this is the same offer, made to the stranger
   * the demo exists for.
   *
   * Its own state and never `notes`. The notes are what lib/pending-notes.ts
   * carries through signup to /upload's paste box, and a topic written there
   * would land a new account on /upload holding "Photosynthesis" as their
   * lecture. A stranger's topic crosses the signup in a key of its own
   * (lib/try-topic.ts), written at the press and read only by /upload's
   * topic field, which never starts a pack from it.
   *
   * `topicOpen` is a mode rather than a guess made from what is typed: which
   * of the two the press sends is the visitor's choice, said by the control
   * they pressed, and the notes they typed before switching stay where they
   * were for the way back.
   */
  const [topicOpen, setTopicOpen] = useState(false);
  const [topic, setTopic] = useState("");
  /**
   * A subject typed into the notes box, offered back as a topic under the
   * "add N more characters" it was answered with.
   *
   * Drawn only while that sentence (`under`) is the notice on screen. The
   * notice goes the moment the box is edited (`noticeSurvivingEdit`), and an
   * offer quoting words that are no longer in the box would be the
   * stale-number defect over again; any other notice — a paste that was a
   * file, a failed run — is about something else, and the offer isn't drawn
   * under it.
   */
  const [topicOffer, setTopicOffer] = useState<{ topic: string; under: string } | null>(null);
  /**
   * The offer was taken: start the topic press once topic mode is open with
   * the subject in it. See the effect after `generate` below.
   */
  const topicOfferStart = useRef(false);
  /**
   * The photo path: whether a page is being read right now, and whether the
   * reading stopped at the model's ceiling.
   *
   * Two flags rather than one because they answer at different times and to
   * different readers. `reading` is the button's own busy state — the press
   * takes a vision call, which is several seconds on a phone photograph, and
   * an unlabelled wait on this screen is the failure mode /try was built to
   * avoid. `photoTruncated` outlives the press: it says the text now sitting
   * in the box is most of the page rather than all of it, which is a thing the
   * visitor can act on — crop it, or photograph the rest — and is exactly the
   * sentence `<PartialAnswer />` carries on the other six screens.
   */
  const [reading, setReading] = useState(false);
  const [photoTruncated, setPhotoTruncated] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  /**
   * Whether this browser has a real share sheet, and whether the last press at
   * it failed.
   *
   * Only the blocked arm asks. Everywhere else `shareCards` falls back to the
   * clipboard when there is no sheet, which is the right answer when the
   * clipboard is spare capacity — but for the visitor whose browser refused
   * the stash the clipboard is the only surviving copy of the pack, and the
   * sentence above the buttons has just told them to paste it into /upload.
   * A fallback there would overwrite that paste with the same cards plus a
   * `?utm_source=demo_share` link, which is a marketing URL landing in the
   * middle of somebody's notes. So on that arm the control is offered only
   * where it can hand the pack over without touching the clipboard, and says
   * nothing rather than lying when the sheet itself refuses.
   *
   * Detected in an effect, not at render: `navigator` does not exist on the
   * server, and a first client render that disagreed with the HTML is a
   * hydration mismatch on the one screen this product spends money on.
   */
  const [canSend, setCanSend] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  /**
   * Whether the cards on screen are the canned pack rather than the demo's.
   *
   * The two look identical and mean opposite things. A real pack is the one
   * demo the address gets, and every control under it should lead to the
   * account that keeps it. The sample cost nothing and spent nothing, so the
   * one thing to say under it is "now with your notes" — and nothing about
   * it is stashed, reported to Meta, or offered to /claim.
   */
  const [sampleShown, setSampleShown] = useState(false);
  /**
   * Whether the sample on screen was asked for from an outage's alert, over
   * notes the visitor had typed. That press leaves the box alone, because the
   * sentence above it has just said the notes stay there, and so two things
   * under it change: the sample is not announced as "Reading your notes…",
   * which with their own text in the box would be a claim about that text,
   * and "Paste my own notes" goes back to the box without emptying it.
   * Written by `runSample` on every run, so it is never left over from an
   * earlier sample.
   */
  const [ownNotesKept, setOwnNotesKept] = useState(false);
  /**
   * Where the cards on screen came from, when a run didn't put them there.
   *
   * Two visits read the stash back — the load, for somebody who went away and
   * returned, and the catch, when a refused second press has nothing to
   * replace the pack with — and both used to draw the pack in silence, as
   * though this press had just made it. "load" also gets the strip above the
   * box, because that visitor arrives at the top of a page whose cards are
   * two screens down; "refusal" has a red alert doing that job already.
   */
  const [fromStash, setFromStash] = useState<"load" | "refusal" | null>(null);
  /**
   * What the press that put these cards up sent: notes, or a topic.
   *
   * Not `topicOpen`, which is where the box is now: a visitor who built a pack
   * from "Photosynthesis" and then pressed "I have notes after all" still has
   * the topic's cards on screen, and the line under them must not start
   * talking about "the same notes". Set by each press, before the stream goes
   * up, so the build status line agrees with it from the first frame. `null`
   * for cards no press here made — a stash read back on load or after a
   * refusal, which does not record which box it came from — and those fall
   * back to the box's own mode (`fromTopic`).
   */
  const [packSource, setPackSource] = useState<"notes" | "topic" | null>(null);
  // See lib/clipboard.ts: the report is withdrawn by the press that raised it.
  const copyTimer = useRef<number | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // The ask under the cards — see `revealPanel`. A separate ref from
  // `resultRef` because the block that block anchors is the top of the pack
  // and the panel is 800px below it.
  const panelRef = useRef<HTMLDivElement>(null);
  /**
   * The row of buttons inside that panel — the ask itself, as against the
   * reassurance, the plan note and the two proof lines trailing it.
   *
   * `revealPanel` scrolls to put THIS on screen rather than the panel, and
   * measures it rather than assuming a height: the row is stacked on a phone
   * and side by side above `sm`, the heading above it wraps differently in
   * each of ten locales, and three different visitors get three different sets
   * of buttons in it.
   */
  const askRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  /**
   * The demo's own button, for the topic box's Enter key.
   *
   * Enter runs `generate` only when the button could be pressed, so it does
   * exactly what the button would and nothing the button wouldn't: a disabled
   * button is no press, and when the slot holds MoreCta or SpentCta instead
   * there is no button and the ref is empty. Every rule about when the demo
   * may run — a refusal just landed, a photo being read, a pack already on
   * screen for a stranger — is written once, on the button, and read from it.
   * It reads `disabled` rather than forwarding a `click()`, which
   * tests/file-picker.test.ts refuses from anything but a button.
   */
  const pressRef = useRef<HTMLButtonElement>(null);
  /**
   * The two doors for a visitor with no notes on them — "start from a topic"
   * and the sample — for the tap made before React is. Each sits in a form of
   * its own, the way the primary does, and the replay asks its button what a
   * tap would: gone or disabled is no press.
   *
   * `doorTaken` is what the buttons cannot answer yet. Two replays arrive in
   * the same breath, before the first has drawn anything, and a hydrated tap
   * can land between React arriving and the replay's turn; the sample's own
   * single-flight starts only after its notes have been fetched. Written the
   * moment either door is opened, by a tap or by a replay, and read only by a
   * replay: the first door wins, and a press made after it is never doubled.
   */
  const topicDoorRef = useRef<HTMLButtonElement>(null);
  const sampleDoorRef = useRef<HTMLButtonElement>(null);
  const doorTaken = useRef(false);
  /**
   * The sample notes this visitor was actually shown — their locale's, once the
   * button has fetched them. Only what the button writes into the box; whether
   * the box still holds a sample is lib/sample-match.ts's answer, not this.
   */
  const pastedSample = useRef(SAMPLE);
  /**
   * Whether this page load has already reported a lead.
   *
   * `lead` is the event the campaign optimises on, and one pack can now reach
   * it from two places — the clean end of the stream, and the catch after a
   * stream that dropped with cards on screen. One claim per pack. A ref
   * rather than state because nothing draws it; it only has to be true by
   * the time the second call site reads it, in the same tick as the first.
   */
  const leadFired = useRef(false);
  /**
   * A finished demo that happened while the answer was still outstanding.
   *
   * Only ever true in the EEA and the UK, where `readConsent()` answers
   * "pending" until the strip is tapped and `track` reports nothing at all.
   * The claim used to be latched anyway, so a visitor who finished the demo
   * and *then* said yes had already spent their `lead` on a call that went
   * nowhere — and `lead` is the event this campaign buys. This ref is what
   * lets the yes still count; `leadFired` above is still the thing that keeps
   * it from counting twice.
   */
  const leadOwed = useRef(false);
  // Whether this run has scrolled the result block into view yet — see
  // `revealResult`. Reset by the press that starts a run.
  const revealed = useRef(false);
  // Whether a press has started a run on this page load. Read by the stash
  // restore below, which gives way to a run that got there first.
  const attempted = useRef(false);
  /**
   * Whether React is live on this page yet.
   *
   * What reads it has to redraw the moment it moves: the primary button's
   * topic guard in `disabled`, and `emptyBox`, its quieter look while the box
   * is empty. Server-rendered HTML has an empty `notes`, so a guard written
   * against `notes` alone ships the one button the advert paid for to the
   * phone already disabled — for the whole of the hydration window, which the
   * paste rescue below says is long enough to paste into. A disabled button
   * dispatches no click at all, so React's replay of a tap made during that
   * window never happens either. (Since 2026-10-03 an empty box disables
   * nothing: a press on one is answered by `generate`. It only dims, and
   * only from here, so first paint draws the button at full strength.)
   *
   * So: enabled on the server, guarded the instant hydration lands. Not a
   * `useState` flipped from a mount effect, which says the same thing and is
   * the cascading render `react-hooks/set-state-in-effect` exists to talk you
   * out of — and which would have had to flip above the paste rescue's early
   * return, since the visitor who pasted nothing is exactly the visitor this
   * guard is for. A store that never changes has no such ordering to get
   * wrong: see `onServer` / `onClient` above.
   */
  const mounted = useSyncExternalStore(neverChanges, onClient, onServer);
  // The box is empty and the button is for the notes: drawn quieter, never
  // disabled — see the button. Read from `mounted` so the server HTML and the
  // pre-hydration tap get the button at full strength.
  const emptyBox = mounted && !topicOpen && notes.trim().length === 0;

  // Fetched rather than imported — see lib/supabase-lazy.ts. The ad lands a
  // stranger here on a phone, and the auth SDK was 57 KB of the critical path
  // spent asking about a session they don't have. Now it is not fetched for
  // them at all: lib/auth-hint answers "out" from the absence of a token in
  // localStorage, with no network and no SDK, and a browser holding no token
  // has no session for `getSession` to find. The SDK still loads on "in" — a
  // token is not a session until the SDK has read it — and for an address
  // that carries a sign-in to finish (a provider's `?code=`, the recovery
  // fragment), because a page that never creates the client never exchanges
  // either. A loader that fails lands in the catch below.
  useEffect(() => {
    let alive = true;
    /**
     * The pack this browser is holding, back on the screen for whoever left
     * it there.
     *
     * A stranger who made a pack and went away — to think about the signup,
     * to read the privacy page, because the webview closed under them — came
     * back to an empty box and a button that would refuse them, with nothing
     * on the page saying the pack still existed. It does, for seven days, in
     * the stash written for /claim; this reads it back through the same
     * module and draws it under the same signup panel it was made under.
     *
     * Only once the session has answered "nobody". The stash has no name on
     * it, and an account on a shared machine is not shown a stranger's notes
     * here — that hazard is what `readPendingPack`'s own gate exists for, and
     * /claim still asks it. A lookup that failed is a stranger too, as it is
     * everywhere else on this page. And never over a run already started: a
     * press made before the answer came owns the screen.
     */
    const restore = () => {
      if (!alive || attempted.current) return;
      const held = readStashedPack();
      if (!held) return;
      setTitle(held.title);
      setCards(held.flashcards);
      // Drawing the pack alone left the first screen exactly as it looks to
      // somebody who has never been here — an empty box and a greyed-out
      // button — with the cards and the panel that keeps them below the fold
      // and nothing pointing down. The strip above the box says they are
      // still here, and the effect below puts them on the screen.
      setFromStash("load");
    };
    /**
     * The paste this browser is holding, back in the box it came out of.
     *
     * The other half of `restore` above, and the one a visitor meets far more
     * often: this page is read in an in-app webview, its own trust line sends
     * them to /privacy, and the sentence beside that link says out loud that
     * "navigating away and coming back empties the box". It did. Anything a
     * stranger had assembled — a lecture pasted in pieces, a paragraph typed
     * on a phone — was gone for the price of reading what happens to it.
     *
     * Never over anything already in the box: `notes` holds whatever the paste
     * rescue found, and a press made before the session answered owns the
     * screen. And only for a stranger, on the same reasoning the pack restore
     * is: an account signing in on a shared phone is not shown the last
     * visitor's notes.
     */
    const restoreDraft = () => {
      if (!alive || attempted.current) return;
      const draft = readPendingNotes();
      if (!draft) return;
      setNotes((current) => current || draft);
      // The same rule every other write of this box follows: the text a
      // verdict was measured against is gone, so the verdict goes with it.
      // Nothing can be on screen this early — a press before the session
      // answered sets `attempted` and returns above — which is the point.
      // The rule is not "clear it where it happens to be showing", because
      // whether it is showing is exactly what nobody checks on the day this
      // effect grows a second caller.
      setError(null);
      // It is in this browser and it is still in this browser: nothing has
      // been consumed, so the flag the refusal button reads is true again for
      // a visitor who came back to finish.
      setDraftStashed(true);
    };
    // One answer, from whichever source gave it. A stranger was null
    // already; `settled` is what `view_content` was waiting on.
    const settle = (id: string | null) => {
      if (!alive) return;
      setAccountId(id);
      setSettled(true);
      if (!id) {
        restore();
        restoreDraft();
        // Read here rather than in an effect of its own: it is the same
        // question as the two above — what is this browser already holding for
        // a visitor with no account — and the same answer settles all three.
        // An account never asks; the cap is not theirs and /upload is.
        if (demoSpent()) setSpent("mount");
      }
    };
    const finishingSignIn = addressCarriesSignIn();
    if (authHint() === "out" && !finishingSignIn) {
      // Straight to the answer, with no network at all: lib/auth-hint reads the
      // keys Supabase leaves in localStorage, and "out" is the case an ad
      // visitor is always in. The 58 KB auth chunk was being fetched on every
      // one of those visits to be told the same thing.
      settle(null);
    } else {
      loadSupabase()
        .then((supabase) => supabase.auth.getSession())
        .then(({ data }) => settle(data.session?.user.id ?? null))
        .catch((e) => {
          // Left as a stranger on purpose — see the note on `accountId`.
          console.error("[try] session lookup failed:", e);
          settle(null);
        });
    }
    return () => {
      alive = false;
    };
    // Mount only: the session is asked once, and the stash is read back with
    // it.
  }, []);

  /**
   * The restored pack, brought on screen — from here rather than from
   * `restore` itself.
   *
   * `revealResult` looks the block up through a ref on the next frame, and
   * the frame after a state change made inside a passive effect is not
   * reliably a frame in which React has drawn it: the ref reads null, the
   * helper returns, and nothing scrolls. An effect on the flag is the commit
   * that drew the cards, so by the time this runs the block exists.
   */
  useEffect(() => {
    if (fromStash === "load") revealResult();
  }, [fromStash]);

  /**
   * Whatever was pasted before React arrived.
   *
   * The textarea is server-rendered and usable before this component
   * hydrates, and on a phone over cellular that gap is long enough to paste
   * into. The field is controlled, so the first state change after hydration
   * — the session answer above, usually — wrote `notes` back into it, and
   * `notes` was still "". The visitor watched their notes vanish from the
   * one box the ad sent them to fill. So the field is read before that can
   * happen; the functional update keeps anything typed since ahead of it.
   */
  useEffect(() => {
    const early = notesRef.current?.value;
    if (!early) return;
    setNotes((current) => current || early);
    // Nothing has been pressed yet, so there is no verdict to take down — but
    // this is a place the notes change, and tests/verdict-on-the-notes holds
    // every one of those to the same rule rather than trusting a reading of
    // when each runs. React skips the render for a value it already has.
    setError(null);
  }, []);

  // Two events for one arrival, and they are not the same claim. `page_view`
  // is first-party only and exists so the landing→demo rate has a denominator
  // on this side of the click, so it counts everybody. `view_content` is
  // Meta's, and it is the last thing an ad account hears about a visitor who
  // reads this page and leaves — the step before `lead`, which only a
  // finished pack earns. It is gated the way `lead` is: an account reading
  // its own demo, and the owner checking the page, are not the audience the
  // campaign is being taught to find, and it waits for the session to answer
  // rather than firing in the tick where everybody is still null.
  useFunnelOnce("page_view", true, { locale });
  useFunnelOnce("view_content", settled && !accountId, { locale });

  /**
   * A pack worth keeping: cards on screen and nothing still arriving.
   *
   * This used to be a `done` flag set only after a stream that finished
   * cleanly. A connection that drops after six cards leaves six real cards the
   * visitor watched appear one by one — and under `done` that visitor got an
   * error, no signup panel anywhere on the page, and nothing written for
   * /claim to find. The demo had worked, and the product both told them it
   * hadn't and forgot what it made. Whether the last byte arrived is our
   * problem; six cards is six cards.
   */
  const hasPack = !streaming && cards.length > 0;
  // Cards the demo wrote, arriving or arrived. While these are up the sample
  // button is gone: the address's one demo is spent, and the sample would
  // only replace the cards it was spent on.
  const realPackOnScreen = cards.length > 0 && !sampleShown;
  /**
   * When the demo's slot holds the signup instead of the demo.
   *
   * The same shape as the MoreCta gate below it and for the same reason — a
   * stranger, nothing streaming, no pack of their own on screen — with the
   * difference being which of the two facts says the demo is gone: there, a
   * pack that proves it was spent; here, a browser that remembers it was, on a
   * visit where the pack is long gone.
   *
   * `!streaming` so the sample still gets to say "Building…" on the button it
   * is running on; the sample never touches the cap (see `runSample`) and is
   * the only way left for this visitor to watch the product work.
   *
   * Who is reading is deliberately not in here. `spent` is only ever set for a
   * visitor with no session — see `settle` — so this const would be true for a
   * stranger and nobody else either way, and folding that in would hide the
   * one fact a reader of the JSX has to be able to see: that the account this
   * offers is offered to somebody who hasn't got one. It is asked out loud at
   * the branch instead, next to the same question MoreCta is asked.
   */
  const spentSlot = spent === "mount" && !realPackOnScreen && !streaming;
  /**
   * A press the route has just refused, still on screen.
   *
   * Not `spent !== null`: the mount case has replaced this button entirely, and
   * what this disables is the one that is still there after a live refusal,
   * where pressing again buys the same round trip and the same red line. The
   * alert under it says why and carries the way on.
   */
  const justRefused = spent === "press";

  // Kept available to /claim even if they wander off and come back through
  // login rather than the button.
  //
  // The fallback title is `upload.untitledPack` rather than one of this page's
  // own strings: a claimed demo pack lands in the same table, and shows up in
  // the same library list, as everything /upload makes. One name for one thing.
  // It only shows if the title line itself was malformed — the stream sends it
  // before any card — but a blank row in a brand-new account is a bad first
  // impression to leave to chance.
  //
  // Only for a stranger. The stash is the handoff across signup and nothing
  // else, so writing one for somebody who is already signed in stores a pack
  // its own author can never claim — and leaves it sitting in this browser for
  // a week, where the next person to make an account on this machine is
  // offered it as theirs. That is the exact hazard `accountCreated` exists to
  // prevent, and it does prevent it, right up until we write a pack that
  // predates nobody.
  //
  // And the answer is read rather than dropped. This is the only thing on the
  // page that knows whether the sentence under the cards — "create a free
  // account and this pack lands in your library" — is one we can keep.
  //
  // And not for the sample. It was written into nobody's account by nobody's
  // notes, and stashing it would have /claim save six cards about
  // photosynthesis as the first thing a new library holds, under a panel that
  // had promised to keep "your pack".
  //
  // The paste is NOT cleared here, though it used to be. Six demo cards are a
  // preview, not what the notes were for: the claimed pack has no study guide
  // and no key concepts, and the pack page's bridge sends the new account to
  // /upload?draft=try to build the full one from the same notes. Wiping them
  // at this point made that student paste a lecture a second time. /upload
  // clears the draft once a real generation from it has saved, and the hour
  // in lib/pending-notes.ts still bounds how long it can sit here.
  useEffect(() => {
    if (hasPack && !accountId && !sampleShown) {
      const carried = savePendingPack({
        title: title || t("upload.untitledPack"),
        flashcards: cards,
      });
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the write to localStorage is the external system, and its refusal is only knowable from here
      setCarryBlocked(!carried);
    }
  }, [hasPack, title, cards, t, accountId, sampleShown]);

  // Once, after mount, because a share sheet does not come and go. `navigator`
  // is undefined on the server, so this cannot be read at render time without
  // the first client pass disagreeing with the HTML it is replacing.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `navigator` is the external system, and reading it during render is the hydration mismatch this effect exists to avoid
    setCanSend(typeof navigator.share === "function");
  }, []);

  /**
   * The paste itself, kept where a refusal can hand it on — lib/pending-notes.
   *
   * An effect rather than a line in the textarea's `onChange`, and not for
   * tidiness. A write to storage is this component synchronising with an
   * external system, which is the thing an effect is for; and that handler is
   * held to exactly two unguarded statements by tests/verdict-on-the-notes,
   * because the defect that test was written for was a *condition* creeping
   * into the line that withdraws the last verdict. A third statement in there
   * is how a rule like that stops being read.
   *
   * `settled` is a precondition and not a nicety. `savePendingNotes("")` wipes
   * the key — a visitor who empties the box wants yesterday's draft gone, not
   * preserved — and on first paint the box is empty for everyone. Without this
   * guard the effect would clear the stash before the session has answered,
   * which is the very moment `restoreDraft` above is waiting to read it: the
   * draft would be deleted by the page that exists to put it back.
   *
   * Not for an account, on the same reasoning as the pack: they have /upload
   * already and need no handoff to reach it, and a signed-in student's notes
   * do not belong in a key with no name on it.
   *
   * Not for the sample either. Pressing "use sample notes" fills this box with
   * our own paragraph about photosynthesis, and carrying that through a signup
   * would land a new account on /upload holding somebody else's example — and,
   * worse, would overwrite whatever real paste the same browser was holding.
   */
  useEffect(() => {
    if (!settled || accountId || sampleNotesLocale(notes) !== null) return;
    // The write to localStorage is the external system, and whether it was
    // refused is only knowable from here. (The guard used to read a ref, which
    // took the whole effect out of the rule's view; the shared matcher does
    // not, so the rule sees the call and is told why it stands.)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- result of the localStorage write, known only after it runs
    setDraftStashed(savePendingNotes(notes));
  }, [notes, settled, accountId]);

  /**
   * The one way out when the browser won't carry the pack: put it where the
   * visitor's own software can.
   *
   * Copy rather than download, for the same reason /notes copies a transcript:
   * this is a phone, and a .txt in the downloads folder is harder to find again
   * than the notes app they are about to paste into. `copyText` reports whether
   * it worked — a demo that has already failed to keep their cards once does
   * not get to say "Copied!" on faith.
   */
  async function copyCards() {
    const text = flashcardsAsText(title || t("upload.untitledPack"), cards);
    reportCopy(copyTimer, setCopied, (await copyText(text)) ? "ok" : "failed");
  }

  /**
   * Hand this pack to somebody else — the one thing this page could not do.
   *
   * A visitor who has just watched their own notes become cards is the most
   * convinced this product ever gets anybody, and until now the only control
   * that moment offered was a signup link. There was no way to send the cards
   * to the friend sitting the same exam, which is the single most natural
   * thing a student would want to do with them.
   *
   * The sheet where there is one, the clipboard where there isn't, and a
   * cancelled sheet counts as handled — the same three rules as `sharePack` in
   * app/pack/[id]/page.tsx, and for the same reason: three quarters of this
   * traffic is a phone, where sending a link is the system sheet and not a
   * long-press on a text field. The cards go in `text` as well as the link, so
   * the recipient is handed something worth reading before they are handed
   * somewhere to go.
   *
   * The link is this page's own path, deliberately stripped of its query.
   * Forwarding the sender's `utm_*` would make the friend's visit read as
   * another click on whatever advert brought the sender — one ad credited with
   * two arrivals, and the referral it actually was recorded nowhere. Rebuilt
   * from `pathname` rather than typed as "/try" so a localised demo sends the
   * demo the sender was actually reading.
   *
   * No funnel event fires here. `funnel_events.event` is a CHECK list and a
   * new name is a migration the owner has to run (db/funnel-events.sql), so a
   * press logs nothing; what is measurable is the arrival, through the
   * `utm_source` on the link — which `firstTouch` keeps, because unlike
   * APP_LAUNCH_SOURCE a shared pack genuinely is an introduction to this
   * product.
   */
  /**
   * The same handover for the visitor whose browser wouldn't hold the pack —
   * the sheet, and only the sheet.
   *
   * Not `shareCards` with a flag. That function ends in `copyText`, and for
   * this one visitor the clipboard is the pack: the panel above has just told
   * them to copy the cards and paste them into /upload after signing up, and
   * a fallback here would replace that paste with a copy carrying a marketing
   * URL. So there is no fallback, the button is rendered only where a sheet
   * exists (`canSend`), and a sheet that refuses says so instead of quietly
   * spending the visitor's only copy.
   *
   * A cancelled sheet is not a refusal — the same rule as `shareCards` and
   * `sharePack`: somebody who opened the sheet and changed their mind did the
   * thing the button is for.
   */
  async function sendCards() {
    const name = title || t("upload.untitledPack");
    const url = shareLinkFor(`${window.location.origin}${window.location.pathname}?utm_source=demo_share&utm_medium=cards`, locale);
    try {
      await navigator.share({ title: name, text: flashcardsAsText(name, cards), url });
      setSendFailed(false);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setSendFailed(true);
    }
  }

  async function shareCards() {
    const name = title || t("upload.untitledPack");
    const text = flashcardsAsText(name, cards);
    const url = shareLinkFor(`${window.location.origin}${window.location.pathname}?utm_source=demo_share&utm_medium=cards`, locale);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: name, text, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    reportCopy(copyTimer, setCopied, (await copyText(`${text}\n\n${url}`)) ? "ok" : "failed");
  }

  // One at a time — see lib/single-flight.ts. This one is uncapped per
  // visitor beyond the daily limit, so a double-tap spends two of the demo's
  // shared daily budget on one stranger.
  const generate = useSingleFlight(runGenerate);
  const sample = useSingleFlight(runSample);
  // The photo read is a vision call against the demo's shared budget, and
  // since the control became a label it can be asked for from two places: the
  // input's `change`, and the effect below for a `change` React never heard.
  const photo = useSingleFlight(runPhoto);

  // A photograph chosen before React had loaded. The control is a label, so
  // the picker opens from the server's HTML; the `change` it ends in fires at
  // an input nobody is listening to yet, and is not fired again. The file is
  // still on the input when the page hydrates, so it is read from there, once:
  // the input is emptied before the read starts — which is also what the
  // `change` handler does, and for its reason — so a second run of this effect
  // finds nothing, and `photo` drops a call made while one is in flight.
  useEffect(() => {
    const input = photoRef.current;
    const file = input?.files?.[0];
    if (!input || !file) return;
    // Not for a browser whose demo is spent. The control is taken away from
    // that visitor a moment after this runs (`spentSlot`), because a photo
    // read into a box nothing will build from is a vision call for nothing.
    if (demoSpent()) return;
    input.value = "";
    void photo(file);
  }, [photo]);

  /** "No notes on you? Start from a topic", pressed — by a tap or a replay. */
  function openTopic() {
    setTopicOpen(true);
    setError(noticeSurvivingEdit);
  }

  /**
   * The sample button, pressed — by a tap or a replay.
   *
   * The notes are fetched before they are pasted, in the visitor's own
   * language — see lib/demo-packs/sample-notes.ts. It is the same chunk
   * `runSample` is about to read its cards from, so the wait is one this press
   * was paying anyway, and a locale we have no translation for (or a chunk
   * that never arrives) falls back to the English text rather than to an
   * empty box.
   *
   * The language is asked for here, on the press, and handed to the notes and
   * to the pack alike — see `readerLocale`. A replayed press is this function
   * as the hydration render made it, where `locale` is still English whoever
   * is reading.
   */
  function startSample() {
    const lang = readerLocale(locale);
    void (async () => {
      pastedSample.current = (await sampleNotes(lang)) ?? SAMPLE;
      setNotes(pastedSample.current);
      setError(null);
      await sample(lang);
    })();
  }

  /**
   * The sample, pressed inside an outage's alert.
   *
   * Not `startSample`: that one pastes our paragraph into the box, and this
   * visitor's notes are in it under a sentence promising they stay. The cards
   * are the same six, read from the same chunk without a model call, which is
   * why this is the one button in that alert that works while the AI is down.
   * `runSample` takes the alert away itself.
   */
  function sampleOverNotes() {
    void sample(readerLocale(locale), true);
  }

  // "Make 6 cards on “the french revolution” instead", once pressed: the same
  // run the topic button makes, started on the render where topic mode is
  // open with the subject in it. After `useSingleFlight` because effects run
  // in the order they are declared, and that one is what points `generate` at
  // this render's form. The press was the visitor's; this waits one render.
  useEffect(() => {
    if (!topicOfferStart.current || !topicOpen || !topic) return;
    topicOfferStart.current = false;
    void generate();
  }, [topicOpen, topic, generate]);

  /**
   * The signed-in half of "keep this pack": save it here, now, to the account
   * already in this browser.
   *
   * Not the signup route with the account step skipped — that route can't work
   * for this person. It writes the pack to a key with nobody's name on it and
   * asks /claim to hand it over, and /claim asks lib/pending-pack, which
   * refuses any pack older than the account claiming it. This is the same
   * insert /claim would do, minus the browser storage nobody can prove
   * ownership of.
   *
   * Single-flight for the same reason generating is: a second tap on a phone
   * would put the same six cards in the library twice.
   */
  const save = useSingleFlight(runSave);

  /**
   * A photograph of a page, turned into the text the box takes.
   *
   * The demo reads a paste, and the audience an advert delivers is a phone —
   * their notes are handwriting on paper, or a slide on a projector. For six
   * rounds the only thing this page had for them was a sentence saying the
   * full app reads photos, which is honest and is still a bought click landing
   * on a screen that cannot take what they have.
   *
   * The text lands in the textarea rather than going straight to a pack, and
   * that is the point: a transcription is a guess about handwriting, and the
   * visitor is the only one who can see whether it is right. They read it,
   * fix it if they must, and press the same button as everybody else — one
   * demo path, not two, so nothing below this line had to learn about photos.
   *
   * `/api/try/photo` is not a stream (see the route). So this is the one fetch
   * on the page that reads its whole body with `readApi` on success as well as
   * failure — and the flag it reads there is `truncated`, which is what turns
   * into `<PartialAnswer />` under the box.
   */
  async function runPhoto(file: File) {
    setReading(true);
    setPhotoTruncated(false);
    // A verdict on what is in the box, so it goes the way every other one does
    // — see `noticeSurvivingEdit`. The box is about to be replaced wholesale.
    setError(null);
    setOfferAccount(false);
    setOfferRetry(false);
    try {
      const form = new FormData();
      // Redrawn at 1600px before it goes, not sent whole. The phone this page
      // was built for writes an 8 MB photograph, /api/try/photo caps one at
      // 3.5 MB, and the difference used to be spent uploading — a minute of a
      // visitor's own upstream to be told to crop. See lib/photo-downscale.ts;
      // it hands the file straight back on anything it can't improve, so the
      // refusal is still there for the photo that genuinely is too big.
      form.append("file", await downscalePhoto(file));
      const res = await fetchWithDeadline("/api/try/photo", {
        method: "POST",
        signal: leaveSignal(),
        body: form,
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });

      const answer = await readApi<{ text?: string; truncated?: boolean }>(res);
      if (!answer.ok) {
        // Same split as the generate press: a refusal that is about the photo
        // is about something the visitor can change, and one that is about our
        // caps is not. Only the second kind carries the account offer.
        const ours = answer.status >= 500 || answer.status === 429;
        setError({ text: apiErrorMessage(answer, t, "growth.try.failed"), aboutNotes: !ours });
        setOfferAccount(ours);
        // "Try again" in the alert re-runs the build, and what failed here is
        // the reading of a photograph: the box holds whatever it held before.
        setOfferRetry(false);
        setFailCode(answer.code ?? null);
        revealError("nearest");
        return;
      }
      const text = typeof answer.data.text === "string" ? answer.data.text : "";
      if (!text) {
        setError({ text: t("growth.try.failed"), aboutNotes: false });
        revealError("nearest");
        return;
      }
      // With the write, not merely before the request: the rule is that no
      // verdict on the box outlives the text it judged, and the box is being
      // replaced on this line. See tests/verdict-on-the-notes.test.ts.
      setError(null);
      setNotes(text);
      setPhotoTruncated(answer.data.truncated === true);
      // Straight to the box, so the text that just arrived is the thing on
      // screen rather than something two thumb-scrolls below the button that
      // fetched it.
      notesRef.current?.focus({ preventScroll: true });
    } catch (e) {
      console.error("[try] photo read failed:", e);
      setError({ text: userMessage(e, t("growth.try.failed")), aboutNotes: false });
      revealError("nearest");
    } finally {
      setReading(false);
    }
  }


  async function runSave() {
    if (!accountId) return;
    setSaveFailed(false);
    setSaving(true);
    try {
      const supabase = await loadSupabase();
      const { data, error: insertError } = await supabase
        .from("packs")
        .insert({
          user_id: accountId,
          title: title || t("upload.untitledPack"),
          // The demo writes flashcards and nothing else; the guide and the
          // concepts fill in when they build a pack from the app. Same shape
          // /claim inserts, so a claimed pack and a saved one are one thing.
          study_guide: [],
          key_concepts: [],
          flashcards: cards,
        })
        // The id is all this page does with the row — asking for the rest
        // sends the cards it just uploaded straight back down, usually to a
        // phone.
        .select("id")
        .single();

      if (insertError || !data) {
        // Not insertError.message: PostgREST answers in English whatever the
        // student's language, and names our columns and policies while it does
        // it. The pack is still on screen and the button is still live.
        console.error("[try] save failed:", insertError);
        setSaveFailed(true);
        return;
      }
      // `?study=1`, the same landing /claim builds for the same row — see
      // tests/first-card.test.ts. The overview screen is for somebody coming
      // back to a pack; this student watched these six cards being written and
      // has one thing left to do. It is also the only thing that writes
      // card_progress, and card_progress is the whole of what the reminder cron
      // can see: a pack nobody rated is a pack nothing is ever due from.
      // Harmless when the deck is empty — the pack screen's handler returns
      // without dealing.
      router.push(`/pack/${data.id}?study=1`);
    } catch (e) {
      // A dropped connection rejects rather than returning an error. Without
      // this the button would stay disabled with nothing said.
      console.error("[try] save threw:", e);
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function runGenerate() {
    /**
     * The box, not just the state that mirrors it.
     *
     * The primary button is enabled in the server HTML on purpose (see
     * `mounted`), so a tap made before hydration is real and React replays it
     * once it lands. That replay can reach here in the same commit that the
     * paste rescue is still writing `notes` in, and a run that read the empty
     * state would answer a visitor who pasted a lecture with "add a bit more".
     * The field is the truth; `notes` is what draws it.
     */
    const typed = notes || notesRef.current?.value || "";
    // Put back, so the box, the live hint under it and this run are all
    // talking about the same text. A no-op when they already were.
    if (typed !== notes) setNotes(typed);
    /**
     * The topic this press is for, or null when it is for the notes.
     *
     * Neither of the two notes rules below applies to a topic. The length rule
     * counts material, and a topic is two to two hundred characters by design
     * — the button is disabled until `topicFits` says so. The sample check
     * compares the box against our photosynthesis paragraph, and the box is not
     * what is being sent.
     */
    const asked = topicOpen ? topic.trim() : null;
    if (asked === null && demoTooShort(typed)) {
      // The number, not "a bit more". `growth.try.tooShort` still exists and is
      // still what /api/try's demo_too_short translates to — that path is for a
      // caller who didn't come through this page, and has no count to quote.
      setError({
        text: t("growth.try.needMore", { count: demoCharsToGo(typed) }),
        // A count of what is in the box right now, and true of nothing else.
        aboutNotes: true,
        // Kept as the number too, so the line is said in the reader's language
        // even when the press beat the dictionary — see `TryNotice`.
        needMore: demoCharsToGo(typed),
      });
      // And when what is in the box is the name of a subject rather than a
      // short note, the way to cards from it — see `looksLikeTopic`. Only
      // offered: the notes stay as typed, and nothing runs until they press.
      setTopicOffer(looksLikeTopic(typed)
        ? { topic: typed.trim(), under: t("growth.try.needMore", { count: demoCharsToGo(typed) }) }
        : null);
      // Clears too: this branch returns before the reset below, so a visitor
      // who hit an outage and then trimmed their notes would keep the signup
      // button underneath a message telling them to write more.
      setOfferAccount(false);
      setOfferRetry(false);
      revealError("nearest");
      // A press on an empty box is the first thing an advert's visitor does
      // before they have pasted anything, so it is answered here rather than
      // by a disabled button that ignores it: the count above, and the caret
      // in the box, so a phone raises its keyboard on the place to paste. Only
      // for an empty box — a short note may have the topic offer under it,
      // which a keyboard would cover. No scroll of its own: `revealError` is
      // the one that moves the page.
      if (typed.trim() === "") notesRef.current?.focus({ preventScroll: true });
      return;
    }
    attempted.current = true;
    // The subject of a stranger's topic press, kept on the device for the far
    // side of the signup: /upload?draft=try opens its topic field with it and
    // waits for a press (lib/try-topic.ts). Here rather than where the stream
    // ends, so a press the demo refuses carries it as well — the signup button
    // is what that refusal answers with. Any other press takes it away: one
    // with notes or the sample, because the last press is the one that counts,
    // and an account's, which has /upload already and no handoff to make.
    if (!accountId && asked !== null) saveTryTopic(asked);
    else clearTryTopic();
    // The sample never reaches the route — see `runSample`. Decided after the
    // length rule, which the sample passes, and before the clears below, which
    // are for a run about to replace what is on screen with a real pack.
    // Any locale's sample counts, pasted from another page or re-spaced by a
    // phone; the pack comes in the language the model would have answered in.
    const pastedLocale = asked === null ? sampleNotesLocale(typed) : null;
    if (pastedLocale !== null) {
      await runSample(samplePackLocale(pastedLocale, locale));
      return;
    }
    setError(null);
    setOfferAccount(false);
    setOfferRetry(false);
    // Clears too, for the same reason as the branch above: this one is about a
    // save, and the save was of the pack now being replaced. `setCards([])`
    // below takes the panel and this line off screen while the new pack
    // streams, so it survives out of sight and is back the moment the panel is
    // — a red alert telling a visitor we couldn't save a pack that has never
    // been saved and was never asked to be.
    setSaveFailed(false);
    setCards([]);
    setTitle("");
    setSampleShown(false);
    // Whatever is on screen after this press came from the press.
    setFromStash(null);
    // For an account only. This cleared for everybody, so that a second run
    // that failed — the daily cap, an outage — could not leave the panel
    // offering to keep a pack the visitor had just replaced. But the demo is
    // one pack per address for life (ANON_PACKS_PER_IP), and for a stranger
    // the pack in the stash is the only one the cap will ever let them make:
    // a second press is refused before anything could replace it, and
    // clearing first turned that refusal into losing the pack they had. So a
    // stranger's stash outlives the run, and the catch below puts it back on
    // the screen when the run brings nothing; a run that brings cards
    // overwrites it as it always did. For an account this is the behaviour it
    // had — there is no handoff for them, nothing on this page will read the
    // stash back for them, and nothing here writes one.
    if (accountId) clearPendingPack();
    setPackSource(asked === null ? "notes" : "topic");
    setBuildStep(0);
    setStreaming(true);
    revealed.current = false;
    // A fresh run's first card must not arrive already answered: the flip is
    // the end of the stream saying so, not a state left over from the last one.
    setAnswerShown(false);

    /**
     * Whether an account gets them past whatever went wrong.
     *
     * Starts true because almost everything below is ours: both daily caps, an
     * outage, a model that wouldn't answer, a stream that stopped mid-flight.
     * The one exception — a 400 about what they pasted — says so, and pushing a
     * signup button at someone who was just told to write more is noise.
     */
    let ours = true;
    // The route's code for the refusal, when it sent one. A response that never
    // came and a stream that broke have none, which is the answer too.
    let refusal: string | null = null;

    // Accumulate in locals — state is async and would go stale in the read loop.
    const acc = { title: "", cards: [] as Flashcard[], stopped: false };
    // Coerced, not cast — see lib/pack-shape.ts. This is the first screen a
    // visitor ever sees, so a malformed line has to cost them one card, not
    // the demo.
    const handleItem = (parsed: unknown) => {
      const obj = parsed as GenItem;
      if (!obj || typeof obj !== "object") return;
      if (obj.t === "title") {
        const title = coerceTitle(obj.title, "");
        if (!title) return;
        acc.title = title;
        setTitle(title);
      } else if (obj.t === "card") {
        const card = coerceCard(obj);
        if (!card) return;
        acc.cards.push(card);
        setCards([...acc.cards]);
      } else if (obj.t === STOPPED_T) {
        // The route's last line when the provider stopped before the model
        // did. Only noted here: what it means depends on whether any card
        // arrived at all, which isn't known until the flush.
        acc.stopped = true;
      }
    };

    try {
      // Inside the try, not above it: this is the first thing that runs after
      // the button goes busy, and a scroll helper that threw out here would
      // leave the button disabled with nothing to clear it (tests/stuck-button).
      revealResult();
      const res = await fetchWithDeadline("/api/try", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json" },
        // One field or the other, never both: /api/try refuses a body that
        // carries both, before any cap moves. The notes stay in the box while
        // a topic is asked for, which is why this reads the mode and not
        // what happens to be typed.
        body: asked === null ? JSON.stringify({ notes: typed, language: locale }) : JSON.stringify({ topic: asked, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });

      if (!res.ok) {
        // Only on the failure branch: readApi reads the whole body, and on a
        // success that body is the stream this page exists to render.
        const failure = await readApi(res);
        if (!failure.ok) {
          // A paste past the route's body cap is a verdict on the notes, and
          // it arrives wearing the uploader's words: lib/api-response answers
          // 413 with `errors.tooLarge`, which says to split it into smaller
          // files — advice for /upload, read here under a textarea with no
          // file anywhere near it. It also arrived as one of *our* failures,
          // so it outlived every edit and carried a signup button, and a
          // visitor who trimmed their paste was still reading the refusal it
          // was raised over. Both follow from `ours`.
          //
          // The number the message names is the character cap, not the byte
          // cap it actually failed: the byte cap is a bound on what stops
          // being notes, and the characters past TRY_MAX_CHARS were never
          // going to be read anyway. It is also the cap the live hint under
          // the box counts against, which is what says the same thing once
          // this line has gone.
          const oversized = failure.status === 413;
          ours = failure.status !== 400 && !oversized;
          refusal = failure.code ?? null;
          // First-party only, and tagged with the code rather than the
          // sentence: `demo_ip_used`, `demo_day_global` and `demo_unavailable`
          // are three different things to be told, and telling them apart is
          // the whole point of the row — one is a cap working, one is a cap
          // that ran out for everybody, and one is an outage. A shared address
          // behind carrier-grade NAT shows up here as `demo_ip_used` at a rate
          // no honest visitor produces, which is the reading the runbook wants
          // before any money is spent on traffic that lands here.
          //
          // Nothing about this event goes to Meta. A refusal is not an
          // interest signal, and the fair-use codes in particular
          // (`rate_burst`, `rate_month`) are refusals this product
          // deliberately never sells an upgrade against.
          track("demo_refused", { locale, refusalCode: failure.code ?? undefined });
          // The one refusal of the three that is permanent. `demo_day_global`
          // is a ceiling that resets and `demo_unavailable` is an outage, and
          // remembering either would retire the demo for a browser that is
          // still owed one. See lib/demo-spent.ts.
          if (failure.code === "demo_ip_used") {
            markDemoSpent();
            setSpent("press");
          }
          throw new UserFacingError(
            oversized
              ? t("growth.try.pasteTooLong", { limit: TRY_MAX_CHARS })
              : apiErrorMessage(failure, t, "growth.try.failed"),
          );
        }
        throw new Error(`${res.status} with a body that read as success`);
      }
      if (!res.body) throw new Error("200 with no body to read");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const items = createJsonObjectStream(handleItem);
      for (;;) {
        const { done: streamDone, value } = await readWithStallDeadline(
          reader,
          undefined,
          t("common.timedOut"),
        );
        if (streamDone) break;
        items.push(decoder.decode(value, { stream: true }));
      }
      // Final decode with stream:false flushes any trailing partial multi-byte
      // character — a card ending mid-emoji or mid-accent would otherwise be
      // corrupted into U+FFFD.
      items.push(decoder.decode());
      items.flush();

      // A stream that arrived and carried no usable card is our failure, not
      // theirs — same as any 5xx, and it gets the same way forward.
      if (acc.cards.length === 0) throw new Error("stream carried no usable card");
      // Half a demo whose provider went away, arriving as a stream that closed
      // cleanly. Read as success it was the whole demo: latched as spent
      // below, with nothing on the screen to say there were meant to be six.
      // Thrown rather than handled here so it takes the path a dropped
      // connection takes — the catch, the cards kept, "please try again in a
      // moment" — and not one of its own that could drift from it. That
      // invitation is honoured: the route released the demo when it sent the
      // line. After the empty check, so a stop before the first card is still
      // told as the stream that carried nothing.
      if (acc.stopped) throw new Error("the provider stopped before the demo was finished");
      // The demo is spent here, where a pack exists — not seventeen hundred
      // lines up where the *next* press is refused. That latch fires one press
      // too late for the visitor it was written for: lib/demo-spent.ts exists
      // for the stranger who comes back after the seven days
      // lib/pending-pack.ts keeps their cards for, and the cookie that will
      // refuse them lasts 400 days. Latching only on the refusal means their
      // first return still shows a live "Get my 6 flashcards", still costs them
      // retyping a lecture, and still ends in a red alert; only the *second*
      // return is spared. Writing it now is what makes the flag describe the
      // demo rather than the rejection.
      //
      // No account guard, unlike `reportLead` below. /api/try has no session
      // check — `claimDemo` spends this browser's one demo for a signed-in
      // press as readily as a signed-out one — so the flag should record that
      // for whoever uses the browser next. The read at mount is already
      // account-guarded, so nothing changes for the signed-in view.
      //
      // The state is deliberately not touched: `spent === "press"` means "just
      // refused" and draws an alert, and there is nothing to apologise for
      // here. The pack on screen is what covers this visit.
      markDemoSpent();
      // The optimisation event, and the one moment it is true: a stranger
      // pasted their own notes and has a finished pack on the screen. It fires
      // here rather than around the fetch above because `readApi` consumes the
      // failure body and this stream parser owns the success one — there is no
      // wrapper that could hold both.
      reportLead();
      // A no-op when the scroll at the start of the run landed, which it did
      // unless the frame it asked for came before the skeleton was drawn.
      revealResult();
      // Not a no-op, and the reason this one is a separate helper: the pack is
      // finished, the panel under it is drawn by the `setStreaming(false)` in
      // the `finally` below, and the frame this asks for runs after that
      // commit. See `revealPanel`.
      revealPanel();
    } catch (err) {
      // The only record of a dropped stream: the visitor sees a sentence they
      // can act on, and nothing else here reaches a log.
      console.error("[try] generation failed:", err);
      // Cards that arrived before the drop are a pack — the same `hasPack`
      // that draws the signup panel counts them — so the event that means
      // "finished a pack" is owed here too. A refusal or an empty stream has
      // no cards and claims nothing.
      if (acc.cards.length > 0) reportLead();
      // And no `markDemoSpent` beside it, unlike the clean end. Landing here
      // with cards means the read stalled, the connection went, or the route
      // said its provider stopped partway, which are the cases the route
      // answers by *releasing* the demo — `if (!kept || lost || stopped)
      // await releaseDemo(...)` in app/api/try/route.ts. The visitor still has
      // their one demo, and a flag written here would take it away on the next
      // visit with a button they can no longer press. The lead is a different
      // question: a pack on their screen is a pack on their screen.
      // The pack this browser already holds, back on the screen when the run
      // brought nothing to replace it. For a stranger the failure that lands
      // here is most often the cap refusing a second pack, and the sentence it
      // shows ends "create a free account to keep building" — the answer to
      // which is the panel under those cards, whose button goes through
      // /claim and saves them. The bare signup button in the alert is
      // withheld while a pack is on screen for exactly that reason. Nothing
      // new is claimed: the lead ref is the first run's, and the stash effect
      // rewrites the same pack.
      if (acc.cards.length === 0 && !accountId) {
        const held = readStashedPack();
        if (held) {
          setTitle(held.title);
          setCards(held.flashcards);
          // Cards appearing under a red line about a press that produced
          // nothing read as this press's, half-arrived. They are the earlier
          // visit's, and the line above them says so.
          setFromStash("refusal");
          // Not this press's cards, so not this press's source either.
          setPackSource(null);
        }
      }
      // Only a message we wrote reaches the screen. A dropped stream rejects
      // `reader.read()` with a native TypeError, and putting its text up left a
      // stranger reading the browser's own untranslated "network error" as the
      // last thing this product ever said to them.
      // `ours` answers both questions at once, and it is the same answer to
      // both: the one failure an account does not get the visitor past is the
      // 400 about what they pasted, and that is also the only one an edit to
      // what they pasted can make untrue. A cap, an outage or a dropped stream
      // is neither — it survives the typing, and so does the signup button
      // drawn inside the same alert.
      setError({ text: userMessage(err, t("growth.try.failed")), aboutNotes: !ours });
      setOfferAccount(ours);
      setOfferRetry(demoRetryOffered(ours, refusal));
      setFailCode(refusal);
      // What the press produced, on screen either way: the cards that arrived
      // before the drop, with the panel that keeps them under them — or the
      // refusal, which sits under the buttons where a phone has already run
      // out of screen, with the held pack under it when the stash has one.
      if (acc.cards.length > 0) {
        revealResult();
        // A stream that dropped after the fourth card is still a pack, and
        // `hasPack` still draws the panel under it. The ask is owed here for
        // the same reason it is owed at the clean end.
        revealPanel();
      } else revealError("start");
    } finally {
      // In a finally: a throw from inside the catch — `userMessage`, the
      // dictionary lookup — skipped this, and the demo's one button is
      // disabled while `streaming` is true. This page is a stranger's first
      // and possibly only look at the product.
      setStreaming(false);
    }
  }

  /**
   * The claim the campaign is buying, made only when it is true.
   *
   * Not for an account: the ads optimise on this event, and every run by
   * someone signed in — the owner checking the page, a student who found
   * the demo from inside the app — teaches Meta that the people worth
   * finding are the ones we already have. The stranger's run is the signal.
   *
   * Reachable from the catch as well as the clean end of the stream: a
   * connection that drops after the sixth card is a finished pack on the
   * screen — `hasPack` says so and draws the signup panel under it — and it
   * was the one completed demo this page never reported. The demo is capped
   * at one per address, so a second run is refused before it could earn a
   * second claim; the ref is what keeps the two call sites from ever
   * counting one pack twice.
   *
   * Declared after `runGenerate` rather than inside it: tests/funnel-wiring
   * reads where `track("lead"` sits in this file as where the claim is made,
   * and a closure above the fetch reads as a lead fired around the request.
   */
  function reportLead() {
    if (accountId || leadFired.current) return;
    // Before the latch, and this order is the whole point: `track` writes
    // nothing anywhere while the answer is "pending", so latching first spent
    // the claim on a call that did nothing. Owed, not fired — the replay below
    // makes it when the visitor says yes.
    if (readConsent() !== "granted") {
      leadOwed.current = true;
      return;
    }
    leadFired.current = true;
    track("lead", { locale });
  }

  /**
   * The owed claim, made the moment the strip is answered with a yes.
   *
   * Non-modal and at the bottom of the screen, components/ConsentStrip.tsx can
   * sit unanswered through the entire demo — which is the order to expect,
   * not the unlucky one, because the visitor came here to paste notes. Without
   * this, every EEA and UK visitor who accepted after their sixth card was a
   * completed demo the campaign never heard about.
   *
   * `reportLead` is still the only thing that decides: it re-reads `accountId`
   * and `leadFired`, so a visitor who signed in meanwhile, or whose lead did
   * land, is refused here exactly as anywhere else.
   */
  useConsentReplay(() => {
    if (leadOwed.current) reportLead();
  });

  /**
   * The result block, brought on screen once per run.
   *
   * This scrolled only after the stream had ended — after `reportLead`, six
   * to fifteen seconds after the press. On a phone the block sits under the
   * fold, so for the whole of that wait nothing on the screen changed: a
   * button that had gone grey, and no sign the press was taken. It now
   * scrolls the moment `streaming` puts the skeleton up, and the visitor
   * watches it fill. Once per run, so the asks that follow — the end of the
   * stream, a stream that dropped with cards on screen — land only when this
   * one found nothing to scroll to yet, and a visitor who has scrolled off
   * to read card three is not pulled back for the sixth.
   *
   * `requestAnimationFrame` because the block is drawn by the state change
   * that precedes every call, and the ref is empty until that has committed.
   */
  function revealResult() {
    requestAnimationFrame(() => {
      const block = resultRef.current;
      if (!block || revealed.current) return;
      revealed.current = true;
      block.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    });
  }

  /**
   * The verdict, brought on screen the same way.
   *
   * A refusal is back in under a second, and the alert it draws sits under
   * the buttons — on a phone, at the fold or past it. A spent stranger
   * pressed the one button and, as far as they could see, nothing happened.
   * `block` is the caller's: a cap or an outage puts the alert at the top,
   * with the held pack under it, because nothing above it is left to do; the
   * count under the box only nudges the alert in, because the box is what
   * they have to go back to.
   */
  /**
   * The ask, brought within reach once the pack has finished arriving.
   *
   * `revealResult` runs once per run and spends itself on the skeleton, which
   * is right — it is what lets the visitor watch the cards fill. But it left
   * nothing for the end of the stream: six cards are 730px of a 600px
   * webview, so the panel that asks for the account sat roughly 380px below
   * the fold, with no sticky bar and no second CTA anywhere on the page. The
   * moment this campaign optimises on was the one thing on the screen that
   * could only be reached by guessing it was there.
   *
   * It used to be `panelRef.scrollIntoView({ block: "nearest" })`, under a
   * comment claiming that brought the panel up by the smallest amount that put
   * it on screen "so the last cards stay above it — the cards are the proof".
   * It did the opposite. The panel is 492px of a 600px webview, and "nearest"
   * on an element that nearly fills the viewport scrolls until its bottom
   * reaches the bottom: measured at 375x600, scrollY jumped 292 -> 1387 and
   * left cards one to five entirely above the screen with 76px of card six
   * showing. The ask for an account landed on a screen with no finished card
   * on it, having just scrolled the proof away to get there.
   *
   * So it scrolls to place the ask, not the panel, and it places it low —
   * `ASK_BOTTOM_FRACTION` down the screen — because everything above the ask
   * is the cards, and the cards are the argument for pressing it. The panel's
   * tail goes below the fold, which is the right half to lose: reassurance, the
   * plan note and the proof lines are read by somebody who has already decided
   * to keep reading.
   *
   * Measured off the ask row rather than computed from the panel, so a locale
   * whose heading wraps to three lines moves the cards rather than the button.
   *
   * Downward only. A visitor who scrolled to the panel themselves, or past it
   * to read the plan note, is where they chose to be, and the end of a stream
   * they are no longer watching is not a reason to move them.
   */
  function revealPanel() {
    // Turned over as the ask arrives, in the same commit that draws it — see
    // `answerShown`. Before the frame below measures anything, so the taller
    // first card is in the geometry rather than shoved through it afterwards.
    setAnswerShown(true);
    requestAnimationFrame(() => {
      const anchor = askRef.current ?? panelRef.current;
      if (!anchor) return;
      const target =
        window.scrollY +
        anchor.getBoundingClientRect().bottom -
        usableBottom() * ASK_BOTTOM_FRACTION;
      // A pixel of slack so a panel already sitting where it belongs is left
      // alone rather than nudged by sub-pixel layout.
      if (target <= window.scrollY + 1) return;
      window.scrollTo({ top: target, behavior: scrollBehavior() });
    });
  }

  function revealError(block: ScrollLogicalPosition) {
    requestAnimationFrame(() =>
      errorRef.current?.scrollIntoView({ behavior: scrollBehavior(), block }),
    );
  }

  /**
   * The canned pack, revealed the way a stream would have revealed it.
   *
   * The demo is one pack per address for life (ANON_PACKS_PER_IP in
   * lib/anon-quota.ts), and the sample button used to spend it on text we
   * wrote: a visitor with no notes on them pressed it, watched six cards about
   * photosynthesis, and was refused the day they came back with their own. So
   * the sample never reaches /api/try. lib/demo-pack already holds this pack,
   * finished, in every locale the page ships in — the one onboarding hands a
   * new account — and its first six cards stand in for what the model writes
   * from the same notes. They arrive on a timer rather than all at once so the
   * page moves the way it does for real notes; a visitor who asked for reduced
   * motion gets them at once.
   *
   * Not a lead. The campaign optimises on that event, and this is a visitor
   * who watched a recording, not one who tried the product on their own
   * material. It is a `demo_sample` row in our own table and nothing more —
   * lib/capi.ts never relays it. Nothing here is stashed either
   * — see the stash effect. The carry flag is put back to its untried default
   * because nothing was tried.
   *
   * After the last card, the panel under the cards says what this was and
   * asks for their notes; the real demo is still theirs to spend.
   */
  async function runSample(packLocale: Locale = locale, overNotes = false) {
    // Asked of the page rather than read off this render, for the press that
    // arrives before the visitor's dictionary does — see `readerLocale`.
    track("demo_sample", { locale: readerLocale(locale) });
    attempted.current = true;
    setError(null);
    setOfferAccount(false);
    setOfferRetry(false);
    setSaveFailed(false);
    setCarryBlocked(false);
    setCards([]);
    setTitle("");
    setSampleShown(true);
    setOwnNotesKept(overNotes);
    setFromStash(null);
    // Same rule as the real run: the sample's first card arrives face up only
    // when the sample has finished arriving.
    setAnswerShown(false);
    // Sample notes, and the button that runs them only exists in notes mode.
    setPackSource("notes");
    setBuildStep(0);
    setStreaming(true);
    // Declared here and assigned inside, which is not a style choice: the catch
    // has to ask the same signal the body did — `leaveSignal()` mints a fresh
    // controller per call — while tests/stuck-button.test.ts requires that no
    // call at all sits between the flag above and the try below. A `let` is
    // neither, so both rules hold.
    let signal: AbortSignal | null = null;
    // Everything from here sits inside the try: `streaming` is up, and a throw
    // between the flag and the `finally` that clears it would leave the button
    // greyed out for good (tests/stuck-button.test.ts).
    try {
      // Aborted at unmount, like the fetch it replaces: a reveal that outlives
      // the page would go on setting state nobody draws.
      signal = leaveSignal();
      const pause = (ms: number) =>
        new Promise<void>((resolve) => window.setTimeout(resolve, prefersReducedMotion() ? 0 : ms));
      // Fetched on the tap rather than at module scope: lib/demo-pack holds
      // the English pack statically so its fallback cannot fail, and a visitor
      // who arrives from an ad and never presses this button should not pay
      // 7 KB of prose for it on first paint.
      const { demoPack } = await import("@/lib/demo-pack");
      const pack = await demoPack(packLocale);
      await pause(SAMPLE_TITLE_MS);
      if (signal.aborted) return;
      setTitle(pack.title);
      // Scrolled once the title is up rather than after the last card, the
      // way the real run does: the point of the cadence is that the cards
      // are seen arriving, and on a phone the result sits under the fold.
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }),
      );
      for (const card of pack.flashcards.slice(0, DEMO_CARDS)) {
        await pause(SAMPLE_CARD_MS);
        if (signal.aborted) return;
        setCards((current) => [...current, card]);
      }
      // The sample's panel is a different ask — an account, and the offer to
      // spend the real demo on their own notes — but it sits in the same
      // place, under the same six cards, off the same fold.
      revealPanel();
    } catch {
      // This path had nothing to throw until the pack stopped being a static
      // import: it is now fetched on the tap, so a chunk that 404s after a
      // deploy replaced it — or a phone that loses the network between the
      // press and the pack — lands here. Without a catch the `finally` simply
      // un-greys the button and the screen is exactly as it was: the visitor
      // pressed the demo and the product did nothing, on the one screen an
      // advert pays to reach. Retrying is a real answer rather than a polite
      // one, because the second tap requests the chunk again.
      if (signal?.aborted) return;
      setError({ text: t("growth.try.failed"), aboutNotes: false });
      // Back to the button. `sampleShown` is what draws the sample's result
      // panel, and leaving it up would put an empty pack under the error.
      setSampleShown(false);
    } finally {
      setStreaming(false);
    }
  }

  const hasResult = cards.length > 0 || streaming;
  /**
   * The step the heading names. A card on screen is the model writing cards,
   * whatever the clock says — the sample's first card lands in well under a
   * second, and a fast run's can beat the second timer.
   */
  const buildStepShown = cards.length > 0 ? BUILD_STEP_MS.length : buildStep;
  /**
   * Whether the cards being built, or on screen, came from a topic — so the
   * lines about them say "topic" rather than "your notes". The press's own
   * answer when there was one (`packSource`), and the box's mode for a pack
   * read back from the stash.
   */
  const fromTopic = packSource === null ? topicOpen : packSource === "topic";
  /**
   * One piece of the trust line under the box, split on its `{privacy}` hole:
   * the hole becomes the link, the rest stays text. Shared by the notes line
   * and the topic line, which are split each at its own `t()` call so the
   * scans in tests/i18n-vars and tests/plan-quota see both sentences filled.
   */
  const trustPart = (part: string, i: number) =>
    part === "{privacy}" ? (
      // A new tab, unlike every other link on this page. The
      // sentence sits under the box a stranger has just pasted a
      // lecture into, and this browser is usually Instagram's:
      // navigating away and coming back empties the box, so the
      // one link that answers "what happens to my notes" would
      // cost them the notes to read it.
      <NewTabLink
        key={i}
        href="/privacy"
        className="underline transition hover:opacity-70"
        style={{ color: S.muted }}
      >
        {/* Its own span, so the script's write leaves the link's
            "opens in a new tab" line alone. */}
        <span {...fpText("landing.footer.privacy")}>{t("landing.footer.privacy")}</span>
      </NewTabLink>
    ) : (
      <span key={i} {...fpPart()}>{part}</span>
    );
  /**
   * Grey placeholders for the cards still to come, so the six the button
   * promised are on screen from the press and fill in one at a time. One at
   * least, for a model that sends more than it was asked for.
   */
  const pendingCards = streaming ? Math.max(DEMO_CARDS - cards.length, 1) : 0;

  /**
   * What the textarea has to say for itself, said while they type.
   *
   * Both of this page's rules about length used to be invisible until after the
   * press. Under the minimum, the button took the click and answered "add a bit
   * more material" without ever saying how much more — on the one screen in this
   * product a stranger reaches before they trust it. Over the ceiling, nothing
   * was said at all: the route sliced the paste to its first 6,000 characters
   * and built six cards out of the opening, which looks exactly like a product
   * that ignored your material and nothing like a limit.
   */
  const hint = demoNotesHint(notes);

  return (
    // Every word the prerendered first screen shows carries an fp mark, so the
    // script app/try/layout.tsx inlines can write the advert's language into
    // it before hydration (lib/i18n/first-paint.ts). `lang` the same way: the
    // script sets the reader's here, and React writes the page's once ready.
    <div
      className="min-h-screen font-sans"
      style={{ background: S.bg, color: S.text }}
      lang={ready ? locale : undefined}
      {...fpLang()}
    >
      {/* Tighter on a phone: the ad's traffic is a 375-wide webview with about
          700px of usable height, and everything above the textarea is a tax
          on the one thing the visitor came to do. `prefetch={false}` on the
          logo — the landing page's bundle is the last thing worth fetching
          ahead of the demo's own response. */}
      <nav className="relative mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-3 sm:py-5">
        {/* The mark is 38px, so the link is too. `.tap` makes it 50 without
            moving it, inside the nav's 12px padding. */}
        <Link href="/" prefetch={false} className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={38} />
          <span className="truncate text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        {/* The tighter gap and padding below 640px buy the twelve pixels that
            keep the wordmark whole at 320px: the row wanted 5 more than it had
            and the word was the child that gave, which on the page every paid
            visitor lands on is the last thing that should. */}
        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageSelector firstPaint />
          {/* "Log in" is the wrong thing to offer somebody who already is.
              34.8px, a 32.8 padding box inside the border; `.tap` grows that
              to 44.8. Its region reaches 8px left, the row's gap, so it meets
              the globe's box and covers none of it. */}
          <Link
            href={accountId ? "/dashboard" : carry(loginPath())}
            className="relative tap btn-ghost px-3 py-2 text-sm sm:px-4"
            {...(accountId ? {} : fpText("growth.try.login"))}
          >
            {accountId ? t("growth.try.signedInNav") : t("growth.try.login")}
          </Link>
        </div>
      </nav>

      <main id="main" tabIndex={-1} className="relative mx-auto max-w-3xl px-4 sm:px-6 pb-24">
        <div className="pt-4 sm:pt-8">
          <p className="label mb-2.5" {...fpText("growth.try.eyebrow")}>{t("growth.try.eyebrow")}</p>
          {/* Two lines at 375 instead of three: this heading is the tax every
              ad click pays before it can reach the button, and text-3xl put
              36px of it on screen three times over. A laptop still gets the
              big one. */}
          {/* The box's mode, not the pack's: this line says what the box
              under it wants, and a visitor who opened the topic box has said
              they have no notes to paste. */}
          <h1
            className="font-display text-2xl sm:text-4xl font-bold tracking-tight"
            {...(topicOpen ? {} : fpText("growth.try.heading"))}
          >
            {topicOpen ? t("growth.try.topicHeading") : t("growth.try.heading")}
          </h1>
          {/* Kept for the screens with room for it, hidden on the one the ad
              buys. It restates the heading — "your own material, while you
              watch" is the same promise as "paste your notes, 6 real
              flashcards" — and a restatement is not worth 35px of a 600px
              webview. Not in topic mode: a topic is not the visitor's own
              material, and the caveat under the topic box says what it is. */}
          {!topicOpen && (
            <p className="mt-3 hidden max-w-[var(--measure)] sm:block text-sm sm:text-base leading-relaxed" style={{ color: S.prose }} {...fpText("growth.try.sub")}>
              {t("growth.try.sub")}
            </p>
          )}
          {/* Said before the demo runs, not after. This one costs a slot of the
              daily allowance /api/try gives each IP — a shared school or halls
              connection has one allowance between everyone on it — and it builds six
              cards when this student's own account builds a full pack, with a
              study guide, from the same model. They can still run it; they should
              just know there's a shorter way round.

              In topic mode it says "the same topic", not "the same notes": it is
              about what the box will send, so it follows the box (`topicOpen`),
              as the heading does — /upload takes a topic from every account, so
              the promise holds. */}
          {accountId && (
            <div
              className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl px-4 py-3"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}
            >
              <p className="text-sm leading-relaxed" style={{ color: S.prose }}>
                {topicOpen ? t("growth.try.topicSignedInNotice") : t("growth.try.signedInNotice")}
              </p>
              <Link
                href="/upload"
                className="btn-glow inline-flex min-h-11 shrink-0 items-center justify-center px-4 py-2 text-sm no-underline text-center"
              >
                {t("growth.try.signedInNoticeCta")}
              </Link>
            </div>
          )}
          {/* The pack this browser is still holding, said out loud on the
              screen it is missing from. `restore` scrolls down to it once on
              the load; this is what a visitor finds on the way back up, and
              the button is the way down again — to the panel that keeps it,
              which is the only thing on this page that knows whether this
              browser can still carry the pack through signup. The words are
              the banner's (components/PendingPackBanner): same pack, same
              promise, and a stranger may have read them on another page
              minutes ago. */}
          {fromStash === "load" && (
            <div
              className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl px-4 py-3"
              style={{
                background: "color-mix(in srgb, var(--primary) 8%, var(--bg))",
                border: `1px solid color-mix(in srgb, var(--primary) 30%, var(--bg))`,
              }}
            >
              <p className="text-sm font-medium leading-relaxed" style={{ color: S.accent }}>
                {t("growth.pending.heading")}
              </p>
              <button
                type="button"
                onClick={() => {
                  // The load's own scroll has already spent the once-per-run
                  // guard; this press is a second, deliberate ask for it.
                  revealed.current = false;
                  revealResult();
                }}
                className="btn-glow min-h-11 shrink-0 px-4 py-2 text-sm"
              >
                {t("growth.pending.cta")}
              </button>
            </div>
          )}
        </div>

        <div className="mt-5">
          {/* The topic, in the notes' place. One line, because a topic is a
              few words, and `text-base` because iOS zooms the page onto any
              field under 16px the moment it takes focus. The caveat is the
              one /upload shows under the same box: the cards come from
              general knowledge, and a stranger should read that before
              deciding what the product can do with their own class. */}
          {topicOpen ? (
            <>
              <label
                htmlFor="try-topic"
                className="block mb-2 text-sm font-medium"
                style={{ color: S.accent }}
              >
                {t("uploads.topicLabel")}
              </label>
              <input
                id="try-topic"
                type="text"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  // The same rule as the notes box: a verdict on what was
                  // typed goes with the typing, and a cap or an outage stays.
                  setError(noticeSurvivingEdit);
                }}
                onKeyDown={(e) => {
                  const press = pressRef.current;
                  if (isSubmitEnter(e) && press && !press.disabled) void generate();
                }}
                maxLength={TOPIC_MAX_CHARS}
                enterKeyHint="go"
                autoComplete="off"
                disabled={streaming}
                placeholder={t("uploads.topicPlaceholder")}
                aria-describedby="try-topic-caveat"
                className="min-h-11 w-full rounded-lg px-4 py-2.5 text-base outline-none transition-colors disabled:opacity-60"
                style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
              />
              <p
                id="try-topic-caveat"
                className="mt-2 max-w-[var(--measure)] text-xs leading-relaxed"
                style={{ color: S.muted }}
              >
                {t("uploads.topicCaveat")}
              </p>
            </>
          ) : (
          <>
          <label
            htmlFor="try-notes"
            className="block mb-2 text-sm font-medium"
            style={{ color: S.accent }}
            {...fpText("growth.try.label")}
          >
            {t("growth.try.label")}
          </label>
          {/* Six rows fits the whole ask — eyebrow, heading, box, button — into
              one webview screen on a phone; nine pushed the button under the
              fold. The min-height gives a laptop back the room nine had. The
              demo reads the same 6,000 characters either way. */}
          <textarea
            ref={notesRef}
            id="try-notes"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              // Two statements, both unguarded, and the draft's write is
              // deliberately not a third — see the effect that keeps it. What
              // this handler is held to by tests/verdict-on-the-notes is that
              // nothing conditions the line below, and a rule like that stops
              // being readable the moment there is something else in here to
              // read past.
              //
              // The third way the notes are replaced, and the only one a
              // visitor uses. "Use sample notes" and "Try other notes" both
              // cleared what the last press said about the box; typing an
              // answer to that very sentence left it on screen, quoting a count
              // of text that had been gone for several words. Only the verdict
              // on the notes goes — see `noticeSurvivingEdit`.
              setError(noticeSurvivingEdit);
            }}
            /**
             * A photo, a PDF or a file on the clipboard, answered out loud.
             *
             * A textarea takes text and silently drops everything else, so the
             * visitor whose notes are a screenshot pasted them, watched nothing
             * appear, and was left in front of a box that had refused them
             * without saying so — with the primary button still greyed out,
             * because an empty box is still an empty box. That is the demo
             * failing in the one way it cannot report: nothing was pressed and
             * nothing changed.
             *
             * Only when the clipboard carried no text at all. A file dragged
             * out of a Files app often arrives with its name as `text/plain`,
             * and that paste does put something in the box — refusing it would
             * be this page telling a visitor their own typing is a file.
             */
            onPaste={(e) => {
              const data = e.clipboardData;
              if (!data || data.getData("text/plain") || data.files.length === 0) return;
              // A verdict on what they tried to put in the box, so it goes on
              // the next keystroke like every other one — see
              // `noticeSurvivingEdit`. No signup button inside the alert: the
              // line under the buttons already carries the way to /upload, and
              // this is not one of the failures that offer is for.
              setError({ text: t("growth.try.pasteIsFile"), aboutNotes: true });
              setOfferAccount(false);
              setOfferRetry(false);
              revealError("nearest");
            }}
            rows={6}
            disabled={streaming}
            aria-describedby={hint ? "try-notes-hint" : undefined}
            placeholder={t("growth.try.placeholder")}
            {...fpPlaceholder("growth.try.placeholder")}
            className="w-full rounded-lg px-4 py-3 text-sm leading-relaxed outline-none transition-colors disabled:opacity-60 sm:min-h-[224px]"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
          />
          {/* Not a live region: React rerenders this on every keystroke, and a
              polite announcement per character is worse than none. It hangs off
              the textarea instead, so it is read with the field a screen-reader
              user is standing in. The `role="alert"` on the press is unchanged
              and still announces. */}
          {hint && (
            <p id="try-notes-hint" className="mt-2 text-xs" style={{ color: S.muted }}>
              {hint.kind === "short"
                ? t("growth.try.needMore", { count: hint.needed })
                : t("growth.try.willTrim", { limit: hint.limit })}
            </p>
          )}
          {/* The photo the box was filled from stopped at the model's ceiling.
              Under the box rather than under the pack, because it is about the
              text on screen and about the one thing that fixes it — the rest
              of the page, photographed again. It survives until the next
              press, which is when it stops being true. */}
          {photoTruncated && <PartialAnswer />}
          </>
          )}
          {/* Both buttons before any prose. Measured in a 375-wide webview the
              trust line above them was 53px of the ~600 the visitor can see,
              and it spent that height pushing the one button the advert paid
              for onto the second screen. The sentence still gets said, on the
              same screen, immediately under the pair — see below. */}
          <div className="mt-4">
            {/* A stranger's one demo is spent once its pack is on screen — see
                MoreCta below. Not while it streams: the button is saying
                "Building…" then, and it is still the press that is running. */}
            {/* The stranger who came back. Their one demo was spent on an
                earlier visit, so the press the button below exists for is
                already answered, and the sentence it would be answered with is
                the one SpentCta says above the way on. Said before the press
                rather than after it: retyping a lecture into a box to be told
                the box was never going to take it is the most expensive way a
                page can deliver a fact it already knew.

                First of the three, and not because it outranks the pack —
                `spentSlot` reads `!realPackOnScreen`, so the two can never both
                be true. It is first because the question next to it has to be
                legible from here: this slot offers an account, and the only
                reader it is ever drawn for is somebody without one. */}
            {!accountId && spentSlot ? (
              <SpentCta draftStashed={draftStashed} />
            ) : !accountId && realPackOnScreen && !streaming ? (
              <MoreCta
                carryBlocked={carryBlocked}
                onBlocked={() => askRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "center" })}
              />
            ) : (
            /* The form is only here for the tap made before React is. Until
               the scripts arrive the button has no handler, and on Slow 4G
               that measured 6.7 s after the box could be pasted into (w25);
               a visitor who pasted and pressed in that window got nothing and
               no sign of it. A submit to a form with a function `action` is a
               press React keeps before it has loaded: the server HTML carries
               a few hundred bytes of inline script that catches the submit,
               and React replays it through `action` once the form hydrates. After that the press is `onClick`'s, which cancels the
               submit, so `action` never runs for a hydrated tap.

               The replay is a macrotask later, out of the transition React
               wraps an action in, so it runs `generate` the way a click does.
               It reads the box, not `notes`: the paste rescue may not have
               written the state yet, and `generate` falls back to the box for
               the same reason. A topic that does not fit makes no run — the
               button React has just drawn is disabled for that, at the same
               size. An empty box goes to `generate` like a hydrated tap on one
               does, which answers it with the count and the caret in the box
               and sends nothing. No press left to replay when the demo
               turned out to be spent: the button is gone and so is the ref.
               `contents`, so the form draws no box and nothing moves. */
            <form
              action={() => {
                setTimeout(() => {
                  if (!pressRef.current) return;
                  if (topicOpen && !topicFits(topic)) return;
                  void generate();
                }, 0);
              }}
              className="contents"
            >
            <button
              onClick={(e) => { e.preventDefault(); void generate(); }}
              type="submit"
              ref={pressRef}
              /* An empty box is not a reason to disable it. A disabled button
                 dispatches no click, so the visitor who presses before
                 pasting — the natural first move — got a grey button that
                 ignored them. The press goes to `generate`, which answers an
                 empty box with the count and the caret in the box and sends
                 nothing. The button only looks quieter while the box is
                 empty (`emptyBox`, below), and only once `mounted` says React
                 can read the box — see the value above. */
              /* `justRefused` is the live refusal, above; the mount case never
                 reaches this button at all, having replaced it. */
              /* A topic is held to the route's own rule, `topicFits`, rather
                 than to "not empty": one character is a press the route would
                 answer with topic_length, and the button is where that is
                 said without a round trip. */
              disabled={streaming || reading || justRefused || (mounted && topicOpen && !topicFits(topic))}
              /* `min-h-11` because `py-3 text-sm` is not the 46px it adds up
                 to. `.btn-glow` sets `line-height: 1.2` outside any layer in
                 globals.css, which beats the 20px Tailwind pairs with
                 `text-sm`, so this measured 43px — a pixel under the floor,
                 on the one button every ad click is sent here to press. Every
                 primary on this page carries it for the same reason, and
                 tests/tap-target.test.ts measures them the way the sheet
                 draws them. */
              className={`btn-glow min-h-11 w-full sm:w-auto px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed${emptyBox ? " opacity-60" : ""}`}
              /* Marked only for the label the HTML carries; "Building…" is
                 never in it. */
              {...(streaming ? {} : fpText("growth.try.cta"))}
            >
              {streaming ? t("growth.try.building") : t("growth.try.cta")}
            </button>
            </form>
            )}
            {/* The way to the topic, and back. Straight under the primary
                rather than between it and the box: a visitor with no notes is
                looking at a greyed-out button, and the line under it is where
                they look next — and the primary itself does not move down a
                pixel on the screen the advert paid for. Link-styled, the way
                /upload offers the same thing, in a real 44px box because this
                is the paid path (tests/tap-target.test.ts).

                The offer goes where the photo button goes, for the same
                reasons: once a stranger's pack is on screen their one demo is
                spent, and a spent demo has no press left to ask a topic for.
                The way back is always there — it is how the notes they typed
                before switching come back. */}
            {topicOpen ? (
              <button
                type="button"
                onClick={() => {
                  setTopicOpen(false);
                  setError(noticeSurvivingEdit);
                }}
                disabled={streaming}
                className="mt-1 flex min-h-11 items-center text-left text-sm underline underline-offset-4 disabled:opacity-60 disabled:cursor-not-allowed"
                style={{ color: S.primary }}
              >
                {t("uploads.topicBack")}
              </button>
            ) : (
              !realPackOnScreen && !spentSlot && (
                /* In a form for the same reason the primary is, and it matters
                   more here: a visitor an advert sent has no notes on them, so
                   this line and the sample under it are what they reach for
                   first, and until React arrived a tap on either was lost with
                   nothing said. The replay opens the topic only if a tap now
                   would — the button still drawn and not disabled — and only
                   if nothing has been started since: not the other door, and
                   not a run (`attempted` is written the moment one begins). */
                <form
                  action={() => {
                    setTimeout(() => {
                      if (doorTaken.current || attempted.current) return;
                      if (!topicDoorRef.current || topicDoorRef.current.disabled) return;
                      doorTaken.current = true;
                      openTopic();
                    }, 0);
                  }}
                  className="contents"
                >
                <button
                  type="submit"
                  ref={topicDoorRef}
                  onClick={(e) => { e.preventDefault(); doorTaken.current = true; openTopic(); }}
                  disabled={streaming || reading}
                  className="mt-1 flex min-h-11 items-center text-left text-sm underline underline-offset-4 disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{ color: S.primary }}
                  {...fpText("uploads.topicHint")}
                >
                  {t("uploads.topicHint")}
                </button>
                </form>
              )
            )}
            {/* A button under the one it stands in for, where the 12px link in
                the label row used to be. Most of the visitors an ad sends have
                no notes in their pocket, and the primary button is disabled on
                an empty box — so the only way to see the product work was a
                line of muted text with a fingertip's target. It fills the box
                and runs, one press; what it runs is `runSample`, which costs
                the visitor nothing. Same width and a shorter body than the
                primary: it is the fallback, and it has to fit on the screen
                that already holds the ask.

                Gone the moment there is anything in the box. It fills the box
                with our text, unasked and with no warning, so to a visitor
                who had pasted their lecture in and reached for the wrong
                button it was a control that deleted their notes — and this is
                the one demo their address gets. It exists for people with
                nothing to paste; the instant that stops being true it has
                nothing to offer and something to destroy. */}
            {/* The photo path, and the only control on this page that opens
                anything of the visitor's. It sits under the primary and above
                the sample button because that is the order of what a stranger
                has: their own notes typed, their own notes photographed, and
                ours. Hidden input, visible button — a bare file input is
                unstyleable across the webviews this ad lands in, and the
                label it would need is the button's own text.

                No `capture` attribute. It forces the camera and hides the
                library on the phones that honour it, and the notes an
                advert's visitor wants are usually a screenshot they already
                took. The picker offers both.

                Shown whatever is in the box, unlike the sample button below:
                filling the box from a photo is what this does, so a second
                page can be added to a paste, and nothing of the visitor's is
                destroyed by a press — the text that arrives replaces text
                that came from the same place. */}
            {/* Not for a spent demo. This fills the box, and filling the box
                is only worth a vision call when something is left that will
                read it — the press it feeds is the one `spentSlot` has just
                established cannot happen. The sample below stays: it costs
                nothing, touches no cap, and is the only thing on this page a
                returning visitor can still watch work. */}
            {/* Neither while a topic is being asked for. Both fill the notes
                box, which is not on the screen then: a photo read into it
                would vanish behind the topic, and the sample would run our
                paragraph under a box still holding the visitor's subject. */}
            {!topicOpen && (
            <>
            {/* First of the two, and primary: it is the only door that needs
                nothing from the visitor, and it is drawn only for an empty box,
                which is when the submit above is dimmed. The photo door follows. */}
            {!realPackOnScreen && notes.trim().length === 0 && (
              /* The other door, in a form of its own for the same tap — see
                 the topic line above. Its replay reads the box as well as the
                 button: this press writes our paragraph over whatever is in
                 it, the button is only drawn for an empty one, and the paste
                 rescue may not have told `notes` yet about what a visitor
                 typed while the scripts were on their way. */
              <form
                action={() => {
                  setTimeout(() => {
                    if (doorTaken.current || attempted.current) return;
                    if (!sampleDoorRef.current || sampleDoorRef.current.disabled) return;
                    if (notesRef.current?.value.trim()) return;
                    doorTaken.current = true;
                    startSample();
                  }, 0);
                }}
                className="contents"
              >
              <button
                type="submit"
                ref={sampleDoorRef}
                onClick={(e) => { e.preventDefault(); doorTaken.current = true; startSample(); }}
                disabled={streaming || reading}
                className="btn-glow mt-2 min-h-11 w-full sm:w-auto px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                {...fpText("growth.try.sampleCta")}
              >
                {t("growth.try.sampleCta")}
              </button>
              </form>
            )}
            {!realPackOnScreen && !spentSlot && (
              <>
                <input
                  ref={photoRef}
                  id="try-photo"
                  type="file"
                  accept={IMAGE_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    // Cleared here rather than after the read, and before the
                    // read is even started: `change` fires only when the
                    // committed selection differs from the value on the input,
                    // so the same photograph picked twice — which is exactly
                    // what a visitor does when the first attempt was too dark —
                    // would queue no event and move nothing on the screen. See
                    // tests/file-picker.
                    e.target.value = "";
                    if (file) void photo(file);
                  }}
                />
                {/* A label for that input, not a button that clicks it. A
                    button opens the picker from a listener, and until React
                    has loaded there is none: on Slow 4G that is the first
                    seconds of the visit, and a tap in them did nothing and
                    said nothing — on the control one of the two adverts
                    promises. A label opens its input's picker by itself, in
                    the server's HTML, with no script on the page. What a
                    photograph chosen in that window comes to is the effect
                    beside `photo`.

                    It keeps what the button was to a keyboard and a screen
                    reader: `role="button"`, in the tab order, Enter and Space.
                    A label cannot be `disabled`, so while a run or a read is
                    under way it is `aria-disabled`, takes no pointer — the
                    `aria-disabled:` classes, so the look and the refusal can
                    never disagree with what is announced — and its key
                    handler declines: the three things `disabled` did. */}
                <label
                  htmlFor="try-photo"
                  role="button"
                  tabIndex={0}
                  aria-disabled={streaming || reading}
                  onKeyDown={(e) => {
                    // An Enter that closes an input method's candidate list is
                    // not the visitor's — see lib/keyboard.
                    if (!isSubmitEnter(e) && e.key !== " ") return;
                    e.preventDefault();
                    if (streaming || reading) return;
                    photoRef.current?.click();
                  }}
                  className="btn-ghost mt-2 inline-flex min-h-11 w-full sm:w-auto cursor-pointer items-center justify-center px-5 py-3 text-center text-sm select-none aria-disabled:pointer-events-none aria-disabled:opacity-60"
                  {...(reading ? {} : fpText("growth.try.photoCta"))}
                >
                  {reading ? t("growth.try.photoReading") : t("growth.try.photoCta")}
                </label>
              </>
            )}
            </>
            )}
            {/* Before the press, not after it — see UploadNudge. Gone once
                there are cards on screen, where the copy under the pack says
                the same thing to the same reader and two of it is noise. */}
            {!accountId && !hasResult && (
              <UploadNudge topic={topicOpen} className="mt-3 max-w-[var(--measure)] text-xs leading-relaxed" />
            )}
          </div>
          {/* Said on this screen rather than in a footer nobody scrolls to.
              The route builds the cards from the paste and keeps none of it —
              app/api/try logs a refusal code and a cap id, never the notes —
              and a stranger from an ad should hear that before they press.
              Under the buttons, not over them: it is the answer to a question
              they ask while deciding, not the thing that makes them decide.
              Split on the hole the way /auth does its terms line. Under the
              topic box it says "type", not "paste": the same promise about
              what the box holds, and /api/try keeps no topic either. */}
          <p
            className="mt-3 max-w-[var(--measure)] text-xs leading-relaxed"
            style={{ color: S.muted }}
            {...(topicOpen ? {} : fpSplit("growth.try.trustLine"))}
          >
            {topicOpen
              ? t("growth.try.topicTrustLine").split(/(\{privacy\})/).map(trustPart)
              : t("growth.try.trustLine").split(/(\{privacy\})/).map(trustPart)}
          </p>
        </div>

        {error && (
          <div
            /* What `revealError` scrolls. It was declared and dereferenced
               and attached to nothing, so both callers — the count under the
               box, and the cap or outage at the end of a run — were silent
               no-ops, and the alert they exist to bring up went on being
               drawn under the buttons where a phone has already run out of
               screen. */
            ref={errorRef}
            role="alert"
            className="mt-6 rounded-xl px-4 py-3 text-sm"
            style={{
              background: "color-mix(in srgb, #F87171 10%, var(--bg))",
              border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
              color: "#F87171",
            }}
          >
            <p>{error.needMore === undefined ? error.text : t("growth.try.needMore", { count: error.needMore })}</p>
            {/* `wrap-anywhere`: the quote is what the visitor typed, and a
                flex button is as wide as its longest unbreakable run — body's
                `break-word` does not shorten that, so one long token took the
                page 502px wide at 320. */}
            {topicOffer !== null && error.text === topicOffer.under && !topicOpen && (
              <button
                type="button"
                onClick={() => {
                  topicOfferStart.current = true;
                  setTopic(topicOffer.topic);
                  setTopicOpen(true);
                  setError(noticeSurvivingEdit);
                }}
                disabled={streaming}
                className="mt-2 flex min-h-11 max-w-full items-center text-left text-sm font-semibold underline underline-offset-4 wrap-anywhere disabled:opacity-60 disabled:cursor-not-allowed"
                style={{ color: S.primary }}
              >
                {t("growth.try.makeTopicInstead", { topic: topicOffer.topic })}
              </button>
            )}
            {/* Under the sentence and above the two buttons, which stay. */}
            {aiDown && <AiDownNote className="mt-3" text={t("growth.try.aiDownNote")} />}
            {/*
              Withheld when a pack survived, because the panel under the cards
              is already making this offer with better words and the right
              destination — this one goes to /auth, which doesn't claim the
              pack, and a visitor takes the nearest button.
            */}
            {offerAccount && !hasPack && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              {/* The sentence above this says "try again in a moment", and
                  the button that would is above the top of the screen: the
                  alert was scrolled to, and on a phone that leaves the form
                  65 to 325 px out of sight. /api/try has already released the
                  demo, so the same press works; this is that press, with the
                  topic or the notes still in the box, through the same
                  single-flight guard as the button it stands in for. Never
                  for a cap — see lib/demo-retry.ts — where the account is
                  the only way on and stays the only button. */}
              {/* Only when the health route has said the AI is down, which is
                  when the note above has just told this visitor that neither
                  button under it can build: the press fails the same way and
                  the account meets the same outage. The sample costs no model
                  call, so it is the one way to a card from here, and it is
                  the filled button for that reason; the other two step back
                  to outlines. Never for a cap or a failure of another kind,
                  where `aiDown` is not asked. From the topic box as well:
                  the same alert, the same dead end. */}
              {aiDown && (
                <button
                  type="button"
                  onClick={sampleOverNotes}
                  disabled={streaming || reading}
                  className="btn-glow inline-flex min-h-11 items-center px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {t("growth.try.sampleCta")}
                </button>
              )}
              {offerRetry && (
                <button
                  type="button"
                  onClick={() => void generate()}
                  disabled={streaming || reading}
                  className={`${aiDown ? "btn-ghost" : "btn-glow"} inline-flex min-h-11 items-center px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  {t("common.retry")}
                </button>
              )}
              {/* Both daily caps say "create a free account to keep going", and
                  to somebody who has one that reads as being told to make a
                  second. Their account is the way past this — it just isn't the
                  signup form. */}
              <Link
                /* Three destinations, because there are three visitors. An
                   account already has the paste box and goes straight to it. A
                   stranger whose notes are in this browser goes to the same
                   box with the notes — see DRAFT_SIGNUP. A stranger whose
                   browser refused to hold them gets the plain signup it always
                   got: /upload with an empty form and a notice about notes
                   that aren't there is worse than no promise at all. */
                /* Not after a topic press. The draft is whatever sits in the
                   notes box, and a visitor who just asked for a topic is not
                   holding notes: DRAFT_SIGNUP would land them on /upload
                   under a notice that their notes came with them, above text
                   they had set aside or never typed. The plain signup
                   promises nothing it cannot keep. */
                href={accountId ? "/upload" : carry(!topicOpen && draftStashed ? DRAFT_SIGNUP : signupPath())}
                /* The same target as the primary button above it. At px-5
                   py-2 this was 35px tall, under the 44px a thumb is aimed
                   at, and it is the only way forward on the screen a refused
                   visitor is left holding. `py-3` alone made it 43px, not 44
                   — see the primary's `min-h-11`. */
                /* The second button when the press is on offer beside it, and
                   the only one — filled, as it was — when it is not. */
                className={`${offerRetry || aiDown ? "btn-ghost" : "btn-glow"} inline-flex min-h-11 items-center px-5 py-3 text-sm`}
              >
                {accountId ? t("growth.try.signedInNoticeCta") : t("growth.try.createAccount")}
              </Link>
              </div>
            )}
          </div>
        )}

        {hasResult && (
          <div
            ref={resultRef}
            className="mt-12 scroll-mt-6"
            /* The floor under the loading area, and the only reason
               `revealResult`'s scroll arrives anywhere.

               `scrollIntoView({ block: "start" })` cannot move a document that
               has nowhere left to go. At the moment the skeleton goes up this
               page is 891px against a 600px webview, so the browser clamped to
               its 291px maximum and left the block's top at y~319 — the bottom
               half of the screen — and scrollY then stayed pinned there while
               the document grew to 1792px underneath it. Two of the six cards
               were on screen when the first one arrived, and still two when
               the last one did: four of the cards this page promises streamed
               in where nobody could see them.

               A viewport of block is what the scroll needs to reach the top,
               and it is spent as fast as it is claimed — six cards are taller
               than this, so the floor is already inert well before the stream
               ends. It is only ever a floor under the cards still coming, which
               is why it is tied to `streaming` and not to the pack. */
            style={streaming ? { minHeight: "100vh" } : undefined}
          >
            {/* Whose cards these are, when they are not this press's. The
                block is identical either way — same title, same six cards —
                so a pack read back out of the stash arrived looking like one
                that had just been built, which is a demo appearing to run for
                a visitor whose demo is spent. One line, above the cards it is
                about, in the muted voice of a caption rather than an alert:
                nothing has gone wrong here. */}
            {fromStash && (
              <p className="mb-4 text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("growth.try.fromStash")}
              </p>
            )}
            <div className="flex items-baseline justify-between gap-4 mb-5">
              <h2 className="min-w-0 font-display text-xl sm:text-2xl font-bold tracking-tight wrap-anywhere">
                {title || t("growth.try.buildingTitle")}
              </h2>
              {/* What the wait is spent on, in the order it happens. A status
                  region, so a screen reader hears the three steps rather than
                  a silence; changed text rather than moving pixels, so there
                  is nothing here for reduced motion to stop. Wraps inside its
                  own width instead of squeezing a long title. */}
              {/* Not over a sample asked for from an outage: the box still
                  holds the visitor's notes, and these cards are not read from
                  them. */}
              {streaming && !(sampleShown && ownNotesKept) && (
                <span
                  role="status"
                  className="max-w-[45%] shrink-0 text-right text-xs"
                  style={{ color: S.primary }}
                >
                  {/* A topic has no notes to read, so its first step is the
                      model deciding what six cards on it should cover. */}
                  {buildStepShown === 0
                    ? fromTopic
                      ? t("growth.try.stepTopic")
                      : t("growth.try.stepReading")
                    : buildStepShown === 1
                      ? t("growth.try.stepFacts")
                      : t("growth.try.stepWriting")}
                </span>
              )}
            </div>

            <div className="space-y-3">
              {cards.map((card, i) => (
                <DemoCard
                  key={i}
                  card={card}
                  index={i}
                  revealAnswer={i === cards.length - 1 && answerShown}
                />
              ))}
              {Array.from({ length: pendingCards }, (_, i) => (
                <div
                  key={`pending-${cards.length + i}`}
                  aria-hidden="true"
                  className="skeleton rounded-xl"
                  style={{ height: 92, border: `1px solid ${S.border}` }}
                />
              ))}
            </div>

            {hasPack && (
              <div
                ref={panelRef}
                className="mt-8 rounded-xl p-6 text-center"
                style={{
                  background: "color-mix(in srgb, var(--primary) 8%, var(--bg))",
                  border: `1px solid color-mix(in srgb, var(--primary) 30%, var(--bg))`,
                }}
              >
                <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight">
                  {/* The count is counted, not asserted. A stream that drops
                      after the fourth card leaves four, and `hasPack` draws
                      this panel over them on purpose — so a heading with a 6
                      written into it was the one place on the page that could
                      be read against the cards under it and lose. */}
                  {accountId
                    ? t("growth.try.signedInHeading")
                    : sampleShown
                      ? t("growth.try.sampleHeading")
                      : t("growth.try.saveHeading", { count: cards.length })}
                </h3>
                {/* The promise, or the reason it isn't one. A visitor whose
                    browser refused the stash gets told so here rather than on
                    /claim, which is after the account, after the redirect, and
                    too late to copy anything: the cards are gone by then.
                    role="alert" because this replaces a line that was already
                    on screen — the panel doesn't appear because of it. */}
                {!accountId && carryBlocked ? (
                  <p
                    role="alert"
                    className="mt-2 text-sm leading-relaxed mx-auto max-w-md font-medium"
                    style={{ color: "#F59E0B" }}
                  >
                    {t("growth.try.carryBlocked")}
                  </p>
                ) : (accountId || sampleShown) ? (
                  // The stranger's promise, `saveBody`, is in "What's free?"
                  // under the button now: the heading already says the cards
                  // are saved free, and a paragraph between it and the button
                  // was the first of seven blocks around one press. The
                  // sample's sentence stays in the open — it is the disclosure
                  // that no model wrote those cards.
                  <p
                    className="mt-2 text-sm leading-relaxed mx-auto max-w-md"
                    style={{ color: S.muted }}
                  >
                    {accountId
                      ? t("growth.try.signedInBody")
                      : t("growth.try.sampleBody")}
                  </p>
                ) : null}
                {saveFailed && (
                  // role="alert" — nothing here moves focus, and the button
                  // goes straight back to saying "save" once the attempt ends.
                  <p role="alert" className="mt-3 text-sm" style={{ color: "#F87171" }}>
                    {t("growth.try.signedInFailed")}
                  </p>
                )}
                <div
                  ref={askRef}
                  className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3"
                >
                  {accountId ? (
                    <button
                      onClick={() => void save()}
                      disabled={saving}
                      className="btn-glow min-h-11 w-full sm:w-auto px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {saving ? t("growth.try.signedInSaving") : t("growth.try.signedInCta")}
                    </button>
                  ) : sampleShown ? (
                    // Two ways on, because the sample's visitor has two. This
                    // panel used to hold one control — "paste my own notes" —
                    // which is an instruction, not an offer, to the visitor
                    // who pressed the sample button precisely because they had
                    // no notes on them. That is the cheapest visitor the
                    // advert buys, and the page had nothing to say to them.
                    //
                    // So the account goes first, and it goes to /upload rather
                    // than /claim: /claim exists to hand over a stashed pack
                    // and the sample stashes nothing, so it would land a new
                    // account on a page with nothing to claim. Nothing here
                    // reports a lead or touches the pixel either — see
                    // `runSample`; the sample is `demo_sample` and stays that
                    // way, whichever of these two buttons is pressed.
                    <div className="flex w-full flex-col items-center gap-2">
                      <Link
                        href={carry(UPLOAD_SIGNUP)}
                        className="btn-glow inline-flex min-h-11 w-full items-center justify-center sm:w-auto px-5 py-3 text-sm"
                      >
                        {t("growth.try.createAccount")}
                      </Link>
                      {/* What the account is for, to somebody whose notes are
                          somewhere else right now: it waits. */}
                      <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                        {t("growth.try.sampleAccountNote")}
                      </p>
                      {/* Still here, and still the honest second option — the
                          real demo is this visitor's to spend. Empties the box
                          and puts the cursor in it. Nothing about the stash:
                          the sample never wrote one, so the only thing a clear
                          here could reach is a real pack from an earlier
                          visit. */}
                      <button
                        onClick={() => {
                          setCards([]);
                          setTitle("");
                          // Our paragraph, pasted by the sample's own button.
                          // Not when what is in the box is theirs: a sample
                          // asked for from an outage's alert left their notes
                          // where the alert said they would stay
                          // (`ownNotesKept`), and those are the notes this
                          // button is asking for.
                          if (!ownNotesKept) setNotes("");
                          setSampleShown(false);
                          setFromStash(null);
                          setError(null);
                          setOfferAccount(false);
                          setOfferRetry(false);
                          setSaveFailed(false);
                          // The box is being emptied on purpose, so the draft
                          // behind it goes too — the same rule "Try other
                          // notes" applies to the pack. Restoring notes this
                          // visitor just chose to clear is the one thing a
                          // draft must never do. Kept with the notes it is a
                          // draft of, when those were kept.
                          if (!ownNotesKept) {
                            clearPendingNotes();
                            setDraftStashed(false);
                          }
                          // The topic box can be open over the sample: its
                          // line is still on screen above this panel. There is
                          // no textarea to focus then, so the box goes back to
                          // notes first — synchronously, so the textarea is
                          // mounted by the next line and the focus stays inside
                          // this tap, which is the only place iOS opens the
                          // keyboard for one. The topic they typed stays
                          // where it was, the way the notes do the other way.
                          if (topicOpen) flushSync(() => setTopicOpen(false));
                          window.scrollTo({ top: 0, behavior: scrollBehavior() });
                          notesRef.current?.focus({ preventScroll: true });
                        }}
                        className="btn-ghost min-h-11 w-full sm:w-auto px-5 py-3 text-sm"
                      >
                        {t("growth.try.sampleUseMine")}
                      </button>
                    </div>
                  ) : carryBlocked ? (
                    // Not /claim, and not "save my pack": there is nothing for
                    // /claim to find, so sending them there is the same walk to
                    // an empty /upload this whole change exists to stop. The
                    // account is still worth making — it is where the pack they
                    // are copying is going — it just isn't the thing carrying
                    // the pack any more, so the button stops saying it is.
                    //
                    // Which left it going nowhere in particular. It said "then
                    // paste them straight in" and opened a dashboard. It goes
                    // to the paste box now, with the reason attached — see
                    // CARRY_LOST_SIGNUP.
                    <>
                      <button
                        onClick={() => void copyCards()}
                        className="btn-glow min-h-11 w-full sm:w-auto px-5 py-3 text-sm"
                      >
                        {copied === "ok"
                          ? t("pack.copied")
                          : copied === "failed"
                            ? t("pack.copyFailed")
                            : t("growth.try.copyCards")}
                      </button>
                      <Link
                        href={carry(CARRY_LOST_SIGNUP)}
                        className="btn-ghost inline-flex min-h-11 w-full items-center justify-center sm:w-auto px-5 py-3 text-sm"
                      >
                        {t("growth.try.createAccount")}
                      </Link>
                      {/* Last, because the two above it are the instruction
                          this panel just gave — copy, then make the account
                          and paste. This is the other thing a student does
                          with cards, and the one visitor who couldn't be
                          offered it was the one whose browser refused the
                          stash: the send control lived only in the arm where
                          the carry worked, and the pack it hands over is
                          built from `cards` and `title`, which a refused
                          write has no bearing on. So the person most likely
                          to lose this pack entirely was also the only one who
                          couldn't pass it to the friend sitting the same
                          exam.

                          `sendCards`, not `shareCards`, and only where
                          `canSend` — see its docblock. The clipboard here is
                          holding the visitor's only copy. */}
                      {canSend && (
                        <button
                          onClick={() => void sendCards()}
                          className="btn-ghost min-h-11 w-full sm:w-auto px-5 py-3 text-sm"
                        >
                          {sendFailed ? t("growth.try.shareFailed") : t("growth.try.shareCards")}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <Link
                        href={carry(signupPath("/claim"))}
                        className="btn-glow inline-flex min-h-11 w-full items-center justify-center sm:w-auto px-5 py-3 text-sm"
                      >
                        {t("growth.try.saveCta")}
                      </Link>
                      {/* Second, and secondary — the account is still the ask.
                          But the friend sitting the same exam is the cheapest
                          visitor this product will ever get, and this is the
                          only moment anybody is holding cards worth sending.
                          Not offered on the sample branch: those six cards
                          were written in advance, and letting a visitor pass
                          them off as a pack they made is the one thing
                          `sampleBody` exists to prevent. */}
                      <button
                        onClick={() => void shareCards()}
                        className="btn-ghost min-h-11 w-full sm:w-auto px-5 py-3 text-sm"
                      >
                        {copied === "ok"
                          ? t("pack.copied")
                          : copied === "failed"
                            ? t("pack.copyFailed")
                            : t("growth.try.shareCards")}
                      </button>
                    </>
                  )}
                  {/* One visitor gets a second button, and it is the account.
                      "Try other notes" empties the box and runs the demo
                      again, which is a thing only a signed-in visitor can do —
                      the demo is one pack per address, so for a stranger that
                      button emptied the screen, threw away the stash and then
                      refused them.

                      What replaced it for the stranger was a second link to
                      signupPath("/claim") — the same href as the button
                      beside it, byte for byte, under a label promising
                      another pack that this flow does not build. Two buttons
                      that do one thing is a choice to make where there is
                      none, and the one it took attention from is the one the
                      campaign is paid on. The sentence under the row says
                      what the remaining button costs instead.

                      Its label follows the box, not the pack (`topicOpen`, not
                      `fromTopic`): it goes back up to the box and asks for
                      what that box takes, so after "I have something to paste
                      after all" under a topic's cards it asks for notes. */}
                  {accountId ? (
                  <button
                    onClick={() => {
                      setCards([]);
                      setTitle("");
                      // The box it goes back to, emptied: "Try another topic"
                      // onto the topic just used is a box to clear by hand.
                      // The box it doesn't go back to keeps what it had.
                      if (topicOpen) setTopic("");
                      else setNotes("");
                      setSampleShown(false);
                      setFromStash(null);
                      // The same clears runGenerate does, because this button
                      // is the other way an attempt ends: it empties the
                      // screen and asks for new notes, or a new topic.
                      //
                      // `error` can be set with a pack on screen — a stream
                      // that drops after the third card leaves both — and the
                      // signup button under that alert is deliberately
                      // withheld while a pack survived, so taking the cards
                      // away made a "create a free account to keep going"
                      // offer appear, beneath a red line about the attempt
                      // this press just abandoned. Nothing else clears them:
                      // there is no other press between here and an empty
                      // page.
                      setError(null);
                      setOfferAccount(false);
                      setOfferRetry(false);
                      setSaveFailed(false);
                      // "Try again" is the one control on this page that means
                      // "not this one". Leaving it stashed lets the banner on
                      // every other page go on nagging about a pack they
                      // rejected, and hands it to /claim if they sign up
                      // without generating a second one.
                      clearPendingPack();
                      // And the subject it was made from, when it was made
                      // from one: turned down with its pack.
                      clearTryTopic();
                      window.scrollTo({ top: 0, behavior: scrollBehavior() });
                    }}
                    className="btn-ghost min-h-11 w-full sm:w-auto px-5 py-3 text-sm"
                  >
                    {topicOpen ? t("growth.try.topicAgain") : t("growth.try.again")}
                  </button>
                  ) : null}
                </div>
                {/* Under the one button, not beside it: what the press costs,
                    for a stranger deciding whether to leave the page to make
                    an account. Every clause is true of the free plan as
                    lib/plan.ts defines it — no card is taken anywhere in this
                    flow, and the account is an email or a Google press.

                    Except where /auth hides the Google press: in the in-app
                    webviews the adverts open (Google refuses them), and on a
                    deploy that never turned it on. There the line names email
                    alone, because "Google or email" over a form with no Google
                    button is the same mismatch the old "just an email and a
                    password" was in the other direction. */}
                {!accountId && !sampleShown && !carryBlocked && (
                  <p className="mx-auto mt-3 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.muted }}>
                    {GOOGLE_AUTH_ENABLED && !inAppBrowser
                      ? t("growth.try.saveReassure")
                      : t("growth.try.saveReassureEmail")}
                  </p>
                )}
                {/* What the free account is, and that a paid one exists.
                    Everything above this line on this page says "free" and
                    none of it says what free is — see the note on
                    `growth.try.planNote`. Shown to anyone without an account,
                    the sample visitor included, and not to a signed-in one,
                    who has a plan already and is reading a save button.

                    Here rather than in the eyebrow at the top: the campaign
                    optimises on the completed demo, so a price above the
                    cards would teach Meta to buy people who never see them.
                    This is after the cards and before the account, which is
                    where the visitor is actually deciding what it costs.

                    `packs` from lib/plan.ts and `price` from the pricing card
                    the price tests already hold to PRICE_USD.pro — nothing is
                    a literal, in any of the ten languages.

                    It says what Pro *is*, not when it triggers. It used to
                    read "Pro is $19.99 a month if you outgrow it", which is an
                    argument for not paying: it names no capability, and a
                    student who never reaches three packs a month is being told
                    they will never need it. Nothing else on this page fills
                    that gap — `growth.proof.attributionSub` below describes
                    recall and spacing, which Free already has — and the only
                    link to a reason points at /#pricing on another route,
                    which this traffic will not open. So the reason is here:
                    the card counts (PLAN_CARDS), the pack ceiling
                    (PLAN_PACK_QUOTA.pro is Infinity, so "unlimited" is the
                    literal truth) and the tutor.

                    The tutor is on the free side of that sentence, and it was
                    on the wrong one until now. This listed it among the things
                    {price} buys — with a note here saying FEATURE_PLAN.tutor
                    gated it to Pro, which stopped being true at 5f32415, the
                    commit that took "tutor" out of `GatedFeature` and metered
                    it instead. The free plan has had PLAN_CHAT_QUOTA.free
                    tutor replies a month ever since, so this page has been
                    telling a cold visitor — in ten languages, under the button
                    they are deciding whether to press — that the single best
                    reason to make a free account is behind the price. What Pro
                    actually adds is the ceiling coming off, which is what the
                    sentence now says, with the count in as a fifth hole.

                    No voice in this sentence, deliberately. proF5 sells the
                    tutor's live voice "in Safari or Chrome", and Instagram's
                    in-app webview is neither — app/voice-tutor/page.tsx
                    refuses it outright — so the one browser this page is
                    advertised into is the one that cannot have it. Text works
                    everywhere, and text is all this sentence claims.

                    Folded, with everything else a deciding stranger might want
                    to read, into one disclosure under the button. Laid out in
                    the open, the panel was the heading, a paragraph, the
                    button, the reassurance, this note, the two proof lines and
                    the demo's footnote — seven blocks around one press. The
                    heading, the press and one line of what it costs are what
                    stay in view; the rest is one tap away and still says
                    what free is before the account is made. */}
                {!accountId && (
                  <details className="mx-auto mt-4 max-w-md">
                    <summary
                      className="cursor-pointer py-3 text-xs font-medium"
                      style={{ color: S.accent }}
                    >
                      {t("growth.try.whatsFree")}
                    </summary>
                    <div className="mt-1 space-y-2 text-xs leading-relaxed" style={{ color: S.muted }}>
                      {/* The promise, withheld where the browser refused to
                          keep the pack — the alert above says so instead. */}
                      {!sampleShown && !carryBlocked && <p>{t("growth.try.saveBody")}</p>}
                      <p>
                        {t("growth.try.planNote", {
                          packs: PLAN_PACK_QUOTA.free,
                          freeCards: PLAN_CARDS.free,
                          replies: PLAN_CHAT_QUOTA.free,
                          proCards: PLAN_CARDS.pro,
                          price: t("landing.pricing.pricePro"),
                        })}
                      </p>
                      {/* The only proof this product owns, on the page the
                          adverts actually buy. Both lines were written for the
                          landing page — `growth.proof` — and rendered nowhere
                          else. These two and no others: `attributionSub` names
                          the two mechanisms the app ships (Recall Mode grades a
                          typed answer, every rating feeds the schedule), and
                          `honest` is the reason there are no testimonials here.
                          Neither carries a number, so neither can drift from
                          lib/plan.ts. `honestCta` is deliberately left behind:
                          "Try it free — no account" is an invitation to the
                          page they are standing on. */}
                      <p style={{ color: S.accent }}>{t("growth.proof.attributionSub")}</p>
                      <p>{t("growth.proof.honest")}</p>
                      {/* Not under the sample: the sentence is about the cards
                          the demo just wrote with the pack generator's model,
                          and no model wrote those. The same count the heading
                          uses, for the same reason. A topic's pack gets the
                          same sentence without "the same notes", which named
                          nothing there. */}
                      {!sampleShown && (
                        <p>
                          {fromTopic
                            ? t("growth.try.topicFootnote")
                            : t("growth.try.footnote", { count: cards.length })}
                        </p>
                      )}
                    </div>
                  </details>
                )}
              </div>
            )}
          </div>
        )}

        {/* Not under the sample: the sentence is about the cards the demo
            just wrote with the pack generator's model, and no model wrote those.
            A stranger reads it inside "What's free?" above. */}
        {hasPack && !sampleShown && accountId && (
          <p className="mt-8 text-center text-xs leading-relaxed" style={{ color: S.muted }}>
            {/* The same count the panel above uses, for the same reason: this
                sentence sits directly under the cards it is counting. And the
                same topic variant, for the same reason. */}
            {fromTopic
              ? t("growth.try.topicFootnote")
              : t("growth.try.footnote", { count: cards.length })}
          </p>
        )}
        {/* The demo takes a paste and nothing else, and a student whose notes
            are a PDF or a stack of photos has just watched it work on someone
            else's text. /upload reads both; it is behind an account. The link
            says so, and goes there the way the other signup buttons do —
            through `signupPath`, so /auth knows what it is for. Not for an
            account: the notice under the heading already sent them there.
            The cards' sentence, not the box's (`fromTopic`) — see
            UploadNudge. */}
        {hasPack && !accountId && (
          <UploadNudge topic={fromTopic} className="mt-3 text-center text-xs leading-relaxed" />
        )}
      </main>
      {/* One row, not the landing page's four columns: this page has one job,
          and these exist so a stranger who wonders can find them, not so
          anyone scrolls past them. */}
      <footer
        className="relative mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-x-1 gap-y-1 px-4 sm:px-6 pb-8 text-xs"
        style={{ color: S.muted }}
      >
        {/* The one way from this page to a price. /upgrade is behind the
            session gate (PROTECTED_ROUTES), so a signed-out visitor who has
            already decided — the ad's best click — was bounced to /auth for
            asking what it costs, and nothing on /try named a plan at all. The
            public table is a fragment on the landing page; `Link` carries the
            hash and scrolls to the id (next/link, "Scrolling to an `id`"), and
            worst case it lands on the page that holds the table. In the footer
            and in the footer's voice, deliberately — the signup under the
            cards is what the campaign optimises on and nothing here is allowed
            to compete with it. */}
        <Link href="/#pricing" prefetch={false} className="inline-flex min-h-11 items-center px-2 transition hover:opacity-70" style={{ color: S.muted }}>
          {t("landing.nav.pricing")}
        </Link>
        <span aria-hidden>·</span>
        <Link href="/privacy" prefetch={false} className="inline-flex min-h-11 items-center px-2 transition hover:opacity-70" style={{ color: S.muted }}>
          {t("landing.footer.privacy")}
        </Link>
        <span aria-hidden>·</span>
        <Link href="/terms" prefetch={false} className="inline-flex min-h-11 items-center px-2 transition hover:opacity-70" style={{ color: S.muted }}>
          {t("landing.footer.terms")}
        </Link>
        <span aria-hidden>·</span>
        {/* A plain anchor, not a `Link`: the destination is a fragment on
            another route, and the client router lands on the page without
            honouring the hash. The advert's traffic is the traffic whose
            pixel data this section is about, so the way to it is one tap
            from the screen they land on. */}
        <a href="/privacy#choices" className="inline-flex min-h-11 items-center px-2 transition hover:opacity-70" style={{ color: S.muted }}>
          {t("common.privacyChoices")}
        </a>
      </footer>
      {/* Only while there is nothing to lose. The pack a visitor builds here
          lives in this webview's localStorage (lib/pending-pack.ts) and
          nowhere else, so "open this in your browser" is an instruction that
          throws the pack away — shown next to a finished pack it was a trap
          dressed as help, and the visitors who took it were the ones who had
          just proved they wanted the product. So it precedes the pack: before
          the demo has run there is only a URL to carry across, and carrying it
          is a straight win. Last thing on the page, below the footer, because
          it must never compete with the button the advert paid for. Nothing in
          a real browser (see lib/webview.ts), and nothing for an account,
          which is already signed in wherever it signed in. Nor while a paste
          is stashed for signup (`draftStashed`): that draft is in this
          webview's storage too, and it is what a refusal's "Create a free
          account" carries. The real browser the strip opens has neither the
          draft nor a different IP to be refused from. */}
      {!hasPack && !accountId && !draftStashed && (
        <div className="relative mx-auto max-w-3xl px-4 sm:px-6 pb-8">
          <BrowserHint />
        </div>
      )}
    </div>
  );
}
