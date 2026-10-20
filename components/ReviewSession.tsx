"use client";

import { supabase } from "@/lib/supabase";
import { useState, useEffect, useCallback, useMemo, useRef, type MouseEvent, type ReactNode } from "react";
import type { Ease } from "@/lib/spaced-repetition";
import { saveCardRating } from "@/lib/card-progress";
import { useOutboxFlush } from "@/lib/use-outbox-flush";
import { useKeptRatings } from "@/lib/use-kept-ratings";
import { trackFirstStudy } from "@/lib/first-study";
import { gradeQueuedCard, moreToOffer, type QueuedCard } from "@/lib/review-queue";
import { logStudySession } from "@/lib/streak";
import { markFirstSessionDone } from "@/lib/install-boot";
import { incrementReviewedToday } from "@/lib/daily";
import { S } from "@/lib/theme-tokens";
import { useFocusOnArrival } from "@/lib/focus-on-arrival";
import { Confetti } from "@/components/Confetti";
import { RatingFlourish } from "@/components/study-fx/RatingFlourish";
import { StreakBadge } from "@/components/study-fx/StreakBadge";
import { finishStreak, ratingRun } from "@/lib/study-fx";
import { readFinishStreak, type FinishStreakRead } from "@/lib/finish-streak";
import { PushAsk } from "@/components/PushAsk";
import { BrowserHint } from "@/components/BrowserHint";
import { NewTabLink } from "@/components/NewTabLink";
import { browserOffersCalendarFile, reviewCalendarLink } from "@/lib/calendar-link";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { isInAppBrowser } from "@/lib/webview";
import { offersIosHomeScreen } from "@/lib/ios-home-screen";
import { EXIT_WAIT_MS, holdExit, settleWithin, trackSave } from "@/lib/pending-saves";
import { markKeepGoing, takeKeepGoingArrival } from "@/lib/keep-going-arrival";
import { useI18n } from "@/app/language-provider";
import { reviewDayLabel } from "@/lib/next-review";
import { finishNextReview, offersCalendar, waitingOnPause, type ScheduledElsewhere } from "@/lib/finish-next-review";
import { isStreakMilestone } from "@/lib/finish-milestone";
import { exitTo, leftOnForgot, quizPackFor } from "@/lib/review-next-steps";
import { proseLinesOf } from "@/lib/model-prose";
import { localDateKey } from "@/lib/dates";
import { isShortcutBlocked, pressesAButton, ratingKey } from "@/lib/keyboard";
import { START, armsBackGuard, counterRoom, flipCard, focusIsLost, followsInTab, leaveBy, onSecondLook, pressExit, rateCard, retired, sessionCounter, sessionProgress, sessionStep, type SessionState } from "@/lib/review-session";
import { useBackGuard, useBackGuardPop } from "@/lib/session-back-guard";
import { NO_WARNINGS, raiseWarning, type SessionWarnings } from "@/lib/session-warnings";
import { Icon, type IconName } from "@/components/Icon";

const LINE = `1px solid ${S.border}`;
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";
/**
 * The count the finish keeps room for before the streak has been read: three
 * digits, so a streak of any length a student is likely to hold fits the line
 * that was reserved for it.
 */
const STREAK_ROOM = 888;

/**
 * A card face as the lines a student should read.
 *
 * Both faces were drawn as the stored string, so a card the model wrote with
 * TeX delimiters and bold markers around its terms showed every backslash and
 * star here, on the screen most ratings happen on, while the pack page drew
 * the same card clean. This is that page's `ModelProse`, through the same
 * `proseLinesOf`: one line is a bare string, exactly the node the face held
 * before, and several are block spans inside the same paragraph. Read-only,
 * and the card is never written back from what is drawn.
 */
function FaceProse({ text }: { text: unknown }) {
  const lines = proseLinesOf(text);
  if (lines.length <= 1) return <>{lines[0] ?? ""}</>;
  return <>{lines.map((line, i) => <span key={i} className="block">{line}</span>)}</>;
}

/** Named here because this is the component that consumes it. */
export type SessionCard = QueuedCard;

/** What a page hands down so the session can raise a warning it has raised. */
export type SessionWarningsControl = {
  raised: SessionWarnings;
  raise: (which: keyof SessionWarnings) => void;
};

/**
 * The warnings, held by the page rather than by the session.
 *
 * `/review` and `/weak-spots` both draw a Retry beside a queue that only partly
 * loaded, and it sits above the card for the whole session. Pressing it is the
 * ordinary thing to do — the banner asks for it — and it puts the page back on
 * its spinner, which unmounts the session. Held inside the session, "one of
 * your ratings didn't save" went with it: the student pressed a button about
 * one problem and the app quietly stopped mentioning a different one.
 *
 * A page-level store survives that, and the session reads it as a prop. The
 * warnings are booleans rather than the sentences themselves, so they are
 * translated where they are drawn — a stored message stays in the language it
 * was raised in after the student switches (`app/leaderboard/page.tsx:110`).
 */
export function useSessionWarnings(): SessionWarningsControl {
  const [raised, setRaised] = useState(NO_WARNINGS);
  const raise = useCallback(
    (which: keyof SessionWarnings) => setRaised((w) => raiseWarning(w, which)),
    [],
  );
  return useMemo(() => ({ raised, raise }), [raised, raise]);
}

