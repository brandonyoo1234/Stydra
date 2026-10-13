"use client";

import Link from "next/link";
import { useState, useEffect, useCallback, useRef, use, type ReactNode } from "react";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { readPlan, saveExamDate } from "@/lib/profile";
import { startPackLoad } from "@/lib/pack-load";
import { withSharedUser } from "@/lib/shared-user";
import { usePathname } from "next/navigation";
import { settleNavPrefetch, unsettleNavPrefetch, useNavPrefetch } from "@/lib/nav-prefetch";
import { PLAN_CARDS, PLAN_CHAT_QUOTA } from "@/lib/plan";
import { neverGenerated } from "@/lib/usage-month";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { logStudySession } from "@/lib/streak";
import { markFirstSessionDone } from "@/lib/install-boot";
import { saveCardRating } from "@/lib/card-progress";
import { useOutboxFlush } from "@/lib/use-outbox-flush";
import { kept } from "@/lib/rating-outbox";
import { trackFirstStudy } from "@/lib/first-study";
import { RatingFlourish } from "@/components/study-fx/RatingFlourish";
import { StreakBadge } from "@/components/study-fx/StreakBadge";
import { finishStreak, ratingRun, verdictFx, verdictRun } from "@/lib/study-fx";
import { readFinishStreak, type FinishStreakRead } from "@/lib/finish-streak";
import { builtCardCount, cardsLeft, changedColumns, dropBlankAdded, EDIT_CARD_CAP, EDIT_READ_MS, isRemoved, markAdded, removeCard, removedSlots, scrollForAddedCard, within } from "@/lib/pack-edit";
import { nextPressTaken, pressStamp } from "@/lib/next-press";
import { Confetti } from "@/components/Confetti";
import { finishCelebrates, NO_RUN, quietRun, runAfterPress, runEases, type PackRun } from "@/lib/study-finish";
import { gradeCard, getDaysUntilExam, examUrgency, pullInToCeiling, studyPlanDays, toEase, type Ease } from "@/lib/spaced-repetition";
import { useFocusOnArrival } from "@/lib/focus-on-arrival";
import { isShortcutBlocked, isSubmitEnter, ratingKey } from "@/lib/keyboard";
import { incrementReviewedToday } from "@/lib/daily";
import { dueCards, isStudyable, progressForCard, ratedCards, studyableCards, todayDeckFor, unseenCards, type QueuedCard } from "@/lib/review-queue";
import { studyPlanCards, STUDY_PLAN_CARDS } from "@/lib/card-context";
import { missedDeal } from "@/lib/quiz-missed";
import { forgetFinishedQuiz } from "@/lib/quiz-retake";
import { clearStudyPlan, readStudyPlan, saveStudyPlan } from "@/lib/study-plan-store";
import { isPlanDayHeading } from "@/lib/study-plan-text";
import { dayKey, localDateKey } from "@/lib/dates";
import { isReadFailure, isSessionOutage } from "@/lib/supabase-errors";
import { S } from "@/lib/theme-tokens";
import { PartialAnswer } from "@/components/PartialAnswer";
import { ExamPill } from "@/components/ExamPill";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { localeFromSearch, DEFAULT_LOCALE, shareLinkFor } from "@/lib/i18n/config";
import { readApi, apiErrorMessage, apiTextOr } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage } from "@/lib/user-error";
import { wroteNothing } from "@/lib/wrote";
import { newShareId, writeShareId } from "@/lib/share-link";
import { track } from "@/lib/pixel-boot";
import { cardsToCsv, downloadFile, exportFilename, CSV_BOM } from "@/lib/export";
import { inviteExpiryLine, readInvite, replaceInvite, revokeInvites } from "@/lib/pack-invite";
import { isArmed, pressConfirm, type Armed } from "@/lib/confirm-press";
import { membersBadge, membersPanel, parseMembers, type PackMember } from "@/lib/pack-members";
import { useSingleFlight } from "@/lib/single-flight";
import { dealOver, deckMilestone, deckProgress, deckTally, exitDecision, headerPosition, newDeal, onSecondLook, rateInDeal, recallMilestone, recallPassDone, type Deal } from "@/lib/study-deck";
import { VERDICTS, type Verdict } from "@/lib/grade-answer";
import { packIdFrom } from "@/lib/pack-id";
import { useSpeechRecognitionSupported } from "@/lib/speech-recognition";
import { scrollBehavior } from "@/lib/reduced-motion";
import { readExamIntent, saveExamIntent } from "@/lib/exam-intent";
import { openTypedTutor } from "@/lib/tutor-entry";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { useFullscreenDialog } from "@/lib/use-fullscreen-dialog";
import { useBackGuard, useBackGuardPop } from "@/lib/session-back-guard";
import { stripEmphasis } from "@/lib/markdown-inline";
import { proseLinesOf } from "@/lib/model-prose";
import { Icon } from "@/components/Icon";
import { PackEditBar } from "@/components/PackEditBar";
import { CheckoutLink } from "@/components/CheckoutLink";
import { YearlyAlt } from "@/components/YearlyAlt";
import { DISCOUNT_PERCENT } from "@/lib/checkout";
import { firstPaymentOf } from "@/lib/launch-price";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { SessionNextSteps } from "@/components/SessionNextSteps";
import { TopicStart } from "@/components/TopicStart";
import { useHeldBridge } from "@/lib/held-bridge";
import { SharePromptCard } from "@/components/SharePromptCard";
import { isSamplePackTitle, ownsPackBesides } from "@/lib/demo-packs/titles";
import { nextReview } from "@/lib/next-review";
import { useFunnelOnce } from "@/lib/use-funnel";
import { isAiOutageCode, useAiDown, useOfferVerdict } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { focusIsLost } from "@/lib/review-session";
import {
  coerceConcepts,
  coerceSteps,
  coerceStoredCards,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";

/**
 * Which offer this screen's prices are, on both halves of shown→checkout.
 *
 * /pack and /upload are the two highest-volume price surfaces on the site and
 * the only two that were sending both halves untagged — `recordCheckout` files
 * the click's `surface` in `refusalCode`, and `upgrade_shown` files the
 * impression's, so an untagged pair lands in the same bucket as every other
 * untagged row and neither number can be read back. The one string the two
 * halves share, for the same reason the other ten surfaces have one: see the
 * `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "pack_offer";

/**
 * The tint of this screen's pills and of the padlocked tiles for the cards Pro
 * would add: the same two values app/signed-in-home.tsx paints its locked
 * toolkit cards with, so a padlock means the same thing on both — this plan
 * does not get this. Which is why the tutor button's pill wears the tint and
 * never the padlock: see the pill.
 */
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * The one place this screen says Stydra costs money.
 *
 * /pack is the last screen of the funnel the ads pay for — app/claim/page.tsx
 * lands every claimed signup on `/pack/<id>` — and until now the only paid
 * affordance on it was a padlock pill on the voice tutor, which is a label and
 * not a link, and which in Instagram's webview is not even a button: there is
 * no speech recognition there, so app/pack/[id]/page.tsx renders a dead
 * `<span>` instead. (It was not even true. The tutor has been metered on free
 * rather than walled since 2026-09-07, and the pill now says how much of it
 * free comes with.) A student could study here for days without learning there
 * was a price at all, and the two surfaces built to tell them
 * (components/UpgradeNudge, components/LastFreePack) are both counting things
 * an account holding one claimed pack does not have.
 *
 * Every number in it comes out of a table. `{cards}` and `{free}` are
 * PLAN_CARDS from lib/plan.ts, and the price is the dictionary's own
 * `landing.pricing.pricePro` — the string tests/price-truth.test.ts checks
 * against PRICE_USD.pro in every one of the ten languages. Nothing is typed
 * here, and nothing is claimed here that the plan tables do not already say: no
 * deadline and no scarcity.
 *
 * The discount is the exception, and it is not a claim — it is what the form
 * this button opens has always charged. `firstPaymentOf` rewrites the same
 * price label down to the first payment, so the button states the number the
 * checkout will show and the trust block underneath states what the months
 * after it cost. Both sides come off PRICE_USD and DISCOUNT_PERCENT; the day
 * the code is retired, both fall back to the recurring price together.
 *
 * What it leads with is this pack, not the plan. The body used to open "Free is
 * 3 study packs a month" to a reader who had built one — the pack ceiling is
 * the one thing 34 of 37 pack-makers never reached, and the cards they can see
 * are missing from the deck in front of them are the thing they did. So the
 * offer is drawn off `cards`, the size of the pack being read:
 *
 *  - at the free cap (`cards === PLAN_CARDS.free`) the missing cards are drawn,
 *    padlocked, under the real ones, and the button says how many;
 *  - above it (`cards > PLAN_CARDS.free`) the pack was built at Pro size —
 *    the reverse trial's first pack, or one from before the cap — and the
 *    panel steps aside for one quiet line saying so: a deck this good should
 *    be studied, not sold against;
 *  - below it — a claimed /try demo, or notes too short to fill a deck — the
 *    same panel says what Pro would build from the same notes.
 *
 * Except on the ready-made sample (`sample`), where the size of the deck is
 * evidence of nothing. Its sixteen cards were written by us, not built by any
 * plan, so "this pack was built at Pro size" is false of it — and it tells a
 * student who has not yet made a single card the wrong thing about the packs
 * they will make. The padlocks would be the same claim drawn instead of said.
 * So the sample gets the plain panel whatever its size: what Pro builds, and
 * the price.
 *
 * `CheckoutLink` rather than an anchor of its own, for the reason that
 * component exists: it drops `target="_blank"` inside an in-app browser
 * (lib/use-in-app-browser.ts), and a new tab is where this funnel dies.
 *
 * `onSeen` is how the impression is counted. See the note over `offersUpgrade`.
 *
 * Not drawn while the AI is down (lib/use-ai-health.ts), in any of its three
 * shapes: each is a sentence about what Pro generates, and through an outage
 * the first Generate a new payer presses fails. It asks here, where the panel
 * is, so the page's own gate is untouched and a subscriber or a visitor to a
 * shared pack, who mount none, cost no request. Nothing is drawn until the
 * route has answered: a panel drawn first and taken back on a "down" was a
 * checkout link on screen for as long as the route took, and then the Study
 * Plan under it jumping up. That holds for an answer inside the patience
 * (OFFER_PATIENCE_MS); past it the panel is drawn on the guess, and taken back
 * if the answer is "down".
 *
 * So `onSeen` waits for more than the drawing does: for `counted`, the route
 * itself having said the offer stands (`offerVerdict`). It was tied to the
 * value that draws, and a panel drawn on the guess at 2.5 s with the reader
 * already at it wrote its `upgrade_shown`, and the 503 at 3 s took the panel
 * back and left the row. A panel that is not on screen is never counted, and
 * now neither is one the route has not answered for.
 */
function ProOffer({ userId, email, cards, sample = false, firstPackAhead = false, onSeen, className }: {
  userId: string | null;
  email: string | null;
  /**
   * How many cards this pack was built with — what the offer is about. Not the
   * deck's length: a card its owner added by hand was not built by any plan,
   * so the page passes `builtCards`.
   */
  cards: number;
  /** The pack is the ready-made sample — see `isSample` on the page. */
  sample?: boolean;
  /**
   * This account has never had a pack generated, so the next one is built at
   * Pro size for nothing — see `firstPackAhead` on the page. Absent means "not
   * known to be", which draws the panel exactly as before.
   */
  firstPackAhead?: boolean;
  /**
   * Called once, when this panel has actually been on screen. Must be stable
   * across renders (a `useCallback`), or the observer is torn down and rebuilt
   * on every one.
   */
  onSeen?: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  const price = t("landing.pricing.pricePro");
  // What a first payment actually settles at, or null with no code running.
  const first = firstPaymentOf("pro", price);
  const box = useRef<HTMLElement | null>(null);
  // Drawn on `clear`, counted on `counted`: the two part ways when the panel
  // is drawn on the patience running out, before the route has said anything.
  const { clear, counted } = useOfferVerdict(true);

  useEffect(() => {
    const el = box.current;
    if (!el || !onSeen || !counted) return;
    // No IntersectionObserver — an old browser, or a test renderer — counts on
    // mount instead of never: the fallback that over-counts is the one that
    // keeps the denominator a denominator.
    if (typeof IntersectionObserver === "undefined") {
      onSeen();
      return;
    }
    // A sliver at the very bottom edge is not "seen": the pack page is long,
    // and the last 80px of a phone screen is where a thumb is already
    // scrolling past. Threshold 0 rather than a fraction because the capped
    // panel — a padlocked tile for every card Pro would have added — can be
    // taller than the viewport, and a fraction of it may never be on screen at
    // once.
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      onSeen();
    }, { rootMargin: "0px 0px -80px 0px" });
    // `counted` can turn true with the panel already on screen and no scroll
    // to come. An observer reports where its target is as soon as it starts
    // observing, so the one built on that render is the one that counts it.
    io.observe(el);
    return () => io.disconnect();
  }, [onSeen, counted]);

  if (!clear) return null;

  // Bigger than Free builds, so it was built at Pro size — normally the
  // reverse trial's first pack. One line, muted, no panel: below "Start
  // studying" in weight, which is the whole point of putting it on a pack this
  // good. The sentence claims only what this is evidence of — the size of the
  // deck as it was built, without the cards its owner added since
  // (`builtCards`) — and not that it is anybody's first. On the sample it is
  // evidence of nothing, so the sample never takes this branch.
  if (!sample && cards > PLAN_CARDS.free) {
    return (
      <section ref={box} className={className ?? ""}>
        <p className="max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.muted }}>
          {t("pack.offer.proSizeLine", { free: PLAN_CARDS.free })}{" "}
          <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
            className="relative tap underline underline-offset-4" style={{ color: S.accent }}>
            {first ? t("pack.offer.ctaFirst", { first }) : t("pack.offer.cta", { price })}
          </CheckoutLink>
        </p>
        {/* The year, on a line of its own under the sentence that sells the
            month: the owner's call was to lead with it, and this screen sold
            the month alone. Nothing is drawn with no yearly variant set. A
            44px box of its own rather than a grown tap region, 8px under the
            link above so that link's region (6px) does not reach into it. */}
        <YearlyAlt surface={SURFACE} userId={userId} email={email}
          className="mt-2 flex min-h-11 w-fit items-center text-sm underline underline-offset-4" />
        {/* The short promise alone, not the full CheckoutTrust block. This
            branch is deliberately quiet — one muted line under a pack that is
            already good — and four lines of processor-and-tax small print
            below it would outweigh the "Start studying" it sits beneath. The
            refund is the sentence that answers the question the price raises;
            the rest is answered on /upgrade, one tap away. */}
        <p className="mt-2 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.prose }}>
          {t("upgrade.trustShort")}
        </p>
        {/* And, when the link above states a first payment, what the months
            after it cost. One line, not the block — but not nothing either:
            a button naming only the discounted price, over a branch with no
            trust block to carry the recurring one, would be the same surprise
            this change exists to remove, pointed the other way. Guarded by
            `first` rather than by DISCOUNT_PERCENT alone, so the sentence and
            the label it explains appear and disappear together. */}
        {first && (
          <p className="tnum mt-1.5 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.primary }}>
            {t("upgrade.discountThen", { percent: DISCOUNT_PERCENT, price })}
          </p>
        )}
      </section>
    );
  }

  // Exactly the free cap: the generator was told to stop there, so the cards
  // the same notes would have made on Pro are missing from this deck and can be
  // counted. Below the cap — a six-card demo, or thin notes — nothing was cut,
  // so nothing is drawn as cut. Nor on a sample trimmed to ten in the editor:
  // no generator stopped that deck anywhere.
  const capped = !sample && cards === PLAN_CARDS.free;
  const locked = PLAN_CARDS.pro - cards;
  // The next press builds a Pro-size pack free, so that press is the bright
  // button and the price steps down beside it. Selling 25 cards for a price to
  // somebody whose next pack is 25 cards for nothing is true and backwards. Never
  // on the sample: it is shown to readers with no account to be first on.
  const firstFree = firstPackAhead && !sample;

  return (
    <section ref={box} className={`rounded-xl p-5 sm:p-6 ${className ?? ""}`}
      style={{ background: "color-mix(in srgb, var(--primary) 8%, var(--bg))", border: `1px solid ${TINT_BORDER}` }}>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold" style={{ color: S.text }}>
        <Icon name="spark" size={16} aria-hidden style={{ color: S.primary }} />
        {capped ? t("pack.offer.capTitle", { free: PLAN_CARDS.free }) : t("pack.offer.title")}
      </h2>
      <p className="mt-1.5 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
        {t("pack.offer.body", { cards: PLAN_CARDS.pro, price })}
      </p>
      {firstFree && (
        <p className="mt-2 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
          {t("pack.offer.firstPackFree", { cards: PLAN_CARDS.pro })}
        </p>
      )}
      {/* The cards this pack didn't get, at the size they'd have been. Drawn
          from a count, not from a model call: nothing here was generated, and
          nothing here is hidden from the owner that we hold — the deck above is
          the whole pack. `aria-hidden` because they carry no content; the
          sentence above and the button below say the same thing in words. */}
      {capped && (
        <div aria-hidden className="mt-4 grid gap-2 sm:grid-cols-2">
          {Array.from({ length: locked }, (_, i) => (
            <div key={i} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5"
              style={{ background: TINT, border: `1px dashed ${TINT_BORDER}` }}>
              <Icon name="lock" size={14} weight={1.75} style={{ color: S.muted }} />
              <span className="h-1.5 flex-1 rounded-full" style={{ background: TINT_BORDER }} />
            </div>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        {/* The same door and label as the demo bridge further down: /upload,
            asking for the /try draft, which opens with the notes in the box
            when this browser still holds them and empty when it doesn't. */}
        {firstFree && (
          <Link href="/upload?draft=try"
            className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
            {t("pack.demoBridgeCta")}
          </Link>
        )}
        <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
          className={`${firstFree ? "btn-ghost" : "btn-glow"} inline-flex items-center justify-center px-5 py-2.5 text-sm`}>
          {/* The first payment on both labels. The capped one names the size
              Pro builds every pack at, next to the tiles showing what that
              size would have meant here, and not an unlock: paying adds
              nothing to this pack, it changes the next one. The price beside
              it is the one the checkout opens with, and the recurring price is
              in the trust block directly below. */}
          {capped
            ? (first ? t("pack.offer.capCtaFirst", { cards: PLAN_CARDS.pro, first }) : t("pack.offer.capCta", { cards: PLAN_CARDS.pro }))
            : (first ? t("pack.offer.ctaFirst", { first }) : t("pack.offer.cta", { price }))}
        </CheckoutLink>
        {/* The free row's own numbers, and the tier above this one, are on
            /upgrade. A reader who wants to compare before paying should not
            have to press the buy button to find the comparison. */}
        <Link href="/upgrade" className="relative tap text-sm underline underline-offset-4"
          style={{ color: S.accent }}>
          {t("pack.offer.compare")}
        </Link>
      </div>
      {/* The year, under the row and above the trust block — see the quiet
          branch above. Outside the row so a wrapped "Compare plans" is still
          the row's last line, and 8px clear of that link's tap region. */}
      <YearlyAlt surface={SURFACE} userId={userId} email={email}
        className="mt-2 flex min-h-11 w-fit items-center text-sm underline underline-offset-4" />
      {/* Directly under the button row, never under "Compare plans": the capped
          panel draws a padlocked tile per missing card and can already be
          taller than a phone screen, so anything below the fold is not on the
          page as far as the decision goes.

          This panel is drawn in five places on this screen and is what
          `offersUpgrade` counts as `upgrade_shown` for every free owner who
          opens a pack — the highest-volume price in the product, and until now
          the only one in the app with no refund promise beside it. The nudge,
          the quota refusal, the feature wall and the last-free-pack line have
          all carried CheckoutTrust since Wave 1; this was the surface that
          never got it. No new copy and no new keys: the same component, the
          same sentences. */}
      <CheckoutTrust className="mt-3" plan="pro" />
    </section>
  );
}



type Pack = {
  id: number;
  title: string;
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
  share_id: string | null;
  /** Read to decide whether this viewer owns the pack or was invited to it. */
  user_id: string;
};

type CardProgress = {
  card_index: number;
  /** null for a card with no readable rating — see `toEase`. */
  ease: Ease | null;
  review_count: number;
  next_review?: string;
};

/**
 * The colour and the word for each rating, written down once.
 *
 * Two places on this screen say "last rated", and they used to disagree about
 * a value that isn't one of the three. The one under a grid card built its key
 * with a template, and `translate` answers a key it can't find with the key
 * itself, so it would have printed "pack.whatever" where a rating goes; the one
 * in the fullscreen session fell off the end of its ternary and called the same
 * value "Hard". Neither can happen now that `toEase` narrows at the read, and a
 * table is how that stays true. The keys are literal so the i18n tests see them.
 */
const EASE_STYLE: Record<Ease, { color: string; key: string }> = {
  easy: { color: S.primary, key: "pack.easy" },
  medium: { color: "#F59E0B", key: "pack.medium" },
  hard: { color: "#F87171", key: "pack.hard" },
};

/**
 * A field the model wrote, drawn as words: a summary step, a concept, a card
 * face. Read-only draws only; an edit box keeps the stored value.
 *
 * These went into a `<p>` as stored, so "### The quadratic formula" was a
 * heading with three hashes on it, `**Complete the square**` kept its stars,
 * and three "- " lines with a table under them read as one sentence. See
 * lib/model-prose.ts for what a line loses and what it never does.
 *
 * One line is drawn as the bare string it always was, so a card with an
 * ordinary question is the same box it was measured as. More than one is a
 * block per line inside the caller's own paragraph: its type, colour and
 * alignment are the caller's, and nothing here adds a margin.
 */
function ModelProse({ text }: { text: unknown }) {
  const lines = proseLinesOf(text);
  if (lines.length <= 1) return <>{lines[0] ?? ""}</>;
  return <>{lines.map((line, i) => <span key={i} className="block">{line}</span>)}</>;
}

/* ── Inline flashcard (grid view) ─────────────────────────────── */
function FlashcardItem({
  question, answer, index, onRate, progress
}: Flashcard & {
  index: number;
  onRate: (index: number, ease: Ease) => void;
  progress?: CardProgress;
}) {
  const [flipped, setFlipped] = useState(false);
  const { t } = useI18n();
  const lastRated = progress?.ease ? EASE_STYLE[progress.ease] : null;
  /*
   * A card that has lost a side stays in this grid on purpose — this is where
   * it gets fixed, and it is why the Study and Recall buttons above are hidden
   * rather than the card being dropped. What it does not get is a rating,
   * because nothing downstream of one would count it: `isStudyable` is the line
   * the whole schedule stands on, and the three buttons under this card were
   * the only place in the app on the wrong side of it.
   *
   * Both claims go, not just the buttons. Pressing Hard on a half-card wrote a
   * `card_progress` row and printed "Last rated Hard" underneath — while the
   * stats line two sections down said 0 hard, the Weak spots button didn't
   * count it, the study-plan chart counted it as *unseen*, and the daily review
   * never offered it again. One screen, two answers, and the rating was gone
   * into the database where the student couldn't see it or take it back.
   */
  const ratable = isStudyable({ question, answer });
  return (
    <div className="flex flex-col gap-2">
      {/* Both faces stay mounted for the 3D flip, so without aria-hidden a
          screen reader reads the answer straight after the question and the
          card stops being a flashcard at all. */}
      <button type="button" onClick={() => setFlipped((p) => !p)} aria-expanded={flipped}
        className="w-full [perspective:1000px] text-left">
        {/* The same column, shrink and break as the study card's — a long
            unbroken answer here took the whole pack page sideways. */}
        <div className={`transition-transform duration-base ease-out relative grid min-h-48 w-full rounded-xl grid-cols-[minmax(0,1fr)] [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
          style={{ border: `1px solid ${S.border}` }}>
          <div aria-hidden={flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-6 [backface-visibility:hidden]"
            style={{ background: S.surface }}>
            <span className="label" style={{ color: S.primary }}>{t("pack.question")}</span>
            <p className="text-base font-medium leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={question} /></p>
            <span className="text-xs" style={{ color: S.muted }}>{t("pack.clickToReveal")}</span>
          </div>
          <div aria-hidden={!flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
            <span className="label" style={{ color: S.primary }}>{t("pack.answer")}</span>
            <p className="text-base leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={answer} /></p>
            {/* The invitation goes with the buttons it is inviting a press on.
                Left standing over a half-card it read "Rate how well you knew
                this" above nothing to press. */}
            {ratable && <span className="text-xs" style={{ color: S.muted }}>{t("pack.rateHowWell")}</span>}
          </div>
        </div>
      </button>
      {flipped && ratable && (
        <div className="flex gap-2">
          <button onClick={() => { onRate(index, "hard"); setFlipped(false); }}
            className="rounded-lg px-3 py-1.5 flex-1 text-xs font-semibold"
            style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171", color: "#F87171" }}>{t("pack.hard")}</button>
          <button onClick={() => { onRate(index, "medium"); setFlipped(false); }}
            className="rounded-lg px-3 py-1.5 flex-1 text-xs font-semibold"
            style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B", color: "#F59E0B" }}>{t("pack.medium")}</button>
          <button onClick={() => { onRate(index, "easy"); setFlipped(false); }}
            className="rounded-lg px-3 py-1.5 flex-1 text-xs font-semibold"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>{t("pack.easy")}</button>
        </div>
      )}
      {lastRated && !flipped && ratable && (
        <p className="text-xs text-center" style={{ color: S.muted }}>
          {t("pack.lastRated")}{" "}
          <span style={{ color: lastRated.color }}>{t(lastRated.key)}</span>
        </p>
      )}
    </div>
  );
}

/* ── Study Mode (full-screen overlay) ─────────────────────────── */
/** The widest count the finish's streak row is sized for. See ReviewSession's. */
const STREAK_ROOM = 888;

function StudyMode({
  flashcards: initialFlashcards,
  cardProgress: liveProgress,
  onRate,
  onExit,
  modeLabel,
  offer,
  bridge,
  bridgeAsksTopic,
  nextSteps,
  missedFromQuiz,
  quizHref,
  onRetake,
  streakFor,
  dayRecorded,
}: {
  flashcards: Flashcard[];
  /**
   * Whose streak the finished summary names, and whether today is known to be
   * on their record.
   *
   * This overlay is the first finish a new account sees (signup, onboarding,
   * upload, here) and it said how many cards were rated and nothing about the
   * day: the streak, which is most of why anyone comes back tomorrow, was on
   * the daily review's finish alone. `dayRecorded` is true only once a
   * rating's own write of the day has answered that it landed, so a day the
   * connection dropped is never called locked in: the line stays empty.
   */
  streakFor?: string | null;
  dayRecorded?: boolean;
  /**
   * This deal is the quiz's "Study the N cards you missed", and `quizHref` is
   * the quiz it came from.
   *
   * The student got here from a score, and the finish used to be the one any
   * session has: "Session complete", Study again, Done. Nothing said the
   * misses were the point, and the only way to find out whether they had
   * stuck was to go back to the pack and find the Quiz tab again. So the
   * finished summary names what was done and its first button is the retake.
   *
   * "Quiz misses fixed" is a claim, and a card rated Forgot is one that is
   * not fixed: with any Forgot the heading stays the plain one. The retake is
   * offered either way, since the quiz is how the student finds out.
   *
   * Study again goes in this mode only. Its place is the retake's, and the
   * same two cards a third time is not what a student who just rated them
   * wants next. A paused summary is untouched: Keep studying, as ever.
   */
  missedFromQuiz?: boolean;
  quizHref?: string;
  /**
   * Run on the press of that retake, before the overlay closes.
   *
   * The link alone is not a retake. The quiz keeps a finished run for a week
   * and redraws its results on every visit, so the button went back to the
   * score the student had just left, whose own first button deals the same
   * misses again. The page passes the one thing that makes the label true:
   * forgetting that finished run, as the quiz's own Retake does. See
   * lib/quiz-retake.ts.
   */
  onRetake?: () => void;
  /** Each card's progress as the page holds it now — see `rateInDeal`. */
  cardProgress: CardProgress[];
  /**
   * `from` is what the rating grades from when it is not the card's live
   * progress: a correction made with Prev grades from the card as this deal
   * found it. See lib/study-deck.ts.
   */
  onRate: (index: number, ease: Ease, from?: CardProgress | null) => void;
  onExit: () => void;
  modeLabel: string;
  /**
   * The return block — when this deck is next due, and the ways to be told
   * about it. Same node as the recall summary's; see components/SessionNextSteps.
   */
  nextSteps?: ReactNode;
  /**
   * The Pro offer, drawn under the study summary, or null when there is
   * nothing to sell this reader. Same node, same reasoning and the same one
   * counted impression as RecallMode's — see its docblock: this overlay is
   * `fixed inset-0 z-50` too, so the copy at the foot of the pack is behind an
   * opaque screen at the moment a student has just finished a session.
   *
   * Study is the session most students finish, and it was the one that ended
   * with two buttons and no statement that Stydra is a paid product.
   *
   * Never on the ready-made sample, which carries `bridge` instead.
   */
  offer?: ReactNode;
  /**
   * On the ready-made sample, the way to the student's own first pack — see
   * `summaryBridge` on the page. First under the buttons, and on the paused
   * panel as well as the finished one, which the price is not: it asks for
   * nothing but the next step.
   */
  bridge?: ReactNode;
  /**
   * `bridge` is the question — components/TopicStart — and not a button. It
   * is 104px where the button is 39, on a summary that already fills an 844px
   * Instagram view, and the return block under it ends on the in-app "Copy
   * link" that has to stay above the fold (see `inApp` in
   * components/SessionNextSteps). So while it is drawn the summary gives back
   * what it can spare: its 48px icon and the 12 under it, and 8 of the 32
   * above the bridge. The heading, the counts, the buttons and every word
   * stay. Measured at 320 wide, the tightest summary had no pixel to spare
   * before the question and has 2 with it.
   *
   * Read with `bridge` as the summary opens and held until it closes — see
   * lib/held-bridge.ts — so a change that lands while it is on screen moves
   * nothing on it.
   */
  bridgeAsksTopic?: boolean;
}) {
  const { t } = useI18n();
  // Snapshot the deck at mount — prevents cards disappearing mid-session
  // when the parent recomputes filtered arrays after a rating update.
  const [flashcards] = useState<Flashcard[]>(initialFlashcards);
  const [sessionProgress, setSessionProgress] = useState<CardProgress[]>(liveProgress);

  const [flipped, setFlipped] = useState(false);
  // One record of what this session has rated, where it stands and what it
  // still owes a second look. The bar, the count in the header, the three
  // numbers on the summary and the end of the session are all counted off
  // `rated` — see lib/study-deck.ts for what they used to say.
  const [deal, setDeal] = useState<Deal<CardProgress>>(newDeal);
  const { rated, current } = deal;

  const total = flashcards.length;
  // The lap after the pass: the cards rated Hard, each shown once more. It
  // goes one way — Prev would land on a card the lap is not asking about, and
  // a rating there would count as a look at the wrong card.
  const secondLook = onSecondLook(deal, total);

  const goNext = useCallback(() => {
    if (!secondLook && current < total - 1) { setDeal((d) => ({ ...d, current: d.current + 1 })); setFlipped(false); }
  }, [current, total, secondLook]);

  const goPrev = useCallback(() => {
    if (!secondLook && current > 0) { setDeal((d) => ({ ...d, current: d.current - 1 })); setFlipped(false); }
  }, [current, secondLook]);

  const deck = deckProgress(rated, total);

  // The history entry that makes the platform Back an Exit — the phone's back
  // button used to go straight past the paused summary below. See
  // lib/session-back-guard.ts.
  const backGuard = useBackGuard();

  // The burst the daily review ends on, owed here too: this is the first
  // session a new account has, and it used to end on a still icon. Raised only
  // by the rating that finishes the deal — see lib/study-finish.ts for why not
  // by Exit, and why not while a Hard card is still owed its second look.
  const [confetti, setConfetti] = useState(false);
  // "3 in a row" on the card, as /review has it: Got it and Easy carry the
  // run, Forgot ends it. Kept by card, because Prev can correct a rating here
  // and a correction is not another card known. See lib/study-finish.ts.
  const [run, setRun] = useState<PackRun>(NO_RUN);

  // When the last rating was pressed, on the clock presses are timed by. The
  // rating row and the Prev and Next row are the same strip of the screen:
  // the moment a rating lands the next card is face down, and where Forgot was
  // there is Prev and where Easy was there is Next. So the second tap of a
  // double tap on Easy pressed Next and a card was never shown, and on Forgot
  // it pressed Prev, back to the card just rated. Every click on the two rows
  // is noted on its way down (`notePress`), a rating keeps the time of its
  // own, and `holdSecondTap` asks lib/next-press.ts whether a click on the
  // Prev and Next row is that second tap. The arrow keys and a swipe are not
  // asked: nothing puts them under the finger that rated.
  const press = useRef(pressStamp());
  const ratedAt = useRef<number | null>(null);

  const handleRate = useCallback((ease: Ease) => {
    ratedAt.current = press.current.take();
    // The first card rated is the first thing a paused summary has to say, so
    // it is where Back starts meaning Exit. Pushed here, in the click or key
    // press that rated it — Chrome's Back skips a page that pushed an entry
    // without being touched — and never from an effect or the `setRated`
    // updater below, which run when React gets to them, not when the student
    // did something.
    if (deck.done === 0) backGuard.arm();
    // On to the next card still to rate, wrapping round, so a card skipped with
    // Next comes back instead of leaving the session at 9 / 10 on its last
    // card; then once more through the cards rated Hard; then, with nothing
    // left, it stays put and the summary takes over. And what the rating
    // grades from: a correction with Prev from the card as this deal found it,
    // everything else from its progress now. See `rateInDeal`.
    const { next, gradeFrom, secondLook: practice } = rateInDeal(deal, ease, total, liveProgress.find((p) => p.card_index === current));
    // A second look only moves the deal on. Its press is not saved and not
    // shown as the card's rating: an Easy here used to overwrite the Forgot
    // from a minute before, which took the card out of the mistake journal
    // and the weak spots and raised the pack's mastery. See lib/study-deck.ts.
    if (!practice) {
      onRate(current, ease, gradeFrom);
      // Keep session progress in sync so the "Last rated" label updates
      setSessionProgress((prev) => {
        const filtered = prev.filter((p) => p.card_index !== current);
        return [...filtered, { card_index: current, ease, review_count: 1 }];
      });
    }
    setDeal(next);
    setFlipped(false);
    setRun((r) => runAfterPress(r, { card: current, ease, secondLook: practice }));
    if (finishCelebrates({ wasOver: dealOver(deal, total), isOver: dealOver(next, total), rated: next.rated.size })) setConfetti(true);
  }, [current, total, onRate, deck.done, backGuard, deal, liveProgress]);

  // The time the browser put on the click, which is when the finger came
  // down: a main thread held up after a rating cannot make two quick taps
  // look far apart.
  const notePress = useCallback((e: React.MouseEvent) => {
    press.current.note(e);
  }, []);
  // The Prev and Next buttons, and only the buttons: a click that comes too
  // soon after a rating to be anything but its second tap stops here, before
  // either button hears of it.
  const holdSecondTap = useCallback((e: React.MouseEvent) => {
    if (!nextPressTaken(ratedAt.current, press.current.take())) e.stopPropagation();
  }, []);

  // Nothing left to rate and no second look owed, so the summary is what's on
  // screen — there is no card under it and no question the student has just
  // answered.
  const allDone = dealOver(deal, total);
  // Every card rated once: the pass is over, whatever second looks are still
  // owed. This is what the summary's words and the price follow, because it is
  // what the student did — "6/6 rated" is in the header above them. `allDone`
  // waits for the lap as well, so Exit on a second look drew "Paused" and "You
  // rated 6 of 6" over a deck with nothing left to rate, and took the offer —
  // the only price on a pack — away from somebody who had finished it.
  // `allDone` still decides what it is about: whether there is a card under
  // the summary to go back to.
  const passDone = deck.left === 0;

  // Exit used to unmount the overlay and draw nothing on the way out.
  //
  // That is the retention defect. SessionNextSteps — the only component in this
  // app that says the return day out loud — was rendered behind `allDone`, and
  // `allDone` means every card rated. The first pack is 25 cards. So a student
  // who rated ten and left had just written ten `next_review` dates into
  // Postgres and been told about none of them, and 25 of the first 37 accounts
  // built one pack and never came back.
  //
  // Now Exit shows the summary instead, once, and only if there is something to
  // summarise. Once is the important half: `pausedOnce` makes the second press
  // leave unconditionally, so Exit is never a button that doesn't exit.
  const [paused, setPaused] = useState(false);
  const pausedOnce = useRef(false);
  // The summary of a finished pass is owed once too, and separately: the pause
  // above used to spend the only flag, so a student who paused early, came
  // back, finished the pack and pressed Exit on a second look was let out with
  // no summary, no return day and no price. See `exitDecision`.
  const summaryOnce = useRef(false);
  // Closing from a button takes the Back guard down in the same click, so the
  // next Back doesn't land on this same pack and look like it did nothing.
  const leave = useCallback(() => {
    backGuard.release();
    onExit();
  }, [backGuard, onExit]);
  const exit = useCallback(() => {
    const decision = exitDecision({
      allDone, passDone, paused, done: deck.done,
      pausedOnce: pausedOnce.current, summaryShown: summaryOnce.current,
    });
    if (decision === "leave") { leave(); return; }
    if (decision === "pause") pausedOnce.current = true;
    else summaryOnce.current = true;
    setPaused(true);
  }, [allDone, passDone, paused, deck.done, leave]);
  // And the platform Back is this same `exit`, so it pauses wherever Exit
  // would. Nothing puts the guard back afterwards, so the Back after that
  // leaves the pack the way Back always did.
  useBackGuardPop(backGuard, exit);
  // Everything that exists because there is no card under the summary — the
  // focus move, the keyboard guard — follows the summary being on screen, not
  // the deck being finished. Those were the same condition until now.
  const showSummary = allDone || paused;
  // The bridge as it was when the summary opened — see lib/held-bridge.ts —
  // and the question drawn where the bridge is: on a summary with something
  // rated. See `bridgeAsksTopic`.
  const shown = useHeldBridge(showSummary, bridge, bridgeAsksTopic);
  const asking = shown.asks && deck.done > 0;

  const dialogRef = useFullscreenDialog<HTMLDivElement>(exit);

  // The rating the student just pressed is inside the block this summary
  // replaces, so focus fell to <body> at the end of every session. `rated`
  // starts empty, so `allDone` is false on the first render of any deck with a
  // card in it and this can only fire on the rating that finishes it — or, now,
  // on the press of Exit that pauses it.
  const doneRef = useFocusOnArrival<HTMLHeadingElement>(showSummary);

  // The card, focused after every rating, as /review does it
  // (components/ReviewSession.tsx). The rating that was pressed goes with its
  // row, so a student rating with Tab and Enter was left nowhere useful: on
  // <body>, outside a modal dialog, after Got it, and after Forgot and Easy
  // on Prev and Next, which React drew into the buttons the ratings had been
  // (the two rows have keys of their own now, below, so that cannot happen).
  // From Next, Space, the key the card advertises, pressed Next again: cards
  // went by unrated and nothing was read out.
  //
  // Keyed on the deal and not on `current`: a deck's only card rated Forgot
  // comes back for its second look as the same position, and Study again
  // starts a new deal on the card the last one ended on. Not on mount (the
  // dialog takes focus as it opens) and not while the summary is up, whose
  // heading has it. Back from a pause counts: Keep studying went with the
  // summary. Only when nothing else holds focus (`focusIsLost`), so Exit, the
  // tutor's field and a Next the student pressed themselves keep it, and
  // without scrolling: the card is where the last one was. Nothing is added
  // to say it; the card's name is its question.
  const cardRef = useRef<HTMLButtonElement>(null);
  const focusedFor = useRef({ deal, showSummary });
  useEffect(() => {
    const was = focusedFor.current;
    if (was.deal === deal && was.showSummary === showSummary) return;
    focusedFor.current = { deal, showSummary };
    if (showSummary) return;
    if (focusIsLost(document.activeElement, document.body)) cardRef.current?.focus({ preventScroll: true });
  }, [deal, showSummary]);
  // And when the card turns over with focus nowhere, which is what a press of
  // Space leaves after a click on the page behind the card's column: the
  // answer face is the card's name now, and the three ratings are the next
  // tab stops. A press on the card itself already holds focus there.
  useEffect(() => {
    if (!flipped) return;
    if (focusIsLost(document.activeElement, document.body)) cardRef.current?.focus({ preventScroll: true });
  }, [flipped]);

  // The streak line under the finished summary's sub-heading. Its room is
  // there whenever the finish is (`streakRoom`), so the sentence arrives into
  // a row that was already as tall as it; the paused panel has neither.
  //
  // Read once, when the summary is up and the day is known recorded, as
  // components/ReviewSession.tsx does. `undefined` is "not answered yet" and
  // draws nothing. `null` is a read that failed: the day is on record all the
  // same, so that says the sentence without a number (`finishStreak`).
  const streakRoom = showSummary && passDone && deck.done > 0 && !!streakFor;
  const streakDue = streakRoom && dayRecorded === true;
  const [streak, setStreak] = useState<FinishStreakRead | null | undefined>(undefined);
  const streakAsked = useRef(false);
  useEffect(() => {
    if (!streakDue || !streakFor || streakAsked.current) return;
    streakAsked.current = true;
    void readFinishStreak(supabase, streakFor).then(setStreak);
  }, [streakDue, streakFor]);
  const streakLine = finishStreak(
    { known: streakDue && streak !== undefined, recorded: true },
    streak?.streak ?? null,
    streak?.returning ?? false,
  );

  useEffect(() => {
    // The shortcuts belong to the card, and on the summary there isn't one.
    // Left listening, Space turned an invisible card over and a digit then
    // re-rated the last card of the session — a real write to card_progress,
    // against a card the student never saw again, from a screen that says the
    // session is over. components/ReviewSession.tsx guards its own listener
    // the same way; this one was the copy that didn't.
    if (showSummary) return;
    function handleKey(e: KeyboardEvent) {
      // The AI tutor sits on top of this overlay on every route. Without this
      // guard, Space never reaches its chat box (we preventDefault it) and the
      // digits in a typed question rate the card behind it as hard/medium/easy.
      if (isShortcutBlocked(e)) return;
      if (e.code === "Space") { e.preventDefault(); setFlipped((f) => !f); return; }
      if (e.code === "ArrowRight") { goNext(); return; }
      if (e.code === "ArrowLeft") { goPrev(); return; }
      // Quick-rate with number keys once the answer is showing — power-user flow
      const rating = flipped ? ratingKey(e) : null;
      if (rating) handleRate(rating);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [goNext, goPrev, handleRate, flipped, showSummary]);

  function restart() {
    // A new run has rated nothing yet, so there is nothing for Back to stop on
    // until its own first card pushes a guard of its own.
    backGuard.release();
    // A new deal, so a correction in it grades from the cards as they stand
    // now — after the last run's ratings, not before them.
    setDeal(newDeal());
    setFlipped(false);
    setPaused(false);
    // A new pass, and its summary is owed when it is finished.
    summaryOnce.current = false;
    // The burst belongs to the pass that ended. Left up, its canvas fell over
    // the new pass's first card for the three seconds it had left.
    setConfetti(false);
    // And a new pass has no card known in a row yet.
    setRun(NO_RUN);
  }

  const card = flashcards[current];
  // Guard: if somehow current is out of range, don't crash
  if (!card) return null;
  const progress = sessionProgress.find((p) => p.card_index === current);
  const lastRated = progress?.ease ? EASE_STYLE[progress.ease] : null;
  const tally = deckTally(rated);
  // The quiz to go back to, once the pass over its misses is done; null in
  // every other session and on a paused one. See `missedFromQuiz`.
  const retake = missedFromQuiz && quizHref && passDone ? quizHref : null;
  // The quiz as the next press, after a pass with no Forgot in it: the run the
  // summary calls perfect. "Study again" was the only way forward from there,
  // over the cards the student had just said they knew. Null without a quiz to
  // go to (weak spots and the due deal pass none), and on the pass over a
  // quiz's misses, which ends on its own retake above.
  const perfect = passDone && tally.hard === 0;
  const quizNext = perfect && quizHref && !missedFromQuiz ? quizHref : null;
  // What the header says in place of the count. Not on the summary.
  const milestone = showSummary ? null : deckMilestone({ done: deck.done, total });

  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={modeLabel}
      className="fixed inset-0 z-50 flex flex-col font-sans" style={{ background: S.bg }}>
      {/* A fixed canvas that takes no taps and no room: nothing under it moves,
          and the offer's links stay pressable through it. */}
      <Confetti fire={confetti} onDone={() => setConfetti(false)} />
      {/* Three things on one row of a 320px phone, in ten languages. The row
          used to have no gap and nothing that could give, so French's
          "← Quitter" broke onto two lines against a mode label touching it
          and a count wrapped to two lines on the other side. Now the gap is
          the row's own, Exit and the right-hand slot keep their one line and
          their width, and the middle is the part that gives: it may wrap,
          centred, and nothing else moves when it does. Exit is a little
          narrower on a phone to pay for the gap. */}
      <div className="flex items-center justify-between gap-3 px-6 py-4" style={{ borderBottom: `1px solid ${S.border}` }}>
        <button onClick={exit} className="btn-ghost shrink-0 whitespace-nowrap px-3 py-2 text-sm sm:px-4">{t("pack.exit")}</button>
        <div className="flex min-w-0 flex-col items-center text-center">
          <span className="text-xs font-medium" style={{ color: S.primary }}>{modeLabel}</span>
          {/* On the summary the deck is behind the student: the last card
              on screen was a second look from the middle of it, and "4 / 6"
              over "6/6 rated" reads as a session that stopped early. And
              not only when the lap is finished: Exit on a second look draws
              the same "Session complete". See `headerPosition`. */}
          <span className="text-sm font-medium" style={{ color: S.muted }}>{headerPosition({ summaryShown: showSummary, passDone, current, total })} / {total}</span>
        </div>
        {/* The count, or one of the two places in a pass worth saying: half
            the deck rated, and one card left. See `deckMilestone`.

            The three lines are different widths in every language, and this
            row is `justify-between`, so its middle block sits wherever the
            widths either side leave it: a slot that changed width moved the
            mode label and "7 / 12" sideways mid-session. So all three are laid
            in one grid cell, two of them drawn invisible, and the cell is as
            wide and as tall as the longest whatever it reads. `tnum` for the
            same reason: "10/12" and "11/12" are one width. The count's own
            sizer is the full deck, its longest, and the two lines' sizers are
            the weight the lines are drawn in: measured at the regular weight,
            "Halfway there" in medium was 2 px wider than the room kept for it.

            The line rises in (`study-fx-reveal`, inside the reduced-motion
            query like the rest of this overlay's motion); the count it
            replaces does not, so the header is still on every other card. On
            the summary there is no card to be the last one, and the count is
            what the words under it are about. */}
        <span className="tnum grid justify-items-end text-right text-xs shrink-0 whitespace-nowrap" style={{ color: S.muted }}>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1">{t("pack.rated", { done: total, total })}</span>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-medium">{t("pack.halfway")}</span>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-medium">{t("pack.lastCard")}</span>
          {milestone ? (
            <span key={milestone} className="study-fx-reveal col-start-1 row-start-1 font-medium" style={{ color: S.primary }}>
              {milestone === "halfway" ? t("pack.halfway") : t("pack.lastCard")}
            </span>
          ) : (
            <span className="col-start-1 row-start-1">{t("pack.rated", { done: deck.done, total })}</span>
          )}
        </span>
      </div>

      {/* The same feedback a rating gets on /review (components/study-fx):
          the bar eases to its new width, Got it and Easy each float a mark off
          its tip, the next card rises in and the ratings give under a thumb.
          Forgot floats nothing. All of it is CSS inside the reduced-motion
          query and none of it is waited on. `study-fx-under` because the
          header sits right on this bar: over it, the mark covered "Exit". */}
      <div className="study-fx-under relative h-1 w-full" style={{ background: S.border }}>
        <div className="study-fx-fill h-full"
          style={{ width: `${deck.percent}%`, background: S.primary }} />
        <RatingFlourish rated={deck.done} easy={tally.easy} hard={tally.hard} at={deck.percent} />
      </div>

      {/*
        Scrolls, and centres the safe way — both halves of that are load-bearing.

        `flex-1` on its own leaves this box at `min-height: auto`, so content
        taller than the overlay grows past the bottom of a `fixed inset-0`
        parent, which is not part of the document's scrollable area: there is
        nothing left to scroll. On a 375x600 in-app webview the summary's tally
        and its two buttons fit and SessionNextSteps does not — its push opt-in
        and install hint are drawn off the bottom — and for a free owner
        finishing a ten-card pack the entire ProOffer goes with them, checkout
        button included. That is the screen 25 of the first 37 accounts were
        last on. `overflow-y-auto` is what takes the automatic minimum size to
        0, which is the whole fix.

        `justify-center-safe` is the other half. Plain `justify-center` on an
        overflowing column pushes content off the TOP as well, and `scrollTop`
        cannot go negative — 39px of a session summary measured unreachable in
        Chromium that way, which is the same defect wearing a scrollbar. `safe`
        aligns to the start as soon as the content stops fitting; a browser that
        doesn't know the keyword drops the declaration and top-aligns, which is
        the same answer.
      */}
      <div className="flex flex-1 flex-col items-center justify-center-safe px-4 sm:px-6 gap-5 sm:gap-6 overflow-y-auto">
        {showSummary ? (
          /* ── Session summary: finished, or paused on the way out ── */
          <div className="w-full max-w-md text-center" >
            {!asking && <Icon name={passDone ? "burst" : "clock"} size={48} weight={1.3} className="study-fx-land mx-auto mb-3" style={{ color: S.primary }} />}
            <h2 ref={doneRef} tabIndex={-1} className="font-display text-2xl font-semibold" style={{ color: S.text }}>
              {/* The pass over a quiz's misses says so, unless one of them was
                  rated Forgot: that card is not fixed. Every other session
                  keeps the heading it had. */}
              {retake && tally.hard === 0 ? t("pack.missedFixed") : (
                <>{passDone ? t("pack.sessionComplete") : t("pack.sessionPaused")}</>
              )}
            </h2>
            <p className="mt-2 text-sm" style={{ color: S.prose }}>
              {retake ? t("pack.missedFixedSub", { count: total }) : (
                <>{passDone ? t("pack.reviewedAll", { total }) : t("pack.ratedSoFar", { done: deck.done, total })}</>
              )}
            </p>
            {/* The day counted, said where the first session ends. The three
                sizers are every sentence the row can hold, stacked in one grid
                cell and invisible, so the row is its full height from the
                summary's first frame and the count lands without moving the
                tally under it. Nothing is drawn until the day's write has
                answered and the read of the study days has too. */}
            {streakRoom && (
              <p data-streak-line className="mt-1 grid text-sm" style={{ color: S.primary }}>
                <span aria-hidden className="invisible col-start-1 row-start-1">{t("review.streakSafe")}</span>
                <span aria-hidden className="invisible col-start-1 row-start-1">{t("review.streakDays", { count: STREAK_ROOM })}</span>
                <span aria-hidden className="invisible col-start-1 row-start-1">{t("review.streakBack")}</span>
                {streakLine.line === "days" ? (
                  <span key="days" data-streak-said className="col-start-1 row-start-1">{t("review.streakDays", { count: streakLine.count })}</span>
                ) : streakLine.line === "back" ? (
                  <span key="back" data-streak-said className="col-start-1 row-start-1">{t("review.streakBack")}</span>
                ) : streakLine.line === "safe" ? (
                  <span key="safe" data-streak-said className="col-start-1 row-start-1">{t("review.streakSafe")}</span>
                ) : null}
              </p>
            )}
            <div className="rows mt-6 text-left" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.easy")}</span>
                <span className="mono tnum text-sm" style={{ color: S.primary }}>{tally.easy}</span>
              </div>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.medium")}</span>
                <span className="mono tnum text-sm" style={{ color: "#F59E0B" }}>{tally.medium}</span>
              </div>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.hard")}</span>
                <span className="mono tnum text-sm" style={{ color: "#F87171" }}>{tally.hard}</span>
              </div>
            </div>
            {/* The misses, and only those. The middle button reads "Got it" —
                a success — and this line counted it with Forgot, so ten cards
                all answered "Got it" drew "Got it 10 / Forgot 0" directly over
                "10 cards to focus on next": the whole deck handed back to a
                student who had just recalled all of it, as the last word of
                their first session. */}
            {tally.hard > 0 ? (
              <p className="mt-5 text-sm" style={{ color: S.muted }}>
                {t("pack.focusNext", { count: tally.hard })}
              </p>
            ) : passDone ? (
              <p className="mt-5 text-sm font-medium" style={{ color: S.primary }}>{t("pack.perfectRun")}</p>
            ) : null}
            {/* "Perfect run" belongs to a finished deck. Ten easy cards out of
                twenty-five is not a perfect run, it is a tenth of one, so the
                paused panel says nothing rather than something congratulatory
                and false. */}
            {/* Where Done goes, and why the two panels disagree about it.
                Closing to the pack page is closing to a list of cards. `/` is
                the only screen in the app that says tomorrow is different —
                the due hero counts the cards waiting, and with nothing due it
                says so in words — and the first session never reaches it:
                signup lands on /onboarding, onboarding pushes /upload, and the
                upload banner links straight into this pack.

                So the paused panel's Done goes there and says so in its label,
                because a button that navigates without announcing it is a
                button that lost somebody's place. The finished panel's does
                not: that student earned "Study again" and the return date
                under it, and bouncing them off the pack would take away the
                screen they chose. `onExit` still runs on the way out — `/`
                loads its own bundle behind a spinner, and an overlay sitting
                there looking untapped reads as a dead button.

                And the first button is "Keep studying", never "Study again":
                nothing has ended, and it returns to the card they were on with
                the session's ratings intact, which `restart` would throw
                away. That holds for a second look still owed too: the first
                button goes back to it, and only a deal with nothing left
                offers a new one.

                The second button follows the pass instead. With every card
                rated the student has finished the pack, and gets the finished
                panel's Done.

                The finished Done is `leave`, which steps off the Back guard.
                The paused one is a link, and must not: it is already
                navigating, and a `history.back()` in the same click races that
                push to `/` over where the student lands. Its guard stays
                behind `/` as one extra entry for this pack — see
                lib/session-back-guard.ts. */}
            {allDone && retake ? (
              // The finished pass over a quiz's misses has a row of its own:
              // the quiz first, in Study again's place, and Done beside it.
              // The row below is every other session's and is not touched.
              //
              // A link, like the paused Done below and for its reasons: it is
              // already navigating, so it closes the overlay with `onExit`
              // (after `onRetake`, which is what makes the quiz open on a new
              // one rather than on the results this pass came from)
              // and leaves the Back guard alone. `min-h-11` because an anchor
              // has no button's box, so a long label is still a 44 px press.
              <div className="mt-7 flex justify-center gap-3">
                <Link href={retake} onClick={() => { onRetake?.(); onExit(); }} prefetch={false}
                  className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-center text-sm">{t("pack.retakeQuiz")}</Link>
                <button onClick={leave}
                  className="btn-ghost px-5 py-2.5 text-sm">{t("pack.done")}</button>
              </div>
            ) : quizNext ? (
              // A perfect pass has a row of its own too: the quiz first, then
              // Study again as one of the two quiet buttons, then Done. The
              // quiz is the same material asked a different way, it is free,
              // and it ends on a score to beat; the cards just rated Got it
              // and Easy a second time are none of those.
              //
              // The same link as the retake above, for its reasons: it is
              // navigating, so it closes the overlay with `onExit` and leaves
              // the Back guard alone, and `onRetake` runs first so that a quiz
              // finished last week opens ready for a new one and not on that
              // old score. `flex-wrap`: three buttons are wider than a 320 px
              // screen in most languages, and the quiz takes the first line.
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <Link href={quizNext} onClick={() => { onRetake?.(); onExit(); }} prefetch={false}
                  className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-center text-sm">{t("pack.quizNext")}</Link>
                <button onClick={restart}
                  className="btn-ghost px-5 py-2.5 text-sm">{t("pack.studyAgain")}</button>
                <button onClick={leave}
                  className="btn-ghost px-5 py-2.5 text-sm">{t("pack.done")}</button>
              </div>
            ) : (
            <div className="mt-7 flex gap-3 justify-center">
              {allDone ? (
                <button onClick={restart}
                  className="btn-glow px-5 py-2.5 text-sm">{t("pack.studyAgain")}</button>
              ) : (
                <button onClick={() => { setPaused(false); setRun(quietRun); }}
                  className="btn-glow px-5 py-2.5 text-sm">{t("pack.keepStudying")}</button>
              )}
              {passDone ? (
                <button onClick={leave}
                  className="btn-ghost px-5 py-2.5 text-sm">{t("pack.done")}</button>
              ) : (
                // prefetch={false}: by default `/` — the landing page's route
                // and code — was fetched the moment this panel drew, on the
                // student's data, when a pause mostly ends in "Keep studying".
                // The tap itself already waits behind `onExit`'s spinner.
                <Link href="/" onClick={onExit} prefetch={false}
                  className="btn-ghost px-5 py-2.5 text-sm">{t("pack.doneSeeToday")}</Link>
              )}
            </div>
            )}
            {/* The sample's way to their own pack, first — see `bridge`. */}
            {shown.node && deck.done > 0 && <div className={asking ? "mt-6" : "mt-8"}>{shown.node}</div>}
            {/* Between the buttons and the price: the student has just rated
                cards, so this is the moment the schedule they made is real and
                the moment to hand them a way of hearing about it. Only after a
                session that rated something — a deck nobody answered has
                scheduled nothing, so the block would be an empty promise and a
                date field. */}
            {nextSteps && deck.done > 0 && <div className="mt-8">{nextSteps}</div>}
            {/* Under the two study buttons, never over them — the same order
                the recall summary draws them in, and for the same reason: a
                reader who wants another round should reach that before they
                reach a price. Only after a session that rated something; a
                deck nobody answered is not a session to sell off the back of. */}
            {/* `passDone`, not `showSummary`: a price in front of somebody who
                just quit ten cards in reads as the app noticing they stopped
                and asking for money. The return date is welcome there; the
                offer is not. And not `allDone`: skipping the second look of a
                card already rated is not quitting the pack. */}
            {offer && passDone && deck.done > 0 && (
              <div className="mt-8 text-left">{offer}</div>
            )}
          </div>
        ) : (
          <>
            {/* The card, and "3 in a row" on its top edge. On /review the badge
                sits inside the card's corner; here that corner is where
                "Second look" is written on both faces, so it rides the border
                above it and covers no word. It is beside the button, not in
                it: the card's name stays its question, and the badge does not
                turn over with the card. The anchor has no height and is out
                of the flow, so the badge arriving moves nothing.

                `mt-4` is the room that ride needs. The badge stands 12 px
                above the card's edge and swells 2 px more as it bumps, and
                this column scrolls: once a long answer stops fitting, the
                safe centring above puts the card's edge on the scroller's
                own, where `scrollTop` cannot go under 0 — so the top half of
                "3 in a row" was cut off under the progress bar, on any card
                on a phone held sideways. A margin, not padding on the
                column, so the summary keeps the top it has. */}
            <div className="relative mt-4 flex w-full max-w-xl">
            <button ref={cardRef} key={current} type="button" onClick={() => setFlipped((f) => !f)} aria-expanded={flipped}
              className="study-fx-card-in w-full max-w-xl [perspective:1200px] text-left">
              {/* One column no wider than the card, faces that may shrink
                  to it and words that break inside it: a 200-character URL
                  used to size the column to itself and push the card off a
                  phone's edge. */}
              <div className={`transition-transform duration-base ease-out relative grid min-h-56 w-full rounded-xl sm:min-h-72 grid-cols-[minmax(0,1fr)] [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
                style={{ border: `1px solid ${S.border}` }}>
                <div aria-hidden={flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-5 sm:p-8 [backface-visibility:hidden]"
                  style={{ background: S.surface }}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="label" style={{ color: S.primary }}>{t("pack.question")}</span>
                    {secondLook && <span className="label" style={{ color: "#F87171" }}>{t("pack.secondLook")}</span>}
                  </span>
                  <p className="text-base sm:text-xl font-medium leading-relaxed text-center wrap-anywhere" style={{ color: S.text }}><ModelProse text={card.question} /></p>
                  <span className="text-xs text-center" style={{ color: S.muted }}>{t("pack.tapToFlip")}</span>
                </div>
                <div aria-hidden={!flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-5 sm:p-8 [backface-visibility:hidden] [transform:rotateY(180deg)]"
                  style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="label" style={{ color: S.primary }}>{t("pack.answer")}</span>
                    {secondLook && <span className="label" style={{ color: "#F87171" }}>{t("pack.secondLook")}</span>}
                  </span>
                  <p className="text-base sm:text-xl leading-relaxed text-center wrap-anywhere" style={{ color: S.text }}><ModelProse text={card.answer} /></p>
                  <span className="text-xs text-center" style={{ color: S.muted }}>{t("pack.rateHowWell")}</span>
                </div>
              </div>
            </button>
            <span data-run-anchor className="pointer-events-none absolute inset-x-0 -top-7 h-0">
              <StreakBadge run={ratingRun(runEases(run))} live={run.live} labelKey="review.inARow" />
            </span>
            </div>

            {/* `contents`: no box of its own, so both rows sit in the column
                as they did. It is here to hear every click on them first. */}
            <div className="contents" onClickCapture={notePress}>
            {flipped ? (
              // The numerals are the keyboard shortcut for each rating, and
              // they used to wear `opacity-50` to sit behind the word. Smaller
              // type is enough of a step down; the opacity took a 12px glyph on
              // a tinted pill to 2.2:1 and made the shortcut unreadable to
              // exactly the person who would use it.
              //
              // They are also not part of the label. Inside the button they
              // were read as "Hard 1" — a rating that sounds like it has a
              // value attached, on the one control a card is answered with.
              // aria-keyshortcuts is where a shortcut belongs, and it says the
              // same thing to the student who can't see the glyph.
              //
              // `key-hint` draws them only where there is a keyboard to press
              // them on, and `tap-y` grows each button's tap to 52px up and
              // down without reaching into the 8px between them, where the
              // neighbour painted later would take it (globals.css says both).
              //
              // `min-h-11` is the row's height when the card is face up: Prev
              // and Next are 44 px and these were 42, so the card above moved
              // a pixel on every flip.
              //
              // `key`: this row and the Prev and Next row are both a <div> of
              // buttons in one slot, so without keys React kept the nodes and
              // a rating pressed from the keyboard handed its focus to
              // whatever was drawn into its button: Forgot to Prev, Easy to
              // Next. Two keys make them two rows, the pressed rating goes,
              // and the card takes the focus it left (see `cardRef`).
              <div key="ratings" className="study-fx-ratings flex gap-2 sm:gap-3 w-full max-w-xl">
                <button onClick={() => handleRate("hard")} aria-keyshortcuts="1"
                  className="relative tap tap-y min-h-11 rounded-lg px-5 py-2.5 flex-1 text-sm font-semibold"
                  style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171", color: "#F87171" }}>{t("pack.hard")} <span className="key-hint text-xs" aria-hidden>1</span></button>
                <button onClick={() => handleRate("medium")} aria-keyshortcuts="2"
                  className="relative tap tap-y min-h-11 rounded-lg px-5 py-2.5 flex-1 text-sm font-semibold"
                  style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B", color: "#F59E0B" }}>{t("pack.medium")} <span className="key-hint text-xs" aria-hidden>2</span></button>
                <button onClick={() => handleRate("easy")} aria-keyshortcuts="3"
                  className="relative tap tap-y min-h-11 rounded-lg px-5 py-2.5 flex-1 text-sm font-semibold"
                  style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>{t("pack.easy")} <span className="key-hint text-xs" aria-hidden>3</span></button>
              </div>
            ) : (
              <div key="nav" className="flex items-center gap-6 w-full max-w-xl justify-between" onClickCapture={holdSecondTap}>
                <button onClick={goPrev} disabled={secondLook || current === 0}
                  className="relative tap btn-ghost px-5 py-2.5 text-sm disabled:opacity-30">{t("pack.prev")}</button>
                {lastRated && (
                  <span className="text-xs" style={{ color: S.muted }}>
                    {t("pack.last")} <span style={{ color: lastRated.color }}>{t(lastRated.key)}</span>
                  </span>
                )}
                <button onClick={goNext} disabled={secondLook || current === total - 1}
                  className="relative tap btn-ghost px-5 py-2.5 text-sm disabled:opacity-30">{t("pack.nextArrow")}</button>
              </div>
            )}
            </div>

            <p className="key-hint text-xs text-center" style={{ color: S.muted }}>
              {flipped ? t("pack.rateKeys") : t("pack.navKeys")}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Recall Mode (free-recall typing + AI grading) ────────────── */

/**
 * The result panel when nothing graded the answer.
 *
 * `label: null` is the whole point of it. The panel still carries the feedback
 * and the model answer — the student needs both — but no badge, because a badge
 * is a verdict and there isn't one. What this replaced was amber "Almost there
 * ≈" sitting directly above a sentence explaining that nobody had read the
 * answer, on every timeout and every 500.
 */
const UNGRADED = { color: S.muted, label: null, icon: null, tint: S.surface, border: S.border };

function RecallMode({
  flashcards: initialFlashcards,
  onRate,
  onExit,
  offer,
  bridge,
  bridgeAsksTopic,
  nextSteps,
}: {
  flashcards: Flashcard[];
  onRate: (index: number, ease: Ease) => void;
  onExit: () => void;
  /**
   * The return block — when this deck is next due, and the ways to be told
   * about it. Same node as the study summary's; see components/SessionNextSteps.
   */
  nextSteps?: ReactNode;
  /**
   * The Pro offer, drawn under the recall summary, or null when there is
   * nothing to sell this reader — a paid plan, or somebody else's pack.
   *
   * Passed in as a node rather than decided here, so this overlay keeps
   * knowing nothing about plans or checkouts. It has to be *inside* this
   * component: the whole thing is `fixed inset-0 z-50`, so an offer rendered
   * on the page underneath is behind an opaque overlay at the one moment it
   * would land — the moment a student has just been marked on answers they
   * typed from memory, which is the thing this product does that a flashcard
   * app does not.
   *
   * Never on the ready-made sample, which carries `bridge` instead.
   */
  offer?: ReactNode;
  /** The sample's way to their own first pack — the study summary's `bridge`. */
  bridge?: ReactNode;
  /** `bridge` is the question, so the summary makes room — StudyMode's `bridgeAsksTopic`. */
  bridgeAsksTopic?: boolean;
}) {
  const { locale, t } = useI18n();
  // Snapshot the deck at mount so index ↔ card_index stays stable for onRate.
  const leaveSignal = useLeaveSignal();
  const [flashcards] = useState<Flashcard[]>(initialFlashcards);
  const [current, setCurrent] = useState(0);
  const [answer, setAnswer] = useState("");
  const [grading, setGrading] = useState(false);
  // `verdict: null` is an answer that was never graded — the auto-grader stood
  // aside. It is not a verdict and must not be spent like one; see `record`.
  const [result, setResult] = useState<{ verdict: Verdict | null; feedback: string; outage?: boolean } | null>(null);
  // "This is on our side", under an answer the grader never saw because the
  // AI did not answer us. Health is asked only then: a session that grades
  // costs no request, and a refusal that is the student's own (a quota, a
  // long answer) is not an outage.
  const aiDown = useAiDown(result?.outage === true);
  const [tally, setTally] = useState({ correct: 0, partial: 0, incorrect: 0 });
  // The cards settled so far, in order: the verdict each got, or null for one
  // nothing graded and the student walked past. What "3 in a row" is counted
  // over (`verdictRun`); the tally cannot say which answers were neighbours.
  const [marks, setMarks] = useState<(Verdict | null)[]>([]);
  // False from "Keep studying" until the next verdict: the badge comes back
  // with the card, still true, and has no press of this moment to act out.
  const [runLive, setRunLive] = useState(true);
  const [done, setDone] = useState(false);
  // The study overlay's burst, on the Next that finishes the deck — see
  // lib/study-finish.ts. Not on Exit, which draws this summary too.
  const [confetti, setConfetti] = useState(false);

  // Answered at all — the same count the summary already gates `nextSteps` and
  // the offer on, and the only thing that makes a paused panel worth drawing.
  const answered = tally.correct + tally.partial + tally.incorrect;

  // The study overlay's pause, for the same reason and with the same rule: a
  // student who typed five answers from memory and pressed Exit has scheduled
  // five cards, and used to be shown none of them. Once only — the second press
  // of Exit always leaves.
  const [paused, setPaused] = useState(false);
  const pausedOnce = useRef(false);
  // The platform Back as Exit, the study overlay's way: pushed by the first
  // answer `record` marks, taken down by the button that closes the session,
  // and popped by the phone's back into this same `exit`.
  const backGuard = useBackGuard();
  const leave = useCallback(() => {
    backGuard.release();
    onExit();
  }, [backGuard, onExit]);
  // The last card answered is the pass finished, whether or not Next has been
  // pressed on it. Exit there is the recall summary itself — the one Next would
  // draw — and it is owed even after an earlier pause: `pausedOnce` used to let
  // that student out of a deck they had finished with nothing on screen. Once
  // `done` is set the summary is up and the next press leaves. See
  // `exitDecision`.
  const lastAnswered = recallPassDone({ current, total: flashcards.length, answered: result !== null });
  const exit = useCallback(() => {
    const decision = exitDecision({
      allDone: done, passDone: lastAnswered, paused, done: answered,
      pausedOnce: pausedOnce.current, summaryShown: false,
    });
    if (decision === "leave") { leave(); return; }
    if (decision === "summary") { setDone(true); return; }
    pausedOnce.current = true;
    setPaused(true);
  }, [done, lastAnswered, paused, answered, leave]);
  useBackGuardPop(backGuard, exit);
  const showSummary = done || paused;
  // As the study summary's, on the recall summary's own gate for the bridge.
  const shown = useHeldBridge(showSummary, bridge, bridgeAsksTopic);
  const asking = shown.asks && answered > 0;

  const dialogRef = useFullscreenDialog<HTMLDivElement>(exit);

  // Same as the study summary below: Next on the last card is inside the block
  // the summary replaces. `done` starts false, so this only fires on the press
  // — or on the Exit that pauses the run.
  const doneRef = useFocusOnArrival<HTMLHeadingElement>(showSummary);

  const total = flashcards.length;
  const card = flashcards[current];
  // Answers with no verdict on them. `record` is the only thing that fills the
  // three tiles and it is called once per card at most, so what the tiles don't
  // account for is exactly what nothing graded — the deck minus the verdicts,
  // rather than a fourth counter that could drift from the other three.
  const ungraded = Math.max(0, total - tally.correct - tally.partial - tally.incorrect);

  const verdictStyle = (v: Verdict | null) =>
    v === "correct"
      ? { color: S.primary, label: t("pack.correct"), icon: "check" as const, tint: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: S.primary }
      : v === "partial"
        ? { color: "#F59E0B", label: t("pack.almostThere"), icon: "minus" as const, tint: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "#F59E0B" }
        : v === "incorrect"
          ? { color: "#F87171", label: t("pack.notQuite"), icon: "x" as const, tint: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "#F87171" }
          : UNGRADED;

  // The one place a verdict is spent, and it spends it twice over: into the
  // session tally, and into the card's spaced-repetition schedule, which
  // outlives the session. Both together or neither — a tally that disagrees
  // with the schedule is two different records of one answer.
  function record(v: Verdict) {
    // The first marked answer is where Back starts meaning Exit, as the first
    // rating is in study. From a self-grade button this is the click; from
    // Check it lands after the grade comes back, and what Chrome asks of the
    // push is that the student has interacted with this entry — typing the
    // answer did.
    if (answered === 0) backGuard.arm();
    setTally((t) => ({ ...t, [v]: t[v] + 1 }));
    setMarks((m) => [...m, v]);
    setRunLive(true);
    // Feed the verdict into spaced repetition: correct→easy, partial→medium, incorrect→hard.
    onRate(current, v === "correct" ? "easy" : v === "partial" ? "medium" : "hard");
  }

  // One at a time — see lib/single-flight.ts. `grading` and `result` are both
  // state, so the same-frame second press gets past them, and it costs a
  // second grade *and* a second `onRate`, which moves the card twice in the
  // spaced-repetition schedule for one answer.
  const check = useSingleFlight(runCheck);

  async function runCheck() {
    if (!answer.trim() || grading || result) return;
    setGrading(true);
    // One try around all of it. The grade and the clear used to be two separate
    // trys, one after the other, which meant the inner catch below — where
    // `userMessage` walks an unknown value and reaches into the dictionary —
    // was itself outside the guard that puts `grading` back down.
    try {
      // Not "partial". Every failure below used to land on that, and a verdict
      // is spent the moment it exists — tallied, and written into the card's
      // schedule. Nothing graded is its own state, and the student is offered
      // the grading instead.
      let verdict: Verdict | null = null;
      let feedback = "";
      let outage = false;
      try {
        const res = await fetchWithDeadline("/api/grade", {
          method: "POST",
          signal: leaveSignal(),
          headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
          body: JSON.stringify({ question: card.question, correctAnswer: card.answer, userAnswer: answer, language: locale }),
        }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
        const r = await readApi<{ verdict?: string | null; feedback?: string }>(res);
        if (r.ok) {
          verdict = VERDICTS.find((v) => v === r.data.verdict) ?? null;
          // "Couldn't grade that" is a claim about the grading, so only an
          // answer that wasn't graded may carry it. The line this replaces
          // reached for it whenever the words were missing, and read a graded
          // answer with no words as the grader standing aside — which is not
          // what the route means by one. lib/grade-answer.ts hands back a
          // verdict with `feedback: ""` whenever the model wrote the word and
          // no sentence, or wrote the sentence as an object, which it drops
          // rather than let React refuse to render it. The screen then said
          // both things about one answer: a green ✓ "Correct", the card
          // counted into the tally and rescheduled as `easy` — and between
          // them, "Couldn't grade that". With a verdict on screen the
          // self-grade buttons are gone too, so the student could not even
          // answer the sentence that was asking them to.
          //
          // A verdict with no sentence behind it is a graded answer whose
          // grader was terse. The badge is the answer, and the model answer
          // below is the comparison the fallback was inviting anyway.
          feedback = apiTextOr(r.data.feedback, verdict ? "" : t("pack.gradeFailed"));
        } else if (isAiOutageCode(r.code)) {
          // The outage sentence is "Try again in a moment", and there is no
          // again here: Check is gone once there is a result. What this
          // screen can still do is what it says for every other answer
          // nothing graded: compare with the model answer and mark it
          // yourself, which needs no AI and still schedules the card.
          outage = true;
          feedback = t("pack.gradeFailed");
        } else {
          feedback = apiErrorMessage(r, t, "pack.gradeFailed");
        }
      } catch (err) {
        feedback = userMessage(err, t("pack.gradeFailed"));
      }

      setResult({ verdict, feedback, outage });
      if (verdict) record(verdict);
    } finally {
      // `onRate` writes the card's schedule, so it reaches past this component
      // and can throw. It used to throw straight past the clear below, and
      // Check is disabled while `grading` is true — one failed write and the
      // card in front of the student could not be answered or moved on from.
      setGrading(false);
    }
  }

  function next() {
    // An answer left ungraded ends the run it sat in: see `verdictRun`.
    if (result && result.verdict === null) setMarks((m) => [...m, null]);
    if (current < total - 1) {
      setCurrent((c) => c + 1);
      setAnswer("");
      setResult(null);
    } else {
      setDone(true);
      if (finishCelebrates({ wasOver: done, isOver: true, rated: answered, known: tally.correct + tally.partial })) setConfetti(true);
    }
  }

  function restart() {
    // A new run marks its own first answer and pushes its own guard.
    backGuard.release();
    setCurrent(0); setAnswer(""); setResult(null); setDone(false); setPaused(false);
    setTally({ correct: 0, partial: 0, incorrect: 0 });
    setMarks([]);
    setRunLive(true);
    // The burst was for the round that ended, not for this one's first card.
    setConfetti(false);
  }

  if (!card) return null;
  // Halfway and the last card, in place of the tally. Not on the summary. Read
  // off the card on screen and not off its verdict: a graded card stays up
  // until Next, and it is not the last one for having been answered. See
  // `recallMilestone`.
  const milestone = showSummary ? null : recallMilestone(current, total);

  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("pack.recallMode")}
      className="fixed inset-0 z-50 flex flex-col font-sans" style={{ background: S.bg }}>
      <Confetti fire={confetti} onDone={() => setConfetti(false)} />
      {/* The same row as the study screen's, with the same four promises. */}
      <div className="flex items-center justify-between gap-3 px-6 py-4" style={{ borderBottom: `1px solid ${S.border}` }}>
        <button onClick={exit} className="btn-ghost shrink-0 whitespace-nowrap px-3 py-2 text-sm sm:px-4">{t("pack.exit")}</button>
        <div className="flex min-w-0 flex-col items-center text-center">
          <span className="text-xs font-medium" style={{ color: S.primary }}><Icon name="pencil" size={16} /> {t("pack.recallMode")}</span>
          <span className="text-sm font-medium" style={{ color: S.muted }}>{Math.min(current + 1, total)} / {total}</span>
        </div>
        {/* The tally, or one of the two places in a pass worth saying, as the
            study screen's header does and laid out the same way: the three
            share one grid cell, two drawn invisible, so the slot is as wide as
            its longest whatever it reads and the mode label does not move
            when the line arrives. The tally's sizer is the whole deck
            correct, its widest. The line rises in; the tally it replaces
            comes back on the next card and does not. */}
        <span className="tnum grid shrink-0 items-center justify-items-end whitespace-nowrap text-right text-xs font-medium" style={{ color: S.primary }}>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1">{total} <Icon name="check" size={16} weight={2.25} /></span>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1">{t("pack.halfway")}</span>
          <span aria-hidden="true" className="invisible col-start-1 row-start-1">{t("pack.lastCard")}</span>
          {milestone ? (
            <span key={milestone} className="study-fx-reveal col-start-1 row-start-1">
              {milestone === "halfway" ? t("pack.halfway") : t("pack.lastCard")}
            </span>
          ) : (
            <span className="col-start-1 row-start-1">
              {tally.correct} <Icon name="check" size={16} weight={2.25} />
              {/* The tick is the only thing saying what the number counts. */}
              <span className="sr-only">{t("pack.correct")}</span>
            </span>
          )}
        </span>
      </div>

      {/* The bar eases to its new width, as the study screen's does. */}
      <div className="h-1 w-full" style={{ background: S.border }}>
        <div className="study-fx-fill h-full"
          style={{ width: `${((current + (result ? 1 : 0)) / total) * 100}%`, background: S.primary }} />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center-safe px-4 sm:px-6 py-8 overflow-y-auto">
        {showSummary ? (
          /* ── Recall summary: finished, or paused on the way out ── */
          <div className="w-full max-w-md text-center" >
            {!asking && <Icon name={done ? "brain" : "clock"} size={48} weight={1.3} className="study-fx-land mx-auto mb-3" style={{ color: S.primary }} />}
            <h2 ref={doneRef} tabIndex={-1} className="font-display text-2xl font-semibold" style={{ color: S.text }}>
              {done ? t("pack.recallComplete") : t("pack.sessionPaused")}
            </h2>
            <p className="mt-2 text-sm" style={{ color: S.prose }}>
              {done ? t("pack.recalledFromMemory", { correct: tally.correct, total })
                    : t("pack.answeredSoFar", { done: answered, total })}
            </p>
            <div className="rows mt-6 text-left" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.correct")}</span>
                <span className="mono tnum text-sm" style={{ color: S.primary }}>{tally.correct}</span>
              </div>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.almost")}</span>
                <span className="mono tnum text-sm" style={{ color: "#F59E0B" }}>{tally.partial}</span>
              </div>
              <div className="flex items-baseline justify-between py-2.5">
                <span className="text-sm" style={{ color: S.text }}>{t("pack.missed")}</span>
                <span className="mono tnum text-sm" style={{ color: "#F87171" }}>{tally.incorrect}</span>
              </div>
            </div>
            {/* "Flawless" used to be everything that wasn't "cards to
                revisit", and an answer nobody graded is neither. On a session
                where the grader was down and the student pressed Next rather
                than grading themselves, the three tiles read 0, 0, 0, the line
                above read "0 of 10 recalled from memory", and this line said
                they knew every card cold — the screen contradicting itself by
                two lines' distance. So the claim now needs the whole deck
                behind it, and the answers with no verdict on them are counted
                and said out loud rather than falling through the gap. */}
            {tally.incorrect + tally.partial > 0 ? (
              <p className="mt-5 text-sm" style={{ color: S.muted }}>
                {t("pack.cardsToRevisit", { count: tally.incorrect + tally.partial })}
              </p>
            ) : done && ungraded === 0 ? (
              <p className="mt-5 text-sm font-medium" style={{ color: S.primary }}>{t("pack.flawlessRecall")}</p>
            ) : null}
            {done && ungraded > 0 && (
              <p className="mt-3 text-sm" style={{ color: "#F59E0B" }}>
                {t("pack.recallUngraded", { count: ungraded })}
              </p>
            )}
            <div className="mt-7 flex gap-3 justify-center">
              {done ? (
                <button onClick={restart} className="btn-glow px-5 py-2.5 text-sm">{t("pack.recallAgain")}</button>
              ) : (
                /* Back to the card they were typing into, tally intact —
                   `restart` would wipe it. */
                <button onClick={() => { setPaused(false); setRunLive(false); }} className="btn-glow px-5 py-2.5 text-sm">{t("pack.keepStudying")}</button>
              )}
              {/* `leave`, never `exit`: from this panel, Done leaves — and
                  steps off the Back guard on the way, which `onExit` alone
                  would leave behind as a dead Back on this same pack. */}
              <button onClick={leave} className="btn-ghost px-5 py-2.5 text-sm">{t("pack.done")}</button>
            </div>
            {/* The sample's way to their own pack, first — see `bridge`. */}
            {shown.node && answered > 0 && <div className={asking ? "mt-6" : "mt-8"}>{shown.node}</div>}
            {/* The same block the study summary ends with, in the same place.
                Only after a session something was marked in: a run the grader
                sat out end to end rated no cards, so it scheduled none. */}
            {nextSteps && answered > 0 && (
              <div className="mt-8">{nextSteps}</div>
            )}
            {/* Under the two study buttons, never over them: the reader who
                wants another round should reach that before they reach a
                price. Only after a session something was actually marked in —
                a run where the grader was down end to end proved nothing, and
                selling off the back of it would be selling off a claim the
                screen has just finished retracting two lines above. */}
            {offer && done && answered > 0 && (
              <div className="mt-8 text-left">{offer}</div>
            )}
          </div>
        ) : (
          /* The feedback the quiz and the study screen give, on the mode that
             asks the most of a student: the card rises in, the verdict rises
             in with a drawn tick for Correct and a shake for Not quite, and a
             run of Correct answers is named in the question's corner. All of
             it is CSS inside the reduced-motion query and none of it is
             waited on: Next is pressable the moment the verdict is drawn. The
             badge sits outside the keyed card so it stays through Next and
             replays nothing; it is `absolute`, over the panel's own padding,
             so it arriving moves no line of the card. */
          <div className="relative w-full max-w-xl">
          <div key={current} className="study-fx-card-in w-full">
            <div className="panel p-6 sm:p-8">
              <span className="label" style={{ color: S.primary }}>{t("pack.recallThis")}</span>
              <p className="mt-2 text-lg sm:text-xl font-medium leading-relaxed" style={{ color: S.text }}><ModelProse text={card.question} /></p>
            </div>

            {/* Not the question above it. Naming the field with the whole
                card would read the question twice — once as the heading, once
                as the box — and "Your answer" is what the box is. */}
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              aria-label={t("pack.recallAnswerLabel")}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && isSubmitEnter(e)) { e.preventDefault(); if (result) next(); else check(); }
              }}
              disabled={!!result || grading}
              autoFocus
              placeholder={t("pack.recallPlaceholder")}
              className="mt-4 min-h-28 w-full resize-y rounded-lg p-4 text-base leading-relaxed outline-none disabled:opacity-70"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }}
            />

            {/* Mounted before the grade exists, and empty until it does: a
                live region announces changes to itself, so one that appears
                already holding the verdict says nothing at all. The wrapper
                carries no styling — the panel inside keeps its own margin — so
                this is a region, not a box. `role="status"` is atomic, which
                is right here: verdict, feedback and model answer are one
                thing to say, not three. */}
            <div role="status" aria-live="polite">
            {result && (() => {
              const vs = verdictStyle(result.verdict);
              return (
                // Two boxes, because one element carries one animation: the
                // outer rises in for every verdict, the inner pops or shakes
                // for the two that earn it. A self-grade changes the inner
                // one's class, so the tick is drawn for that press too.
                <div className="study-fx-reveal mt-4">
                <div className={`rounded-xl p-5 ${verdictFx(result.verdict)}`} style={{ background: vs.tint, border: `1px solid ${vs.border}` }}>
                  {vs.label && (
                    <div className="flex items-center gap-2">
                      <Icon name={vs.icon} size={17} weight={2.25} className="study-fx-check" style={{ color: vs.color }} />
                      <span className="text-sm font-semibold" style={{ color: vs.color }}>{vs.label}</span>
                    </div>
                  )}
                  {/* Guarded, because a graded answer can now arrive with no
                      sentence at all: an empty paragraph is a margin below a
                      badge and nothing else. `whitespace-pre-wrap`: feedback
                      of more than one line ran together into one paragraph,
                      and a line of code in it lost its indent. */}
                  {result.feedback && (
                    <p className={`${vs.label ? "mt-2 " : ""}text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere`} style={{ color: S.text }}>{result.feedback}</p>
                  )}
                  <div className="mt-3 pt-3" style={{ borderTop: `1px solid ${S.border}` }}>
                    <span className="label" style={{ color: S.muted }}>{t("pack.modelAnswer")}</span>
                    <p className="mt-1 text-sm leading-relaxed" style={{ color: S.muted }}><ModelProse text={card.answer} /></p>
                  </div>
                  {/* Nothing graded it, so the student does — which is what the
                      feedback above already asks of them. Without this the card
                      leaves the session uncounted and unscheduled, and an
                      ungraded answer is not the same as an unanswered one. */}
                  {result.verdict === null && (
                    <div className="mt-3 pt-3" style={{ borderTop: `1px solid ${S.border}` }}>
                      <span className="label" style={{ color: S.muted }}>{t("pack.howDidYouDo")}</span>
                      <div className="mt-2 flex gap-2">
                        {VERDICTS.map((v) => {
                          const own = verdictStyle(v);
                          return (
                            <button key={v} onClick={() => { record(v); setResult({ ...result, verdict: v }); }}
                              className="rounded-lg px-3 py-1.5 flex-1 text-xs font-semibold"
                              style={{ border: `1px solid ${own.border}`, color: own.color }}>
                              {v === "correct" ? t("pack.correct") : v === "partial" ? t("pack.almost") : t("pack.missed")}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                </div>
              );
            })()}
            </div>
            {/* Under the panel and outside its live region, which is atomic:
                inside it, the note arriving a moment after the feedback would
                have the whole panel read out a second time. */}
            {aiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}

            <div className="mt-4 flex gap-3">
              {!result ? (
                <button onClick={check} disabled={!answer.trim() || grading}
                  className="btn-glow px-5 py-2.5 flex-1 text-sm disabled:opacity-50">
                  {grading ? t("pack.checking") : t("pack.checkAnswer")}
                </button>
              ) : (
                <button onClick={next}
                  className="btn-glow px-5 py-2.5 flex-1 text-sm">
                  {current < total - 1 ? t("pack.nextCard") : t("pack.seeResults")}
                </button>
              )}
            </div>
            <p className="mt-3 text-center text-xs" style={{ color: S.muted }}>
              {result ? t("pack.cmdEnterNext") : t("pack.dontPeek")}
            </p>
          </div>
          <StreakBadge run={verdictRun(marks)} live={runLive} labelKey="review.inARow" />
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Study plan text renderer ──────────────────────────────────── */
/**
 * The plan is model prose, written in whichever of the ten languages the
 * student reads — /api/study-plan sends `languageInstruction` with the format
 * it asks for. So which lines are day headings is a question about structure,
 * not about the word "day", and lib/study-plan-text.ts answers it there rather
 * than here.
 *
 * This is also the third hand-rolled markdown renderer in the app, and the
 * third to take asterisks off a model's line by pattern rather than by pairing:
 * a day heading was trimmed with an anchored run of them, which is the markers
 * it was written for and also the last character of `Day 4: revise 3 *`. It
 * asks lib/markdown-inline.ts now, like the other two.
 */
function StudyPlanText({ plan }: { plan: string }) {
  return (
    <div className="space-y-2">
      {plan.split("\n").filter(Boolean).map((line, i) => {
        const isDay = isPlanDayHeading(line);
        if (isDay) {
          return (
            <div key={i} className="rounded-xl px-4 py-2.5" style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: `1px solid ${S.border}` }}>
              <p className="text-sm font-semibold" style={{ color: S.accent }}>{stripEmphasis(line)}</p>
            </div>
          );
        }
        const isBold = /^\*\*(.+)\*\*$/.test(line.trim());
        if (isBold) return <p key={i} className="text-sm font-semibold mt-1" style={{ color: S.text }}>{stripEmphasis(line)}</p>;
        return <p key={i} className="text-sm leading-relaxed" style={{ color: S.muted }}>{stripEmphasis(line)}</p>;
      })}
    </div>
  );
}

/* ── Main page ─────────────────────────────────────────────────── */
/**
 * Keyed on the pack id so that a change of id rebuilds the screen rather than
 * re-running the load effect inside the state the last pack left behind.
 *
 * Nothing links one pack page straight to another today, so this is a trap
 * rather than a live bug — but it's a trap with the app's whole study screen
 * in it. Below are twenty-odd useStates, and the load effect overwrites only
 * the ones it sets unconditionally: `examDate`, `shareUrl` and `studyPlan` are
 * each written behind an `if` or not written at all. The first "next pack" or
 * "related packs" link anyone adds makes pack 2 show pack 1's exam countdown,
 * pack 1's study plan, and pack 1's public share URL — the last of which the
 * copy button would then hand out.
 *
 * A key rather than a reset-everything effect, because a key can't fall out of
 * date: the twenty-fifth piece of state someone adds is covered for free, and
 * the old instance's in-flight queries resolve against a component that no
 * longer exists instead of overwriting the new one's.
 */
/**
 * The owner's view of who is in a pack.
 *
 * Module scope on purpose: the load effect calls it, and a function defined in
 * the component would have to be listed as a dependency of the effect that
 * calls it, or memoised to stop the effect re-running on every render.
 *
 * Null means the list didn't arrive — the panel keeps whatever it had rather
 * than redrawing as though the pack were empty, which for this screen would
 * read as "everyone left".
 */
async function fetchMembers(packId: number, signal: AbortSignal): Promise<PackMember[] | null> {
  try {
    const result = await readApi<{ members: unknown }>(
      await fetchWithDeadline(`/api/pack/${packId}/members`, { headers: await getAuthHeaders(), signal }),
    );
    return result.ok ? parseMembers(result.data) : null;
  } catch {
    return null;
  }
}

/**
 * The pack itself, deleted.
 *
 * On the server rather than straight from the browser because the five tables
 * that hang off a pack are select-only to the client under db/invite-tokens.sql
 * — see lib/pack-delete.ts. The browser could delete the `packs` row and
 * nothing else, which is the one outcome worse than not deleting it at all.
 */
async function requestPackDeletion(packId: number) {
  return readApi<{ removed: number }>(
    await fetchWithDeadline(`/api/pack/${packId}`, {
      method: "DELETE",
      headers: await getAuthHeaders(),
    }),
  );
}

/** One membership, deleted. The same request for "remove them" and "I'm out". */
async function requestRemoval(packId: number, memberId: string) {
  return readApi<{ removed: number }>(
    await fetchWithDeadline(`/api/pack/${packId}/members`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
      body: JSON.stringify({ userId: memberId }),
    }),
  );
}

/**
 * A queue function's cards at the shape every overlay here takes: the card
 * itself, and the index its rating history is written against.
 *
 * Module scope rather than inside the component, for the reason `resumeOrderOf`
 * is: the effect that reads `?study=1` deals a deck too, and a helper rebuilt
 * on every render would be a dependency of that effect rather than a function.
 */
function pairsOf(cards: { question: string; answer: string; cardIndex: number }[]) {
  return cards.map((c) => ({ card: { question: c.question, answer: c.answer }, idx: c.cardIndex }));
}

/**
 * The deck a half-finished pack resumes into: the cards this account has never
 * rated, and then the rest of the pack behind them.
 *
 * `isDue` answers "no date is not due", quite correctly — so a card with no
 * `card_progress` row is not due, will never become due, and was named on none
 * of the buttons on this screen. Its only mention anywhere was a grey number in
 * the stat row under the deck. A student who rated ten of twenty-five and came
 * back a day later was handed card one again, with the fifteen they had never
 * seen buried behind it.
 *
 * Out here rather than in the component so the effect that reads `?study=1` can
 * build the deck from the state it already depends on, instead of depending on
 * an array rebuilt on every render.
 */
function resumeOrderOf(
  row: { id: number; title: string; flashcards: Flashcard[] },
  progress: CardProgress[],
) {
  const unrated = pairsOf(unseenCards(row, progress));
  const first = new Set(unrated.map((p) => p.idx));
  return [...unrated, ...pairsOf(studyableCards(row)).filter((p) => !first.has(p.idx))];
}

/**
 * Today's deck (`todayDeckFor`) as the study overlay takes it, under a heading
 * that names it honestly: a deck of nothing but due cards is the due session —
 * the one a calendar event opens, under "Due today — N" — and a deck with
 * unseen cards in it is today's cards, which "due" would overstate.
 */
function todayDealOf(cards: QueuedCard[]): { pairs: { card: Flashcard; idx: number }[]; kind: "today" | "due" } {
  return { pairs: pairsOf(cards), kind: cards.some((c) => c.isNew) ? "today" : "due" };
}

export default function PackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PackScreen key={id} id={id} />;
}

/**
 * Bring the Study plan's heading into view and put focus on it.
 *
 * Two callers: the Save of the row that asks for an exam date, and the button
 * beside the countdown under the title once there is one.
 */
function goToPlanHeading(heading: HTMLElement | null) {
  if (!heading) return;
  heading.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  // `preventScroll`, or the focus jumps the page there and the scroll above
  // has nothing left to do — which is right for a reader who asked for no
  // motion and is what `scrollBehavior()` already gives them.
  heading.focus({ preventScroll: true });
}

function PackScreen({ id }: { id: string }) {
  const leaveSignal = useLeaveSignal();
  // The path segment is a string; a pack id is an integer. One parse, here, and
  // every read below asks the same question of it — see lib/pack-id.ts. The
  // writes don't even ask: they go through the primary key of the row that was
  // actually read, so there is no second interpretation for them to disagree
  // with.
  const packId = packIdFrom(id);
  const { locale, t } = useI18n();
  /**
   * Whether this browser has a speech recogniser — asked here so the toolbar
   * below can stop advertising a feature it cannot deliver.
   *
   * "Study with tutor" is the one button on this page that talks back, so for
   * a reader arriving from the advert it is the first thing they try that is
   * more than a flashcard — and on iOS anything that is not Safari,
   * Instagram's in-app webview included, has no recogniser at all. Sending
   * them to /voice-tutor from here landed them on that screen's own "needs
   * Safari or Chrome" panel, which is a better dead end than a mic error but
   * is still a dead end, and one they had spent a click to reach.
   */
  const speechSupported = useSpeechRecognitionSupported();
  const [pack, setPack] = useState<Pack | null>(null);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  // What the pack looked like when Edit was pressed, and whether Cancel has
  // been asked once. Cancel used to be `setEditMode(false)` and nothing else:
  // the rewritten title, guide, concepts and cards stayed in state, so the
  // screen behind the closed editor showed the discarded work as though it had
  // been saved, "Export cards" wrote it to the CSV, and the next Save wrote it
  // to the database. Restoring makes Cancel mean something, which is why it now
  // asks first — see `cancelEdits`.
  const [beforeEdits, setBeforeEdits] = useState<{
    title: string;
    studyGuide: StudyStep[];
    keyConcepts: KeyConcept[];
    flashcards: Flashcard[];
  } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  // Edit is reading the row before it opens: see `startEdits`. The ref is the
  // guard a second press meets; the state is what the button says meanwhile.
  const openingEdits = useRef(false);
  const [editOpening, setEditOpening] = useState(false);
  // Today is on this student's record: a rating's write of the day answered
  // that it landed. Never set by a write that failed, so it is "known
  // recorded" or nothing.
  const [dayRecorded, setDayRecorded] = useState(false);
  /**
   * The deck the study overlay is open over, or null when it is closed.
   *
   * This was a boolean, and the overlay was always dealt `studyPairs` — the
   * whole pack, in index order, from card one. That is what "there is no
   * resume" looks like in code: a student who rated ten of twenty-five and came
   * back a day later was handed card one again, with the fifteen they had never
   * seen buried behind it and named on no button in the app.
   *
   * The same shape `duePairs` and `weakSpotsPairs` already use, and for the
   * same reason they use it. The array has to be frozen at the moment it is
   * dealt: `onRate` maps the session's index back through it, and the unrated
   * list shrinks with every rating, so a live array would re-point the ratings
   * of a session that was already running.
   */
  const [studyDeal, setStudyDeal] = useState<{
    pairs: { card: Flashcard; idx: number }[];
    /** Which entrance this was, for the label the overlay's header prints. */
    kind: "all" | "unrated" | "due" | "today" | "missed";
  } | null>(null);
  const [recallMode, setRecallMode] = useState(false);
  const [weakSpotsMode, setWeakSpotsMode] = useState(false);
  const [weakSpotsPairs, setWeakSpotsPairs] = useState<{ card: Flashcard; idx: number }[]>([]);
  const [dueMode, setDueMode] = useState(false);
  // A study overlay is on screen. Kept in a ref as well because `startEdits`
  // waits on a read, and what it closed over is the screen as it was at the
  // press: a student who opened Study in that wait would get the editor
  // opened underneath the card they are answering.
  const overlayUp = studyDeal !== null || recallMode || weakSpotsMode || dueMode;
  const overlayNow = useRef(false);
  useEffect(() => { overlayNow.current = overlayUp; }, [overlayUp]);
  // "Add a card" was pressed: the next render has the new card, and its
  // question is where the typing goes. See the effect beside the card grid's
  // state, and `addCard`.
  const focusAdded = useRef(false);
  const lastQuestion = useRef<HTMLTextAreaElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  // The slots the editor does not draw: emptied before this visit to it, or
  // by Remove during it. See `removeCardAt`.
  const [goneSlots, setGoneSlots] = useState<number[]>([]);
  // Remove was pressed: which Remove button, counted down the screen, takes
  // the focus the pressed one had. Null when nothing is owed.
  const focusRemoved = useRef<number | null>(null);
  const [duePairs, setDuePairs] = useState<{ card: Flashcard; idx: number }[]>([]);
  // The bare /share address. Every place it leaves this screen — the field,
  // the copy, the sheet — goes through `shareLinkFor`, which adds the owner's
  // `?lang=` when that isn't English: their classmate's phone is likely set to
  // English, and the link is what tells it otherwise. Likewise `inviteLink.url`.
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  // Three states, not two. "Copied!" used to show whether or not anything was
  // copied, which is the worst of the three outcomes: the student stops
  // looking and pastes whatever was in their clipboard before.
  const [copied, setCopied] = useState<CopyState>("idle");
  // See lib/clipboard.ts: the report is withdrawn by the press that raised it,
  // not by whichever earlier press happens to time out first.
  const copyTimer = useRef<number | null>(null);
  // The field the link is drawn in, so a refused copy can hand the student the
  // link selected instead of an apology. See `copyLink` below.
  const shareField = useRef<HTMLInputElement | null>(null);
  const [sharing, setSharing] = useState(false);
  const [unsharing, setUnsharing] = useState(false);
  const [saving, setSaving] = useState(false);
  // One banner for "the database refused a write". Distinct from the study-plan
  // and generation errors because this one means the user's own edits or
  // progress didn't persist, which is worth interrupting them for.
  const [writeError, setWriteError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  /**
   * Ratings the connection lost go to lib/rating-outbox.ts and are sent again
   * on mount and on `online`. The banner above stays until they have all
   * landed, then says so — unless this screen also refused a write the outbox
   * was never given (no session, a failed history read, an RLS answer), which
   * nothing will send and the banner keeps saying.
   *
   * "All landed" is read from what failed and is kept (`kept`), not from what
   * the flush left in the box: a card rated while the flush was out is in the
   * box too, from before its own request leaves, and no later flush would come
   * to say it had gone. That rating answers for itself below.
   */
  const ratingQueued = useRef(false);
  const ratingRefused = useRef(false);
  const [ratingsSavedNow, setRatingsSavedNow] = useState(false);
  useOutboxFlush(supabase, userId, useCallback(() => {
    if (!userId || kept(userId).ratings > 0 || !ratingQueued.current || ratingRefused.current) return;
    ratingQueued.current = false;
    const notSaved = t("pack.progressNotSaved");
    setWriteError((shown) => (shown === notSaved ? null : shown));
    setRatingsSavedNow(true);
  }, [t, userId]));
  // The address, read out of the same session object the id comes from, so the
  // Lemon Squeezy form the offer below opens arrives with it already filled in.
  // A lookup on the click would be a round-trip standing in front of a
  // purchase, which is the round-trip CheckoutLink was written to avoid.
  const [userEmail, setUserEmail] = useState<string | null>(null);
  // The viewer's plan, for two things: whether this screen offers Pro at all
  // (`offersUpgrade`), and the free allowance pill on the tutor button.
  // `null` until the read answers and `null` when it fails, and both stay off
  // for both — a free plan's allowance printed on a subscriber's button, on
  // the strength of a dropped read, would tell them their unlimited tutor
  // runs out, which is the mistake tests/plan-unrecognised.test.ts exists to
  // keep out. Nothing here gates on it: the tutor is metered on the server
  // (PLAN_CHAT_QUOTA, enforceChatQuota), /voice-tutor draws its own meter,
  // and the pill is a forecast of that meter, not a second copy of it.
  const [plan, setPlan] = useState<string | null>(null);
  // Somebody who pays in the checkout tab and comes back to this pack: the
  // allowance pill comes off, instead of counting down a tutor they just paid
  // to stop counting.
  usePlanRefresh(userId, plan, setPlan);
  // "We couldn't reach the database" is a different sentence from "this pack
  // is gone", and only one of them should look like the student lost work.
  const [loadFailed, setLoadFailed] = useState(false);
  // The pack arrived but this student's history of it didn't — a separate
  // sentence, because the pack is on screen and worth reading either way.
  // Everything the screen says about ratings comes off an empty array when
  // this is set, so it has to say so: without it a pack studied for weeks
  // renders as one nobody has opened. See the load effect.
  const [historyFailed, setHistoryFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [cardProgress, setCardProgress] = useState<CardProgress[]>([]);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<StudyStep[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<KeyConcept[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  /**
   * How many of those cards the generator made — the deck without the ones its
   * owner added by hand (`builtCardCount`, lib/pack-edit.ts). It is what the
   * Pro offer may draw a claim from: "this pack stopped at 10 cards" and "this
   * pack was built at Pro size" are sentences about a generator, and a card
   * typed into the editor is evidence of neither.
   *
   * Counted off the row as it was loaded (`pack`), not off the cards on screen:
   * the screen's copy is a question and an answer with the mark normalised
   * away, and the row's count cannot go stale, since nothing a pack's owner
   * can do changes how many cards were built — cards are only ever added, at
   * the end, marked. Nothing the editor does reaches it.
   */
  const builtCards = builtCardCount(pack?.flashcards);
  // The card "Add a card" appended is on the page now: the cursor goes into
  // its question. The new card landed where the button was and pushed the
  // button down, under the Cancel and Save bar riding the foot of the screen
  // (on a 320x568 phone the button sat 6 px behind it), so the page moves just
  // far enough that the card and the button for the next one are both above
  // the bar. Only after a press on Add, so opening the editor does not throw
  // the reader to the last card.
  useEffect(() => {
    if (!focusAdded.current) return;
    focusAdded.current = false;
    const field = lastQuestion.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    const bar = document.querySelector("[data-edit-bar]");
    const foot = addButton.current ?? field.parentElement ?? field;
    const by = scrollForAddedCard({
      fieldTop: field.getBoundingClientRect().top,
      footBottom: foot.getBoundingClientRect().bottom,
      barTop: bar ? bar.getBoundingClientRect().top : window.innerHeight,
    });
    if (by !== 0) window.scrollBy({ top: by });
  }, [flashcards.length]);
  // The card Remove was pressed on has left the screen and taken its button
  // with it. The Remove of the card now in its place gets the focus, or the
  // last one, or Add when no card is left. Without moving the page: the next
  // card slid up to where the finger already is.
  useEffect(() => {
    const at = focusRemoved.current;
    if (at === null) return;
    focusRemoved.current = null;
    const buttons = document.querySelectorAll<HTMLButtonElement>("[data-remove-card]");
    const next = buttons[Math.min(at, buttons.length - 1)] ?? addButton.current;
    next?.focus({ preventScroll: true });
  }, [flashcards, goneSlots]);
  // Exam + study plan
  const [examDate, setExamDate] = useState<string | null>(null);
  const [settingExamHere, setSettingExamHere] = useState(false);
  const [examInputHere, setExamInputHere] = useState("");
  const [studyPlan, setStudyPlan] = useState<string | null>(null);
  const [planTruncated, setPlanTruncated] = useState(false);
  // The plan pane is showing a failure, and the failure was the AI not
  // answering us. Health is asked only then, and the line under the failure
  // says whose side it is on and that the cards above still work.
  const [planOutage, setPlanOutage] = useState(false);
  const planAiDown = useAiDown(planOutage && studyPlan !== null);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  // Which day of the plan today is, and how many days it covers. Worth saying
  // out loud only because the plan now outlives the visit that bought it: a
  // schedule that opens on "Day 1 — revise chapter 3" three days after it was
  // written is describing a day that has gone.
  const [planDay, setPlanDay] = useState<{ day: number; total: number } | null>(null);
  // "Generate plan" is the only control in its row, and it unmounts the moment
  // the plan it asked for exists — so the student is left on <body> when a
  // schedule that took half a minute to write appears somewhere below them.
  // Focus rather than a live region: this is an article, not a sentence.
  // See lib/focus-on-arrival.ts.
  const planRef = useFocusOnArrival<HTMLElement>(studyPlan !== null && showPlan && !generatingPlan);
  // The row under the header says "Set exam date to get your study plan", and
  // the section that answers it mounts at the foot of the page: 3,255 px below
  // on an eight-card pack at 390x844, with the row itself gone and nothing on
  // screen having changed. So a date saved from that row is followed to what it
  // unlocked — the heading brought into view and given focus, which is also
  // what tells a screen reader the save did something.
  //
  // Only that row's Save. The plan section has a Save of its own (Change
  // date), pressed by somebody already looking at the section, and the session
  // summaries save a date from inside a study session; neither wants the page
  // moved. Hence a flag the row raises rather than an effect on the date.
  const planHeadingRef = useRef<HTMLHeadingElement>(null);
  const followDateToPlan = useRef(false);
  useEffect(() => {
    if (!examDate || !followDateToPlan.current) return;
    followDateToPlan.current = false;
    goToPlanHeading(planHeadingRef.current);
  }, [examDate]);
  // Collab
  const [isOwner, setIsOwner] = useState(false);
  // Who has joined, from the server. The browser used to count `pack_members`
  // itself, which answered a number and nothing else — the owner could see that
  // three people had accepted and never which three, nor remove one. See
  // lib/pack-members.ts.
  //
  // Null, not `[]`: "we haven't been told" and "nobody has joined" are different
  // sentences, and only one of them belongs on a screen. `membersPanel` turns
  // the pair into the three states the panel actually draws.
  const [members, setMembers] = useState<PackMember[] | null>(null);
  const [membersFailed, setMembersFailed] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);
  // Armed, and when — see lib/confirm-press.ts. Both of these used to be a
  // plain flag with nothing anywhere that could put it back: an owner who
  // pressed Remove beside the wrong name had no way to un-press it, and the
  // second press lands on the same pixels as the first.
  const [confirmRemove, setConfirmRemove] = useState<Armed<string>>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState<Armed<"leave">>(null);
  const [leaving, setLeaving] = useState(false);
  // The three presses that kill a link somebody may be holding. Each used to
  // act on the first press: Stop sharing took the public link down, New link
  // and Cancel this link deleted the invite a classmate had been sent, and
  // none of the three can be put back, because the next link is a different
  // address. They arm first now, as Remove and Leave do, with Cancel beside
  // them. Making the first invite link is not one of them: nothing is lost.
  const [confirmStopShare, setConfirmStopShare] = useState<Armed<"stop">>(null);
  const [confirmNewLink, setConfirmNewLink] = useState<Armed<"new">>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<Armed<"revoke">>(null);
  const [confirmDeletePack, setConfirmDeletePack] = useState(false);
  const [deletingPack, setDeletingPack] = useState(false);
  // The link and the moment it stops working, in one value rather than two
  // states beside each other. The panel prints a sentence about how long is
  // left, and the two things that sentence must never do — outlive the link it
  // sits under, or describe a different one — are both shapes a second
  // `useState` allows and this one doesn't.
  const [inviteLink, setInviteLink] = useState<{ url: string; expiresAt: number | null } | null>(null);
  // Whether we could even look. No link on screen means "there isn't one" only
  // when the read landed; otherwise the panel says it couldn't check, rather
  // than offering to generate a link over the top of one that still works.
  const [inviteFailed, setInviteFailed] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteCopied, setInviteCopied] = useState<CopyState>("idle");
  const inviteCopyTimer = useRef<number | null>(null);
  const inviteField = useRef<HTMLInputElement | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [showInvite, setShowInvite] = useState(false);

  // ── Computed ────────────────────────────────────────────────────
  const today = localDateKey();

  // This pack as lib/review-queue.ts wants one. `packId` is null until the
  // route param has been read, and there is no progress to match against it
  // until then either, so the fallback is never the id of a real pack.
  const packRow = { id: packId ?? 0, title, flashcards };

  // Every card there is something to ask. A card edited to nothing keeps its
  // slot so the schedule's indexes stay aligned (see coerceStoredCards), and
  // every other study surface in the app skips it; Study and Recall dealt the
  // raw deck, so a blank card came up with three rating buttons under it and
  // was counted in "you reviewed all N cards".
  const studyPairs = pairsOf(studyableCards(packRow));

  // Cards rated Hard → weak spots. Through the same function /weak-spots and
  // the dashboard's button go through, so the count on the button here is the
  // set the session behind it opens over: it used to walk the deck and keep any
  // card a progress row called hard, which offered a card whose question had
  // since been edited to nothing.
  const hardCardPairs = pairsOf(ratedCards(packRow, cardProgress, "hard"));

  // The rest of the deck by rating, and what is left over. Cards, not progress
  // rows — these four are printed side by side under the study plan, and as row
  // counts they added up to more than the deck a duplicate at a time and to
  // less than it whenever a rated card was edited blank.
  const mediumCount = ratedCards(packRow, cardProgress, "medium").length;
  const easyCount = ratedCards(packRow, cardProgress, "easy").length;
  // A removed card's slot is still in the list (lib/pack-edit.ts) and is not
  // a card: counted, the line under the title said twelve over eleven drawn
  // and Unseen held one that can never be rated.
  const cardCount = cardsLeft(flashcards);
  const unseenCount = cardCount - (hardCardPairs.length + mediumCount + easyCount);

  // Cards whose next_review is today or overdue. Through the same function the
  // dashboard's badge goes through: this used to be `.find` over the progress
  // rows for a card index, which reads the first row and misses a second one
  // that is the due one, and it offered blank cards the daily review skips.
  const dueCardPairs = pairsOf(dueCards(packRow, cardProgress, today));

  // Cards this account has never rated, and the reason a half-done pack used to
  // have no way back into itself. `isDue` answers "no date is not due", quite
  // correctly — so a card with no `card_progress` row is not due, will never
  // become due, and appeared on none of the buttons above. Its only mention
  // anywhere was a grey number in the stat row under the whole deck.
  //
  // Nothing new is read for this: `unseenCards` is a pure function over rows
  // this screen already holds, and it already had a caller here — the study
  // plan's prompt, which is not a way to study anything.
  const unratedPairs = pairsOf(unseenCards(packRow, cardProgress));
  // Whether the pack is actually half-done. A pack nobody has rated yet is not
  // a resume — every card is unrated there, and a button counting all of them
  // is the Study button wearing a number. A pack rated all the way through has
  // nothing to resume either. In between is the state 25 of the first 37
  // accounts to build a pack are sitting in.
  const unratedResumable = unratedPairs.length > 0 && unratedPairs.length < studyPairs.length;

  // What the scheduler wants from this pack today: the due cards, then the
  // unseen ones up to the daily review's cap — the cards /review would deal
  // from it. The bright Study deals it when it is a real choice, smaller than
  // the pack, and "Study all" keeps the whole pack one tap away. A pack never
  // rated, and one with nothing due and nothing unseen, has no today deck and
  // keeps the single Study over the whole pack.
  const todayDeck = todayDeckFor(packRow, cardProgress, today);
  const todayDeal = todayDeck && todayDeck.length < studyPairs.length ? todayDealOf(todayDeck) : null;

  // ── Load ────────────────────────────────────────────────────────
  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    // This screen's address, which the bottom nav's tabs are holding their
    // prefetch on until the reads below are done (lib/nav-prefetch.ts). Read
    // now, while it is still certainly this pack's.
    const here = window.location.pathname;
    async function loadPack() {
      let mine = false;
      // The signed-in id, for the two reads the invite panel makes after the
      // screen is up. `userId` state is set below and is still null in this
      // closure — the render that would give it a value hasn't happened yet.
      let me = "";
      // Dev-only design preview: /pack/1?mock renders the sample pack with no
      // session and no database, so the study and recall overlays — the screens
      // that need a signed-in account and a pack to reach at all — can be
      // opened and checked. `process.env.NODE_ENV` is inlined at build time, so
      // this branch, and the demo pack it pulls in, are gone from production.
      if (process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).has("mock")) {
        const { demoPack } = await import("@/lib/demo-pack");
        // `?mock&lang=si` is how the translated packs get looked at: onboarding
        // writes one into a real account and can't be re-run, so this is the
        // only way to see one of the other eight rendered on this screen.
        //
        // Read off the URL rather than from `locale`, which would make this
        // effect — the one that fetches the pack from the database — re-run
        // every time a student changes language.
        const mock = await demoPack(localeFromSearch(window.location.search) ?? DEFAULT_LOCALE);
        if (!alive) return;
        setPack({
          id: packId ?? 0, title: mock.title, user_id: "mock", share_id: null,
          study_guide: mock.study_guide, key_concepts: mock.key_concepts,
          flashcards: mock.flashcards,
        });
        setTitle(mock.title);
        setStudyGuide(coerceSteps(mock.study_guide));
        setKeyConcepts(coerceConcepts(mock.key_concepts));
        setFlashcards(coerceStoredCards(mock.flashcards));
        setIsOwner(true);
        // A study history, because half this screen only exists once there is
        // one: the exam panel, the four-cell rating summary inside it, and the
        // two session buttons. Without it `?mock` renders a pack nobody has
        // ever opened, and those parts cannot be looked at at all. One card of
        // each rating and one due today, so the four numbers are distinct and
        // can be read off against each other and against the deck size.
        const inDays = (n: number) => localDateKey(new Date(Date.now() + n * 86_400_000));
        setExamDate(inDays(10));
        setCardProgress([
          { card_index: 0, ease: "hard", review_count: 1, next_review: inDays(0) },
          { card_index: 1, ease: "hard", review_count: 0, next_review: inDays(0) },
          { card_index: 2, ease: "medium", review_count: 2, next_review: inDays(3) },
          { card_index: 3, ease: "easy", review_count: 4, next_review: inDays(7) },
        ]);
        setLoading(false);
        return;
      }

      // A segment that is not an id is not a pack, and asking anyway is how
      // this screen answered "undefined" — which any of the eighteen places
      // that build a /pack/${…} link can produce — with the wrong sentence.
      // Postgres rejects 'undefined'::int with 22P02, which is not PGRST116,
      // so isReadFailure calls it ours and the student gets "something went
      // wrong" over a Retry button that will fail identically every time.
      if (packId === null) {
        setLoading(false);
        return;
      }

      // The pack, the reader and the reader's history, all asked for in this
      // tick. They used to go one after another — the pack, then getUser(),
      // then the three reads keyed on its answer — three round trips before a
      // Study button, on every visit to the one screen the product is for. The
      // history reads start on the id the stored session already holds, and
      // are only used once getUser() below confirms that same id; on any other
      // answer they are dropped. See lib/pack-load.ts. getUser() is the shared
      // one, because the tutor chrome asks the same question in the same commit
      // and a second round trip was on the wait for the first card: see
      // lib/shared-user.ts.
      const early = startPackLoad(
        withSharedUser(supabase),
        () => supabase
          .from("packs")
          // user_id is named because ownership is decided from it below. It was
          // already in this row under "*", and the page fetched the same row a
          // second time to read it — two round-trips for one answer.
          .select("id, title, study_guide, key_concepts, flashcards, share_id, user_id")
          .eq("id", packId)
          .single(),
        (uid) => Promise.all([
          supabase.from("card_progress")
            .select("card_index, ease, review_count, next_review")
            .eq("user_id", uid).eq("pack_id", packId),
          // Not .single(). PostgREST answers that with PGRST116 for "more than
          // one row" as well as for "no rows", so a pack that ended up with two
          // exam-date rows read as having none — the countdown and the study
          // plan both vanished from the pack whose date was actually set.
          supabase.from("exam_dates").select("exam_date").eq("user_id", uid).eq("pack_id", packId),
          // Alongside the other two rather than after them: one more read on
          // the same round trip, and the pill it feeds is above the fold.
          // Not a `…Res`: readPlan takes the read's error itself and answers
          // null for a read that failed — the value the pill stays off on —
          // and "free" for a row with no plan, so the check the two reads
          // below get is already inside it.
          readPlan(supabase, uid),
        ]),
      );
      const { data, error: packError } = await early.pack;
      if (!alive) return;
      // PGRST116 is "no rows" — the pack really is gone, and "not found" is
      // the honest answer. Every other error is ours: a timeout, a dropped
      // connection, RLS. Reporting those as "Pack not found" on the one screen
      // the whole product is for reads exactly like we lost the student's work.
      const failed = isReadFailure(packError);
      setLoadFailed(failed);
      if (failed) console.error("[pack] couldn't load the pack:", packError);
      if (data) {
        setPack(data);
        setTitle(data.title);
        // These columns are jsonb holding model output, and packs generated
        // before /api/generate validated its own response are still in here.
        // One card whose question is an object crashes this screen — the one
        // screen the whole product is for — so the shape is checked on the way
        // in. Cards keep their positions; card_progress addresses them by index.
        setStudyGuide(coerceSteps(data.study_guide));
        setKeyConcepts(coerceConcepts(data.key_concepts));
        setFlashcards(coerceStoredCards(data.flashcards));
        if (data.share_id) setShareUrl(`${window.location.origin}/share/${data.share_id}`);
      }

      // Started above, alongside the pack, rather than after it.
      const { data: userData, error: userError } = await early.user;
      if (!alive) return;
      // The error was destructured away here, and everything a study session
      // needs lives inside the branch below: the ratings, the exam date, and
      // the id `rateCard` refuses to write without. The pack itself needs no
      // session — it comes off a select any reader can make — so the screen
      // rendered in full regardless. The student got the Study button, forty
      // cards, a progress bar that filled and "Session complete — you reviewed
      // all 40 cards", having written not one rating, scheduled not one review
      // and logged no study day. Nothing on screen ever said so.
      //
      // Signed out is not this: that is the gate's job
      // (app/loading-wrapper.tsx), and it asks getSession(), which reads
      // storage and cannot fail this way. isSessionOutage tells the two apart.
      if (!userData.user && isSessionOutage(userError)) {
        console.error("[pack] couldn't read the session:", userError);
        // The sentence a lost history gets, because this is that situation:
        // the counts below are not this student's, and a rating made now will
        // not save. The banner carries the Retry that gets the session back.
        setHistoryFailed(true);
        // And the load stops here, as it does on every sibling. Everything
        // below this point needs the id we just failed to read, so falling
        // through only walks past it — and walking past it is how the screen
        // came to render a study session it could not save a word of.
        setLoading(false);
        return;
      }
      if (userData.user) {
        setUserId(userData.user.id);
        setUserEmail(userData.user.email ?? null);
        // Only for a pack that is actually here. This fired on every mount,
        // including the two mounts that aren't studying: a read that failed —
        // the screen says so and offers Retry — and an id that isn't a pack,
        // where it says not found. Either one extended the streak while the
        // student sat looking at an error, and a streak that counts days you
        // couldn't study is a streak that means nothing.
        //
        // It stays on load rather than moving behind a click, unlike the quiz
        // and the daily review. This is the screen the study guide is on, and
        // reading it is studying — there is no click a student who reads and
        // then closes the tab would ever make. Rating a card logs the day too,
        // so nothing rests on this one call landing.
        if (data) logStudySession(supabase, userData.user.id);

        // The reads started above for the stored session's id when getUser()
        // has just confirmed it, and the same three reads for this id when it
        // hasn't — a different account, or no stored session to start from.
        const [progressRes, examRes, planRead] = await early.history(userData.user.id);
        if (!alive) return;
        setPlan(planRead);

        // Neither of these was checked, and `?? []` turned a dropped
        // connection into a study history: a pack the student has worked
        // through for weeks rendered as one they had never opened — 0 easy, 0
        // medium, 0 hard, every card unseen, no "Due for review", no weak
        // spots, no "Last rated" under any card, and nothing anywhere saying a
        // read had failed. The two sibling screens check the same shape and
        // say why (app/review/page.tsx and app/weak-spots/page.tsx).
        //
        // The false counts are the smaller half. `rateCard` grades against
        // this array, so the next rating made over an empty one is graded as a
        // first sighting and writes day-one spacing over a card the student
        // has known for a month. That is the read destroying the data.
        const progressFailed = !!progressRes.error;
        const examFailed = !!examRes.error;
        setHistoryFailed(progressFailed || examFailed);

        if (progressFailed) {
          console.error("[pack] couldn't read this pack's ratings:", progressRes.error);
        } else {
          // `card_progress.ease` is a text column with no constraint on it, so
          // this read hands back a bare string no matter how carefully the write
          // path is typed. Narrow it once, here, rather than at each of the nine
          // places downstream that count or colour a rating.
          setCardProgress((progressRes.data ?? []).map((row) => ({ ...row, ease: toEase(row.ease) })));
        }

        if (examFailed) console.error("[pack] couldn't read the exam date:", examRes.error);
        // Through dayKey: `examDate` is handed to <input type="date">, which
        // renders empty for anything that isn't a bare YYYY-MM-DD, so a
        // timestamp here shows a student with an exam set an empty field.
        const exam = examFailed ? null : examRes.data?.[0] ? dayKey(examRes.data[0].exam_date) || null : null;
        if (!examFailed && examRes.data?.[0]) setExamDate(exam);
        // The plan this student last paid for, if it is still about today.
        //
        // Read here rather than from an effect of its own, because this is the
        // line the exam date arrives on and a plan can only be judged against
        // one: an effect keyed on `examDate` would run once with it null and
        // once with it set, and the first of those two runs is the one that
        // throws the plan away. See lib/study-plan-store.ts.
        //
        // `showPlan` deliberately stays false, so the restored plan sits behind
        // its own Show button. Unfolding it here would move focus onto it (see
        // lib/focus-on-arrival.ts) on a screen the student has only just
        // opened, which is the "focus moves unexpectedly" failure rather than
        // the arrival that hook is for.
        const saved = readStudyPlan(userData.user.id, packId, exam);
        if (saved) {
          setStudyPlan(saved.plan);
          setPlanTruncated(saved.truncated);
          setPlanDay({ day: saved.day, total: saved.total });
        }

        me = userData.user.id;
        mine = data?.user_id === userData.user.id;
        setIsOwner(mine);
      }

      setLoading(false);
      // After the screen is up, not before it: the invite panel is built on
      // these two, and nothing above the fold waits on either.
      if (mine) {
        const [list, invite] = await Promise.all([
          fetchMembers(packId, leaveSignal()),
          // The link this owner already has open. Without it the panel offers
          // to generate one over the top of a link that is still working, and
          // the button that cancels a link is drawn beside a link — so the only
          // way to close a door was to open a second one first. See readInvite.
          readInvite(supabase, packId, me),
        ]);
        if (!alive) return;
        if (list) setMembers(list);
        // Not a silent nothing: the panel has a retry button behind this flag,
        // because a reload of the whole pack is a heavy price for a list that
        // dropped, and without one the owner's only route to removing somebody
        // is gone until they think to press refresh.
        setMembersFailed(list === null);
        if (invite.token) {
          setInviteLink({
            url: `${window.location.origin}/invite/${invite.token}`,
            expiresAt: invite.expiresAt,
          });
        }
        setInviteFailed(!invite.ok);
      }
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    loadPack().catch((e) => {
      console.error("[pack] couldn't load the pack:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    }).finally(() => {
      // However the load ended, this screen has stopped reading, so the tabs'
      // own routes can have the connection now. Not for a run that was
      // replaced: the screen it would speak for is gone or loading again.
      if (alive) settleNavPrefetch(here);
    });
    return () => { alive = false; unsettleNavPrefetch(here); };
  }, [packId, reloadKey, leaveSignal]);

  // ── Open the session the link asked for (?study=1) ──────────────
  /**
   * `/pack/<id>?study=1` deals the deck straight away.
   *
   * The pack a student has just built is the one moment they are certain to
   * come back from — and "Start studying" on app/upload/page.tsx landed them
   * here on a page of cards to scroll, with the button that actually starts a
   * session somewhere in the header. Reading the intent off the URL means the
   * link can carry it: from the upload screen, from an email, from a calendar
   * entry made at the end of the last session (see components/SessionNextSteps).
   *
   * `window.location.search` rather than `useSearchParams`, which would need
   * this whole screen wrapped in a Suspense boundary — the `?mock` branch in
   * the load effect above reads the query the same way, for the same reason.
   *
   * The param is spent once and taken out of the URL. Left in, a refresh —
   * or the back button off the overlay — re-opens the session the student has
   * just closed, and the address bar goes on describing a session that ended.
   */
  const dealtFromUrl = useRef(false);
  useEffect(() => {
    if (dealtFromUrl.current || loading) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("study")) return;
    // Gated on the deck the overlay will be dealt: `?study=1` on a pack with
    // nothing to study would otherwise deal <StudyMode> an empty array. Built
    // here rather than read off the render, because the param has to survive
    // until the cards have loaded and the deck is worth dealing.
    const row = { id: packId ?? 0, title, flashcards };
    const deck = resumeOrderOf(row, cardProgress);
    if (deck.length === 0) return;
    // Today's cards whenever the pack has a today deck: the due ones, then the
    // unseen ones up to the daily review's cap — what /review would deal from
    // this pack. On a pack rated all the way through that is the cards that
    // came due, which is what a calendar event opens on the day it fires,
    // under the same "Due today — N" heading. This is also the link the upload
    // banner's "Start studying", the quiz's results and the home's streak CTA
    // point at, and it used to deal the unseen cards and then the whole rest
    // of the pack behind them, cards not due included. A pack never rated, or
    // with nothing due and nothing unseen, keeps `resumeOrderOf`: the whole
    // pack, unseen first, the honest answer to "study anyway".
    const todays = todayDeckFor(row, cardProgress, localDateKey());
    // `?study=missed&cards=1,4,7` is the quiz's "Study the N you missed": the
    // cards behind its wrong answers (lib/quiz-missed.ts), dealt here so they
    // are rated through `rateCard` on their real index like any other session.
    // A `cards` with nothing in it that survives `missedFromUrl` — a deck
    // edited since, a hand-typed link — falls back to `?study=1`'s deal below.
    const missed = missedDeal(params, flashcards);
    dealtFromUrl.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of an external system (the address bar), which has no value during render
    if (missed.length > 0) setStudyDeal({ pairs: missed, kind: "missed" });
    else setStudyDeal(todays ? todayDealOf(todays) : { pairs: deck, kind: "all" });
    params.delete("study");
    params.delete("cards");
    const query = params.toString();
    window.history.replaceState(null, "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [loading, packId, title, flashcards, cardProgress]);

  // ── Whose pack this is: the sample, or theirs (?sample=1, or its title) ──
  /**
   * The ready-made pack is a real `packs` row owned by the account that
   * pressed the button, so every ownership test on this screen says yes to it
   * — and three things on this screen answer wrongly because of it:
   *
   *  - The share prompt below. That card is the only unsolicited share in the
   *    signed-in product, it is asked once per account ever, and it latches on
   *    either answer. Firing it on a canned biology deck spends the account's
   *    one ask on material the student did not write: dismiss and they are
   *    never asked about the pack they go on to build, share and a classmate
   *    gets a link to our sample.
   *  - The end of every session on it. The student studying the sample has not
   *    made a pack of their own — that is what the button was for — and the
   *    summary ended on a price and a date to come back to our deck, with
   *    nothing pointing at the paste box. See `summaryOffer`.
   *  - The price under the cards, which is kept — a free owner is told Stydra
   *    is paid, sample or not — but told `sample`, because its usual line
   *    about a sixteen-card deck is "built at Pro size", and nobody built this.
   *
   * components/DemoPackOffer says so on the link rather than leaving this
   * screen to guess. Not off a stored mark — the webview three quarters of
   * this traffic arrives in answers a partitioned store with null instead of
   * throwing, so "no first-pack mark" would read as "not theirs" for every
   * returning student on a second device, and the prompt would be suppressed
   * for exactly the people it is for. And this screen is required to keep no
   * browser storage of its own besides: tests/study-plan-store.test.ts reads
   * this file raw, naming either store here is what it looks for.
   *
   * Sticky, and unlike `?study=1` not spent: the param stays in the address
   * bar so a refresh of the sample is still the sample. An effect rather than
   * a render-time read, for the reason the study effect gives — `window` has
   * no value during render — and the card cannot draw before this has run,
   * because it needs a pack that is still being fetched.
   *
   * But the link only speaks for the visit the button started, and the visits
   * after it arrive without it: the calendar link the sample's own summary
   * hands out, and the home screen's "Study anyway", both open it with
   * `?study=1` alone. So the row's title answers too. No column marks the
   * sample and one would be a migration; its title, which says "sample pack"
   * in each of the ten languages and has never changed, is the one thing on
   * the row that does — lib/demo-packs/titles.ts. The title as loaded rather
   * than the edit field's, so typing a new name does not change what the
   * screen around the field is.
   */
  const [fromSample, setFromSample] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of an external system (the address bar), which has no value during render
    setFromSample(new URLSearchParams(window.location.search).has("sample"));
  }, []);
  const isSample = fromSample || isSamplePackTitle(pack?.title);

  /**
   * Whether this browser is already holding an exam date for the account —
   * the one typed on onboarding, waiting for the first pack of their own
   * (lib/exam-intent.ts).
   *
   * Read for the sample only, where it decides whether the row under the
   * header asks at all: a student who answered "the 20th" one screen ago and
   * is asked again on the sample either repeats themselves or types another
   * day, and /upload then puts the onboarding one on their first pack.
   */
  const [examIntentHeld, setExamIntentHeld] = useState(false);
  useEffect(() => {
    if (!(isSample && userId)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of an external system (what this browser has stored), which has no value during render
    setExamIntentHeld(readExamIntent(userId) !== null);
  }, [isSample, userId]);

  /**
   * Whether the student studying their sample has made a pack of their own —
   * for the one sentence on this screen that is only true if they haven't.
   * See `summaryOffer`.
   *
   * A read of its own, because nothing loaded above answers it, and only on
   * the sample: every other pack costs nothing. One `packs` row of one column
   * at most, after the screen is up, and the summary it feeds is a whole
   * session away. `null` until it answers, and after a read that failed.
   */
  const [ownsOtherPack, setOwnsOtherPack] = useState<boolean | null>(null);
  const sampleOwned = isSample && isOwner;
  const shownPackId = pack?.id ?? null;
  useEffect(() => {
    if (!sampleOwned || !userId || shownPackId === null) return;
    let alive = true;
    void ownsPackBesides(supabase, userId, shownPackId).then((owns) => {
      if (alive) setOwnsOtherPack(owns);
    });
    return () => {
      alive = false;
    };
  }, [sampleOwned, userId, shownPackId]);

  // ── Rate card ───────────────────────────────────────────────────
  async function rateCard(cardIndex: number, ease: Ease, from?: CardProgress | null) {
    if (!pack) return;
    // Not a silent return. The caller is a student who has just pressed a
    // rating button, and saying nothing is what let a whole session run to
    // "Session complete" without a single write behind it. There is no signed
    // -out path here — the gate would have redirected — so a missing id means
    // we couldn't read the session, and this says so on the first card rather
    // than at the end of forty.
    if (!userId) {
      ratingRefused.current = true;
      setWriteError(t("pack.progressNotSaved"));
      return;
    }
    // The interval below is computed from `existing`, and a failed history read
    // leaves that undefined for every card in the deck — so a rating taken now
    // would be graded as a first sighting and write day-one spacing over a card
    // the student has known for a month. Losing one rating and saying so is the
    // cheaper of the two: the banner above the deck offers the retry that gets
    // the history back, and this is the same sentence a refused write gets.
    if (historyFailed) {
      ratingRefused.current = true;
      setWriteError(t("pack.progressNotSaved"));
      return;
    }
    // Not `.find`. The read above has no ORDER BY on it, so the first row for
    // a card that has two is whichever the heap handed back — and the interval
    // written below is graded from this row's count, so that made the next
    // sighting of a contested card a coin toss between "tomorrow" and "in a
    // month". `progressForCard` answers with the row db/one-row-per-key.sql
    // keeps, which is the one claiming the least progress.
    //
    // Unless the study deal hands over `from`: a rating changed with Prev in
    // the same deal grades from the card as that deal found it — `null` for a
    // card with no row then — so Hard then Easy writes what Easy alone would
    // have, not an interval grown from the Hard it replaced. See
    // lib/study-deck.ts.
    const existing = from === undefined ? progressForCard(cardProgress, cardIndex) : from ?? undefined;
    // `examDate` only ever shortens the interval (`clampToExam`), so a pack
    // with no date set, or one whose exam read failed and left it null, is
    // scheduled exactly as before.
    //
    // The card's own due date goes in too, because this screen deals cards
    // that aren't due — "Study", "Study again", `?study=1` and Recall all deal
    // the whole deck — and a success before the date is not a spaced recall.
    // `gradeCard` holds such a card on its rung instead of climbing it. Read
    // through `dayKey`, like every other stored day on this screen.
    const { reviewCount, nextReview } = gradeCard(
      ease, existing?.review_count ?? 0, new Date(), examDate, dayKey(existing?.next_review),
    );

    // The rating is applied to local state either way — interrupting a study
    // session over a failed write would be worse than a stale count. But it
    // does get surfaced, because the whole point of rating a card is that the
    // scheduler remembers it, and silently forgetting looks like the spaced
    // repetition simply doesn't work.
    //
    // `existing` still decides the interval — that's what the row is read for —
    // but no longer decides INSERT versus UPDATE. `saveCardRating` settles that
    // against the database instead of against this page's snapshot of it.
    //
    // A rating the connection lost is `queued` — kept and sent again when the
    // browser is back online (lib/rating-outbox.ts) — and the banner says it
    // didn't save until it has.
    const { error, created, queued } = await saveCardRating(supabase, {
      userId, packId: pack.id, cardIndex, ease, reviewCount, nextReview,
    });
    if (error) {
      if (queued) ratingQueued.current = true;
      else ratingRefused.current = true;
      setRatingsSavedNow(false);
      setWriteError(t("pack.progressNotSaved"));
    }
    // The account's first recall, if it is one. Not awaited: it costs a count
    // query the first time and nothing afterwards, and a rating must never wait
    // on a measurement. See lib/first-study.ts.
    else void trackFirstStudy(supabase, userId, created);

    // The date is the one part of the rating that does not survive a refused
    // write, and it is dropped on purpose.
    //
    // The tally, the three rating counts and "Last rated" are this session's
    // own record of what the student did, and they stay — that is what the
    // paragraph above is protecting. A `next_review` is a different kind of
    // claim: it is read straight back out of this array by the summary, which
    // draws "6 cards come back Thursday" and an Add-to-Google-Calendar button
    // beside it. On a pack with no prior ratings the refused write is what
    // *creates* that line, because `nextReview([])` is null and nothing is
    // drawn until a row appears. The student sets a reminder, comes back on
    // Thursday, and nothing is due — the scheduler never heard about it.
    //
    // `undefined` is the shape `lib/next-review.ts` already reads as
    // unscheduled, so the line and the calendar link simply don't render, and
    // the card stops counting as due for the rest of the session — which is
    // what the database actually holds. The next load re-reads the real rows.
    // components/ReviewSession.tsx has always worked this way: its date comes
    // from `landed`, which only the success branch appends to.
    setCardProgress((prev) => {
      const filtered = prev.filter((p) => p.card_index !== cardIndex);
      return [...filtered, {
        card_index: cardIndex, ease, review_count: reviewCount,
        next_review: error ? undefined : nextReview,
      }];
    });

    incrementReviewedToday(userId);
    // And the day itself. Rating a card is unambiguously studying, and the
    // load's call is fire-and-forget: it swallows its own failures by design,
    // so a Supabase blip during the mount used to cost the whole day even
    // though the student then sat and rated forty cards. This is a second
    // chance at it, and it's idempotent per day, so nothing double-counts.
    //
    // Its answer is kept: the finished summary says the streak only on a day
    // this write has said is on record (`dayRecorded`, read by StudyMode).
    void logStudySession(supabase, userId).then((recorded) => { if (recorded) setDayRecorded(true); });
    // A rated card is a session, and the install banner waits for one before
    // it asks — see lib/install-boot.ts for what asking sooner was costing.
    // Below the two calls above rather than between them: they are a pair, and
    // tests/failed-read-study.test.ts holds them adjacent on purpose.
    markFirstSessionDone();
  }

  // ── Exam date (set from pack page) ──────────────────────────────
  /**
   * Store an exam date. `true` when it landed.
   *
   * Takes the date rather than reading the panel's field, because the session
   * summaries ask for the same thing (components/SessionNextSteps) and a
   * second write path is a second opinion about what setting a date means —
   * it is also what drops the study plan the old date bought. The panel's own
   * field is the default, so the button below still calls it with no argument.
   *
   * A refused write leaves both panels open on the date the student typed,
   * which is what a retry needs.
   */
  async function saveExamDateHere(date: string = examInputHere): Promise<boolean> {
    if (!date || !userId || !pack) return false;
    // The banner a refused write raises here comes down only when its ✕ is
    // pressed, so without this a failed Save goes on saying the date wasn't
    // stored over the retry that stored it: the panel closes, the countdown
    // and "Generate plan" appear, and a red line above them tells the student
    // none of it reached the server. Some answer that by pressing Save a third
    // time, which is the duplicate row the comment below is about. Cleared on
    // the way in rather than on success, so it is also down while the retry is
    // still in flight.
    setWriteError(null);
    // Check-then-insert, and the unique key on (user_id, pack_id) that would
    // refuse the second row is db/one-row-per-key.sql's — applied since, and
    // only where it has been applied: two tabs, or a
    // stale `examDate` in this one, and the user ends up with two rows. The
    // read above is .single(), which PostgREST fails the same way for two rows
    // as for none — so the date they just set reads back as never set, and the
    // countdown and study plan both vanish.
    const { error, pulledTo } = await saveExamDate(supabase, userId, pack.id, date);
    if (error) {
      // The countdown and the study plan both read this date, so showing it as
      // set when it wasn't stored means both quietly disappear on reload.
      setWriteError(t("pack.examDateFailed"));
      return false;
    }
    setExamDate(date);
    // On the sample the date is also the answer to onboarding's question, so
    // it is kept where /upload looks for one: the first pack of their own gets
    // the day they said last, here, rather than an older one or none.
    //
    // Only while the sample is the one pack they have. A student with packs of
    // their own who dates the sample is planning the sample, and the day used
    // to land on whatever they uploaded next, a different subject's exam.
    if (isSample && ownsOtherPack === false) saveExamIntent(userId, date);
    // The save brought every card of this pack that was due after the exam's
    // ceiling in to it, so the rows on screen get the same move: the summary's
    // "Next review" line and the calendar link under it are read off this
    // array, and would go on naming a day after the exam until a reload.
    // `pulledTo` is null when the table was not changed — no cards to move, or
    // the move was refused — and then this is the same array back.
    setCardProgress((prev) => pullInToCeiling(prev, pulledTo));
    // A plan is about one exam date, so a new date is a new plan. Dropped from
    // storage as well as from state: the stored copy would be rejected on the
    // next visit anyway, and deleting it now is that same deletion done while
    // the student is watching rather than a day later.
    //
    // Unless we never read the old date. Then the panel invited a student who
    // has an exam set to set one, and the date they type is quite likely the
    // one already stored — so "it would be rejected anyway" is false, and this
    // would delete a plan that cost a model call and a slice of their monthly
    // quota. The store is keyed on the date, so leaving it is safe either way.
    setStudyPlan(null);
    setPlanTruncated(false);
    setPlanDay(null);
    if (!historyFailed) clearStudyPlan(userId, pack.id);
    setSettingExamHere(false);
    setExamInputHere("");
    return true;
  }

  /**
   * The Save of the row under the header: the same write, then the page goes
   * to the plan section the date unlocked. See `followDateToPlan`.
   *
   * Raised before the write and not after it, because the section mounts on
   * the render `setExamDate` causes, inside the await — by the time this
   * function has the answer the effect has already run. Lowered again when the
   * write was refused, so a later Save from somewhere else is not followed.
   */
  async function saveExamDateFromTopRow() {
    followDateToPlan.current = true;
    if (!(await saveExamDateHere())) followDateToPlan.current = false;
  }

  // ── Study plan ──────────────────────────────────────────────────
  // One at a time — see lib/single-flight.ts.
  const generateStudyPlan = useSingleFlight(runGenerateStudyPlan);

  async function runGenerateStudyPlan() {
    // `studyPairs` empty is a pack with nothing to plan around, and the button
    // is not drawn in that state — this catches a press already in flight when
    // the deck changed under it. It is the guard that stops a paid generation,
    // so it is checked here rather than trusted to the render.
    if (!examDate || studyPairs.length === 0) return;
    // On the way in, like every other write on this screen: the refusal below
    // comes down only by its ✕, so without this a student who retried the load,
    // got their history back and pressed Generate again would read their plan
    // under a red line saying we couldn't build one.
    setWriteError(null);
    // The four numbers this plan is written from — hard, medium, easy, unseen —
    // are counted off `cardProgress`, and a failed history read leaves that an
    // empty array. So the request would say every card in the deck is
    // unstudied and none of them is hard, about a pack the student may have
    // worked through for a month, and the model would faithfully plan a week
    // of first sightings. The same reasoning `rateCard` refuses on, and this
    // costs more than a rating: one model call, a slice of the month the
    // student is allowed, and a plan stored for up to seven days — so it
    // outlives the outage that made it wrong.
    //
    // Said out loud rather than by hiding the button. The banner explaining
    // the failure is at the top of a long page and this panel is at the
    // bottom; a Generate button that vanished would read as a feature that
    // isn't there. The write banner is fixed to the top of the viewport, so
    // the answer arrives where the student is looking.
    if (historyFailed) {
      setWriteError(t("pack.planNeedsHistory"));
      return;
    }
    // `examOver` below hides both buttons, so this is here for the press that
    // lands on a panel drawn before the date went by: this screen reads the
    // clock when it renders, and a tab left open over midnight keeps offering
    // yesterday's answer until something else makes it draw again. Answered by
    // opening the date field rather than by a refusal, because "which exam?"
    // is the only question left and that is where it gets asked.
    //
    // Below the `historyFailed` refusal and not above it, because everything
    // this screen puts up before a refusal is something the refusal has to take
    // back again — see tests/failed-read-study.test.ts. Nothing has been
    // started yet at this line; the panel opens onto a date field and stays
    // there.
    if (examUrgency(getDaysUntilExam(examDate)) === "over") {
      setSettingExamHere(true);
      setExamInputHere(examDate);
      return;
    }
    setGeneratingPlan(true);
    setShowPlan(true);
    // Cleared here rather than only set below, so a throw — or a Regenerate
    // that succeeds where the last one was cut — can't leave the note under a
    // plan it isn't about. The day counter is cleared for the same reason and
    // one more: after a failed Regenerate it would otherwise sit over an error
    // message, telling the student which day of a plan they no longer have.
    setPlanTruncated(false);
    setPlanDay(null);
    setPlanOutage(false);

    const daysLeft = getDaysUntilExam(examDate);

    // try/catch/finally is load-bearing: without it a network failure throws
    // out of here with generatingPlan still true, so the spinner runs forever
    // and the only button that could retry stays hidden behind it.
    try {
      const res = await fetchWithDeadline("/api/study-plan", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({
          packTitle: title, examDate, daysLeft, totalCards: cardCount,
          // The same four the student is looking at, and cards rather than
          // progress rows: `unstudied` used to be able to come out negative.
          hardCount: hardCardPairs.length, mediumCount, easyCount, unstudied: unseenCount,
          // The cards those four numbers are about. The prompt on the other
          // end ends "Prioritise the N hard cards and the M unstudied ones",
          // and this used to send the first fifteen of the deck for it to
          // plan around — which are fifteen cards chosen by array position,
          // out of a deck whose hard ones may all be in chapter seven. The
          // plan came back naming the topics at the front of the pack.
          flashcards: studyPlanCards(
            hardCardPairs.map((p) => p.card),
            unseenCards(packRow, cardProgress),
            flashcards,
            STUDY_PLAN_CARDS,
          ),
          language: locale,
        }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ plan?: string; truncated?: boolean }>(res);
      // Empty rather than the failure sentence, so that what gets written down
      // below is a plan and never a message about not having one.
      const plan = r.ok ? apiTextOr(r.data.plan, "") : "";
      // The plan pane is the only surface, so a refusal is rendered as the
      // plan. Preferred over the generic line because a 429 from the fair-use
      // limiter explains itself far better than "couldn't build a plan".
      setStudyPlan(plan || (r.ok ? t("pack.planFailed") : apiErrorMessage(r, t, "pack.planFailed")));
      // The code is kept, the sentence is not stored: only `plan` is written
      // down below, so an outage is never what tomorrow's visit opens on.
      setPlanOutage(!r.ok && isAiOutageCode(r.code));
      // A plan cut by the ceiling ends on day 4 of 7 and reads like a plan that
      // meant to.
      const truncated = Boolean(r.ok && r.data.truncated);
      if (truncated) setPlanTruncated(true);
      if (plan) {
        setPlanDay({ day: 1, total: studyPlanDays(daysLeft) });
        // Written down, because this cost a model call and a slice of the
        // month the student is allowed. Without it, coming back to the pack
        // tomorrow — which is what a day-by-day plan is for — showed the
        // Generate button again and charged for the answer a second time.
        saveStudyPlan(userId, packId, { plan, truncated, examDate, daysLeft });
      }
    } catch (err) {
      setStudyPlan(userMessage(err, t("pack.planFailed")));
    } finally {
      setGeneratingPlan(false);
    }
  }

  // ── Edit / share ────────────────────────────────────────────────

  /**
   * Open the editor on the pack as the database holds it now, over a copy
   * Cancel can put back.
   *
   * It used to open on what this page loaded when it was opened. A page left
   * open on a laptop still showed last night's cards after its owner corrected
   * one on a phone, and Save then wrote the old card back. So the four columns
   * are read again first, by id and by owner, and whichever of them moved is
   * put on screen before the editor opens: the copy kept for Cancel and for
   * Save's "what changed" is the current row. Cards keep their positions, as
   * at load, because card_progress addresses them by index.
   *
   * A read that fails, finds nothing or takes longer than `EDIT_READ_MS`
   * opens the editor on what is on screen, as before (lib/pack-edit.ts).
   */
  async function startEdits() {
    // One read a press: a second press while the first is out would open the
    // editor again, over whatever had been typed since.
    if (openingEdits.current) return;
    openingEdits.current = true;
    setEditOpening(true);
    let shown = { title, studyGuide, keyConcepts, flashcards };
    try {
      if (pack && userId) {
        const answer = await within(
          supabase.from("packs")
            .select("title, study_guide, key_concepts, flashcards")
            .eq("id", pack.id)
            .eq("user_id", userId)
            .maybeSingle(),
          EDIT_READ_MS,
        );
        // Up to three seconds have passed. If the student started studying in
        // them, that is what they are doing now: the press on Edit is dropped
        // and the screen under the overlay is left as it was.
        if (overlayNow.current) return;
        const row = answer && !answer.error ? answer.data : null;
        if (row) {
          const fresh = {
            title: typeof row.title === "string" ? row.title : shown.title,
            studyGuide: coerceSteps(row.study_guide),
            keyConcepts: coerceConcepts(row.key_concepts),
            flashcards: coerceStoredCards(row.flashcards),
          };
          // Only what moved is set, so a pack nobody else touched keeps the
          // arrays it had and nothing that reads them runs again.
          const moved = changedColumns(shown, fresh);
          if ("title" in moved) setTitle(fresh.title);
          if ("study_guide" in moved) setStudyGuide(fresh.studyGuide);
          if ("key_concepts" in moved) setKeyConcepts(fresh.keyConcepts);
          if ("flashcards" in moved) setFlashcards(fresh.flashcards);
          shown = fresh;
        }
      }
    } finally {
      openingEdits.current = false;
      setEditOpening(false);
    }
    setBeforeEdits(shown);
    // The slots a card was removed from before now are not drawn in the
    // editor. Read once, here: a card emptied by typing stays on screen.
    setGoneSlots(removedSlots(shown.flashcards));
    setConfirmCancel(false);
    setWriteError(null);
    // The share banner and the invite panel are not drawn while editing. A
    // question armed on either is not waiting, red, when they come back.
    setConfirmStopShare(null);
    setConfirmNewLink(null);
    setConfirmRevoke(null);
    setEditMode(true);
  }

  /**
   * Take card `i` out of the pack.
   *
   * A card added in this visit to the editor is simply taken out. One that
   * was in the pack when Edit opened is emptied where it stands and no longer
   * drawn, here or on the pack: card_progress addresses cards by index, so
   * every other card keeps its number and its ratings, and nothing is written
   * to card_progress at all (`removeCard`, lib/pack-edit.ts). Cancel puts it
   * back with everything else. Focus goes to the Remove of the card that takes
   * its place on screen, so the keyboard is not dropped to the top of the page.
   */
  function removeCardAt(i: number) {
    if (saving) return;
    const added = beforeEdits !== null && i >= beforeEdits.flashcards.length;
    focusRemoved.current = flashcards.filter((_, at) => at < i && !goneSlots.includes(at)).length;
    setFlashcards(removeCard(beforeEdits?.flashcards ?? null, flashcards, i));
    if (!added) setGoneSlots([...goneSlots, i]);
  }

  /**
   * One more card, at the end, empty, with the cursor in its question.
   *
   * At the end and nowhere else: card_progress addresses a card by its index,
   * so a card put in the middle would hand every later card the ratings of
   * the one before it. For the same reason a removed card leaves its slot
   * behind (`removeCardAt`). An added card left empty is not saved and is not
   * a change Cancel asks about (`dropBlankAdded`, lib/pack-edit.ts).
   */
  function addCard() {
    if (saving) return;
    if (flashcards.length >= EDIT_CARD_CAP) return;
    focusAdded.current = true;
    setFlashcards([...flashcards, { question: "", answer: "" }]);
  }

  /**
   * Put the pack back the way Edit found it.
   *
   * Asks once when anything actually changed. Before this, Cancel kept the
   * rewrite and lied about it; now it destroys the rewrite, and a mis-tap on a
   * button beside Save is exactly how a student loses twenty minutes of typing.
   * `/notes` and `/upload` ask the same way, and the answer is the same shape:
   * a second press, on a button whose label has changed to the question.
   */
  function cancelEdits() {
    const kept = beforeEdits;
    // An added card nobody typed in is not work to lose: Cancel does not ask
    // about it, and the restore below takes it off the screen.
    const cards = dropBlankAdded(kept?.flashcards ?? null, flashcards);
    const changed = !kept || JSON.stringify(kept) !== JSON.stringify({ title, studyGuide, keyConcepts, flashcards: cards });
    if (changed && !confirmCancel) { setConfirmCancel(true); return; }
    if (kept) {
      setTitle(kept.title);
      setStudyGuide(kept.studyGuide);
      setKeyConcepts(kept.keyConcepts);
      setFlashcards(kept.flashcards);
    }
    setConfirmCancel(false);
    setWriteError(null);
    setEditMode(false);
  }

  async function saveEdits() {
    // Nothing to scope the write to. Only the owner can reach this button, and
    // the owner is signed in, so this is unreachable — but an unscoped save is
    // not the fallback for an unreadable session.
    if (!userId || !pack) { setWriteError(t("pack.saveFailed")); return; }
    // Only the columns this editor changed since Edit opened it. All four went
    // every time, so renaming a pack on a page that had been open a while wrote
    // that page's old cards over a correction made somewhere else since. With
    // nothing changed there is nothing to send, and Save closes the editor.
    //
    // An added card left empty at the end is not sent and is not a change, and
    // it comes off the screen when the editor closes: the list would otherwise
    // end in an empty card the database does not have, at an index the next
    // Add would be saved under.
    const cards = dropBlankAdded(beforeEdits?.flashcards ?? null, flashcards);
    const changes = changedColumns(beforeEdits, { title, studyGuide, keyConcepts, flashcards: cards });
    if (Object.keys(changes).length === 0) {
      setFlashcards(cards);
      setConfirmCancel(false);
      setWriteError(null);
      setEditMode(false);
      return;
    }
    // The cards past the ones the generator made go out marked as added, so
    // the size this pack was built at can still be read off the row after its
    // owner has grown it (`builtCardCount`). Only when the cards go at all.
    if (changes.flashcards) changes.flashcards = markAdded(changes.flashcards, builtCards);
    setSaving(true);
    setWriteError(null);
    try {
      // Staying in edit mode on failure is the point: leaving it would drop the
      // user back to the saved copy and their rewritten cards would be gone
      // with no way to recover them. The old code closed the editor
      // unconditionally and reported nothing.
      //
      // `wroteNothing` rather than a bare error check, because this screen is
      // also reachable by someone a pack was shared with: their update matches
      // zero rows, which is a success with an empty result, and the editor
      // would close over work that was never saved.
      //
      // It matches zero rows because of `user_id`, not because of a policy in
      // the dashboard that this repo cannot see. Editing is owner-only in the
      // UI, so saying so in the filter costs a collaborator nothing they were
      // offered — and it turns "we hope the database refuses" into a refusal.
      const result = await supabase.from("packs")
        .update(changes)
        .eq("id", pack.id)
        .eq("user_id", userId)
        .select("id");
      if (wroteNothing(result)) {
        setWriteError(t("pack.saveFailed"));
        return;
      }
      setFlashcards(cards);
      setConfirmCancel(false);
      setEditMode(false);
    } catch {
      setWriteError(t("pack.saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  // No network, no spend, nothing to guard against a double press: the cards
  // are already in memory because they're on the screen behind this button.
  function exportCards() {
    downloadFile(
      CSV_BOM + cardsToCsv(flashcards),
      exportFilename(pack?.title ?? "", "csv", "stydra-cards"),
      "text/csv",
    );
  }

  /**
   * Mint the share link, and hand it back as well as putting it on the screen.
   *
   * The return value is for `sharePack`, which has to pass the URL to the
   * phone's share sheet in the same tick — `setShareUrl` is a message to the
   * next render, and reading `shareUrl` a line after calling this gets the
   * value from before. Null means the write failed, which the banner is
   * already saying; the caller's job is to not then open a sheet on nothing.
   */
  async function generateShareLink(): Promise<string | null> {
    if (!pack) return null;
    setSharing(true);
    setWriteError(null);
    try {
      // Inside the try: `crypto.getRandomValues` is undefined outside a secure
      // context, so on any plain-http origin this threw before the request was
      // ever made and left Share spinning with nothing said.
      // Minted for this pack: the id names the row it opens (lib/share-link.ts).
      const shareId = newShareId(pack.id);
      // shareId is generated locally, so showing the URL without checking the
      // write handed out links to /share/<id> that nothing resolves — the
      // recipient saw "pack not found" and the sharer had no idea why.
      if (!(await writeShareId(supabase, pack.id, userId, shareId))) {
        setWriteError(t("pack.shareFailed"));
        return null;
      }
      const url = `${window.location.origin}/share/${shareId}`;
      setShareUrl(url);
      // Once the link resolves, the same moment the sharer is shown it. The
      // reader's end is `share_saved` in app/share/[share_id]/SharePackView.tsx.
      track("share_created", { userId: userId ?? undefined });
      return url;
    } finally {
      setSharing(false);
    }
  }

  /**
   * Hand this pack to somebody, in whatever way the device in their hand has.
   *
   * Three quarters of this app's traffic arrives from Instagram on a phone,
   * where the way you send a link is the system sheet — and this app had never
   * called for one. What it had was a field with the link in it and a Copy
   * button, which is the desktop answer, and on a phone is a long-press, two
   * drag handles and a paste into the right app.
   *
   * So: the sheet where there is one, the clipboard where there isn't — which
   * is desktop, and also the in-app browsers a lot of these readers are in.
   * A cancelled sheet counts as handled: they saw the list of apps and chose
   * none, and answering that by shoving the link into their clipboard and
   * claiming "Copied!" would be the app talking over them.
   *
   * The `catch` falls through to the clipboard for everything else, because
   * the one failure that isn't a cancel is Safari refusing a share it no
   * longer considers part of a gesture — the write above took a round trip —
   * and there the copy is the whole point of the press.
   */
  async function sharePack(): Promise<boolean> {
    const stored = shareUrl ?? (await generateShareLink());
    if (!stored) return false;
    // In the sharer's language, added here rather than stored — see `shareLinkFor`.
    const url = shareLinkFor(stored, locale);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        return true;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return true;
      }
    }
    const ok = await copyText(url);
    // The link is on the screen either way now, in the panel below: `shareUrl`
    // is set, so a refused clipboard is a selectable field rather than a wall.
    if (!ok) shareField.current?.focus();
    reportCopy(copyTimer, setCopied, ok ? "ok" : "failed");
    return true;
  }

  /** Give the link back. See lib/share-link.ts for why the check matters. */
  async function stopSharing() {
    if (!pack) return;
    setUnsharing(true);
    setWriteError(null);
    try {
      // The banner comes down only once the row says the link is gone.
      if (!(await writeShareId(supabase, pack.id, userId, null))) {
        setWriteError(t("pack.unshareFailed"));
        return;
      }
      setShareUrl(null);
      reportCopy(copyTimer, setCopied, "idle");
    } finally {
      setUnsharing(false);
      // Done or refused, the question has been answered: a failure leaves the
      // button reading Stop sharing, to be asked again from the start.
      setConfirmStopShare(null);
    }
  }

  /**
   * Copy the share link, and when the clipboard refuses, hand it over anyway.
   *
   * "Copy failed" on its own is a dead end on the device this matters on. The
   * clipboard is refused exactly where there is no other route to it — an
   * insecure origin, a webview, a Safari that did not attribute the write to a
   * gesture — and the link is then a string on a page, to be got at by
   * long-pressing text and dragging two handles. Selecting the field is the
   * manual copy: one press of the phone's own Copy bubble, or ⌘C.
   */
  async function copyLink() {
    if (!shareUrl) return;
    const ok = await copyText(shareLinkFor(shareUrl, locale));
    if (!ok) shareField.current?.focus();
    reportCopy(copyTimer, setCopied, ok ? "ok" : "failed");
  }

  async function generateInviteLink() {
    if (!userId || !pack) return;
    setInviteLoading(true);
    setWriteError(null);
    try {
      // Replace, not add. The button beside this one says "New link", and it
      // used to mean "another link" — see lib/pack-invite.ts.
      const result = await replaceInvite(supabase, pack.id, userId);
      // No token means no invite. Without the else the button just stopped
      // spinning and produced nothing, which reads as a dead button.
      // Either way the panel now knows what is open, so it stops saying it
      // couldn't check: a link it just made, or none, because the revoke half
      // of the replace went through.
      if (result.ok) {
        setInviteLink({
          url: `${window.location.origin}/invite/${result.token}`,
          expiresAt: result.expiresAt,
        });
        // `replaceInvite` deletes the old row before it inserts the new one, so
        // whatever the owner copied a moment ago stopped resolving as this
        // succeeded. Leaving "✓ Copied!" standing beside a URL that has just
        // changed reads as "the link above is the one on your clipboard", and
        // it isn't — they paste it, send it, and hear about the 404 from the
        // classmate. The unconditional 2s timeout means the claim can't outlive
        // two seconds; two seconds is long enough to press send.
        reportCopy(inviteCopyTimer, setInviteCopied, "idle");
        setInviteFailed(false);
      } else if (result.previous === "gone") {
        // The old row was deleted and the new one never arrived. The token
        // still printed above this message stopped resolving a moment ago, so
        // it comes off the screen — otherwise the owner copies it, sends it,
        // and hears about it from the classmate it 404s for.
        setInviteLink(null);
        reportCopy(inviteCopyTimer, setInviteCopied, "idle");
        setInviteFailed(false);
        setWriteError(t("pack.inviteReplaceFailed"));
      } else {
        setWriteError(t("pack.inviteFailed"));
      }
    } finally {
      setInviteLoading(false);
      setConfirmNewLink(null);
      setConfirmRevoke(null);
    }
  }

  /**
   * Close the door.
   *
   * The panel only takes the link off screen once the database says the row is
   * gone. Zero rows deleted counts as a failure here even though it is what a
   * second tab that already revoked would see: the common cause of zero is a
   * policy filtering the delete out, and "revoked" over a link that still
   * works is the answer nobody checks again.
   */
  async function revokeInviteLink() {
    if (!userId || !pack) return;
    setRevoking(true);
    setWriteError(null);
    try {
      const { ok, removed } = await revokeInvites(supabase, pack.id, userId);
      if (!ok || removed === 0) {
        setWriteError(t("pack.revokeInviteFailed"));
        return;
      }
      setInviteLink(null);
      reportCopy(inviteCopyTimer, setInviteCopied, "idle");
      setInviteFailed(false);
    } finally {
      setRevoking(false);
      setConfirmRevoke(null);
      setConfirmNewLink(null);
    }
  }

  /**
   * Ask again for the list the panel couldn't get.
   *
   * The list is where a removal starts, so a dropped request has to be
   * recoverable from inside the panel. The alternative was reloading the pack —
   * which re-fetches the cards, the progress, the plan and the guide to fix one
   * failed request, and which nothing on the screen suggested to try.
   */
  async function retryMembers() {
    if (!pack) return;
    const signal = leaveSignal();
    setMembersLoading(true);
    try {
      const list = await fetchMembers(pack.id, signal);
      if (signal.aborted) return;
      if (list) setMembers(list);
      setMembersFailed(list === null);
    } finally {
      setMembersLoading(false);
    }
  }

  /**
   * Take one person out of the pack.
   *
   * The name comes off the list only once the server says a row went. A delete
   * that matched nothing comes back 409 rather than 200 for exactly this: the
   * owner is about to be told someone no longer has their notes, and that
   * sentence has to be true.
   */
  async function removeMember(memberId: string) {
    if (!pack) return;
    setRemovingId(memberId);
    setWriteError(null);
    try {
      const result = await requestRemoval(pack.id, memberId);
      if (!result.ok) {
        setWriteError(apiErrorMessage(result, t, "pack.removeMemberFailed"));
        return;
      }
      setMembers((prev) => prev?.filter((m) => m.userId !== memberId) ?? null);
      setConfirmRemove(null);
    } catch {
      setWriteError(t("pack.removeMemberFailed"));
    } finally {
      setRemovingId(null);
    }
  }

  /**
   * The other half of the same door: leaving a pack somebody shared with you.
   *
   * Nobody should need the owner's cooperation to stop being in a study group,
   * so this is the member removing themselves — the same request, and the same
   * rule in lib/pack-members.ts allows it. A full navigation rather than a
   * router push: the pack stops being readable the moment this succeeds, and
   * staying on a screen full of content that is no longer yours is worse than
   * a reload.
   */
  async function leavePack() {
    if (!userId || !pack) return;
    setLeaving(true);
    setWriteError(null);
    try {
      const result = await requestRemoval(pack.id, userId);
      if (!result.ok) {
        setWriteError(apiErrorMessage(result, t, "pack.leaveFailed"));
        return;
      }
      window.location.href = "/dashboard";
    } catch {
      setWriteError(t("pack.leaveFailed"));
    } finally {
      setLeaving(false);
    }
  }

  /**
   * The owner's end of the same door, and the only irreversible one in the app
   * besides deleting the account.
   *
   * The navigation happens only after the server has confirmed it, for the same
   * reason leavePack() waits: sending someone to a dashboard that still lists
   * the pack, because the delete failed and nothing said so, is how a person
   * ends up pressing delete three times and never trusting that it worked.
   */
  async function deleteThisPack() {
    if (!pack) return;
    setDeletingPack(true);
    setWriteError(null);
    try {
      const result = await requestPackDeletion(pack.id);
      if (!result.ok) {
        setWriteError(apiErrorMessage(result, t, "pack.deletePackFailed"));
        return;
      }
      window.location.href = "/dashboard";
    } catch {
      setWriteError(t("pack.deletePackFailed"));
    } finally {
      setDeletingPack(false);
    }
  }

  // The same refusal, the same answer — see `copyLink` above.
  async function copyInviteLink() {
    if (!inviteLink) return;
    const ok = await copyText(shareLinkFor(inviteLink.url, locale));
    if (!ok) inviteField.current?.focus();
    reportCopy(inviteCopyTimer, setInviteCopied, ok ? "ok" : "failed");
  }

  // ── Remap helpers for filtered study modes ───────────────────────
  function remapProgress(pairs: { card: Flashcard; idx: number }[]): CardProgress[] {
    return pairs.map(({ idx }, sessionIdx) => {
      const prog = progressForCard(cardProgress, idx);
      return prog ? { ...prog, card_index: sessionIdx } : { card_index: sessionIdx, ease: null, review_count: 0 };
    });
  }

  // ── Render ───────────────────────────────────────────────────────
  // Three states, not one array: see lib/pack-members.ts. There is deliberately
  // no `members` to read while the list is loading, so the compiler asks which
  // of "nobody joined" and "we don't know yet" a zero here means.
  // Same retry as every other screen that can fail to load: clear the banners,
  // put the spinner back, and run the effect again. Shared, because a retry
  // that cleared only the banner it was drawn under would leave the other one
  // up over a load that had by then succeeded.
  const retry = () => {
    setLoadFailed(false);
    setHistoryFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const roster = membersPanel(members, membersFailed);
  // And what may be said about how many of them there are, which is a different
  // question from what the panel draws: `roster.members` is `[]` for a read that
  // never landed, so counting it answers "nobody has joined" to "we couldn't
  // check". There used to be a `joined` here doing exactly that, and the toolbar
  // button — the only part of this the owner sees without opening anything —
  // was drawn from it. See `membersBadge` in lib/pack-members.ts.
  const badge = membersBadge(members);
  const daysLeft = examDate ? getDaysUntilExam(examDate) : null;
  const isUrgent = examUrgency(daysLeft) === "soon";
  // A study plan is a schedule of the days between now and the exam, so once
  // the exam has been sat there is nothing left to schedule. The request went
  // out with a negative `daysLeft` all the same, `studyPlanDays` clamped it to
  // one, and a model call plus a slice of the month the student is allowed
  // bought a one-day cram plan for a paper already written. `readStudyPlan`
  // then threw that plan away the next morning for having run out of days — so
  // the app already held it worthless while this panel went on offering to buy
  // it again, under a red pill in the same row saying the exam was over.
  //
  // Read off `examUrgency` rather than off the number, so this and the pill
  // beside it cannot come to different views about whether the exam has been.
  // Hidden rather than refused out loud, unlike `historyFailed` in
  // `runGenerateStudyPlan`: the reason there is a banner at the top of a long
  // page, and the reason here is the pill this button is sitting next to, with
  // "✏️ Change date" one line above it.
  const examOver = examUrgency(daysLeft) === "over";
  // Worked out here rather than held in a state, so it is a reading of the
  // clock at the moment the panel is drawn instead of a number that was true
  // when the pack loaded. Null until the owner has a link, and null for a link
  // whose expiry came back unreadable.
  const inviteExpiry = inviteLink && inviteExpiryLine(inviteLink.expiresAt);

  /**
   * Whether this screen is putting a price in front of its reader, and the one
   * thing that counts it.
   *
   * The offer is drawn twice — once under the cards, once inside the recall
   * summary, which is a fixed overlay over the same screen — and both are drawn
   * under this boolean, so `upgrade_shown` stays one row per screen rather than
   * one row per place a price appears. That is the same defect the dashboard
   * had (app/signed-in-home.tsx), and `upgrade_shown` is the denominator of
   * shown→checkout, which is the rate the ad budget is judged on: counting one
   * impression twice halves it.
   *
   * Drawing it is not showing it, which is the second half of that denominator.
   * The event used to fire on the render that decided a price *existed* on this
   * screen, while the panel itself sat below every card, every concept and the
   * study plan: a pack opened and closed at the top counted as an offer made,
   * and "12 accounts have ever seen a price" was an upper bound on a number the
   * pricing argument rests on. So the panel reports itself, from an
   * IntersectionObserver, and this counts what was actually on screen.
   *
   * `plan === "free"` positively, for the reason lib/plan.ts gives: `plan` is
   * whatever Lemon Squeezy wrote on the profile row, and a tier sold before it
   * is named in this build arrives as a string nothing here recognises — behind
   * an account that is already paying. It is also null until the profile read
   * answers, so nothing is counted, and nothing is offered, before we know.
   *
   * Owner only — a pack somebody shared is not this reader's to upgrade around
   * — and not in edit mode, where every other press on the screen saves
   * something.
   *
   * Not "and not the sample". The price under the sample's cards is a real
   * price on screen, drawn for the reason its mount gives — nobody should study
   * here for days without learning Stydra is paid — so it is counted like any
   * other. What the sample changes is which sentence that panel leads with
   * (`sample` on ProOffer) and what the session summaries end on
   * (`summaryOffer`), where no price is drawn and so none is counted.
   */
  const offersUpgrade = pack !== null && isOwner && !editMode && plan === "free";
  const [offerSeen, setOfferSeen] = useState(false);
  // Stable, or the observer inside every ProOffer is rebuilt on every render of
  // a screen that re-renders on every card rating.
  const markOfferSeen = useCallback(() => setOfferSeen(true), []);
  useFunnelOnce("upgrade_shown", offerSeen, {
    userId: userId ?? undefined,
    email: userEmail ?? undefined,
    refusalCode: SURFACE,
  });

  /**
   * Whether the next pack this student builds is their first — and so built at
   * Pro size, free (lib/plan.ts, FIRST_PACK_TERMS).
   *
   * Asked for the reader of a claimed /try demo. Their six cards came with an
   * account and no `api_usage` row (app/claim/page.tsx writes none), so the
   * first pack they build from their own notes is built at Pro size on the
   * free plan. The offer under those cards said only that Pro builds that many
   * from the same notes, for a price — true, and it sold them the one thing
   * their next press gives away. With this, ProOffer says that press comes
   * first and makes it the bright button.
   *
   * The same query the route asks when they press (`neverGenerated`, which
   * `isFirstFreePack` calls), so the sentence cannot promise a size the server
   * then declines to build. Only where a price is drawn, and only below the
   * free size: at it the panel draws the padlocked cards and above it steps
   * aside for one line, and both are about the deck on screen. The sample is
   * refused inside ProOffer (`firstFree`), where `sample` already decides what
   * the panel says, rather than by a second `!isSample` here —
   * tests/share-prompt.test.ts holds the marker to refusing one thing on this
   * page. The sample's sixteen cards are over the free size unless somebody
   * trims them, and then the count is read and ProOffer still says nothing.
   * `null` until it answers, and a read that failed answers "not the first", as
   * the route would.
   */
  const [firstPackAhead, setFirstPackAhead] = useState<boolean | null>(null);
  const asksFirstPack = offersUpgrade && builtCards < PLAN_CARDS.free;
  useEffect(() => {
    if (!asksFirstPack || !userId) return;
    let alive = true;
    void neverGenerated(supabase, userId).then((first) => {
      if (alive) setFirstPackAhead(first);
    });
    return () => {
      alive = false;
    };
  }, [asksFirstPack, userId]);

  /**
   * What every session summary ends with: the day this deck comes back, the
   * exam date, and a calendar link for each.
   *
   * Built here rather than inside the overlays because all four of them end
   * the same way and every number in it belongs to this screen — the progress
   * rows, the exam date, the save path. The rows are the live state, not the
   * overlay's frozen snapshot, so the day quoted on the summary accounts for
   * the session that has just been rated.
   *
   * Signed out, there is nothing to say: no schedule, no date to store, and
   * `saveExam` would refuse the write. A pack somebody shared still gets it —
   * a classmate studying it has their own ratings and their own exam.
   *
   * The sample gets the date and nothing to do about it: no exam is sat on our
   * deck, and a calendar event would book the student back into ours. See
   * `summaryBridge` for what it gets instead.
   */
  const nextSteps = userId && pack ? (
    <SessionNextSteps
      userId={userId}
      packId={pack.id}
      packTitle={title}
      next={nextReview(cardProgress, today)}
      examDate={examDate}
      onSaveExam={saveExamDateHere}
      sample={isSample}
    />
  ) : null;

  /**
   * On the ready-made sample, the way to a pack of the student's own — the
   * first thing under a session summary's buttons.
   *
   * The sample is the flow built for an account with no notes to hand, and
   * sixteen cards later its summary offered "Study again" on our deck, "Done"
   * back to our deck's overview, a date to come back to our deck, and a price.
   * Nothing on it led to the paste box, and the pack they make there is the
   * one the product is for: the sample is kept out of `first_pack` on purpose,
   * so a student who stops here is an account that never started. Making their
   * own pack is the next step, not paying for more of ours.
   *
   * First, and on the paused panel too. It used to ride in the price's slot,
   * so it inherited the price's place and the price's gate: under the whole
   * return block — the date, an exam-date button, a calendar link and, inside
   * Instagram, the way-back strip — at y994 of an 844px Instagram view at 390
   * wide and y1165 in Sinhala at 320; and behind `allDone`, so the sampler who
   * pressed Exit five cards in, the one most likely to be looking for the way
   * out of our deck, was shown no way at all. The price keeps both, for the
   * reasons on the overlays; this asks for nothing. And the return block under
   * it is cut to the date on the sample — see `sample` in
   * components/SessionNextSteps.
   *
   * All four overlays, not the first: `?sample=1` stays in the address bar for
   * the visit, and a student who presses Done can go on to Recall, Weak spots
   * or Due on the same deck. One node, so none of them can drift. The link is
   * the demo bridge's, for the reason given there — `?draft=try` reopens the
   * /try notes when this browser still holds them, and an empty form when it
   * does not. Owner only, as that bridge is: a classmate studying a sample
   * someone shared with them was never sold to here either.
   *
   * The sampler `ownsOtherPack` has said owns nothing else is asked what they
   * are studying, in place — components/TopicStart, with the link to the
   * notes box under it. That link alone was what they got, and without /try's
   * notes in this browser it opens an empty box that wants 200 characters: on
   * 2026-09-25 a paid signup rated fifteen of the sixteen cards, pressed it,
   * reached that box and left. A subject is one line, and /upload builds from
   * it straight away.
   *
   * Only once the read has said no. The sample stays in the library beside the
   * packs the student goes on to make, and the home screen's "Study anyway"
   * brings it back weeks later — and a form that builds "my first pack" would
   * say so to the student with a library of their own. Anyone else, and anyone
   * the read has not answered for, keeps "Create new pack": true of every
   * sampler, first or not, centred by its own row the way the summary's
   * buttons are.
   *
   * `summaryAsksTopic` is which of the two it is, named once and handed to the
   * overlays beside the node: the question is taller than the button, and the
   * summary makes room for it — see `bridgeAsksTopic` on StudyMode. A summary
   * keeps the pair it opened with, so a read that answers while one is on
   * screen changes the next one, not that one (lib/held-bridge.ts).
   */
  const summaryAsksTopic = isSample && isOwner && ownsOtherPack === false;
  const summaryBridge = summaryAsksTopic ? (
    <TopicStart userId={userId} />
  ) : isSample && isOwner ? (
    <div className="flex justify-center">
      <Link href="/upload?draft=try" className="btn-glow inline-flex px-5 py-2.5 text-sm">
        {t("pack.createNewPack")}
      </Link>
    </div>
  ) : null;

  /**
   * What every other session summary ends on, under the buttons and the next
   * steps: the Pro offer. Never on the sample, whose summary carries
   * `summaryBridge` instead — decided first, because every sampler is a free
   * owner and would otherwise take this branch.
   */
  const summaryOffer = isSample && isOwner ? null : offersUpgrade ? (
    <ProOffer userId={userId} email={userEmail} cards={builtCards}
      firstPackAhead={firstPackAhead === true} onSeen={markOfferSeen} />
  ) : null;

  // The header's "My packs" is on screen from the first paint, so by default
  // it prefetched /dashboard in the middle of this page's reads. It waits for
  // them the way the bottom nav's tabs do — held, not switched off, so a
  // student heading back to their packs still finds them instant.
  //
  // The Quiz and "Study with the tutor" buttons take the same hold. They are
  // drawn as soon as the cards are, and on the sample pack that is inside the
  // same wait: two /quiz and /voice-tutor route requests left before the first
  // card was up, on every Slow 4G run. Released, they prefetch as they did.
  const heldPrefetch = useNavPrefetch(usePathname());

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      {/* A failed write has to be visible from inside the study and recall
          overlays too — they're fixed z-50 and cover the page — so this sits
          above them rather than inside <main id="main" tabIndex={-1}>. */}
      {/* Not while editing: there the failure is a failed Save, and the bar
          Save was pressed on says it, once (components/PackEditBar.tsx). */}
      {writeError && !editMode && (
        <div role="alert" className="fixed inset-x-0 top-0 z-[60] flex items-start justify-center px-4 pt-4 safe-top">
          <div className="pop flex max-w-md items-start gap-3 px-4 py-3 text-sm" style={{
            background: "color-mix(in srgb, #F87171 14%, var(--surface))",
            border: "1px solid color-mix(in srgb, #F87171 45%, var(--surface))",
            color: "#F87171",
          }}>
            <span className="flex-1">{writeError}</span>
            {/* Full opacity — see the matching banner on the dashboard. */}
            <button onClick={() => setWriteError(null)} aria-label={t("common.close")}
              className="shrink-0 font-medium"><Icon name="x" size={16} weight={2} /></button>
          </div>
        </div>
      )}
      {/* The same place, once the outbox has sent every rating that banner
          was about. */}
      {!writeError && ratingsSavedNow && (
        <div role="status" className="fixed inset-x-0 top-0 z-[60] flex items-start justify-center px-4 pt-4 safe-top">
          <div className="pop flex max-w-md items-start gap-3 px-4 py-3 text-sm" style={{
            background: `color-mix(in srgb, ${S.primary} 14%, var(--surface))`,
            border: `1px solid color-mix(in srgb, ${S.primary} 45%, var(--surface))`,
            color: S.primary,
          }}>
            <span className="flex-1">{t("ratingOutbox.savedNow")}</span>
            <button onClick={() => setRatingsSavedNow(false)} aria-label={t("common.close")}
              className="shrink-0 font-medium"><Icon name="x" size={16} weight={2} /></button>
          </div>
        </div>
      )}

      {/* Study modes */}
      {studyDeal && studyDeal.pairs.length > 0 && (
        <StudyMode
          flashcards={studyDeal.pairs.map((p) => p.card)}
          cardProgress={remapProgress(studyDeal.pairs)}
          onRate={(sessionIdx, ease, from) => rateCard(studyDeal.pairs[sessionIdx].idx, ease, from)}
          onExit={() => setStudyDeal(null)}
          modeLabel={studyDeal.kind === "unrated"
            ? t("pack.notStudiedLabel")
            : studyDeal.kind === "due"
              ? t("pack.dueTodayLabel", { count: studyDeal.pairs.length })
              : studyDeal.kind === "today"
                ? t("pack.todayLabel", { count: studyDeal.pairs.length })
                : studyDeal.kind === "missed"
                  ? t("pack.missedLabel", { count: studyDeal.pairs.length })
                  : t("pack.allCards")}
          missedFromQuiz={studyDeal.kind === "missed"}
          quizHref={`/quiz/${id}`}
          onRetake={() => { forgetFinishedQuiz(userId, packId); }}
          streakFor={userId}
          dayRecorded={dayRecorded}
          nextSteps={nextSteps}
          offer={summaryOffer}
          bridge={summaryBridge}
          bridgeAsksTopic={summaryAsksTopic}
        />
      )}
      {recallMode && studyPairs.length > 0 && (
        <RecallMode
          flashcards={studyPairs.map((p) => p.card)}
          onRate={(sessionIdx, ease) => rateCard(studyPairs[sessionIdx].idx, ease)}
          onExit={() => setRecallMode(false)}
          nextSteps={nextSteps}
          offer={summaryOffer}
          bridge={summaryBridge}
          bridgeAsksTopic={summaryAsksTopic}
        />
      )}
      {weakSpotsMode && weakSpotsPairs.length > 0 && (
        <StudyMode
          flashcards={weakSpotsPairs.map((p) => p.card)}
          cardProgress={remapProgress(weakSpotsPairs)}
          onRate={(sessionIdx, ease, from) => rateCard(weakSpotsPairs[sessionIdx].idx, ease, from)}
          onExit={() => setWeakSpotsMode(false)}
          modeLabel={t("pack.weakSpotsLabel", { count: weakSpotsPairs.length })}
          streakFor={userId}
          dayRecorded={dayRecorded}
          nextSteps={nextSteps}
          offer={summaryOffer}
          bridge={summaryBridge}
          bridgeAsksTopic={summaryAsksTopic}
        />
      )}
      {dueMode && duePairs.length > 0 && (
        <StudyMode
          flashcards={duePairs.map((p) => p.card)}
          cardProgress={remapProgress(duePairs)}
          onRate={(sessionIdx, ease, from) => rateCard(duePairs[sessionIdx].idx, ease, from)}
          onExit={() => setDueMode(false)}
          modeLabel={t("pack.dueTodayLabel", { count: duePairs.length })}
          streakFor={userId}
          dayRecorded={dayRecorded}
          nextSteps={nextSteps}
          offer={summaryOffer}
          bridge={summaryBridge}
          bridgeAsksTopic={summaryAsksTopic}
        />
      )}

      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        {/* prefetch={false}: this is on screen from the first paint, so by
            default the pack page fetched the landing page's route and code
            while its own reads were still in flight — inside the wait for the
            first card, for a link almost nobody on a pack taps. */}
        <Link href="/" prefetch={false} className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate text-lg sm:text-xl font-semibold">Stydra</span>
        </Link>
        <Link href="/dashboard" prefetch={heldPrefetch} className="btn-ghost px-4 py-2 text-sm">
          {t("pack.myPacks")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>{t("pack.loadingPack")}</p>}
        {/* A signed-in reader and no such pack of theirs. Most often a
            classmate who was sent this address, read the signed-out screen,
            made an account and came back: it used to be one grey line with
            nothing to press. Said, with why, and two ways on. */}
        {!loading && !pack && !loadFailed && (
          <div className="mx-auto mt-12 max-w-md text-center" data-pack-not-found="">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-balance">{t("pack.packNotFound")}</h1>
            <p className="mt-3 text-base" style={{ color: S.prose }}>{t("pack.notYoursBody")}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/dashboard" prefetch={heldPrefetch} className="btn-glow inline-flex items-center justify-center px-5 py-2.5 text-sm" style={{ minHeight: 44 }}>
                {t("pack.myPacks")}
              </Link>
              <Link href="/upload" className="btn-ghost inline-flex items-center justify-center px-5 py-2.5 text-sm" style={{ minHeight: 44 }}>
                {t("pack.createNewPack")}
              </Link>
            </div>
          </div>
        )}
        {!loading && !pack && loadFailed && (
          <div className="mt-12">
            <p className="text-base" style={{ color: S.prose }}>{t("pack.loadFailed")}</p>
            <button onClick={retry}
              className="btn-glow px-5 py-2.5 mt-4 inline-flex text-sm">
              {t("common.retry")}
            </button>
          </div>
        )}

        {!loading && pack && (
          <>
            {/* The pack is here and worth reading; this student's history of it
                isn't. Above the content rather than in place of it, and said in
                this screen's own words rather than with <LoadFailed>, because
                what is wrong is specific: every rating count below came off an
                empty array, and a rating made now is refused rather than
                written as a first sighting. */}
            {historyFailed && (
              <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm"
                style={{
                  background: "color-mix(in srgb, #F87171 12%, var(--bg))",
                  border: "1px solid color-mix(in srgb, #F87171 40%, var(--bg))",
                  color: "#F87171",
                }}>
                <span className="flex-1 min-w-[min(12rem,100%)]">{t("pack.historyFailed")}</span>
                <button onClick={retry} className="btn-ghost px-4 py-2 shrink-0 text-sm">
                  {t("common.retry")}
                </button>
              </div>
            )}

            {/* ── Header: full-width title + stats, actions on their own row ── */}
            <div className="mb-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  {editMode ? (
                    <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t("common.packTitle")} readOnly={saving}
                      className="field-display w-full bg-transparent font-display text-3xl sm:text-4xl font-bold outline-none pb-1"
                      style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                  ) : (
                    <h1 className="font-display text-3xl sm:text-4xl font-bold line-clamp-2 text-balance">{title}</h1>
                  )}
                  <p className="text-sm mt-2" style={{ color: S.muted }}>
                    {t("pack.statsLine", {
                      cards: cardCount,
                      easy: easyCount,
                      medium: mediumCount,
                    })}
                    <span style={{ color: hardCardPairs.length > 0 ? "#F87171" : S.muted }}>
                      {t("pack.hardStat", { count: hardCardPairs.length })}
                    </span>
                  </p>
                </div>
                {/* Cancel and Save were here, sharing this row with the
                    title: the field was 191px wide on a 390px phone and 71px
                    in Sinhala at 320px, and from the last card of a long pack
                    Save was tens of screens up. They ride the foot of the
                    screen now, in the PackEditBar after the last card. */}
              </div>

              {/* ── The exam, once there is one ────────────────────
                  Saving a date used to leave this screen exactly as a pack
                  with no exam: the only countdown was in the Study plan
                  section, under the guide and every card, so an exam two days
                  off, or one already sat, was something a student scrolled to
                  the foot of the page to be told. The pill is the dashboard
                  card's, and the button beside it goes where the Save of the
                  row that asks for a date goes. The date is still changed
                  down there, next to the plan it would rewrite.

                  Above the buttons rather than in that row's place under
                  them: on a 320x568 phone the buttons run to the foot of the
                  first screen, and the row under them was measured 667 px
                  down. */}
              {!editMode && userId && examDate && (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <ExamPill daysLeft={daysLeft} />
                  <button type="button" onClick={() => goToPlanHeading(planHeadingRef.current)}
                    className="btn-ghost flex min-h-11 items-center gap-2 px-4 py-2 text-sm">
                    {t("pack.studyPlan")} <Icon name="chevronDown" size={16} />
                  </button>
                </div>
              )}

              {!editMode && (
                <div className="flex gap-2 flex-wrap mt-4">
                    {/* Today's cards on the bright button once the pack has a
                        today deck smaller than itself, with the whole pack on
                        a ghost one beside it. Otherwise the one Study over the
                        whole pack, which a first session has always had. */}
                    {todayDeal ? (
                      <>
                        <button onClick={() => setStudyDeal({ pairs: [...todayDeal.pairs], kind: todayDeal.kind })}
                          className="btn-glow px-4 py-2 text-sm">
                          {t("pack.studyToday", { count: todayDeal.pairs.length })}
                        </button>
                        <button onClick={() => setStudyDeal({ pairs: [...studyPairs], kind: "all" })}
                          className="btn-ghost px-4 py-2 text-sm">
                          {t("pack.studyAll")}
                        </button>
                      </>
                    ) : studyPairs.length > 0 && (
                      <button onClick={() => setStudyDeal({ pairs: [...studyPairs], kind: "all" })}
                        className="btn-glow px-4 py-2 text-sm">
                        {t("pack.study")}
                      </button>
                    )}
                    {studyPairs.length > 0 && (
                      <button onClick={() => setRecallMode(true)}
                        className="btn-ghost px-4 py-2 text-sm">
                        <Icon name="pencil" size={16} /> {t("pack.recall")}
                      </button>
                    )}
                    {/* A link to the spoken tutor on a browser that can
                        transcribe, and a button that opens the typed one on a
                        browser that cannot.

                        Both used to be one link with a padlock on it, shown
                        to everybody, which meant a reader in Instagram's
                        webview met "Pro" on the one feature their browser has
                        no recogniser for. Then, where there was no
                        recogniser, it was a grey `<span>` reading "Needs
                        Safari or Chrome": true of the microphone and false of
                        the tutor, which answers typed questions in every
                        browser and was reachable from nowhere on this page.
                        The in-app browsers are where the adverts land, so the
                        students most likely to be here were the ones shown a
                        dead label over the feature they are sold.

                        So it is something to press again, and what it does is
                        said in the pill. On a phone that is the tutor's sheet,
                        mounted on every signed-in screen; in a window wide
                        enough for the tutor's rail the sheet is not drawn, so
                        there the press lands in the rail's own field, opening
                        the rail first if it is folded (lib/tutor-entry.ts — a
                        browser with no recogniser is also desktop Firefox).
                        `min-h-11` because it is a tap target now.

                        `flex-wrap` on both, because the pill is the widest
                        thing in this row — in Spanish, French and Sinhala the
                        button is wider than a phone's 343px — and without it
                        the label and the pill each break onto two lines inside
                        it. With it the pill drops whole to a line of its own
                        under the label. */}
                    {flashcards.length > 0 && !speechSupported && (
                      <button type="button"
                        onClick={() => openTypedTutor({ field: t("tutor.askAnything"), expand: t("tutor.expand") })}
                        className="flex min-h-11 flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg px-4 py-2 text-left text-sm font-semibold"
                        style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid color-mix(in srgb, var(--primary) 40%, transparent)`, color: S.primary }}>
                        {/* The chat mark, not the microphone the link beside
                            it carries: this one is typed. */}
                        <Icon name="chat" size={16} aria-hidden /> {t("pack.studyWithTutor")}
                        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                          {t("pack.tutorTyped")}
                        </span>
                        {/* The allowance the voice link names, under the same
                            condition and for the same reason: free is a real
                            number of replies, and a browser without speech
                            recognition is no reason to be told less. */}
                        {plan === "free" && PLAN_CHAT_QUOTA.free > 0 && (
                          <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                            {t("pack.tutorFreeReplies", { count: PLAN_CHAT_QUOTA.free })}
                          </span>
                        )}
                      </button>
                    )}
                    {flashcards.length > 0 && speechSupported && (
                      <Link href={`/voice-tutor?pack=${id}&mode=lecture`} prefetch={heldPrefetch}
                        className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg px-4 py-2 text-sm font-semibold"
                        style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid color-mix(in srgb, var(--primary) 40%, transparent)`, color: S.primary }}>
                        <Icon name="mic" size={16} /> {t("pack.studyWithTutor")}
                        {/* Said here, before the click: how much of this a
                            free plan comes with, and never a padlock.

                            This pill used to be the lock the home toolkit
                            puts on a feature a plan does not get, with "Pro"
                            beside it. That stopped being true on 2026-09-07,
                            when the tutor went from a feature gate to a meter
                            — PLAN_CHAT_QUOTA.free replies a month, typed or
                            spoken, counted by enforceChatQuota — and the home
                            toolkit took its padlock off that day. This one
                            stayed, so the button that opens the tutor told
                            every free student it was locked while the tutor
                            behind it answered them. A padlock on something
                            that works is the one way to guarantee nobody
                            finds out that it does.

                            The number comes off the same table the server
                            meters with, so the pill cannot promise a reply
                            the route will refuse; tests/tutor-not-padlocked
                            .test.ts holds both ends. `plan === "free"`
                            positively, like `offersUpgrade`: null until the
                            read answers, and a tier this build has never
                            heard of is somebody paying for more than free,
                            so neither is told their tutor runs out. And
                            nothing at all if free is ever walled again: a
                            pill reading "0 free replies" is a padlock in
                            words, and a walled tutor should get the real
                            padlock back, not this. */}
                        {plan === "free" && PLAN_CHAT_QUOTA.free > 0 && (
                          <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium"
                            style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                            {t("pack.tutorFreeReplies", { count: PLAN_CHAT_QUOTA.free })}
                          </span>
                        )}
                      </Link>
                    )}
                    {/* Guarded like Recall and the tutor above it. The quiz is
                        built by joining every card into one prompt, so on a
                        pack with no cards this button spent the student's quota
                        to ask the model about nothing. */}
                    {flashcards.length > 0 && (
                      <Link href={`/quiz/${id}`} prefetch={heldPrefetch}
                        className="btn-ghost px-4 py-2 text-sm">
                        {t("pack.quiz")}
                      </Link>
                    )}
                    {/* Owner-only. This screen is reachable by anyone a pack
                        was shared with — the dashboard links their shared packs
                        straight here — and rewriting or sharing someone else's
                        pack is not theirs to do. Studying it is; every control
                        above this line stays. */}
                    {isOwner && (
                      <>
                        {/* At every width, like Invite below it and for the
                            reason written there: `startEdits` has this one
                            caller, so hiding it under 640px left a phone with
                            no way to rename a pack or correct a wrong card.
                            The 44px a thumb needs is .btn-ghost's own floor. */}
                        {/* The press is answered at once: the row is read
                            before the editor opens, for up to three seconds,
                            and a button that looked the same through them
                            was pressed again or given up on. */}
                        <button onClick={startEdits} aria-busy={editOpening} disabled={editOpening}
                          className="btn-ghost px-4 py-2 text-sm disabled:opacity-60">{editOpening ? t("common.loading") : t("pack.edit")}</button>
                        {/* Once anyone joins, the label is a bare number beside a
                            silhouette — "3", with nothing saying three of what.
                            Three answers, not two: "Invite" is the pitch for a
                            pack the server has told us is empty, and a roster
                            nobody has read is not that. It gets the dash this
                            app writes for every other number it doesn't have,
                            and the accessible name says which of the two the
                            dash means. */}
                        <button onClick={() => {
                          // An armed Remove that goes off screen is not an
                          // intention any more, and it would be waiting, red,
                          // the next time the panel is opened.
                          setConfirmRemove(null);
                          setConfirmNewLink(null);
                          setConfirmRevoke(null);
                          setShowInvite((v) => !v);
                        }}
                          aria-label={badge.kind === "count"
                            ? t("pack.membersStudying", { count: badge.count })
                            : badge.kind === "none"
                              ? t("pack.inviteCollaborators")
                              : t("pack.membersUnavailable")}
                          // This one needs it most: the label above says the
                          // same thing open or shut, and the panel it opens is
                          // drawn hundreds of lines further down the page, so
                          // pressing it announced nothing whatsoever.
                          aria-expanded={showInvite}
                          // And visible at every width, which it was not.
                          // `setShowInvite` has exactly one caller in this
                          // file and it is this handler, so `hidden sm:flex`
                          // was not hiding a duplicate of anything: it made
                          // the panel below — the roster, the invite link, the
                          // whole of the referral loop — unreachable under
                          // 640px, on the one device class the advertising
                          // buys. The crowding that class was answering
                          // belonged to the older header, where these buttons
                          // shared a flex row with the title and its stats.
                          // They have had a `flex-wrap` row of their own since,
                          // and at 320px this one wraps onto a line instead of
                          // squeezing anything; the panel it opens is built
                          // full-width already.
                          className="btn-ghost px-4 py-2 text-sm flex items-center gap-1.5">
                          <Icon name="users" size={16} /> {badge.kind === "count"
                            ? badge.count
                            : badge.kind === "none" ? t("pack.invite") : "—"}
                        </button>
                        {/* Two buttons under one name, and only one of them is
                            a way in to anything.

                            The first copies a link that already exists — and
                            when it exists the share panel is on the page too,
                            with the link in a field, a copy button and a Share
                            beside it that every width can see. So this one
                            stays `hidden sm:block`: on a phone it would be a
                            second spelling of a button already on screen, in
                            the row that has the least room for one.

                            The second creates the link, and nothing else in
                            this file sets `shareUrl`. Hidden below `sm:` it
                            meant the share panel could not be brought into
                            existence on a phone at all — the same hole as
                            Invite, one state variable over.

                            It mints through `sharePack` rather than
                            `generateShareLink`, so the press that makes the
                            link also opens the phone's sheet with it. Under
                            `generateShareLink` the sheet had exactly one
                            caller in this product — `SharePromptCard`, which
                            latches once per account and never returns — so an
                            owner who had answered that card once was, on every
                            pack afterwards, handed a read-only field and told
                            to copy. `sharePack` reads `shareUrl ??
                            generateShareLink()`, so the panel still appears;
                            it just isn't the only thing that happens. */}
                        {shareUrl ? (
                          <button onClick={() => void copyLink()}
                            className="btn-ghost px-4 py-2 text-sm hidden sm:block">
                            {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.share")}
                          </button>
                        ) : (
                          <button onClick={() => void sharePack()} disabled={sharing}
                            className="btn-ghost px-4 py-2 text-sm disabled:opacity-50">
                            {sharing ? "…" : t("pack.share")}
                          </button>
                        )}
                      </>
                    )}
                    {/* The other end of the same relationship. A student who
                        accepted an invite could not undo it: the pack stayed on
                        their dashboard and their name stayed in the owner's
                        pack, whatever either of them wanted. */}
                    {!isOwner && userId && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            const press = pressConfirm(confirmLeave, "leave");
                            setConfirmLeave(press.armed);
                            if (press.act) void leavePack();
                          }}
                          disabled={leaving}
                          className="rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
                          style={{ border: `1px solid ${S.border}`, color: isArmed(confirmLeave, "leave") ? "#F87171" : S.muted }}>
                          {leaving ? t("common.loading") : isArmed(confirmLeave, "leave") ? t("pack.leaveConfirm") : t("pack.leavePack")}
                        </button>
                        {/* Leaving needs a fresh invite to undo, and the
                            confirmation sits where the first press landed. So
                            there is a way back out of the armed state, the way
                            there is beside the delete-pack button. */}
                        {isArmed(confirmLeave, "leave") && !leaving && (
                          <button onClick={() => setConfirmLeave(null)}
                            className="btn-ghost px-4 py-2 text-sm">
                            {t("common.cancel")}
                          </button>
                        )}
                      </div>
                    )}
                </div>
              )}
            </div>

            {/* ── Smart action bar ───────────────────────────────── */}
            {!editMode && (unratedResumable || dueCardPairs.length > 0 || hardCardPairs.length > 0) && (
              <div className="mb-6 flex flex-wrap gap-2">
                {/* First in the row, and the only one of the three that is
                    about a session that was started and not finished. A pack
                    where nothing has been rated does not get it — there it
                    would be the Study button wearing a number — and nor does a
                    pack that has been rated all the way through. It appears
                    exactly when a student left cards behind, which is the
                    state 25 of the first 37 accounts are in. */}
                {unratedResumable && (
                  <button onClick={() => setStudyDeal({ pairs: [...unratedPairs], kind: "unrated" })}
                    className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
                    style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                    <Icon name="arrowRight" size={16} /> {t("pack.notStudiedYet", { count: unratedPairs.length })}
                  </button>
                )}
                {dueCardPairs.length > 0 && (
                  <button onClick={() => { setDuePairs([...dueCardPairs]); setDueMode(true); }}
                    className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
                    style={{ background: "color-mix(in srgb, #38BDF8 14%, var(--bg))", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "#38BDF8" }} />
                    {t("pack.dueForReview", { count: dueCardPairs.length })}
                  </button>
                )}
                {hardCardPairs.length > 0 && (
                  <button onClick={() => { setWeakSpotsPairs([...hardCardPairs]); setWeakSpotsMode(true); }}
                    className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
                    style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171", color: "#F87171" }}>
                    <Icon name="target" size={16} /> {t("pack.weakSpotsCount", { count: hardCardPairs.length })}
                  </button>
                )}
              </div>
            )}

            {/* ── When's the exam? ───────────────────────────────
                Up here because the answer changes what the rest of the screen
                is for, and because down there nobody was ever asked. The only
                place this question used to be was the Study plan section,
                which sits below the whole flashcard list — a pack of forty
                cards put it a long scroll past the last thing anyone reads,
                behind a ghost button. An exam date is the strongest reason a
                student has to come back, and the two screens that count down
                to one can only count down to a date somebody typed.

                Only while there isn't one: once a date is set this row has
                nothing left to ask, and the countdown is drawn under the
                title with a button to the section that date unlocks. */}
            {!editMode && userId && !examDate && !(isSample && examIntentHeld) && (
              <div className="mb-6 flex flex-wrap items-center gap-2">
                {!settingExamHere && (
                  <button onClick={() => setSettingExamHere(true)}
                    className="btn-ghost px-4 py-2 flex items-center gap-2 text-sm">
                    <Icon name="calendar" size={16} /> {t("pack.setExamPrompt")}
                  </button>
                )}
                {settingExamHere && (
                  <>
                    <input type="date" value={examInputHere} onChange={(e) => setExamInputHere(e.target.value)} aria-label={t("common.examDate")}
                      className="rounded-lg px-3 py-2 text-sm outline-none"
                      style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                    <button onClick={() => void saveExamDateFromTopRow()}
                      className="btn-glow px-4 py-2 text-sm">{t("common.save")}</button>
                    <button onClick={() => setSettingExamHere(false)} aria-label={t("common.cancel")}
                      className="btn-ghost px-4 py-2 text-sm"><Icon name="x" size={16} weight={2} /></button>
                  </>
                )}
              </div>
            )}

            {/* ── Send it to whoever you're studying with ──────────
                Once per account, and only while there is nothing to send:
                with a link already minted the panel below is the share, and
                this would be a card asking for something already done. Owner
                only, because the write behind it matches on `user_id` — a
                collaborator pressing it would get a banner, not a link. */}
            {!editMode && isOwner && !shareUrl && !isSample && (
              <SharePromptCard userId={userId} busy={sharing} onShare={sharePack} />
            )}

            {shareUrl && !editMode && (
              <div className="mb-6 rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <p className="label mb-1" style={{ color: S.primary }}>{t("pack.shareLink")}</p>
                {/* A field rather than a paragraph, and a copy button that a
                    phone can see.

                    Every owner control in the header row above used to be
                    `hidden sm:*` — Edit, Invite and this pack's only copy
                    button — so on a phone this panel drew the link and offered
                    nothing to do with it. Invite and the Share that creates
                    this link are visible at every width now; the header's copy
                    is still not, because it would be this button said twice.
                    And the link is the whole of the panel: read-only, selected
                    on focus, it is one press from the phone's own Copy bubble,
                    which is also the fallback `copyLink` reaches for when the
                    clipboard says no.

                    `inputMode="none"` so a phone raises no keyboard for a
                    field nobody types into. */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={shareField}
                    readOnly
                    name="pack-share-link"
                    inputMode="none"
                    aria-label={t("pack.shareLink")}
                    value={shareLinkFor(shareUrl, locale)}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg px-2 py-1.5 text-sm"
                    style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.accent }}
                  />
                  <button onClick={() => void copyLink()}
                    className="btn-ghost px-3 py-1.5 shrink-0 text-xs">
                    {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.copyLink")}
                  </button>
                  {/* And the handover itself, which until now the owner could
                      reach exactly once per account.

                      The sheet lives in `sharePack`, and `sharePack` had one
                      caller: the prompt card, which latches on the first
                      answer — share or dismiss — and never asks again. So the
                      second pack, and every pack after it, offered a
                      read-only field and a copy button, on a device where
                      handing a link to somebody is what the system sheet is
                      for. The header's Share mints and opens the sheet, but
                      once `shareUrl` exists that branch is `hidden sm:block`
                      and the repeat share — the likelier one, from the owner
                      most inclined to share again — had nowhere to press.

                      Visible at every width on purpose: this is the only
                      handover control on the screen a phone can see once the
                      link exists, and tests/panel-has-a-way-in holds it to
                      that. Its label doesn't read `copied`; the button beside
                      it already speaks for the clipboard, and this one's
                      answer is the sheet. */}
                  <button onClick={() => void sharePack()}
                    className="btn-ghost px-3 py-1.5 shrink-0 text-xs">
                    {t("pack.share")}
                  </button>
                </div>
                {/* Next to the link, because this is where the owner comes to
                    look at it — and the moment they want it back is the moment
                    they are looking at who they gave it to. Owner only: a
                    collaborator's update matches no row anyway, so offering
                    them the button would only produce a confusing failure. */}
                {isOwner && (
                  <>
                    {/* Asked twice. The first press only arms it: the button
                        reads Confirm, in the colour Remove and Leave turn,
                        with Cancel beside it, and the link is still up. The
                        second, after CONFIRM_SETTLE_MS, takes it down. One
                        slip of a thumb used to break the link in every chat
                        it had been pasted into, for good: sharing again makes
                        a different address. */}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => {
                          const press = pressConfirm(confirmStopShare, "stop");
                          setConfirmStopShare(press.armed);
                          if (press.act) void stopSharing();
                        }}
                        disabled={unsharing}
                        className="btn-ghost px-3 py-1.5 text-xs disabled:opacity-50"
                        style={isArmed(confirmStopShare, "stop") ? { color: "#F87171" } : undefined}>
                        {unsharing ? t("common.loading") : isArmed(confirmStopShare, "stop") ? t("common.confirm") : t("pack.stopSharing")}
                      </button>
                      {isArmed(confirmStopShare, "stop") && !unsharing && (
                        <button onClick={() => setConfirmStopShare(null)}
                          className="btn-ghost px-3 py-1.5 text-xs">
                          {t("common.cancel")}
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-xs" style={{ color: S.muted }}>{t("pack.stopSharingBlurb")}</p>
                  </>
                )}
              </div>
            )}

            {/* Invite collaborators panel */}
            {isOwner && showInvite && !editMode && (
              <div className="panel mb-6 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold" style={{ color: S.text }}>{t("pack.inviteCollaborators")}</p>
                    {/* The pitch for a pack nobody has joined is a claim about
                        the pack, so it waits for an answer. Until one arrives
                        this line says what it knows, which is nothing. */}
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                      {roster.state === "loading"
                        ? t("common.loading")
                        : badge.kind === "count"
                          ? t("pack.membersStudying", { count: badge.count })
                          : roster.state === "list"
                            ? t("pack.inviteBlurb")
                            : t("pack.membersUnavailable")}
                    </p>
                  </div>
                  {badge.kind === "count" && (
                    <div className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                      style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                      <Icon name="users" size={16} /> {t("pack.joinedCount", { count: badge.count })}
                    </div>
                  )}
                </div>

                {/* The way back to the list, without reloading the pack around
                    it. The names below may be a minute old when this is up, so
                    it says so — beside the button rather than above, where the
                    line already carries the same sentence when there are no
                    names to be out of date. */}
                {roster.state === "stale" && (
                  <div className="flex items-center justify-between gap-2">
                    {badge.kind === "count" && (
                      <p className="text-xs" style={{ color: S.muted }}>{t("pack.membersUnavailable")}</p>
                    )}
                    <button onClick={() => void retryMembers()} disabled={membersLoading}
                      className="btn-ghost px-3 py-1.5 ml-auto shrink-0 text-xs disabled:opacity-50">
                      {membersLoading ? t("common.loading") : t("common.retry")}
                    </button>
                  </div>
                )}

                {/* Who they are, and the way back out. The panel counted them
                    and stopped there, which meant the one kind of access a
                    student granted to a named person was the one they could
                    never withdraw. Two presses: a mis-click in a list of names
                    removes the wrong classmate silently. */}
                {roster.state !== "loading" && roster.members.length > 0 && (
                  <>
                    <ul className="space-y-1.5">
                      {roster.members.map((m) => (
                        <li key={m.userId}
                          className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                          style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                          <span className="text-sm truncate" style={{ color: m.username ? S.accent : S.muted }}>
                            {m.username ?? t("pack.memberUnnamed")}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              onClick={() => {
                                const press = pressConfirm(confirmRemove, m.userId);
                                setConfirmRemove(press.armed);
                                if (press.act) void removeMember(m.userId);
                              }}
                              disabled={removingId !== null}
                              className="rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                              style={{ border: `1px solid ${S.border}`, color: isArmed(confirmRemove, m.userId) ? "#F87171" : S.muted }}>
                              {removingId === m.userId
                                ? t("common.loading")
                                : isArmed(confirmRemove, m.userId)
                                  ? t("common.confirm")
                                  : t("pack.remove")}
                            </button>
                            {/* In a list of names, an armed press nobody can
                                disarm is a mis-click waiting for its second
                                half — and the name it belongs to may be off
                                screen by the time it happens. */}
                            {isArmed(confirmRemove, m.userId) && removingId === null && (
                              <button onClick={() => setConfirmRemove(null)}
                                className="btn-ghost px-3 py-1.5 text-xs">
                                {t("common.cancel")}
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs" style={{ color: S.muted }}>{t("pack.removeMemberBlurb")}</p>
                  </>
                )}

                {!inviteLink ? (
                  <>
                    {/* No link on screen is a claim that there isn't one, and
                        it is only true when the read landed. The button stays:
                        generating replaces whatever is outstanding, so it is
                        still the right thing to press — it just isn't the same
                        sentence as "you have nothing shared". */}
                    {inviteFailed && (
                      <p className="text-xs" style={{ color: S.muted }}>{t("pack.inviteUnavailable")}</p>
                    )}
                    <button onClick={generateInviteLink} disabled={inviteLoading}
                      className="btn-glow px-4 py-2 w-full text-sm disabled:opacity-50">
                      {inviteLoading ? t("pack.generating") : t("pack.generateInviteLink")}
                    </button>
                  </>
                ) : (
                  <div className="space-y-2">
                    {/* Same field, same reason as the share link above: the
                        button under it can only say "Copy failed", and this is
                        what it fails back to. */}
                    <input
                      ref={inviteField}
                      readOnly
                      name="pack-invite-link"
                      inputMode="none"
                      aria-label={t("pack.inviteLink")}
                      value={shareLinkFor(inviteLink.url, locale)}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full rounded-lg px-3 py-2.5 text-sm"
                      style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.accent }}
                    />
                    {/* New link and Cancel this link each end the link above,
                        which a classmate may be holding unopened, so each is
                        asked twice: armed by the first press, with Cancel
                        beside it, done by the second. Arming one puts the
                        other back, so there is one question on screen and one
                        Cancel. The row may wrap: three buttons do not fit a
                        320px phone in every language. */}
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => void copyInviteLink()}
                        className={`${inviteCopied === "ok" ? "btn-ghost" : "btn-glow"} flex-1 py-2.5 text-sm`}>
                        {inviteCopied === "ok" && <Icon name="check" size={16} weight={2.25} />}
                        {inviteCopied === "ok" ? t("pack.copied") : inviteCopied === "failed" ? t("pack.copyFailed") : t("pack.copyLink")}
                      </button>
                      <button
                        onClick={() => {
                          const press = pressConfirm(confirmNewLink, "new");
                          setConfirmNewLink(press.armed);
                          setConfirmRevoke(null);
                          if (press.act) void generateInviteLink();
                        }}
                        disabled={inviteLoading || revoking}
                        className="btn-ghost px-4 py-2 text-sm disabled:opacity-50"
                        style={isArmed(confirmNewLink, "new") ? { color: "#F87171" } : undefined}>
                        {isArmed(confirmNewLink, "new") ? t("common.confirm") : t("pack.newLink")}
                      </button>
                      {isArmed(confirmNewLink, "new") && !inviteLoading && (
                        <button onClick={() => setConfirmNewLink(null)}
                          className="btn-ghost px-4 py-2 text-sm">
                          {t("common.cancel")}
                        </button>
                      )}
                    </div>
                    {/* Beside "New link", because they are the same decision
                        asked two ways: this link should stop working, and I do
                        or don't want another one in its place. */}
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => {
                          const press = pressConfirm(confirmRevoke, "revoke");
                          setConfirmRevoke(press.armed);
                          setConfirmNewLink(null);
                          if (press.act) void revokeInviteLink();
                        }}
                        disabled={revoking || inviteLoading}
                        className="btn-ghost flex-1 px-4 py-2 text-sm disabled:opacity-50"
                        style={isArmed(confirmRevoke, "revoke") ? { color: "#F87171" } : undefined}>
                        {revoking ? t("common.loading") : isArmed(confirmRevoke, "revoke") ? t("common.confirm") : t("pack.revokeInvite")}
                      </button>
                      {isArmed(confirmRevoke, "revoke") && !revoking && (
                        <button onClick={() => setConfirmRevoke(null)}
                          className="btn-ghost px-4 py-2 text-sm">
                          {t("common.cancel")}
                        </button>
                      )}
                    </div>
                    {/* Read off the row this link came from, so the sentence
                        is about the link above it. It said "Link expires in 7
                        days" under every link, on day one and on day six.
                        Nothing at all when the expiry couldn't be read: the
                        owner is deciding whether to post this link, and no
                        answer is better than the wrong one. */}
                    {inviteExpiry && (
                      <p className="text-xs" style={{ color: S.muted }}>
                        {t(inviteExpiry.key, "vars" in inviteExpiry ? inviteExpiry.vars : undefined)}
                      </p>
                    )}
                    <p className="text-xs" style={{ color: S.muted }}>{t("pack.newLinkBlurb")}</p>
                  </div>
                )}
              </div>
            )}

            {/* ── Demo bridge ─────────────────────────────────────
                The pack /claim saves is the cards the demo wrote and nothing
                else: study_guide and key_concepts are written empty on
                purpose (app/claim/page.tsx), and the app never said so. The
                student who made an account to keep those cards opened a pack
                with two sections missing and no way to know the sections
                exist — the product they were sold sat one paste away,
                unmentioned. So: the owner, cards but no guide and no
                concepts, and a sentence about what a full pack builds from
                the same notes. The shape rather than a card count, because
                a pack this shape is a demo pack today whatever the demo's
                count happens to be — and a shared pack saved to the library
                (app/share/[share_id]/SharePackView.tsx) is written the same
                way, cards only, which is why the copy names the shape and
                never says "demo". Owner only — a shared pack is somebody
                else's to rebuild — and not in edit mode, where every other
                press saves something. The link asks for the /try draft: when
                the notes behind these cards are still in this browser
                (lib/pending-notes.ts) /upload opens with them in the box, and
                when they are not it opens empty — the copy never claims they
                are waiting there.

                And the copy promises a pack, not a repair. It used to open
                "Only the flashcards, so far" and end "Stydra builds the
                rest" under a button reading "Build the full pack" — three
                phrases for an operation this product does not have. /upload
                saves a *new* pack (app/upload/page.tsx sets `packId` from a
                fresh save); nothing is ever added to the pack being read. So
                the student who obeyed ended the session with two packs, one
                of them a six-card orphan, having spent one of the free
                month's generations on a promise the next screen could not
                keep. The wording now leads with the cards they already have
                and offers "a full pack", which is what the press produces. */}
            {isOwner && !editMode && studyGuide.length === 0 && keyConcepts.length === 0 && flashcards.length > 0 && (
              <section className="mb-10 flex flex-col gap-4 rounded-xl p-5 sm:flex-row sm:items-center sm:p-6"
                style={{ background: "color-mix(in srgb, var(--primary) 8%, var(--bg))", border: "1px solid color-mix(in srgb, var(--primary) 30%, transparent)" }}>
                <div className="flex-1">
                  <h2 className="flex items-center gap-2 font-display text-lg font-semibold" style={{ color: S.text }}>
                    <Icon name="spark" size={16} aria-hidden style={{ color: S.primary }} /> {t("pack.demoBridgeTitle")}
                  </h2>
                  <p className="mt-1.5 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t("pack.demoBridgeBody")}</p>
                </div>
                <Link href="/upload?draft=try" className="btn-glow px-5 py-2.5 shrink-0 inline-flex justify-center text-sm">
                  {t("pack.demoBridgeCta")}
                </Link>
              </section>
            )}

            {/* ── Study Guide ────────────────────────────────────── */}
            {studyGuide.length > 0 && (
              <section className="mb-10">
                <h2 className="mb-4 font-display text-2xl sm:text-3xl font-semibold">{t("pack.stepByStep")}</h2>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {studyGuide.map((step, i) => (
                    <div key={i} className="py-4">
                      {editMode ? (
                        <div className="space-y-2">
                          <input value={step.heading} aria-label={t("common.stepHeading")} readOnly={saving}
                            onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], heading: e.target.value }; setStudyGuide(u); }}
                            className="w-full font-semibold bg-transparent outline-none pb-1"
                            style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                          <textarea value={step.content} aria-label={t("common.stepContent")} readOnly={saving}
                            onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], content: e.target.value }; setStudyGuide(u); }}
                            className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={3} />
                        </div>
                      ) : (
                        <>
                          <span className="label mono" style={{ color: S.muted }}>{t("upload.stepLabel", { n: step.step })}</span>
                          <p className="mt-1 text-lg font-semibold" style={{ color: S.text }}><ModelProse text={step.heading} /></p>
                          <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}><ModelProse text={step.content} /></p>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ── Key Concepts ───────────────────────────────────── */}
            {keyConcepts.length > 0 && (
              <section className="mb-10">
                <h2 className="mb-4 font-display text-2xl sm:text-3xl font-semibold">{t("pack.concepts")}</h2>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {keyConcepts.map((concept, i) => (
                    <div key={i} className="py-3">
                      {editMode ? (
                        <div className="space-y-2">
                          <input value={concept.term} aria-label={t("common.conceptTerm")} readOnly={saving}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], term: e.target.value }; setKeyConcepts(u); }}
                            className="w-full font-semibold bg-transparent outline-none pb-1"
                            style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                          <textarea value={concept.definition} aria-label={t("common.conceptDefinition")} readOnly={saving}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], definition: e.target.value }; setKeyConcepts(u); }}
                            className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                        </div>
                      ) : (
                        <>
                          <p className="font-semibold" style={{ color: S.text }}><ModelProse text={concept.term} /></p>
                          <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}><ModelProse text={concept.definition} /></p>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* ── Flashcards ─────────────────────────────────────── */}
            {/* In the editor even with no cards: "Add a card" lives here, and a
                pack that came back without cards is the one that needs it. */}
            {(flashcards.length > 0 || editMode) && (
              <section>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold">{t("pack.flashcards")}</h2>
                  {!editMode && (
                    // Three pills beside a heading is already tight on a phone,
                    // and "Export cards" is "Karten exportieren" in German and
                    // longer again in Sinhala. Wrap rather than overflow.
                    <div className="flex flex-wrap justify-end gap-2">
                    {/* Anki and a spreadsheet read this file, and Quizlet takes
                        its cards pasted into its import box (lib/export.ts). A
                        student who can take the cards out is a student who
                        doesn't have to bet a term's revision on us still being
                        here — and it's the question the sceptical ones ask
                        before typing anything in. Not owner-only: a classmate
                        studying a shared pack is revising from these cards too. */}
                    <button onClick={exportCards}
                      className="btn-ghost px-3 py-1.5 text-xs">
                      {t("pack.exportCards")}
                    </button>
                    {/* Hidden, not disabled, when every card in the deck has
                        lost a side: the overlays behind them have nothing to
                        deal, so the buttons would open on nothing. The list
                        below still shows those cards, which is where they get
                        fixed. */}
                    {studyPairs.length > 0 && (
                      <>
                        <button onClick={() => setRecallMode(true)}
                          className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                          style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                          <Icon name="pencil" size={16} /> {t("pack.recall")}
                        </button>
                        <button onClick={() => setStudyDeal({ pairs: [...studyPairs], kind: "all" })}
                          className="btn-ghost px-3 py-1.5 text-xs">
                          {t("pack.studyMode")}
                        </button>
                      </>
                    )}
                    </div>
                  )}
                </div>
                <div className="grid gap-6 sm:grid-cols-2">
                  {/* A removed card's slot stays in the list and is not drawn
                      (lib/pack-edit.ts). `i` is always the index in the whole
                      list, which is the one card_progress knows the card by;
                      `shownAs` is the number the student would count to. */}
                  {flashcards.map((card, i) => {
                    if (editMode ? goneSlots.includes(i) : isRemoved(card)) return null;
                    const shownAs = flashcards.filter((other, at) => at < i && !(editMode ? goneSlots.includes(at) : isRemoved(other))).length + 1;
                    return editMode ? (
                      <div key={i} className="panel p-4 space-y-2">
                        {/* The step and concept editors beside these got
                            names; the cards were missed. Same keys as the
                            headings the read-only card shows. Locked while
                            Save is out: what is typed then is not in the save
                            and was taken off the screen when it landed. */}
                        <textarea value={card.question} aria-label={t("pack.question")} readOnly={saving}
                          ref={i === flashcards.length - 1 ? lastQuestion : undefined}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], question: e.target.value }; setFlashcards(u); }}
                          placeholder={t("pack.question")}
                          className="w-full text-sm font-medium bg-transparent rounded-lg p-2 outline-none resize-none"
                          style={{ color: S.text, border: `1px solid ${S.border}` }} rows={2} />
                        <textarea value={card.answer} aria-label={t("pack.answer")} readOnly={saving}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], answer: e.target.value }; setFlashcards(u); }}
                          placeholder={t("pack.answer")}
                          className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                        {/* The card the generator got wrong, or made twice.
                            Until this the only way to be rid of one was to
                            blank it and leave an empty card in the pack. */}
                        {/* `friends.remove`, not `pack.remove`: that one is the
                            word for putting a member out of the pack, and in
                            Korean it is the word on an Export button. */}
                        <div className="flex justify-end">
                          <button type="button" data-remove-card="" onClick={() => removeCardAt(i)} disabled={saving}
                            aria-label={`${t("friends.remove")} ${shownAs}`}
                            className="btn-ghost px-4 py-2 text-xs disabled:opacity-40" style={{ minHeight: 44 }}>
                            {t("friends.remove")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <FlashcardItem
                        key={i}
                        question={card.question}
                        answer={card.answer}
                        index={i}
                        onRate={rateCard}
                        progress={progressForCard(cardProgress, i)}
                      />
                    );
                  })}
                </div>
                {/* The fact the generator missed. Until this, an owner could
                    rewrite a card and could not add one: the only way to a
                    complete deck was to generate the pack again, which spends
                    one of the month's packs and throws away every rating.
                    Under the last card, because that is where the new one
                    goes (`addCard`). */}
                {editMode && flashcards.length < EDIT_CARD_CAP && (
                  <button type="button" data-add-card="" onClick={addCard} ref={addButton} disabled={saving}
                    className="btn-ghost mt-6 w-full px-4 py-2 text-sm disabled:opacity-40" style={{ minHeight: 44 }}>
                    {t("pack.addCard")}
                  </button>
                )}
              </section>
            )}

            {/* The offer, directly under the cards it is about.
                Drawn for every free owner and not only for the demo-shaped
                pack above, because the thing missing from this screen was not
                a nudge at the right moment — it was any statement at all that
                Stydra is a paid product. `landingFor` in lib/safe-path.ts ends
                every claimed signup here, so for an account that arrived from
                an ad this is the screen, and it said nothing about a price.

                Here rather than at the foot of the page, which is where it
                used to sit: below the study plan, below the invite panel, past
                the delete button on a phone. The cards are what the offer
                talks about — the ones that are missing from them — so it is
                read where they are, and a reader who never scrolls past the
                deck still sees it. It stays under the deck and under the two
                study buttons all the same: the first press this screen wants
                is "Study", not "Buy".

                The same panel is handed to the recall overlay above; both are
                gated on `offersUpgrade`, and whichever one is seen first
                counts the impression, exactly once.

                The sample keeps this one — every free owner, for the reason
                above — with `sample` set, so it says what Pro builds rather
                than that our sixteen cards were built at Pro size. Its session
                summaries end on the way to a pack of their own instead; see
                `summaryOffer`. */}
            {offersUpgrade && (
              <ProOffer userId={userId} email={userEmail} cards={builtCards}
                sample={isSample} firstPackAhead={firstPackAhead === true} onSeen={markOfferSeen}
                className="mt-10" />
            )}

            {/* ── Study Plan ───────────────────────────────────────
                Gated on a date now. The ask moved up under the header, and the
                countdown is drawn a first time under the title with a button
                that comes here. What is left here is everything that needs a date: the
                countdown again beside Generate, the plan, and the button that
                changes it. A heading and a blurb over an empty space is not a
                second place to ask. */}
            {!editMode && examDate && (
              <section className="mt-12 pt-8" style={{ borderTop: `1px solid ${S.border}` }}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    {/* `tabIndex={-1}` so focus can be put here, by the Save
                        of the row under the header and by the button beside
                        the countdown under the title — see `goToPlanHeading`. */}
                    <h2 ref={planHeadingRef} tabIndex={-1} id="pack-study-plan-title" className="font-display text-2xl sm:text-3xl font-semibold">{t("pack.studyPlan")}</h2>
                    <p className="text-sm mt-0.5" style={{ color: S.muted }}>
                      {t("pack.studyPlanBlurb")}
                    </p>
                  </div>
                  {examDate && !settingExamHere && (
                    <button onClick={() => { setSettingExamHere(true); setExamInputHere(examDate); }}
                      className="relative tap flex items-center gap-1.5 text-sm"
                      style={{ color: S.accent }}>
                      <Icon name="pencil" size={16} /> {t("pack.changeDate")}
                    </button>
                  )}
                </div>

                {/* The date is changed here and asked for under the header,
                    so this panel only ever opens over a date that exists. */}
                {settingExamHere && (
                  <div className="flex gap-2 mb-4">
                    <input type="date" value={examInputHere} onChange={(e) => setExamInputHere(e.target.value)} aria-label={t("common.examDate")}
                      className="flex-1 rounded-lg px-3 py-2 text-sm outline-none"
                      style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                    <button onClick={() => void saveExamDateHere()}
                      className="btn-glow px-4 py-2 text-sm">{t("common.save")}</button>
                    <button onClick={() => setSettingExamHere(false)} aria-label={t("common.cancel")}
                      className="btn-ghost px-4 py-2 text-sm"><Icon name="x" size={16} weight={2} /></button>
                  </div>
                )}

                {/* Exam set — show info + generate */}
                {examDate && !settingExamHere && (
                  <div className="rounded-xl p-5" style={{ background: S.surface, border: `1px solid ${isUrgent ? "#F59E0B" : S.border}` }}>
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <ExamPill daysLeft={daysLeft} />
                      </div>
                      {/* Guarded on the same deck Study and Recall stand on.
                          A plan is a metered model call — /api/study-plan
                          counts it against the student's month before it
                          spends anything — and on a pack with nothing to
                          study there is nothing for it to plan around:
                          `hard` and `unseen` are both empty, the deck behind
                          them is dropped card by card (see `studyPlanCards`),
                          and the prompt's "cards to plan around" list arrives
                          blank. What comes back is a week of generic revision
                          written from the title, charged, and kept for seven
                          days by lib/study-plan-store.ts.

                          Withheld rather than explained, unlike
                          `planNeedsHistory`: that is an outage a student can
                          retry away, and this is the pack being empty, which
                          every other offer on this screen already answers by
                          not being drawn. The four zeros under the pill say
                          why. A deck of blank cards is the case a
                          `flashcards.length` guard cannot see — the slots are
                          kept on purpose, so they count. */}
                      {studyPairs.length > 0 && !studyPlan && !generatingPlan && !examOver && (
                        <button onClick={generateStudyPlan}
                          className="btn-glow px-4 py-2 text-sm">
                          {t("pack.generatePlan")}
                        </button>
                      )}
                      {studyPlan && (
                        <button onClick={() => setShowPlan((v) => !v)} aria-expanded={showPlan}
                          className="relative tap text-sm underline underline-offset-4" style={{ color: S.accent }}>
                          {showPlan ? t("pack.hidePlan") : t("pack.showPlan")}
                        </button>
                      )}
                    </div>

                    {/* Progress summary */}
                    <div className="rows mb-4" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                      {[
                        { label: t("pack.easy"), count: easyCount, color: S.primary },
                        { label: t("pack.medium"), count: mediumCount, color: "#F59E0B" },
                        { label: t("pack.hard"), count: hardCardPairs.length, color: "#F87171" },
                        { label: t("pack.unseen"), count: unseenCount, color: S.muted },
                      ].map(({ label, count, color }) => (
                        <div key={label} className="flex items-baseline justify-between py-2">
                          <span className="text-sm" style={{ color: S.text }}>{label}</span>
                          <span className="mono tnum text-sm" style={{ color }}>{count}</span>
                        </div>
                      ))}
                    </div>

                    {/* Spinner */}
                    {generatingPlan && (
                      <div className="flex items-center gap-3 py-4">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-t-transparent"
                          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                        <p className="text-sm" style={{ color: S.muted }}>{t("pack.creatingPlan")}</p>
                      </div>
                    )}

                    {/* Plan */}
                    {studyPlan && showPlan && !generatingPlan && (
                      <section ref={planRef} tabIndex={-1} aria-labelledby="pack-study-plan-title" className="mt-2">
                        {planDay && (
                          <p className="text-xs mb-3" style={{ color: S.muted }}>
                            {t("pack.planDay", { day: planDay.day, total: planDay.total })}
                          </p>
                        )}
                        <StudyPlanText plan={studyPlan} />
                        {planAiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}
                        {planTruncated && <PartialAnswer />}
                        {/* The plan itself stays — it was paid for and it is
                            still readable — but the button that buys another
                            one goes with the cards it would be about. */}
                        {studyPairs.length > 0 && !examOver && (
                          <button onClick={generateStudyPlan}
                            className="relative tap mt-4 text-sm underline underline-offset-4"
                            style={{ color: S.accent }}>
                            {t("pack.regenerate")}
                          </button>
                        )}
                      </section>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Not in the editor: its "Create new pack" link stood under Add
                a card, and a press left with the edit unsaved. */}
            {!editMode && studyGuide.length === 0 && keyConcepts.length === 0 && flashcards.length === 0 && (
              <div className="mt-12">
                <p className="text-base" style={{ color: S.prose }}>{t("pack.noStudyGuide")}</p>
                <Link href="/upload" className="btn-glow px-5 py-2.5 mt-4 inline-flex text-sm">
                  {t("pack.createNewPack")}
                </Link>
              </div>
            )}
            {/* ── Danger zone ──────────────────────────────────────
                A pack could not be deleted. Not here, not on the
                dashboard, not anywhere: the only way to be rid of one
                was to delete the whole account it lived in. Down here
                rather than up in the header row for two reasons — that
                row width-gated owner controls, Edit until w51, so a phone
                might never have seen it, and the bottom of a long page
                is not somewhere a thumb lands by accident. Hidden in
                edit mode, where every other press saves something. */}
            {isOwner && !editMode && (
              <div className="mt-12 rounded-xl p-5" style={{
                background: "color-mix(in srgb, #F87171 10%, var(--bg))",
                border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
              }}>
                {!confirmDeletePack ? (
                  <button onClick={() => setConfirmDeletePack(true)}
                    className="rounded-lg px-5 py-2.5 text-sm font-semibold"
                    style={{ border: "1px solid #F87171", color: "#F87171" }}>
                    {t("pack.deletePack")}
                  </button>
                ) : (
                  <div className="space-y-3">
                    {/* Said before the confirm button exists, not after: a
                        student should learn that this takes their card
                        progress and their deep dives with it while they can
                        still change their mind for free. */}
                    <p className="max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>{t("pack.deletePackBlurb")}</p>
                    <div className="flex flex-wrap gap-3">
                      <button onClick={() => void deleteThisPack()} disabled={deletingPack}
                        className="rounded-lg px-5 py-2.5 text-sm disabled:opacity-40" style={{ background: "#F87171", color: "#fff", fontWeight: 700 }}>
                        {deletingPack ? t("common.loading") : t("pack.deletePackConfirm")}
                      </button>
                      <button onClick={() => setConfirmDeletePack(false)} disabled={deletingPack}
                        className="btn-ghost px-5 py-2.5 text-sm disabled:opacity-40">
                        {t("common.cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* Cancel and Save, after the last card and riding the foot of
                the screen until the student scrolls down to them. The label
                swap is still Cancel's question (see `cancelEdits`), and a
                failed save is said on the bar it was pressed on. */}
            {editMode && (
              <PackEditBar error={writeError} onDismiss={() => setWriteError(null)} closeLabel={t("common.close")}>
                {/* Half the row each on a phone. The question is a sentence
                    ("Undo your changes? Everything you have typed..."), so
                    once asked it takes the row and Save the one under it. */}
                <button onClick={cancelEdits}
                  className={`btn-ghost px-4 py-2 text-sm ${confirmCancel ? "basis-full sm:basis-auto" : "flex-1 sm:flex-none"}`}>
                  {confirmCancel ? t("pack.cancelConfirm") : t("common.cancel")}
                </button>
                <button onClick={saveEdits} disabled={saving}
                  className="btn-glow flex-1 sm:flex-none px-4 py-2 text-sm disabled:opacity-50">
                  {saving ? t("pack.saving") : t("pack.save")}
                </button>
              </PackEditBar>
            )}
          </>
        )}
      </main>
    </div>
  );
}
