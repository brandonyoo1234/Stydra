"use client";

import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/paged";
import { isSessionOutage } from "@/lib/supabase-errors";
import Link from "next/link";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { S } from "@/lib/theme-tokens";
import { localDateKey } from "@/lib/dates";
import { NavLogo } from "@/components/NavLogo";
import { SessionNavLink } from "@/components/SessionNavLink";
import { ReviewSession, useSessionWarnings, type SessionCard } from "@/components/ReviewSession";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";


import { buildReviewQueue, isDue, sameCards, studyableCards, unseenBeyond, withRatedHere, type QueueProgress } from "@/lib/review-queue";
import { readExamDatesResult } from "@/lib/exam-dates";
import { readStudyPacks } from "@/lib/study-packs";
import { sharedGetUser } from "@/lib/shared-user";
import { speculate, storedUserId } from "@/lib/pack-load";
import { useNewDay } from "@/lib/use-new-day";
import { readOutbox, withQueuedRatings, withoutQueuedRated } from "@/lib/rating-outbox";
import { scheduledElsewhereOf, type ScheduledElsewhere } from "@/lib/finish-next-review";
import { reviewEmptyOf, type ReviewEmpty } from "@/lib/review-empty";
import { reviewDayLabel } from "@/lib/next-review";
import { toEase } from "@/lib/spaced-repetition";
import { readPlan } from "@/lib/profile";
import { checkoutPending } from "@/lib/plan-refresh";
import { paidArrivalStands } from "@/lib/paid-arrival";
import { ReviewFinishOffer } from "@/components/ReviewFinishOffer";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
/**
 * Dev-only design preview for /review?mock — a card the student has never seen
 * and one they have, which is the pair worth looking at. Same affordance the
 * home has, and `process.env.NODE_ENV` folds it out of a production build along
 * with everything it references.
 *
 * It advances — the session moves through its cards on its own and only the
 * write needs an account — so the whole flow, including the summary at the
 * end, can be looked at without one.
 */
const MOCK_QUEUE: SessionCard[] = [
  {
    packId: 1, packTitle: "Organic Chemistry — Ch. 4 Substitution", cardIndex: 4,
    question: "What happens to the stereochemistry at the carbon in an SN2 reaction?",
    answer: "It inverts — backside attack turns the centre inside out, like an umbrella in the wind.",
    reviewCount: 0, isNew: true,
  },
  {
    packId: 1, packTitle: "Organic Chemistry — Ch. 4 Substitution", cardIndex: 3,
    question: "Why does a tertiary halide favour SN1 over SN2?",
    answer: "The carbocation it forms is stabilised by three alkyl groups, and the same bulk blocks backside attack.",
    reviewCount: 2, isNew: false,
  },
];