export function ReviewSession({
  userId,
  cards,
  title,
  completionTitle: completionTitleFor = "Session complete",
  completionIcon = "check",
  completionSubtitle,
  secondTile,
  empty,
  banner,
  queueIncomplete = false,
  more,
  scheduledElsewhere,
  warnings,
  examDates,
  onRated,
  nextSteps = false,
  finishOffer,
}: {
  userId: string | null;
  cards: SessionCard[];
  title: string;
  /**
   * The student's exam date per pack, when they have set one — `readExamDates`
   * in lib/exam-dates.ts builds it.
   *
   * Optional, and absent means today's schedule. This session draws from every
   * pack at once, so the date can't be a single value the way it is on the pack
   * screen; and the page that owns the read is also the page that decides what
   * a failed read means, which here is an empty Map rather than a banner.
   */
  examDates?: ReadonlyMap<number, string>;
  /**
   * Called on the session's first rating, for a page that deals the queue
   * again when it comes back to the front and must not deal over a session
   * somebody has started (/review, lib/use-new-day.ts).
   */
  onRated?: () => void;
  /**
   * Required rather than optional: a session with nowhere to put a failed
   * write is a session that swallows it, and defaulting to state of its own
   * would put that back one screen at a time. `useSessionWarnings` above.
   */
  warnings: SessionWarningsControl;
  /**
   * A string, or a function of the session for a screen whose headline depends
   * on how it went: /weak-spots said "Weak spots crushed" over "retired 0" to a
   * student who rated every card Forgot. lib/weak-spots-title.ts.
   */
  completionTitle?: string | ((session: SessionState) => string);
  completionIcon?: IconName;
  /**
   * The session's own counters, not a pair of numbers picked out here: the
   * weak-spots screen needs how many cards *left* its list, which is every
   * rating but Hard, and a `(rated, easy)` signature could only offer it the
   * one counter that isn't that. It read `easy` and told a student who rated
   * eight cards Medium that they had retired none of them.
   */
  completionSubtitle?: (session: SessionState) => string;
  /**
   * The second number on the finish card, for a screen whose headline counts
   * something other than Easy presses.
   *
   * Absent means what it always was: `session.easy` over "mastered", which is
   * /review’s own claim. /weak-spots celebrates the cards that left its list,
   * and two of them rated "Got it" read "Weak spots crushed, retired 2" over a
   * tile saying "0 mastered": the biggest number on the card took the reward
   * back. Only the two strings change; the box and its classes stay put.
   */
  secondTile?: (session: SessionState) => { value: number; label: string };
  empty: ReactNode;
  /**
   * Something to say about the queue, drawn above the card and only while
   * there is a card.
   *
   * A slot rather than something the page renders around this component,
   * because the page cannot see the session end. `/weak-spots` put its
   * "{count} cards you've marked Hard" banner above the whole thing, gated on
   * the queue it loaded — and the queue is a prop that never changes — so the
   * summary appeared *underneath* a standing claim that the journal was still
   * full. One screen saying "12 cards are waiting here" and "you retired 12"
   * at the same time, which is the screen telling a student their work didn't
   * take.
   */
  banner?: ReactNode;
  /**
   * That the queue this session was given is knowingly short.
   *
   * A flag and not a second slot, which is the whole point. `banner` carries a
   * Retry, and a Retry drawn over the summary throws the summary away and
   * starts the session again — the reason the banner was moved in here in the
   * first place (`app/review/page.tsx`). So the summary is told the fact and
   * writes its own sentence, and there is no shape of this prop that can put a
   * button on that panel.
   *
   * Both pages set it from the same thing: `fetchAllRows` answers with
   * `complete: false` when it stopped paging early, and the page builds a queue
   * out of what it did get. That queue is real and worth studying. What isn't
   * true is the sentence at the end of it.
   */
  queueIncomplete?: boolean;
  /**
   * Never-seen cards this queue left out, and how to be dealt them.
   *
   * The daily review introduces twenty new cards a session and no more, so a
   * student with a thirty-card pack reached "Daily review complete" with ten
   * cards never shown and one way on, back to the dashboard. `count` is those
   * cards; `onMore` has the page build the next queue.
   *
   * Optional, and /weak-spots passes none: its list is cards already rated
   * Forgot, and there is no further run of new ones behind it.
   */
  more?: { count: number; onMore: () => void };
  /**
   * Every scheduled card this session was not dealt, so the finish can name
   * the soonest day across all of them and not only the cards rated here.
   *
   * Optional. /weak-spots passes none and /review passes none after a read
   * that did not all arrive; absent, the finish folds its own ratings alone,
   * as it always did. See lib/finish-next-review.ts.
   */
  scheduledElsewhere?: readonly ScheduledElsewhere[];
  /**
   * Offer a quiz, and the weak spots after a Forgot, beside "Back to
   * dashboard" on the finish.
   *
   * The daily review ended on one button, the door, at the moment a student
   * is most willing to do three more minutes; the caught-up screen of the
   * same route already offered both. Only /review passes it. /weak-spots
   * renders this component too and passes nothing: it is the weak spots, and
   * its cards are not one pack's day. See lib/review-next-steps.ts.
   */
  nextSteps?: boolean;
  /**
   * The page's one offer for the finish (/review's free account: a Pro line,
   * components/ReviewFinishOffer.tsx). Drawn only on a session that ran to
   * its end with at least one rating kept (`offerShown`), never on a pause,
   * and last on the panel, under the way back, so the day, the calendar, the
   * way out of an app's browser and the reminder ask stay where they are.
   * /weak-spots passes nothing.
   */
  finishOffer?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const [session, setSession] = useState(START);
  /**
   * Queue positions answered with anything but Forgot on their second look.
   *
   * The session keeps which cards were Forgot on the first pass (`again`) and
   * does not read a second look's rating at all, which is right for the
   * schedule and the tally. This is the one thing that does read it: whether
   * a card was left on Forgot, for the finish's "Weak spots" (`leftOnForgot`).
   */
  const [rescued, setRescued] = useState<readonly number[]>([]);
  const [confetti, setConfetti] = useState(false);
  /**
   * The days this session actually put on the calendar.
   *
   * `/review` is where most ratings in this app happen, and it is the screen a
   * student who did come back lands on — the home's primary button points at
   * it. It ended with a tally and "Back to dashboard": nothing about a third
   * session, on the one screen that had just written the schedule for one.
   *
   * The pack screen names its day off `card_progress` rows it already holds.
   * This screen has no such table — it draws from every pack at once and never
   * loads their progress — so the rows are the ones it writes itself, and only
   * the ones that landed. A session where every write failed shows no line at
   * all, which is the honest end of that: the warning above the tiles is
   * already saying the ratings are gone, and a return date under it would be
   * promising a schedule nothing holds.
   *
   * State rather than a ref because these arrive *after* the last card is
   * rated — `saveCardRating` resolves a round trip later than `finished` is
   * set — and a ref written then would never redraw the panel.
   */
  const [landed, setLanded] = useState<{ card_index: number; next_review: string }[]>([]);
  // Two separate writes with separate consequences, kept apart for that reason
  // and kept outside this component for another: the Retry above the card
  // destroys everything held in here, and neither of these is a claim that
  // stops being true because the queue was reloaded. See `useSessionWarnings`.
  const { raised, raise } = warnings;
  /**
   * The ratings and the study day this browser couldn't send, sent again on
   * mount, on `online` and on the way out (lib/rating-outbox.ts). A flush that
   * puts today on record answers `dayMissed` with the fact that outranks it.
   */
  const { flush: flushOutbox } = useOutboxFlush(
    supabase,
    userId,
    useCallback((result: { daysRecorded: string[] }) => {
      if (result.daysRecorded.includes(localDateKey())) raise("dayRecorded");
    }, [raise]),
  );
  /**
   * What the notice below reads to tell "still unsaved" from "saved now": the
   * ratings that failed and are kept. Not everything in the box. A rating is
   * in the box from before its request leaves, so the box's own count goes to
   * one and back on every healthy card, and read here it turned "saved now"
   * back into "didn't save" for as long as the next card's write was out.
   */
  const keptRatings = useKeptRatings(userId);
  // Not `!raised.dayMissed`. That reads "we have not heard back yet" as "the
  // day is safe", and those are the two things the summary's streak line is
  // choosing between — so a one-card session, which reaches this panel in the
  // same tick the write goes out, congratulated the student on a streak before
  // anything had answered. "Back to dashboard" is a plain link, so a full
  // navigation kills the request and the correction never arrives.
  //
  // `dayRecorded` first, because `logStudySession` retries after a failure: a
  // day the first card couldn't record and the second one did is a day on
  // record, and warning about it is the same false claim pointed the other way.
  const dayKnown = raised.dayRecorded || raised.dayMissed;
  const dayRecorded = raised.dayRecorded;

  /**
   * The ratings of this pass, oldest first, for "3 in a row" on the card.
   *
   * The session's own counters say how many were Forgot, not where they fell,
   * and a run is about where. First-pass ratings only: a second look writes
   * nothing and counts for nothing (see `rate`), so it neither carries a run on
   * nor ends one.
   *
   * `live` is "the count on screen was just earned by a press". It goes false
   * on a second look and on coming back from a pause, where the badge is drawn
   * again with a count from earlier and would otherwise act that press out a
   * second time. The number is still true and still shown.
   */
  const [run, setRun] = useState<{ ratings: readonly Ease[]; live: boolean }>({ ratings: [], live: false });

  /**
   * The streak in days, for the finish, and whether today is a return after
   * time away. `null` until it has been read, and `null` again if the read
   * failed: the line below says the uncounted sentence for both and never a
   * zero (`finishStreak`).
   */
  const [streak, setStreak] = useState<FinishStreakRead | null>(null);
  const streakAsked = useRef(false);

  // The step whose rating is already on its way. Turning the card back over is
  // the real guard against a second press — `rateCard` won't rate a face-down
  // card — and React flushes a keydown before delivering the next one, so this
  // is the belt to that pair of braces: two presses inside a single batch see
  // the same `session`, but they cannot both get past this. A step, not the
  // card's index: a second look deals an index twice (`sessionStep`).
  const ratedAt = useRef(-1);

  /**
   * Every write a rating has sent and not yet heard back from.
   *
   * The card moves before its write lands, so the last rating of a session is
   * still in flight when the summary appears — and "Back to dashboard" is a
   * full navigation, which cancels it (and on the insert path, never sends the
   * POST at all). `leave` waits on these, capped; see lib/pending-saves.ts.
   */
  const saves = useRef(new Set<Promise<unknown>>());
  const [leaving, setLeaving] = useState(false);
  const leave = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      // Standing on the Back guard — a pause taken by Exit — the dashboard
      // takes the guard's place in history instead of going on top of it, or
      // Back from the dashboard lands on the guard and does nothing. See
      // `leaveBy`.
      const by = leaveBy(window.history.state);
      // What the outbox holds goes out with the session's own writes, under
      // the same capped wait. Offline it answers at once.
      trackSave(saves.current, flushOutbox());
      const go = by === "replace"
        ? () => window.location.replace("/dashboard")
        : () => window.location.assign("/dashboard");
      const exit = holdExit(e, saves.current, { leaving, go });
      if (exit === "waiting") setLeaving(true);
      // Nothing in flight: the link would follow itself, and push.
      else if (exit === "through" && by === "replace" && followsInTab(e)) { e.preventDefault(); go(); }
    },
    [leaving, flushOutbox],
  );
  /**
   * `leave`, for a link that goes somewhere other than the dashboard.
   *
   * The finish's next steps wait on the same writes for the same reason, and
   * `leave` ends its wait in the dashboard by name: borrowed as it stands, a
   * tap on "Take a quiz" with the last rating still in flight would open the
   * dashboard. This one goes to the address of the link that was pressed.
   */
  const onward = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      const href = e.currentTarget.getAttribute("href");
      if (!href) return;
      const by = leaveBy(window.history.state);
      trackSave(saves.current, flushOutbox());
      const go = exitTo(href, by, window.location);
      const exit = holdExit(e, saves.current, { leaving, go });
      if (exit === "waiting") setLeaving(true);
      else if (exit === "through" && by === "replace" && followsInTab(e)) { e.preventDefault(); go(); }
    },
    [leaving, flushOutbox],
  );

  /**
   * A summary on the way out, before the last card.
   *
   * This screen's only summary used to be the one after the last card, and
   * that panel is where the return day, the calendar link and the app's one
   * notification ask live. A student who stopped part-way left by the phone's
   * Back or the page's link and saw none of them — the most common way to
   * stop, on the screen where most ratings happen. Now the first Exit, or the
   * first Back, pauses on that same panel; the next one leaves. The pack
   * overlay's rule, through `reviewExit`.
   */
  const [paused, setPaused] = useState(false);
  const pausedOnce = useRef(false);
  const summaryOnce = useRef(false);
  // The history entry that makes the platform Back an Exit; see
  // lib/session-back-guard.ts. Pushed by the first rating's own click or key
  // press, in `rate` below.
  const backGuard = useBackGuard();

  /**
   * On to the next new cards, once this session's ratings have landed.
   *
   * The page rebuilds its queue from `card_progress` read fresh, and a card
   * counts as new there for as long as it has no row. The last rating of a
   * session is still on its way when this button appears, so going at once
   * would deal that card a second time as one never seen. It waits on the
   * same writes `leave` waits on, under the same cap.
   *
   * It shares `leaving` with the link below it: one wait at a time, and a
   * second press of either starts nothing.
   *
   * The page answers by unmounting this session, and the button with it, so
   * the press leaves a note for the session that mounts next to put focus on
   * its first card. Left just before `onMore`, not at the press, so the wait
   * above is not counted against the note's freshness. See
   * lib/keep-going-arrival.ts and `firstCard` below.
   */
  const onMore = more?.onMore;
  const moreCount = moreToOffer(more?.count, queueIncomplete);
  const keepGoing = useCallback(() => {
    if (leaving || !onMore) return;
    setLeaving(true);
    void settleWithin(saves.current, EXIT_WAIT_MS).then(() => {
      markKeepGoing();
      onMore();
    });
  }, [leaving, onMore]);

  // The rating row, which a flip puts under the thumb. See the row itself.
  const ratingRow = useRef<HTMLDivElement>(null);
  // The card itself. See the mount effect that focuses it, below `rate`.
  const firstCard = useRef<HTMLButtonElement>(null);

  // Asked once, in lazy initializers, because neither answer changes while the
  // page is open and both are only drawn on the summary. See the summary.
  const [inApp] = useState(() => typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent));
  // Whether this browser turns a calendar file into an event — Safari on an
  // iPhone or iPad, in a tab. Read once, the same way, and used only on the
  // summary, which no server render ever draws.
  const [appleFile] = useState(browserOffersCalendarFile);
  const [iosHint] = useState(offersIosHomeScreen);

  const total = cards.length;
  const { current, flipped, finished: ended } = session;
  // What the rest of this component means by finished: the summary is on
  // screen and the card is not — the session's end, or a pause before it.
  const finished = ended || paused;
  const card = cards[current];
  // The card on screen is still to do — see `sessionProgress`.
  const { left, percent } = sessionProgress(session, total);
  // A card rated Forgot, back once before the summary. See lib/review-session.ts.
  const secondLook = onSecondLook(session);
  const step = sessionStep(session);
  const counter = sessionCounter(session, total);

  // The summary replaces the three rating buttons, and the last of those is
  // what the student just pressed — so focus was destroyed with it and landed
  // on <body>. See lib/focus-on-arrival.ts. `START.finished` is false, so this
  // can only ever fire on the rating that ends the session, never on mount.
  const doneRef = useFocusOnArrival<HTMLHeadingElement>(finished);

  const rate = useCallback(
    (ease: Ease) => {
      if (!card) return;
      const next = rateCard(session, ease, total);
      // Nothing to apply this to: no answer is showing, the session is over, or
      // this card's rating is already in flight. Either way the press is the
      // tail of a double-tap, and honouring it would write the card twice and
      // step straight over the one after it.
      if (!next || ratedAt.current === step) return;
      ratedAt.current = step;
      // The first rating is where Back starts meaning Exit. Inside the press,
      // never from an effect: Chrome's Back skips an entry pushed by a page
      // nobody touched (lib/session-back-guard.ts).
      if (armsBackGuard(session)) backGuard.arm();
      if (session.rated === 0) onRated?.();

      // The card moves now; the write follows it. Awaiting the write here is
      // what used to hold a rated card on screen for the length of a slow
      // round trip, with its answer still showing and its buttons still live.
      setSession(next);
      if (next.finished) setConfetti(true);
      // The finished panel is the summary itself, so the guard has nothing
      // left to stop: stepped off in this same press, so the next Back leaves
      // the screen instead of landing on it again.
      if (next.finished) backGuard.release();
      // The run on the card. A first-pass rating joins it and is the press the
      // badge answers; a second look leaves the count as it stood and quiet.
      setRun((r) => (secondLook ? { ratings: r.ratings, live: false } : { ratings: [...r.ratings, ease], live: true }));

      // A second look moves the card and nothing else. Its first rating, a
      // moment ago, already wrote the schedule, the day and the count; under
      // the early-review rule this one would move neither the date nor the
      // rung, and writing its ease would turn the Forgot into a Got it — which
      // takes the card out of the mistake journal (`.eq("ease", "hard")`)
      // seconds after the miss that put it there. So no write, no `landed`
      // row, nothing added to today's count. Remembered here and nowhere
      // else, for the finish (`rescued`).
      if (secondLook && ease !== "hard") setRescued((seen) => [...seen, current]);
      if (secondLook) return;

      // Everything from here is persistence, and the dev-only `?mock` preview
      // has no account to persist to. Moving through the cards is not something
      // it needs an account for, which is the point of splitting the two.
      if (!userId) return;
      incrementReviewedToday(userId);
      // Not fired and forgotten any more. The summary at the end of this
      // session tells the student their streak is safe, and until this
      // answered there was nothing that sentence could be checked against.
      //
      // Both arms raise. The success one is not decoration: without it the
      // summary has no way to tell an answer of "recorded" apart from no answer
      // at all, and it was reading the second as the first.
      // A day that didn't land is kept and sent again (lib/rating-outbox.ts).
      trackSave(saves.current, logStudySession(supabase, userId)).then((recorded) => {
        raise(recorded ? "dayRecorded" : "dayMissed");
      });
      // A rated card is a session, and the install banner waits for one before
      // it asks — see lib/install-boot.ts for what asking sooner was costing.
      // Below the pair above, matching the pack screen's copy of this.
      markFirstSessionDone();

      // The exam only ever shortens the interval (`clampToExam`), so a pack
      // with no date on it — or a load that couldn't read the dates — is
      // scheduled exactly as it was before. The card's own due date goes in
      // too: /weak-spots deals cards that are not due yet, and an Easy on one
      // holds its rung rather than climbing (see `gradeQueuedCard`).
      const { reviewCount, nextReview } = gradeQueuedCard(
        card, ease, new Date(), examDates?.get(card.packId) ?? null,
      );

      // The session carries on either way — interrupting a review over a
      // failed write would be worse than a stale schedule. But it gets said:
      // the whole point of rating a card is that the scheduler remembers, and
      // a card that silently comes back tomorrow reads as spaced repetition
      // not working. The pack screen's rating already reports this; this one,
      // the daily review, is where most ratings actually happen.
      //
      // `card.isNew` labels the card on screen but no longer picks the write.
      // The queue is built once when the page loads, and this screen draws from
      // every pack at once, so it is exactly the place where that flag goes
      // stale under an open pack page in another tab. See `saveCardRating`.
      //
      // A rating the connection lost is kept by the outbox and sent again
      // (`queued`); one the database refused is not, and says so for good.
      const failed = () => raise("writeFailed");
      const refused = () => { raise("writeFailed"); raise("writeRefused"); };
      trackSave(saves.current, saveCardRating(supabase, {
        userId,
        packId: card.packId,
        cardIndex: card.cardIndex,
        ease,
        reviewCount,
        nextReview,
      })).then(({ error, created, queued }) => {
        // Sticky, and only ever set. Clearing it on the next card that saved
        // said "saved" about a card that wasn't — and the student walks away
        // believing a schedule that lost one.
        if (error) (queued ? failed : refused)();
        else {
          // Most ratings in this app happen on this screen, so most first
          // studies are reported from here. Fire-and-forget; see
          // lib/first-study.ts.
          void trackFirstStudy(supabase, userId, created);
          // Keyed on the position in the queue, not on `card.cardIndex`.
          // `nextReview` counts distinct `card_index` values, and this screen
          // draws from every pack at once — card 0 of four packs is four
          // cards and one index, and keying on it would have reported them as
          // one. A queue position is unique by construction.
          setLanded((rows) => [...rows, { card_index: current, next_review: nextReview }]);
        }
      }, refused);
    },
    [userId, card, session, current, step, secondLook, total, raise, examDates, backGuard, onRated]
  );

  /**
   * Exit and the platform Back, which decide alike and differ only in how
   * they leave. The button is a link to the dashboard and leaves by `leave`,
   * waiting on the ratings still in flight. Back has already stepped off the
   * guard by the time this hears of it, so leaving is one more step back, to
   * wherever the student came from — after the same capped wait.
   */
  const decideExit = useCallback(() => {
    const { decision, shown } = pressExit(session, {
      paused, pausedOnce: pausedOnce.current, summaryShown: summaryOnce.current,
    });
    pausedOnce.current = shown.pausedOnce;
    summaryOnce.current = shown.summaryShown;
    setPaused(shown.paused);
    return decision;
  }, [session, paused]);
  const onExitClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>) => {
      if (decideExit() === "leave") { leave(e); return; }
      e.preventDefault();
    },
    [decideExit, leave],
  );
  const onBack = useCallback(() => {
    if (decideExit() !== "leave") return;
    trackSave(saves.current, flushOutbox());
    void settleWithin(saves.current, EXIT_WAIT_MS).then(() => window.history.back());
  }, [decideExit, flushOutbox]);
  useBackGuardPop(backGuard, onBack);

  // Showing the answer swaps Show answer for the three ratings. The row is
  // sticky on a phone, so this is the fallback: with the row scrolled out
  // above, or a browser without sticky, it brings the ratings back into view.
  // `nearest` does nothing when the row is already showing.
  useEffect(() => {
    if (flipped) ratingRow.current?.scrollIntoView({ block: "nearest" });
  }, [flipped]);

  useEffect(() => {
    if (finished || total === 0) return;
    function onKey(e: KeyboardEvent) {
      // Same reason as the pack screen: the tutor's chat box is mounted over
      // this session, and Space is both "flip the card" and a character.
      if (isShortcutBlocked(e)) return;
      if (e.code === "Space") {
        // Still not the page's to scroll, at any repeat.
        e.preventDefault();
        // A key held down turns the card once, on the way down: at the
        // keyboard's repeat rate the card landed on whichever face the last
        // repeat left it.
        if (!e.repeat) setSession(flipCard);
        return;
      }
      if (e.repeat) return;
      // Physical keys, same as the pack screen: `e.key === "1"` asked an
      // AZERTY keyboard for Shift+& and a Russian one for a letter.
      const rating = flipped ? ratingKey(e) : null;
      if (rating) rate(rating);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finished, total, flipped, rate]);

  // The first card, focused when this mount is the one Keep going asked for:
  // the button that was pressed went with the session before this one, and
  // without this focus is on <body>. Read on mount and only on mount — the read
  // clears the note, so the session after this one, or one on /weak-spots,
  // never takes it. Scrolling is left on, so the card is brought to where the
  // student can see it. See lib/keep-going-arrival.ts.
  useEffect(() => {
    if (takeKeepGoingArrival()) firstCard.current?.focus();
  }, []);

  // And every card after the first. The rating that was pressed is gone with
  // the row it sat in, and the card is a new node (`key={step}`), so focus is
  // on <body> after each one: a keyboard or switch student starts from the top
  // of the page again on every card. The new card takes it, and only when
  // nothing else holds it (`focusIsLost`), so the tutor's field and Exit keep
  // a student who went to them. Not on mount, which is the effect above, and
  // without scrolling: the card is where the last one was.
  const focusedStep = useRef(step);
  useEffect(() => {
    if (focusedStep.current === step) return;
    focusedStep.current = step;
    if (focusIsLost(document.activeElement, document.body)) firstCard.current?.focus({ preventScroll: true });
  }, [step]);

  // And the answer. Show answer is drawn only while the card is face down, so
  // pressing it from the keyboard removes the button that was pressed: focus
  // was on <body>, nothing was read out, and a screen reader's place went back
  // to the top of the page on every card. The card takes it. Its name is now
  // the answer face and it reports expanded, so the answer is read once and
  // the three ratings are the next tab stops. Same rule as the effect above:
  // only when nothing else holds focus, so a press on the card itself, the
  // tutor's field and Exit are left alone, and without scrolling, because the
  // ratings row has just been brought into view by its own effect.
  useEffect(() => {
    if (!flipped) return;
    if (focusIsLost(document.activeElement, document.body)) firstCard.current?.focus({ preventScroll: true });
  }, [flipped]);

  // The streak, read once the summary is up and today is known to be on
  // record, and only then: before that there is no sentence a number could go
  // in, and a day that was not saved is told so without one. One read a
  // session, however many times the summary is shown (a pause and the end are
  // the same panel). Nothing waits on it; the line says the uncounted sentence
  // until it answers and keeps saying it if it does not.
  useEffect(() => {
    if (!finished || !dayRecorded || !userId || streakAsked.current) return;
    streakAsked.current = true;
    void readFinishStreak(supabase, userId).then(setStreak);
  }, [finished, dayRecorded, userId]);

  if (total === 0 && !finished) return <>{empty}</>;

  /**
   * The one sentence in this component that a student has to see, drawn once
   * so that both screens can show it.
   *
   * It used to live in the mid-session return only, and `finished` returns
   * before that — so the card whose rating failed was the last card, on the
   * screen that replaces this one. The rating that got lost was the one nobody
   * could be told about, at the moment the student closes the tab.
   *
   * The other way round is just as bad and is why this is not simply copied
   * into the summary: the warning is deliberately sticky (see
   * `lib/session-warnings.ts`), so a failure from card three sat on screen for
   * the rest of the session and then vanished when the summary took over. A
   * warning that is withdrawn without being answered reads as the app having
   * sorted it out. The same is true of the Retry above the card, which is why
   * the flag itself is held by the page and not by this component.
   *
   * Red rather than the muted grey it was. The summary card's background is
   * `S.surface`, which is what the old banner used for its own, and a warning
   * the same colour as the panel it sits in is one more way of not saying it.
   */
  //
  // Until the outbox has sent every rating it was left holding, that is. A
  // failure it holds is still a failure, and the notice stays; once none is
  // left and nothing was refused, every rating this screen warned about is in
  // the database, and the sentence becomes the one that is true now. A rating
  // whose write is out is neither: it has its own answer coming.
  const sentSince = !raised.writeRefused && keptRatings === 0;
  const notice = raised.writeFailed && (sentSince ? (
    <p role="status" className="mb-4 rounded-lg px-4 py-3 text-sm" style={{
      background: `color-mix(in srgb, ${S.primary} 12%, var(--bg))`,
      border: `1px solid ${S.primary}`,
      color: S.primary,
    }}>
      {t("ratingOutbox.savedNow")}
    </p>
  ) : (
    <p
      role="status"
      className="mb-4 rounded-lg px-4 py-3 text-sm"
      style={{
        background: "color-mix(in srgb, #F87171 12%, var(--bg))",
        border: "1px solid #F87171",
        color: "#F87171",
      }}
    >
      {t("pack.progressNotSaved")}
    </p>
  ));

  /**
   * "Daily review complete ✅", over a queue that was never all of it.
   *
   * Both pages build their queue from `fetchAllRows`, which gives up after a
   * bounded number of pages and says so with `complete: false`. The page raises
   * `loadFailed`, hands the session what it did get, and the banner says "We
   * couldn't load this" above the cards — which is honest for as long as there
   * are cards. Then the last one is rated, the summary replaces them, and the
   * banner goes with them by design. What's left is a screen announcing that
   * the day's review is finished and how many cards there were, when the app
   * knows both are short.
   *
   * That is worse than an unqualified success, because the student acts on it.
   * They close the tab believing they are done for the day; the cards that
   * never arrived are still due, and the ones they were told they'd cleared
   * come back tomorrow alongside them. The mistake journal's version says
   * "Weak spots crushed 💪" over a list that still has entries in it.
   *
   * No Retry. Pressing one here would replace the panel the student is reading
   * with a fresh session, and the point of the sentence is that there is
   * nothing to do about it now — so it says what is true and where to find the
   * rest, and leaves the panel intact.
   *
   * Drawn above the write-failure notice rather than below it, because the two
   * qualify different things and they should each sit under what they are
   * about: this one is about the title and the subtitle, and `notice` is about
   * the tiles it stands directly on top of.
   */
  const shortQueue = queueIncomplete && (
    <p
      className="mb-4 rounded-lg px-4 py-3 text-sm"
      style={{
        background: "color-mix(in srgb, #F59E0B 12%, var(--bg))",
        border: "1px solid #F59E0B",
        color: "#F59E0B",
      }}
    >
      {t("review.sessionIncomplete")}
    </p>
  );

  // Folded once, here, rather than inside the panel: `nextReview` walks the
  // rows and this component redraws on every keypress of the session behind it.
  // Overdue folds into today the same way the pack screen's does — a card the
  // scheduler wanted yesterday is waiting now, not last Tuesday.
  //
  // Over every card, when the page handed the rest of the schedule in: the
  // cards of this queue are left out of that by identity, so a card dealt here
  // speaks only through the row this session wrote (lib/finish-next-review.ts).
  //
  // A pause before the pass is over; with every first-pass card rated it is
  // the finished pass's own summary, second looks still to come. Up here and
  // not in the branch below: tests/review-complete-return.test.ts reads any
  // ternary inside it as a condition in front of the return strip.
  const pausedEarly = paused && !ended && !session.lap;
  // The cards behind a pause are due now, and the day is said over them too.
  const waiting = pausedEarly ? waitingOnPause(cards, current) : 0;
  const upcoming = finishNextReview(landed, cards, scheduledElsewhere, localDateKey(), waiting);
  // "Add to calendar" for that day. This screen draws from every pack, so the
  // event is named for the app rather than one of them — the title /continue
  // gives it — and it links back to the review, not to a pack.
  // Safari on an iPhone gets the calendar file with its alarm; everything else
  // Google's page (`reviewCalendarLink`).
  // No link on the evening the sentence says today and the event would be
  // tomorrow's (`offersCalendar`).
  const calendar = upcoming && offersCalendar(upcoming.day)
    ? reviewCalendarLink(
        {
          title: t("pack.calendarReviewTitle", { pack: "Stydra" }),
          day: upcoming.day,
          path: "/review",
          origin: SITE_ORIGIN,
          locale,
        },
        appleFile,
      )
    : null;

  // Outside the branch below, for the reason `pausedEarly` is.
  const completionTitle = pausedEarly
    ? t("pack.sessionPaused")
    : typeof completionTitleFor === "function" ? completionTitleFor(session) : completionTitleFor;
  // The second finish tile: the page's own count when it passes one.
  const tile = secondTile?.(session);
  // Which streak sentence, decided out here for the same reason. The count is
  // a number only when today was recorded and the read came back with one.
  const streakLine = finishStreak({ known: dayKnown, recorded: dayRecorded }, streak?.streak ?? null, streak?.returning ?? false);
  const streakDays = streakLine.line === "days" ? streakLine.count : null;
  // Day one for a student who has been here before: a welcome, in place of
  // the one-day line a first session gets.
  const welcomeBack = streakLine.line === "back";
  // The same number, on the days the app makes something of. It is null on
  // every other day and whenever the count itself is: a milestone is never
  // said for a day that was not recorded or a streak that was not read.
  const milestoneDay = dayKnown && streakDays !== null && isStreakMilestone(streakDays) ? streakDays : null;

  // The finish's next steps, on a session that ran to its end and only where
  // the page asked for them (`nextSteps`). Not on a pause, whose panel is the
  // same one: `ended` is the session's own end.
  const stepsOffered = nextSteps && ended;
  const quizPack = stepsOffered ? quizPackFor(cards, examDates, localDateKey()) : null;
  const weakSpots = stepsOffered && leftOnForgot(session.again, rescued);
  // The page's offer, on a real finish only: the session's own end, not a
  // pause, and a rating the database kept. A session whose every write failed
  // has nothing to show for it, and a price under that is the wrong ask.
  const offerShown = ended && !paused && landed.length > 0;

  if (finished) {
    return (
      <>
        <Confetti fire={confetti} onDone={() => setConfetti(false)} />
        <div className="panel mt-12 p-8 text-center sm:p-10" style={{ borderColor: TINT_BORDER }}>
          <Icon name={pausedEarly ? "clock" : completionIcon} aria-hidden size={28} weight={2} className="study-fx-land mx-auto mb-4" style={{ color: S.primary }} />
          <h1 ref={doneRef} tabIndex={-1} className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>{completionTitle}</h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {/* `retired` — every rating but Forgot — not `session.easy`. The
                middle button reads "Got it", so eight of those read "You
                reviewed 8 cards and locked in 0". The tile below is the
                "mastered" count and stays on Easy. */}
            {pausedEarly
              ? t("pack.ratedSoFar", { done: session.rated, total })
              : completionSubtitle
              ? completionSubtitle(session)
              : t("review.completeSub", { rated: session.rated, easy: retired(session) })}
          </p>
          {/* The streak sentence, drawn here rather than left inside the
              subtitle each page hands down. It used to be the tail of
              `review.completeSub` — "Your streak is safe. 🔥" — printed
              whatever the study-day write did, and a write that failed leaves
              today's row missing while the streak the student is being
              congratulated on is the one that breaks tomorrow.

              Out here it can be answered. It is also the one claim on this
              panel that belongs to the session rather than to the screen: the
              weak-spots summary keeps the same day alive by the same write,
              and had no way to say so at all.

              Gated on having heard back, and not only on having an account.
              A session of one card reaches this panel in the same tick the
              write leaves, so drawing the line here unconditionally is
              drawing whichever sentence the flags happen to read as before
              anything has answered — and it defaulted to the congratulation.
              Nothing at all is the honest thing to show for the half-second
              the answer is outstanding; the line appears when there is one.

              Its room is kept from the first paint, though. The sentence
              arrives after the panel does, and so does the count that turns
              "Your streak is safe" into "3 day streak": two unseen copies,
              the uncounted sentence and the counted one at its widest, hold
              the height of whichever wraps further, and the line that is said
              is drawn over them in the same cell. So nothing below moves when
              either lands. The not-saved sentence is longer than both and is
              not reserved for: it is the rare one, and the day is nearly
              always known by the time this panel is drawn. The two keys make
              the counted sentence a new element and not the old one with
              other words in it: centred text of another length starts
              somewhere else, and a browser counts that as the line moving.

              The count is said only on a day that was recorded, by a read
              that came back with a number (`finishStreak`). */}
          {userId && (
            <p data-streak-line className="mt-1 grid text-sm" style={{ color: dayKnown && !dayRecorded ? "#F59E0B" : S.primary }}>
              <span aria-hidden className="invisible col-start-1 row-start-1">{t("review.streakSafe")}</span>
              <span aria-hidden className="invisible col-start-1 row-start-1">{t("review.streakDays", { count: STREAK_ROOM })}</span>
              {/* The third, seventh, fourteenth day and the rest of
                  `STREAK_MILESTONES` get their own sentence, on the finish
                  that earned them and not only in the dashboard's modal a
                  screen later. Its sizer is drawn every day, like the two
                  above, so the row is as tall on day 4 as on day 3 and the
                  sentence arrives into room that was already there. */}
              <span aria-hidden data-milestone-room className="invisible col-start-1 row-start-1 font-semibold">{t("review.streakMilestone", { count: STREAK_ROOM })}</span>
              {/* And the returner's line, for the same reason: it lands with
                  the read of the study days, after the row is drawn, into
                  room that was kept for it on every other day too. */}
              <span aria-hidden data-back-room className="invisible col-start-1 row-start-1">{t("review.streakBack")}</span>
              {milestoneDay !== null ? (
                <span key="milestone" data-milestone className="study-fx-reveal col-start-1 row-start-1 font-semibold">{t("review.streakMilestone", { count: milestoneDay })}</span>
              ) : (
                <>
                  {userId && dayKnown && (
                    welcomeBack ? (
                      <span key="back" data-streak-back className="col-start-1 row-start-1">{t("review.streakBack")}</span>
                    ) : streakDays !== null ? (
                      <span key="days" className="col-start-1 row-start-1">{t("review.streakDays", { count: streakDays })}</span>
                    ) : (
                      <span key="plain" className="col-start-1 row-start-1">{dayRecorded ? t("review.streakSafe") : t("review.dayNotSaved")}</span>
                    )
                  )}
                </>
              )}
            </p>
          )}
          {/* Above the two tiles, not below them. `session.rated` counts what
              this screen advanced past, not what Postgres kept, so the tiles
              are the numbers this sentence is contradicting — reading it
              afterwards is reading it too late. */}
          <div className="mt-6 text-left">{shortQueue}{notice}</div>
          {/* The cards this session held back, offered while the student is
              still going: twenty new ones is the ceiling per session, and the
              rest have no schedule yet, so nothing else in the app will bring
              them up. Above the tally, not under it: under it, a 320x568
              screen in German, Sinhala or English drew it behind the bottom
              tab bar, and a button nobody sees ends the session as surely as
              no button. Below the warnings just above, because those explain a
              session that did not save and come first. Full width on a phone,
              so a long label stays on one line. Everything about coming back
              another day stays below. Never over a queue that is knowingly
              short; `moreToOffer` says why. */}
          {/* Back to the card the pause was taken on, where the more-cards
              offer sits on a finished session — the same reach on a phone.
              Nothing to push or take down: a pause by Exit left the guard
              standing and a pause by Back already spent it, so the next Back
              leaves either way — the pack overlay's rule. */}
          {paused && !ended && (
            <button type="button" data-resume onClick={() => { setPaused(false); setRun((r) => ({ ratings: r.ratings, live: false })); }}
              className="btn-glow mt-6 inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 text-sm sm:w-auto">
              {t("pack.keepStudying")}
            </button>
          )}
          {/* Not on a pause: there are still cards in this queue to come back
              to, and the button above is the way to them. */}
          {!paused && (
            <>
              {moreCount > 0 && (
                <button type="button" data-keep-going onClick={keepGoing} aria-busy={leaving || undefined}
                  className="btn-ghost mt-6 inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 text-sm sm:w-auto">
                  {t("review.keepGoing", { count: moreCount })}
                </button>
              )}
            </>
          )}
          <div className="mx-auto mt-6 grid max-w-xs grid-cols-2" style={{ borderTop: LINE, borderBottom: LINE }}>
            <div className="py-3">
              <p className="font-display tnum text-2xl font-bold" style={{ color: S.text }}>{session.rated}</p>
              <p className="label mt-0.5">{t("review.reviewed")}</p>
            </div>
            <div className="py-3" style={{ borderLeft: LINE }}>
              <p className="font-display tnum text-2xl font-bold" style={{ color: S.text }}>{tile ? tile.value : session.easy}</p>
              <p className="label mt-0.5">{tile ? tile.label : t("review.mastered")}</p>
            </div>
          </div>
          {/* The one ask this app makes for notification permission, and the
              only moment it makes sense: the session is over, the cards have a
              next date, and nothing else on this screen can tell them when.
              See components/PushAsk — it draws nothing on a first load, after
              a no, or once the browser has already answered. */}
          {/* The day the next session is, said out loud, on the screen that
              just scheduled it. Under the tiles because the tiles are what the
              student did and this is what it bought them; above the push ask
              because the ask only makes sense once there is a date to be
              reminded of. `landed` holds only the ratings Postgres kept, so a
              session that failed to save says nothing here rather than naming
              a day the database does not have. */}
          {upcoming && (
            <p className="tnum mt-6 flex items-center justify-center gap-2 text-sm" style={{ color: S.text }}>
              <Icon name="calendar" size={16} aria-hidden style={{ color: S.primary }} />
              {t("pack.nextReviewCards", { count: upcoming.count, date: reviewDayLabel(locale, upcoming.day) })}
            </p>
          )}
          {/* The day, somewhere that will remind them of it. Not inside an
              app's browser: Google signs nobody in there, so it is a link to a
              login page — the strip below carries the day to a real browser,
              which offers it there instead (`reviewDay`). NewTabLink for the
              reason components/SessionNextSteps.tsx gives. */}
          {calendar && !inApp && (
            <p className="mt-2 flex justify-center">
              {calendar.kind === "file" ? (
                // A plain anchor in this tab: Safari draws its own "Add to
                // Calendar" sheet over the page, and a new tab would be a
                // blank one left behind it. 44px tall, decided before the
                // summary is ever drawn (`appleFile`).
                <a href={calendar.href} className="relative tap inline-flex min-h-11 items-center gap-1.5 text-sm underline" style={{ color: S.primary }}>
                  {t("pack.addReviewToAppleCalendar")}
                </a>
              ) : (
                <NewTabLink href={calendar.href} className="relative tap inline-flex items-center gap-1.5 text-sm underline" style={{ color: S.primary }}>
                  {t("pack.addReviewToCalendar")}
                </NewTabLink>
              )}
            </p>
          )}
          {/* The way back, for a session finished inside Instagram's browser:
              the date above is a day this student can only keep in a browser
              that keeps them signed in, and this panel ended on "Back to
              dashboard" — the same app's browser, the same lost session
              tomorrow. It carries the day only when the link above would be
              offered for it (`offersCalendar`): after 21:00 a review named for
              today would reach the other browser as tomorrow's event. Compact and under the date, as on the pack's summary
              (components/SessionNextSteps.tsx); unconditional, because the
              strip returns null anywhere else, and the wrapper with it has no
              margin, so outside an app's browser nothing on this panel moves.
              It only lends the strip a left edge in a centred panel. */}
          <div className="mx-auto max-w-sm text-left">
            <BrowserHint variant="return" compact embedded next="/dashboard" reviewDay={upcoming && offersCalendar(upcoming.day) ? upcoming.day : null} />
          </div>
          <PushAsk userId={userId} className="mt-6 justify-center" />
          {/* iOS delivers push only to a Home Screen app, so on an iPhone in
              Safari this is the first step of the reminder above. */}
          {iosHint && (
            <p className="mt-3 text-xs" style={{ color: S.muted }}>
              {t("pwa.getTheApp")} — {t("pwa.iosHint")}
            </p>
          )}
          {/* The ways on. A row that wraps: three buttons do not fit one line
              of a 320 px screen in any language, and a centred wrap keeps
              "Back to dashboard" where it stood when it is the only one. */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {/* Two more things to do today, on the daily review's own finish
                and never on a pause: there the cards still waiting are the
                next thing, and Keep studying is the button for them. Plain
                links, so a new tab still works, that wait for the ratings in
                flight as the dashboard link does (`onward`). */}
            {quizPack !== null && (
              <a href={`/quiz/${quizPack}`} onClick={onward} aria-busy={leaving || undefined} data-next-step="quiz"
                className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
                {t("review.emptyQuiz")}
              </a>
            )}
            {weakSpots && (
              <a href="/weak-spots" onClick={onward} aria-busy={leaving || undefined} data-next-step="weak-spots"
                className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
                {t("review.emptyWeakSpots")}
              </a>
            )}
            {/* Waits for the ratings still in flight before it goes — see
                `leave`. A plain link otherwise, so a new tab still works. */}
            <a href="/dashboard" onClick={leave} aria-busy={leaving || undefined} className="btn-glow inline-flex items-center justify-center px-5 py-2.5 text-sm">
              {t("review.backToDashboardArrow")}
            </a>
          </div>
          {offerShown && finishOffer}
        </div>
      </>
    );
  }

  return (
    <div>
      {banner}
      {/* Header + progress */}
      <div className="mb-6">
        {/* The heading keeps its words whole. `[overflow-wrap:anywhere]` sat
            on the title's column for the pack name's sake, and it also tells
            the browser the column may be as narrow as one letter: beside the
            Exit slot and the counter a 320 px phone left it 107 px, and
            "Tägliche Wiederholung" was drawn "Wiederh" / "olung" over three
            lines (German and Sinhala at 320 and 360, French at 320). It is on
            the pack line alone now, which is the one a student typed.

            The column asks for the width of its longest word
            (`basis-[min-content]`) and grows from there. Where that word and
            the Exit slot fit side by side the row is as it was, the title
            wrapping between words; where they do not, the row wraps and the
            slot and the counter take a line of their own at the right edge
            (`ml-auto`). The slot is there either way, so Exit arriving still
            moves nothing. `text-xl` under `sm` is what lets "Wiederholung" sit
            beside the slot on a 360 px phone. `break-words` is for a word
            wider than the whole screen, and never narrows the column. */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1 basis-[min-content]">
            <h1 className="font-display text-xl sm:text-3xl font-bold break-words">{title}</h1>
            <p className="text-xs mt-0.5 flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]" style={{ color: S.muted }}>
              <span>{t("review.from")} <span style={{ color: S.accent }}>{card.packTitle}</span></span>
              {/* Said out loud, because otherwise the three rating buttons ask
                  how well you remembered something nobody has shown you yet,
                  and getting it wrong looks like your own failure. */}
              {/* In its place on a second look, never beside it: the card was
                  new a minute ago and has been answered since, and one pill is
                  what this line was measured with on a 320 px phone. The red
                  the pack screen gives the same words. */}
              {secondLook ? (
                <span className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{ background: "color-mix(in srgb, #F87171 12%, transparent)", border: "1px solid #F87171", color: "#F87171" }}>
                  {t("pack.secondLook")}
                </span>
              ) : card.isNew && (
                <span className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                  {t("review.newCard")}
                </span>
              )}
            </p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {/* Once something is rated: before that there is nothing for a
                pause to say, and the page's own link already leaves. A link,
                so a new tab still works; the first press stops on the pause.
                In the layout from the first card, hidden until then: drawn on
                the first rating, it took its width from the title, which
                wrapped a line further and pushed the card down under the
                student's thumb — 80 px in Sinhala on a 320 px phone. */}
            <a href="/dashboard" data-exit onClick={onExitClick} aria-busy={leaving || undefined}
              aria-hidden={session.rated > 0 ? undefined : true} tabIndex={session.rated > 0 ? undefined : -1}
              className={`btn-ghost inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm${session.rated > 0 ? "" : " invisible"}`}>
              {t("pack.exit")}
            </a>
            {/* As wide as it will ever be in this session, from the first
                card. The row above wraps on this group's width, so a counter
                that grew a digit at card 10 moved the group to its own line
                and the card down 48 px between two ratings. Right-aligned, so
                the number stays at the edge it has always been at. */}
            <span className="mono tnum shrink-0 whitespace-nowrap text-right text-sm"
              style={{ color: S.muted, minWidth: `${counterRoom(total)}ch` }}>{counter.at} / {counter.of}</span>
          </div>
        </div>
        <div className="relative h-1.5 w-full rounded-full" style={{ background: S.border }}>
          <div className="study-fx-fill h-1.5 rounded-full"
            style={{ width: `${percent}%`, background: S.primary }} />
          <RatingFlourish rated={session.rated} easy={session.easy} hard={session.hard} at={percent} />
        </div>
      </div>

      {notice}

      {/* Card */}
      {/* Both faces stay mounted for the 3D flip, so without aria-hidden a
          screen reader reads the answer straight after the question and the
          card stops being a flashcard at all.
          `key={step}` remounts the card on every advance, the way the pack
          overlay keys its card on `current`. Without it the rating turned the
          same node back from 180deg over 240ms while its back face already held
          the NEXT card's answer — two or three frames of the answer the student
          was about to be asked to recall. `step` rather than `current` because a
          second look deals an index twice. */}
      {/* A held Enter or Space is one press. Show answer pressed from the
          keyboard hands its focus to this card (the effect on `flipped`), so
          the same key's repeats arrived here as clicks and turned the answer
          face down and up again for as long as it was held. A repeat is
          stopped before the browser makes a click of it; the first press and
          the release are left alone. */}
      {/* "3 in a row" sits in the card's corner, over the card's own padding
          and beside its label, so it arriving and leaving moves nothing and it
          is never over the title, Exit or the bar above. It is the button's
          child and not the turning face's, so it does not turn over with the
          card, and the button is the box it is placed in. There is no wrapper
          around the card for it: a wrapper is one more box that is on the
          page while the header above is still settling, and the browser
          counts it as moved where it never counted the card. */}
      <button key={step} ref={firstCard} type="button" onClick={() => setSession(flipCard)} aria-expanded={flipped} onKeyDown={(e) => { if (e.repeat && pressesAButton(e.key)) e.preventDefault(); }} className="study-fx-card-in relative w-full min-w-0 [perspective:1200px] text-left">
        <div className={`transition-transform duration-base ease-out relative grid min-h-[min(18rem,40svh)] w-full min-w-0 grid-cols-[minmax(0,1fr)] rounded-xl sm:min-h-80 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}>
          <div aria-hidden={flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-6 sm:p-7 [overflow-wrap:anywhere] [backface-visibility:hidden]"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <span className="label" style={{ color: S.primary }}>{t("review.question")}</span>
            <p className="text-xl sm:text-2xl font-medium leading-relaxed" style={{ color: S.text }}><FaceProse text={card.question} /></p>
            <span className="text-xs" style={{ color: S.muted }}>{t("review.flipHint")}</span>
          </div>
          <div aria-hidden={!flipped} className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between gap-2 rounded-xl p-6 sm:p-7 [overflow-wrap:anywhere] [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
            <span className="label" style={{ color: S.primary }}>{t("review.answer")}</span>
            <p className="text-lg sm:text-xl leading-relaxed" style={{ color: S.text }}><FaceProse text={card.answer} /></p>
            <span className="text-xs" style={{ color: S.muted }}>{t("review.ratePrompt")}</span>
          </div>
        </div>
        <StreakBadge run={ratingRun(run.ratings)} live={run.live} labelKey="review.inARow" />
      </button>

      {/* Rating. The numerals are keyboard shortcuts; `text-xs` is what makes
          them secondary. They also carried `opacity-60`, which put them under
          3.7:1 in every theme — see tests/theme-contrast.test.ts.

          Hidden from the label rather than removed: read out, they turned each
          button into "Hard 1", and the shortcut they document belongs in
          aria-keyshortcuts, which announces it without spelling it into the
          name. Drawn only where there is a keyboard, by `key-hint`. Same as
          the pack screen's ratings.

          Sticky on a phone, pinned above the bottom nav: that bar is h-14,
          0.5rem of padding and a 1px border over the safe-area inset, drawn
          over the bottom of the screen — where Show answer and then the three
          ratings sat on a 375x667 phone, so every card was a tap and a scroll.
          From md up there is no bar and the row sits where it always did. The
          page's background, so the card's text does not show through; the
          negative margin takes it to the page's edges.

          `px-1` under `sm`: three buttons share 288 px on a 320 px phone, and
          at `px-4` each had 54 px for its word, 67 on a 360 px phone.
          "Vergessen" is 71 px wide and was drawn "Verges" / "sen" on both, in
          a row grown to 56 px to hold it. The word has 78 px now and the row
          is 44 px in every language. The label is centred, so the padding is
          only ever seen beside the longest word. */}
      <div ref={ratingRow}
        className="mt-6 max-md:sticky max-md:bottom-[calc(4rem+1px+var(--safe-bottom))] max-md:z-10 max-md:-mx-4 max-md:px-4 max-md:py-3"
        style={{ background: S.bg }}>
        {flipped ? (
          <div className="study-fx-ratings flex gap-3">
            <button onClick={() => rate("hard")} aria-keyshortcuts="1" className="btn-ghost min-h-11 flex-1 px-1 py-2.5 text-sm sm:px-4">
              {t("review.hard")} <span className="key-hint text-xs" aria-hidden>1</span>
            </button>
            <button onClick={() => rate("medium")} aria-keyshortcuts="2" className="btn-ghost min-h-11 flex-1 px-1 py-2.5 text-sm sm:px-4">
              {t("review.medium")} <span className="key-hint text-xs" aria-hidden>2</span>
            </button>
            <button onClick={() => rate("easy")} aria-keyshortcuts="3" className="btn-glow min-h-11 flex-1 px-1 py-2.5 text-sm sm:px-4">
              {t("review.easy")} <span className="key-hint text-xs" aria-hidden>3</span>
            </button>
          </div>
        ) : (
          <button onClick={() => setSession(flipCard)} className="btn-glow min-h-11 w-full px-5 py-2.5 text-sm">
            {t("review.showAnswer")}
          </button>
        )}
      </div>

      <p className="tnum mt-5 text-center text-xs" style={{ color: S.muted }}>
        {t("review.sessionFooter", { reviewed: session.rated, left })}
      </p>
    </div>
  );
}