export default function ReviewPage() {
  const { t, locale } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  // The plan, for the one offer on the finish. Null until read, and for a
  // read that failed: an unknown plan is offered nothing.
  const [plan, setPlan] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  // The queue the session is given: the one dealt, without the cards a rating
  // still in the outbox has already answered (lib/rating-outbox.ts). A card
  // rated in a tunnel is rated, though its row still says due, and nothing on
  // this screen sends the box before the session mounts: dealt from the table
  // alone, the student back online was handed the same cards again and the
  // second rating replaced the first.
  //
  // The deal itself reads the box now (`load`, below), so this takes out
  // nothing on an ordinary arrival. It stays for the one card the deal cannot
  // know about: a rating that went into the box between the deal and this
  // render. No request, and no waiting on the flush.
  //
  // Worked out once per deal, and that matters: the session's own flush
  // empties the box a moment after it mounts, and a queue filtered again then
  // would put the cards back under the student's hands. `queue` is replaced
  // only by a load, so this reads the box as it stood when the cards arrived.
  const sessionCards = useMemo(
    () => (userId
      ? withoutQueuedRated(queue, isDue, localDateKey(), readOutbox(userId))
      : queue),
    [queue, userId],
  );
  const [loadFailed, setLoadFailed] = useState(false);
  // Pack -> exam date, for the clamp in `gradeCard`. Its own state and not
  // part of `loadFailed`: see `readExamDates`.
  const [examDates, setExamDates] = useState<ReadonlyMap<number, string>>(new Map());
  const [reloadKey, setReloadKey] = useState(0);
  /**
   * Never-seen cards this session did not deal, for the summary to offer.
   *
   * A session introduces twenty new cards at most (`NEW_CARDS_PER_SESSION`),
   * and a pack of thirty ended on "Daily review complete" over ten cards
   * nobody had been shown. They have no `card_progress` row, so the due count
   * and the reminder mail are both blind to them; the only way to reach them
   * was to leave and come back in. Counted once, when the queue is built.
   */
  const [moreNew, setMoreNew] = useState(0);
  /**
   * Every scheduled card this session was not dealt, for the finish to name
   * the soonest day across all of them.
   *
   * The finish knew only the ratings it had just written, so twenty cards
   * rated into Sunday beside four waiting for Saturday read "Next review: Sun"
   * and the home said Saturday one tap later. Taken once, when the queue is
   * built and from the same rows it was built from. lib/finish-next-review.ts.
   */
  const [elsewhere, setElsewhere] = useState<ScheduledElsewhere[]>([]);
  // The cards of every session finished on this screen before a Keep going.
  // Their ratings may still be on the way when the next queue is read; see
  // `withRatedHere`.
  const ratedHere = useRef<SessionCard[]>([]);
  // Whether a card has been rated since the queue on screen was dealt. Put
  // down when a deal reaches the screen and raised by the session's first
  // rating; it is what a same-day return asks before it deals again, and asks
  // once more when its rows are back. See `useNewDay` below.
  const touched = useRef(false);
  /**
   * The same-day return's own way of reading again: behind the screen.
   *
   * `quiet` is raised by the return and taken by the next run of the load,
   * which then draws no spinner and says nothing about a failure. `shown` is
   * the deal on screen, for that run to hold its own against, and `dealKey` is
   * what remounts the session when the two differ: the session keeps its place
   * in state of its own, and a new queue under an old place is card 3 of a
   * list that has two.
   *
   * It used to be Retry. A student who turned a card over, looked something up
   * in their notes for half a minute and came back met a spinner and then
   * card 1 face down, and the click that brought the window forward landed on
   * the spinner and was lost.
   */
  const quiet = useRef(false);
  const shown = useRef<SessionCard[]>([]);
  /**
   * The exam dates the deal on screen was made from, for a quiet run whose
   * exam read alone fails.
   *
   * That read cannot fail a load (lib/exam-dates.ts), so its failure reached
   * the quiet run as an account with no exam: the session lost the dates it
   * clamps each rating to, and the new cards were dealt newest pack first
   * where the first load had dealt the pack with the nearest exam. That is
   * twenty different cards, so a session nobody had touched was replaced by
   * one on another pack, on one failed request of three, for the students
   * with a date to study for. A quiet run now deals from these when its own
   * exam read failed, so the same cards come out and stay. A first load, a
   * Retry and Keep going take what they read, failed or not, and a quiet
   * read that worked and found no date empties them. The one cost: a date
   * deleted on another device is kept here until the next exam read that
   * works.
   */
  const heldExams = useRef<ReadonlyMap<number, string>>(new Map());
  const [dealKey, setDealKey] = useState(0);
  // One function for the life of the page: the session's rating handler
  // depends on it, and its key listener is bound on that handler.
  const onRated = useCallback(() => { touched.current = true; }, []);
  /**
   * A pack to offer when the queue is empty, or null when there isn't one.
   *
   * The caught-up screen had two ways out, "Back to dashboard" and "+ New
   * pack", and the nightly streak push points straight at this page. That push
   * is only ever sent to a student with *no* cards due — `pushKindFor` reaches
   * the streak branch after the due branch has already failed — so the one
   * notification whose whole claim is "one quick review keeps it alive" landed
   * on the one screen with no card to rate, above a sentence telling them to
   * come back tomorrow. Nothing here writes a study day, so taking it at its
   * word loses the streak.
   *
   * The first pack with a card in it, not simply the first: `?study=1` deals
   * nothing and does nothing on a pack with no studyable cards, which would be
   * the same dead end one click further on. Rows arrive newest first.
   */
  const [studyPack, setStudyPack] = useState<{ id: number } | null>(null);
  /**
   * What the caught-up screen says about the schedule: the day the next cards
   * come back with their count, and whether a card is marked Forgot.
   *
   * The sentence there said "come back tomorrow" whatever the schedule held,
   * beside a home that named the real day from the same rows. Taken once, in
   * the same pass that deals the queue, so it is there on the first render
   * that shows the empty state and nothing below it moves afterwards.
   * lib/review-empty.ts.
   */
  const [caughtUp, setCaughtUp] = useState<ReviewEmpty>({ next: null, weakSpots: false, noPacks: false });
  // Held here rather than inside the session, because the Retry below is
  // what destroys the session. See `useSessionWarnings`.
  const warnings = useSessionWarnings();
  // A purchase this browser saw go through and no read has caught up with:
  // the plan still says Free, and selling it again is a second subscription
  // (lib/plan-refresh.ts, as the home asks it).
  const pending = useMemo(() => checkoutPending(paidArrivalStands(userId), plan), [userId, plan]);
  // Told when the plan changes, like every screen that keeps one: back from
  // the offer's checkout, the finish stops selling what was just bought.
  usePlanRefresh(userId, plan, setPlan);
  // Every reminder sends a student here, so a free student finishing a second
  // session is the likeliest buyer this app meets, and this finish named no
  // price. One offer, to a free plan read and nobody else: a failed read
  // (null), a paid plan or a pending purchase is offered nothing.
  const offersUpgrade = plan === "free" && !pending;

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    // Whether this run is a same-day return's (see `quiet` above). Taken once,
    // so the Retry or Keep going after it is an ordinary load again.
    const quietRun = quiet.current;
    quiet.current = false;
    async function load() {
      if (process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).has("mock")) {
        if (quietRun) return;
        setQueue(MOCK_QUEUE);
        setLoading(false);
        return;
      }

      // Everything this screen reads, for one student. A function of the id
      // and nothing else, so it can be started before the id is confirmed and
      // thrown away if the confirmation names somebody else.
      const readAll = async (uid: string) => {
        // What a review done offline is still waiting to send, as it stood
        // before the rows were asked for. Read here and again when the rows
        // are back, because a flush another screen started (the dashboard's,
        // a moment before the link to here was pressed) can write a rating and
        // empty its entry in between, while the read still carries the row
        // from before the write. No request: the box is localStorage.
        const waiting = readOutbox(uid);
        const [packsRes, progressRes, exams, planRead] = await Promise.all([
          // Owned packs and joined ones, newest first — see lib/study-packs.ts.
          // The progress read below is the whole account's, so a `packs` read
          // filtered to `user_id` was the narrower half of a join, and every card
          // a student had rated in a pack somebody shared with them fell out of
          // the session in silence.
          //
          // Newest first is what decides which never-seen cards today's session
          // introduces, and the pack a student uploaded an hour ago is the one
          // they came here to learn. Paged, for the same reason as the progress
          // rows below: a pack past the cut-off contributes none of its cards,
          // and the shorter session is indistinguishable from being caught up.
          readStudyPacks(supabase, uid),
          // Paged. This is the review queue itself, and PostgREST caps a select
          // at 1000 rows without saying so — the cards past the cut-off simply
          // weren't offered, and nothing anywhere reported a shorter session.
          //
          // `ease` rides along for the caught-up screen's weak-spots link. It
          // is a column of the same rows, so this is still the one read.
          fetchAllRows<Omit<QueueProgress, "ease"> & { ease: string | null }>(() =>
            supabase.from("card_progress")
              .select("pack_id, card_index, review_count, next_review, ease")
              .eq("user_id", uid), "id",
          ),
          // Last, and unlike the two above it this one cannot fail the load.
          // A missing exam date costs a longer interval on cards that are in the
          // queue either way; it does not make the queue wrong. `readExamDates`
          // answers an empty Map rather than rejecting, which also keeps a
          // dropped connection here from taking the whole `Promise.all` down.
          //
          // On a quiet run a read that failed answers the dates the screen
          // already has, not that empty Map: see `heldExams`.
          readExamDatesResult(supabase, uid).then((read) =>
            quietRun && !read.ok ? heldExams.current : read.dates),
          // The plan, for the finish's offer and nothing else, so it cannot
          // fail the load either: through readPlan (one profiles row, read and
          // never written), and a read that fails or throws is null, which
          // offers nothing.
          readPlan(supabase, uid).catch(() => null),
        ]);
        return { packsRes, progressRes, exams, waiting, planRead };
      };
      // Started now, beside the session check below, not after it. This is the
      // screen a reminder opens, cold, on a phone: the three reads used to wait
      // for GET /auth/v1/user to come back before the first of them left, one
      // whole round trip in a row ahead of the first due card. They need only
      // the student's id, and the stored session has that without a request
      // (lib/pack-load.ts; the dashboard starts its reads the same way).
      //
      // What they bring back is not used until the auth server has named the
      // same id. On any other answer (signed out, an outage, another account)
      // the rows are dropped unread, and a failure among them is swallowed by
      // `speculate` instead of surfacing as an unhandled rejection. RLS decides
      // what each read may see either way, so this moves when the rows arrive
      // and never which rows a student can get. With no stored id nothing
      // starts here, and the reads run after the check exactly as before.
      const reads = speculate(storedUserId(supabase), readAll);
      // Through sharedGetUser, not the client's own getUser: the language
      // provider mounts in the same commit and asks the same question with the
      // same token, so a hard load of /review sends one GET /auth/v1/user where
      // it sent two. An answer that named a student is kept for
      // SHARED_USER_KEEP_MS (10 s) and only for the token it was asked with: a
      // sign-out leaves no token and a sign-in as somebody else leaves another
      // one, so neither is ever answered from the last student's. A failed
      // answer is never kept, so Try again below really asks again.
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // The spinner did clear here, but on a failed session read the screen
      // then said the queue was empty — a done-for-today message on an outage.
      // Signed out is the gate's job and still says nothing.
      if (!userData.user) {
        // A quiet run that could not ask who this is leaves the screen as it
        // found it: the queue on it was read fine, and a failed look behind it
        // is not news about that queue.
        if (isSessionOutage(userError)) {
          console.error("[review] couldn't read the session:", userError);
          if (!quietRun) setLoadFailed(true);
        }
        if (!quietRun) setLoading(false);
        return;
      }
      if (!quietRun) {
        setUserId(userData.user.id);
        setEmail(userData.user.email ?? null);
      }

      // The reads started above when the stored session named this same
      // student; started here, as they always were, when it named nobody or
      // somebody else.
      const { packsRes, progressRes, exams, waiting, planRead } = await reads(userData.user.id);
      if (!alive) return;

      // supabase-js reports a dropped connection in `error`, not by throwing,
      // so an unchecked failure arrives here as an empty queue and this screen
      // answers it with "All caught up!". That is the one message that makes a
      // student close the tab without studying, and the streak they lose to it
      // is most of why they came back today. A partial page is the same lie in
      // miniature: the cards past the cut-off were never offered.
      const failed = !!packsRes.error || !packsRes.complete || !progressRes.complete;

      // The two ways a quiet run ends with nothing changed. Rows that did not
      // all arrive would put "couldn't load" over a queue that did load, or
      // deal a shorter one over it. And a card rated while the rows were on
      // their way makes this the student's place, which no return deals over.
      if (quietRun && (failed || touched.current)) return;
      if (quietRun) {
        setUserId(userData.user.id);
        setEmail(userData.user.email ?? null);
      }

      heldExams.current = exams;
      setExamDates(exams);
      setLoadFailed(!!packsRes.error || !packsRes.complete || !progressRes.complete);
      setPlan(planRead);

      setStudyPack(packsRes.rows.find((p) => studyableCards(p).length > 0) ?? null);

      // `ease` narrowed at the read, as /weak-spots does: `ratedCardsByPack`
      // compares against an `Ease`, not against whatever the column holds.
      const progress = withRatedHere(
        progressRes.rows.map((row) => ({ ...row, ease: toEase(row.ease) })),
        ratedHere.current,
      );
      // Then as the outbox will leave them (lib/rating-outbox.ts), before the
      // deal and not only after it. A session introduces twenty new cards at
      // most, so a student who rated a full session of new cards in a tunnel
      // and came back by the reminder was dealt those same twenty from a table
      // that had no row for any of them; the filter above took all twenty out
      // again, and the screen said "all caught up" over the ten cards of the
      // pack nobody had been shown. Dealt from rows that already carry the
      // queued ratings, the twenty are neither due nor new, and the cap is
      // spent on the cards behind them. The count of cards held back is taken
      // from the same rows, so it does not offer the twenty either.
      const known = withQueuedRatings(progress, waiting, readOutbox(userData.user.id));
      const dealt = buildReviewQueue(
        packsRes.rows,
        known,
        localDateKey(),
        // New cards from the pack with the nearest exam first, by the dates
        // this same pass read. The count held back below is a count, and is
        // the same whichever pack the twenty came from.
        { progressComplete: progressRes.complete, examDates: exams },
      );
      // A quiet run that dealt the cards already on screen leaves them there:
      // the queue is not replaced, the session is not remounted and the card
      // the student turned over is still turned over. Compared as a set,
      // because each half of a deal is shuffled. When the cards differ (the
      // phone cleared the queue, a pack arrived) the new deal takes the
      // screen, with a new key for the session and no spinner in between.
      if (!quietRun || !sameCards(dealt, shown.current)) {
        setQueue(dealt);
        shown.current = dealt;
        if (quietRun) {
          touched.current = false;
          // Not a reload key: nothing loads on it, it only names the session.
          setDealKey((n) => n + 1);
        }
      }
      setElsewhere(scheduledElsewhereOf(packsRes.rows, known, dealt));
      setCaughtUp(reviewEmptyOf(packsRes.rows, known, localDateKey()));
      setMoreNew(unseenBeyond(
        packsRes.rows,
        known,
        dealt,
        { progressComplete: progressRes.complete },
      ));
      if (!quietRun) setLoading(false);
    }
    // Every run but a quiet one is a deal with the spinner up from the press
    // that started it until the queue arrives, so no session is mounted to be
    // rated in between. A quiet run has a session under it the whole time, and
    // puts this down itself, only when its deal takes the screen.
    if (!quietRun) touched.current = false;
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts. A quiet run has no
    // spinner to clear, and its failure is not the screen's.
    load().catch((e) => {
      console.error("[review] couldn't load today's queue:", e);
      if (!alive || quietRun) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  // Same retry as every other screen that can fail to load: clear the banner,
  // put the spinner back, and run the effect again.
  const retry = () => {
    setLoadFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };
  // The same read with the screen left up: no spinner, and the banner is not
  // touched. What it does with the rows is the load's (`quietRun`).
  const rereadQuietly = () => {
    quiet.current = true;
    setReloadKey((k) => k + 1);
  };
  // A tab or installed app left open overnight comes back to the front on
  // last night's queue: "You're all caught up", or yesterday's summary, over a
  // morning's due cards. Today's queue is dealt instead; every rating was saved
  // as it was made, so a re-deal loses nothing. Above the spinner's return, as
  // a hook has to be. See lib/use-new-day.ts.
  //
  // The same day is the hook's second trigger, and here it is narrower: the
  // page back after half a minute or more away deals again only while no card
  // of this queue has been rated. A queue cleared on the phone left this tab
  // asking card 1 of 14, and rating those again overwrote the spacing earned
  // minutes before; a session with a rating in it is the student's place and
  // is never dealt over, and neither is its summary.
  //
  // And it is quiet. Retry here took the session off the screen for a spinner
  // on every return, over a queue that had nearly always not changed. Retry
  // still answers where there is nothing to keep: a spinner already up (the
  // quiet run would replace the load that clears it) or the could-not-load
  // panel, which a quiet run would leave standing over rows that now arrive.
  useNewDay(retry, () => {
    if (touched.current) return;
    if (loading || loadFailed) retry();
    else rereadQuietly();
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  // The next session, from the summary of this one. The same reload as Retry:
  // the spinner unmounts the session, and the queue is built again from
  // progress read fresh, so the cards just rated have rows and are not dealt a
  // second time. The session waits for its own writes before it calls this,
  // and a write that outlasts the wait is covered by `ratedHere`.
  const keepGoing = () => {
    ratedHere.current = [...ratedHere.current, ...queue];
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  // The day the next cards come back, in the reader's language and through
  // the label the finish and the home print it with. Empty when there is no
  // day to name, and then the sentence without one is drawn.
  const comeBackDay = caughtUp.next ? reviewDayLabel(locale, caughtUp.next.day) : "";

  const caughtUpState = (
    <div className="panel mt-12 p-8 text-center sm:p-10">
      <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>{t("review.allCaughtUp")}</h1>
      <p className="tnum mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
        {caughtUp.next && comeBackDay
          ? t("review.emptyNextOn", { count: caughtUp.next.count, day: comeBackDay })
          : t("review.emptyNoneScheduled")}
      </p>
      <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
        {/* The sentence above already says a pack can be studied ahead of
            schedule. This is that sentence with a button under it, and it
            takes the glow from "Back to dashboard" — a dashboard whose own
            bright button with nothing due is "+ New pack", so the brightest
            thing on two screens in a row was to generate more material rather
            than open what is already there. */}
        {studyPack && (
          <Link href={`/pack/${studyPack.id}?study=1`}
            className="btn-glow inline-flex items-center justify-center px-5 py-2.5 text-sm">
            {t("review.studyAnyway")}
          </Link>
        )}
        {/* Two more things to do today, each drawn only when it leads
            somewhere: a quiz needs a pack with cards in it, and /weak-spots
            needs a card marked Forgot. A student with nothing due was offered
            the whole deck again or the door. */}
        {studyPack && (
          <Link href={`/quiz/${studyPack.id}`}
            className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
            {t("review.emptyQuiz")}
          </Link>
        )}
        {caughtUp.weakSpots && (
          <Link href="/weak-spots"
            className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
            {t("review.emptyWeakSpots")}
          </Link>
        )}
        <Link href="/dashboard"
          className={`${studyPack ? "btn-ghost" : "btn-glow"} inline-flex items-center justify-center px-5 py-2.5 text-sm`}>
          {t("review.backToDashboard")}
        </Link>
        <Link href="/upload" className="btn-ghost inline-flex items-center justify-center px-5 py-2.5 text-sm">
          {t("review.newPack")}
        </Link>
      </div>
    </div>
  );

  /*
   * An account with no pack, its own or joined. The second tab of the phone
   * bar leads here from every signed-in screen, and a new student who pressed
   * it before making anything was told "You're all caught up" with the one
   * bright button going back to the dashboard. Nothing was ever scheduled, so
   * the screen says what Daily Review is and the bright button is the upload
   * form; /quiz answers its own empty list the same way.
   *
   * "You have no pack" is a claim about a read, and a read that failed or came
   * back short cannot make it: a library that did not arrive is still there.
   * The panel carries that condition itself, so no place that draws it can
   * draw it over a failed load (tests/failed-read-study.test.ts sweeps every
   * screen for exactly this invitation).
   */
  const firstPackState = (
    <>
      {!loadFailed && (
        <div className="panel mt-12 p-8 text-center sm:p-10">
          <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>{t("review.firstPackTitle")}</h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {t("review.firstPackSub")}
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
            <Link href="/upload"
              className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
              {t("review.newPack")}
            </Link>
            <Link href="/dashboard"
              className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
              {t("review.backToDashboard")}
            </Link>
          </div>
        </div>
      )}
    </>
  );

  // What an empty queue draws: the first pack for an account with none, the
  // caught-up panel for everybody else. The could-not-load screen is chosen
  // ahead of both, where this is passed.
  const emptyState = caughtUp.noPacks ? firstPackState : caughtUpState;

  /*
   * A claim about the queue, so it belongs to the session and not to the page.
   *
   * `loadFailed` and `queue` both stop changing once the load lands, so drawn
   * out here it stayed put for the whole session and ended up over the summary:
   * "We couldn't load this" directly above "Session complete ✅". The retry
   * beside it was worse than the sentence — pressing it there unmounts the
   * session and replaces the panel the student is reading with a fresh queue,
   * or with "All caught up!".
   *
   * The `queue.length > 0` this used to carry is gone because the slot already
   * means it: the session draws nothing until it has a card, and an empty queue
   * gets `empty` below instead.
   */
  const sessionBanner = loadFailed ? <LoadFailed onRetry={retry} /> : null;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <SessionNavLink href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate font-display text-lg font-bold">Stydra</span>
        </SessionNavLink>
        <SessionNavLink href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
          {t("review.dashboardNav")}
        </SessionNavLink>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-2xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {/* Nothing is drawn around the session: the session is the only thing
            that knows when it ended, so anything out here outlives it. In place
            of the celebration when nothing arrived, though — "all caught up" is
            a claim about data we don't have.

            `queueIncomplete` is the same fact as the banner, handed to the one
            screen the banner deliberately cannot reach. `loadFailed` is raised
            by `complete: false` as much as by an outright error, so a queue
            built from the pages that did arrive is a queue the student can
            finish — and finishing it printed "Daily review complete" over the
            cards that never came. The session draws the qualification itself;
            a slot would have let a Retry back onto the summary. */}
        <ReviewSession
          userId={userId}
          // A new session for a deal that took the screen quietly; every other
          // deal unmounts the old one behind the spinner.
          key={dealKey}
          cards={sessionCards}
          title={t("review.dailyReview")}
          completionIcon="check"
          completionTitle={t("review.complete")}
          empty={loadFailed ? <LoadFailed onRetry={retry} /> : emptyState}
          banner={sessionBanner}
          queueIncomplete={loadFailed}
          // A count taken over rows that did not all arrive is not passed at
          // all (tests/counts-from-a-read.test.ts).
          more={loadFailed ? undefined : { count: moreNew, onMore: keepGoing }}
          // The same rule for the same reason: a soonest day folded over rows
          // that did not all arrive is not passed, and the finish names its
          // own ratings' day as it did before.
          scheduledElsewhere={loadFailed ? undefined : elsewhere}
          warnings={warnings}
          examDates={examDates}
          onRated={onRated}
          // A quiz, and the weak spots after a Forgot, beside the way out on
          // the finish: what the caught-up screen above already offers.
          nextSteps
          finishOffer={offersUpgrade && userId ? <ReviewFinishOffer userId={userId} email={email} /> : undefined}
        />
      </main>
    </div>
  );
}
