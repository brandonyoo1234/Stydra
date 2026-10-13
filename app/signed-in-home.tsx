"use client";

import { loadSupabase } from "@/lib/supabase-lazy";
import { signOutOfThisDevice } from "@/lib/sign-out";
import Link from "next/link";
import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { formatDate, formatNumber } from "@/lib/i18n";
import { NavLogo } from "@/components/NavLogo";
import { ProgressRing } from "@/components/ProgressRing";
import { StudyHeatmap } from "@/components/StudyHeatmap";
import UpgradeNudge from "@/components/UpgradeNudge";
import PendingPackBanner from "@/components/PendingPackBanner";
import { BrowserHint } from "@/components/BrowserHint";
import { returnHintSlot } from "@/lib/return-hint-slot";
import { useScrolled } from "@/lib/use-scrolled";
import LoadFailed from "@/components/LoadFailed";
import { getReviewedToday, dailyGoal } from "@/lib/daily";
import { BEFORE_FIRST_READ, readSettled, pressedRetry, saysItCouldNotRead, offersRetry, type ReloadState } from "@/lib/reload-state";
import { xpFromCards, levelStanding, levelName } from "@/lib/gamification";
import { dayKey, graceHeldYesterday, localDateKey, streakFromDays } from "@/lib/dates";
import { managePlanUrl, YEARLY_AVAILABLE } from "@/lib/checkout";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { NewTabLink } from "@/components/NewTabLink";
import { BillingHint } from "@/components/BillingHint";
import { markArrivedFromCheckout, usePlanRefresh } from "@/lib/use-plan-refresh";
import { CHECKOUT_RETURN_DELAYS, arrivedFromCheckout, checkoutPending, urlWithoutUpgradedParam } from "@/lib/plan-refresh";
import { CopyEmail } from "@/components/CopyEmail";
import { forgetCheckoutOrigin, peekCheckoutOrigin } from "@/lib/checkout-origin";
import { forgetPaidArrival, paidArrivalStands, paidArrivalWaitedOut, recordPaidArrival, recordWaitedOut } from "@/lib/paid-arrival";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useAiDown, useOfferVerdict } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { useNewDay } from "@/lib/use-new-day";
import { homeHeroSub } from "@/lib/home-hero-sub";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * Two buttons on one screen — the plan card's and the banner's — so this
 * label groups them together and apart from every other price in the app.
 * See the `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "home";
import { readProfile } from "@/lib/profile";
import { takeHome } from "@/lib/home-reads";
import { isPlan, planRank } from "@/lib/plan";
import { fetchAllRows } from "@/lib/paged";
import { readStudyPacks } from "@/lib/study-packs";
import { ownPackCount } from "@/lib/own-pack-count";
import { isOwnPack } from "@/lib/own-pack-count";
import { momentumLineKey } from "@/lib/momentum-line";
import { nearestExam, type ExamRow, type NextExam } from "@/lib/exam-countdown";
import { ExamPill } from "@/components/ExamPill";
import { coerceStoredCards, storedCardCount } from "@/lib/pack-shape";
import { cardsLeft } from "@/lib/pack-edit";
import { buildReviewQueue, scheduledToday, type QueuePack, type QueueProgress } from "@/lib/review-queue";
import { nextReviewAcross, reviewDayLabel, type ScheduledReview } from "@/lib/next-review";
import { calendarFileHref, googleCalendarUrl, offersCalendarFile } from "@/lib/calendar-link";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { isInAppBrowser } from "@/lib/webview";
import { PushAsk } from "@/components/PushAsk";
import { pushDismissed, pushSupport } from "@/lib/push-client";
import { Icon } from "@/components/Icon";
import { GearSix } from "@phosphor-icons/react";

// Tinted fills derived from the active theme — keeps every theme coherent
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * The signed-in home: everything a student sees at `/` once they have an
 * account. It used to be the other half of an `if (loggedIn)` inside
 * app/landing-page.tsx, which meant every signed-out visitor — every search
 * result, every ad click, every first-time reader of the headline — downloaded
 * this dashboard, its heatmap, its progress ring, its checkout links and its
 * gamification maths before the marketing page could become interactive.
 *
 * Now landing-page.tsx loads it dynamically, and only after auth resolves to a
 * real user. Nothing in here reaches a signed-out browser at all.
 *
 * It fetches its own data rather than taking it as props: the parent's only job
 * is to answer "is anyone signed in", and the sooner it can answer that the
 * sooner this chunk starts downloading. `loadSupabase` is cached, so the client
 * this awaits is the same promise the parent already has in flight.
 */
/**
 * "Remind me to review", under the day the all-clear home has just named.
 *
 * The offer itself is components/PushAsk.tsx, unchanged: a button in the page,
 * the browser's own prompt only on a press, and nothing at all where there is
 * no question to ask. It used to be drawn only on a session summary, so a
 * student who opened the app to "Next review: Sunday" was told the day and had
 * to study a whole session again to be offered a way to hear about it — and an
 * iPhone student who has just installed and signed in lands here, the first
 * screen on which their phone can be asked at all.
 *
 * Its own component for two reasons. PushAsk reads the browser in a state
 * initializer, which is right only for something that never renders on the
 * server: this mounts inside the `comeBack` line, which the home draws after
 * its reads land (`if (!ready) return null`), so the first render of it is
 * always in a browser and there is no server markup for it to disagree with.
 * And the room: PushAsk returns nothing once it is dismissed, which would pull
 * the hero's buttons up under the thumb that just pressed "Not now". So the
 * same question PushAsk asks is asked once here, and where there is an offer
 * the row keeps its height for as long as this screen is up — where there is
 * none, there is no row and no gap.
 *
 * The height it keeps is the one it had under the press, not a number written
 * here. `min-h-11` is the offer on one line, and on a 320px phone it is not on
 * one line: the hero is 222px inside, "Remind me to review" and "Not now" wrap
 * (PushAsk's own row is `flex-wrap`), and the row stands 58.8px tall in English
 * and Sinhala — so "Not now" let it fall back to 44 and the bright button rose
 * 14.8px. Which strings wrap at which width is a fact about ten dictionaries
 * and a font, so nothing here guesses it: every press inside the row is seen
 * on the way down, before PushAsk's own handler has changed anything, and the
 * row is pinned at what it measures then. That covers "Not now", and the grant
 * too, where one line of "Reminders on" replaces the two-line offer.
 */
function ReminderAsk({ userId }: { userId: string }) {
  const [offered] = useState(() => pushSupport() === "ready" && !pushDismissed(userId));
  const [held, setHeld] = useState<number | null>(null);
  if (!offered) return null;
  return (
    <div
      className="mt-3 flex min-h-11 items-center text-sm"
      style={held === null ? undefined : { minHeight: held }}
      onClickCapture={(e) => setHeld(e.currentTarget.getBoundingClientRect().height)}
    >
      <PushAsk userId={userId} />
    </div>
  );
}

/**
 * The home's five reads: profile, packs, card progress, study sessions and exam
 * dates.
 *
 * A function of the client and the student's id and nothing else, and exported,
 * so that app/landing-page.tsx can start them beside its session check — as
 * soon as this chunk is in the browser — instead of after the check has
 * answered and this screen has mounted. See lib/home-reads.ts for who may take
 * what is read that way. They are written here and not there so that each read
 * stays in the file that checks its `error` and its `complete`.
 */
export async function readHome(supabase: Awaited<ReturnType<typeof loadSupabase>>, userId: string) {
  const [profileRes, packsRes, progressRes, sessionsRes, examRes] = await Promise.all([
    readProfile<{ plan?: string; username?: string; customer_portal_url?: string }>(
      supabase, userId, "plan, username, customer_portal_url"),
    // Owned packs and joined ones — see lib/study-packs.ts. Which of the
    // two a number below is counted over is not the same question for
    // every number on this screen, and `sharedIds` is what tells them
    // apart: the library total and the XP are the student's own work, and
    // the review button is everything they study.
    //
    // Paged for the same reason as ever: packs owned, cards owned, the
    // newest pack and the number on the review button are all derived
    // from this one list, and past 1000 rows it arrives short in silence.
    readStudyPacks(supabase, userId),
    // Paged: PostgREST caps a select at 1000 rows silently, and cards due
    // is the number on the button people come back for. Truncated, it reads
    // low for exactly the users with the most to review.
    fetchAllRows<QueueProgress>(() =>
      supabase.from("card_progress").select("pack_id, card_index, next_review")
        .eq("user_id", userId), "id",
    ),
    fetchAllRows<{ studied_at: string }>(() =>
      supabase.from("study_sessions").select("studied_at").eq("user_id", userId), "id",
    ),
    // One date per pack — db/one-row-per-key.sql — and /dashboard reads
    // it with exactly this select. Paged like the rest, though a library
    // big enough to need it is not the case this is here for.
    fetchAllRows<ExamRow>(() =>
      supabase.from("exam_dates").select("pack_id, exam_date").eq("user_id", userId), "id",
    ),
  ]);
  return { profileRes, packsRes, progressRes, sessionsRes, examRes };
}

/** What `readHome` answers with, and so what a primed read hands over. */
type HomeReads = Awaited<ReturnType<typeof readHome>>;

export default function SignedInHome({
  userId,
  userEmail,
  accountCreated,
}: {
  userId: string;
  userEmail: string | null;
  /** When the auth server dates this account. See components/PendingPackBanner.tsx. */
  accountCreated: string | null;
}) {
  const { t, locale } = useI18n();
  // What the checkout form below actually charges on the first month, in the
  // notation this reader's own language writes money in. Null when there is no
  // discount to state, and then the banner says the recurring price it always
  // said. The locked-feature rows in the toolkit list use it too, and Max's
  // beside it. They used to keep the recurring price, on the grounds that the
  // "then $19.99/mo" sentence would not fit in a row, but every one of those
  // buttons opens a checkout carrying the same discount code as the banner's.
  // So one free home quoted the same Pro checkout at $13.99 and at $19.99/mo.
  // The label says "first month" in words, which is honest without the
  // sentence. The sentence stays under the banner, where there is room for it.
  const proFirst = firstPaymentOf("pro", t(PRICE_KEY.pro));
  const maxFirst = firstPaymentOf("max", t(PRICE_KEY.max));
  const [ready, setReady] = useState(false);
  // `null` is "we asked and the read failed", not "still loading" — nothing
  // renders until `ready`. The distinction is the whole point: `readProfile`
  // answers a null row with a null error for an account that genuinely has no
  // profile row, and that account is free. A dropped connection is not, and
  // defaulting it to free is how this screen came to show a Max subscriber the
  // Free badge, a banner selling them Pro, and locks on the three features they
  // pay for — /settings and /podcast already draw this line, with comments
  // saying so, and this is the screen every signed-in visit starts on.
  const [plan, setPlan] = useState<string | null>(null);
  /**
   * Sent here by Lemon Squeezy's confirmation button, `/?upgraded=1`, which
   * says a checkout finished and nothing about whether the webhook has landed.
   *
   * Read once, in the initializer: this component never renders on the server
   * (app/landing-page.tsx loads it with `ssr: false`), and the effect below
   * takes the parameter out of the address, so a later render would not see it.
   */
  const [arrived] = useState(() => arrivedFromCheckout(window.location.search));
  // And a mount after that one, inside the hour and before any read has said
  // paid: a reload, or another screen and back. The address no longer says so,
  // and the record the arrival left does (lib/paid-arrival.ts). `userId` is a
  // prop, so the initializer already knows whose record to ask for and no
  // render of this screen comes before the answer.
  const [fromCheckout] = useState(() => arrived || paidArrivalStands(userId));
  // Declared before `usePlanRefresh` on purpose: effects run in the order they
  // are declared, so the mark is in storage by the time the hook's own mount
  // check looks for one, and it starts the same post-checkout schedule a click
  // on a buy button would have. That is the whole wait; there is no loop here.
  //
  // Only the arrival itself writes. A remount finds the mark and the record
  // where the arrival left them, and a reload starts neither hour again.
  useEffect(() => {
    if (!arrived) return;
    markArrivedFromCheckout();
    recordPaidArrival(userId);
    try {
      const once = urlWithoutUpgradedParam(window.location.href);
      if (once) window.history.replaceState(window.history.state, "", once);
    } catch {}
  }, [arrived, userId]);
  // Someone who just paid in the checkout tab comes back to this one.
  //
  // Arriving from checkout, the plan this screen is waiting to leave is Free,
  // and it says so before its own read has answered. The hook counts any
  // answer that differs from the plan it is handed as the purchase landing and
  // stops there, so handed `null` it would stop at its first read, which is
  // Free whenever the webhook is slower than the page.
  //
  // And on that arrival alone the wait is the long one, with an end that is
  // reported: this address is only reached from a receipt, so a webhook slower
  // than the usual half minute is a student who paid and is still being read
  // as Free, not an abandoned checkout. Every other visit passes nothing and
  // waits exactly as it did.
  //
  // A remount inside the hour waits again, from the start. If the wait had
  // already run out once it says so from its first paint, with the address,
  // and keeps asking behind that. And the wait starts with or without the
  // mark: a browser that refuses sessionStorage kept none, started no schedule,
  // and left "this can take a minute" standing with nothing ever ending it.
  const [waitedOut, setWaitedOut] = useState(() => !arrived && paidArrivalWaitedOut(userId));
  // The signed billing link, from this screen's own read and then from every
  // read the hook below makes. Declared above the hook because the hook is
  // handed its setter: the read that turns the plan paid is the first that can
  // carry the link, and "Switch to Max" and "manage your plan" appear on that
  // same render.
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  usePlanRefresh(userId, plan ?? (fromCheckout ? "free" : null), setPlan, fromCheckout ? {
    onPortalUrl: setPortalUrl,
    delays: CHECKOUT_RETURN_DELAYS,
    onExhausted: () => { setWaitedOut(true); recordWaitedOut(userId); },
    startWithoutMark: true,
  } : { onPortalUrl: setPortalUrl });
  // Paid, by the receipt that sent them here, and not yet by any read. While
  // this stands nothing on the screen sells a plan and no offer is counted:
  // the first thing a buyer saw used to be the Free badge and four live buy
  // buttons, which is a second subscription or a refund waiting to happen.
  // It ends the moment a read says paid. A reload does not end it: the
  // parameter is gone from the address by then, and the record the arrival
  // left is what `fromCheckout` was read from.
  const pending = checkoutPending(fromCheckout, plan);
  // The page the buy button was pressed on (lib/checkout-origin.ts), for a
  // way back drawn under the "You're on Pro" line below. Inside Instagram's
  // browser the checkout replaced that page, so without this the buyer lands
  // here and has to find the feature they just paid for again.
  //
  // Peeked in the initializer and forgotten once the line is drawn, not taken
  // here: a record read while the plan is still pending has to survive until
  // a read says paid, and a reload after that is the plain line on its own.
  const [checkoutOrigin] = useState(() => (fromCheckout ? peekCheckoutOrigin(userId) : null));
  const paidFromCheckout = fromCheckout && isPlan(plan) && planRank(plan) > planRank("free");
  useEffect(() => {
    if (paidFromCheckout && checkoutOrigin) forgetCheckoutOrigin(userId);
  }, [paidFromCheckout, checkoutOrigin, userId]);
  // The arrival's own record goes on the same read: the next mount is a paid
  // home like any other, with no line and no wait.
  useEffect(() => {
    if (paidFromCheckout) forgetPaidArrival(userId);
  }, [paidFromCheckout, userId]);
  const [username, setUsername] = useState("");
  const [streak, setStreak] = useState<number | null>(0);
  const [dueCount, setDueCount] = useState(0);
  /**
   * Two counts because they answer two questions. `dueCount` is the length of
   * the session the button opens, never-seen cards included, so the button
   * can't advertise a different deck from the one it deals. This one is what
   * was actually scheduled for today, which is the only one of the two that
   * shrinks to nothing when the student is finished.
   */
  const [scheduledCount, setScheduledCount] = useState(0);
  /**
   * The soonest day any card comes back, and how many come back on it — or
   * null when nothing is scheduled or the reads it is counted over came back
   * short.
   *
   * The all-clear sentence used to say "Come back tomorrow" whatever the
   * schedule said. A student whose every card was rated good last night has
   * nothing until next week; told tomorrow, they come back to an empty queue
   * and learn the app says things that are not so — and a student told no day
   * at all has no reason to come back on one. The rows are the ones the review
   * count below is already built from, so naming the day costs no request.
   */
  const [nextUp, setNextUp] = useState<ScheduledReview | null>(null);
  // Asked once, of the detector BrowserHint and the session summary ask. Inside
  // an app's browser Google signs nobody in, so "Add to calendar" is a link to
  // a login page there, and components/SessionNextSteps.tsx leaves it out for
  // that reason; this screen leaves it out on the same test.
  const [inApp] = useState(() => typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent));
  // Whether "add to calendar" is a calendar file here rather than Google's
  // page. On Safari on an iPhone or iPad the Google link opens a sign-in for
  // anyone whose diary is Apple's, and the file opens the phone's own "Add to
  // Calendar" sheet with an alarm already on the event — which is what
  // components/SessionNextSteps.tsx has offered at the end of a session since
  // it learned to, while this screen, the one a student sees on the days
  // nothing is due, still sent the same phone to Google. `offersCalendarFile`
  // says which browsers and why not the rest. A lazy initializer, so the row
  // is drawn once, as the link it is going to stay.
  const [appleFile] = useState(
    () =>
      typeof navigator !== "undefined" &&
      offersCalendarFile(
        navigator.userAgent,
        window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as unknown as { standalone?: boolean }).standalone === true,
      ),
  );
  const [reviewedToday, setReviewedToday] = useState(0);
  /**
   * The packs this student made, or `null` for a library nobody managed to
   * read.
   *
   * Same distinction as the streak below and the calendar beside it, and for
   * the same reason: these are counted over `packsRes.rows`, which arrives
   * empty when the read failed and short when it was capped. Zero packs and
   * zero cards is a sentence about a student who has not started, and it was
   * being said to students with a hundred decks whose wifi dropped.
   *
   * "Made" leaves out the sample. components/DemoPackOffer writes it as an
   * ordinary row under the student's id, so the library holds it, but it is
   * our deck and not something they built — and `packsCount` is what decides
   * whether this screen greets somebody who has started: the first-pack hero
   * and its button, the first-pack wording of the button beside "Start
   * review" and "Study anyway", where the way-back strip sits, the Free-plan
   * banner, the upgrade nudge, "packs built". Counted with the sample in,
   * 9cf8 rated 15 of our 16 photosynthesis cards, left /upload, and came home
   * to the crown banner, the way-back strip taking 331px at the top, "packs
   * built 1", and — under "Start review", for the one card still due —
   * "+ New pack" as the second button. See lib/own-pack-count.ts.
   *
   * `libraryCount` is the other question — is there anything here to open —
   * and the sample is an answer to that, so it counts there. "Browse packs"
   * is the one thing that asks it.
   */
  const [packsCount, setPacksCount] = useState<number | null>(null);
  const [libraryCount, setLibraryCount] = useState<number | null>(null);
  const [totalCards, setTotalCards] = useState<number | null>(null);
  /**
   * The cards in the packs this student made: the rail's "cards created".
   *
   * Not `totalCards`, which is every owned row and stays the XP's source,
   * since studying the sample is how its cards were earned. "Created" is the
   * word beside "packs built", so it is counted over the same rows; with the
   * sample in, the pair read "0 / 16" on the first home most signups see.
   */
  const [cardsCreated, setCardsCreated] = useState<number | null>(null);
  /**
   * The pack at the top of the library, which is the one made most recently —
   * `readStudyPacks` sorts by `created_at` and nothing else here re-sorts it.
   *
   * Named for what it is, because the card over it used to be labelled
   * "Continue studying". Nothing in this schema records when a student last
   * opened a pack: `packs` carries `created_at` and no other date, and
   * `card_progress` carries `next_review` and no timestamp of the rating that
   * set it. So "continue" was a claim about the student's own history built out
   * of a creation date — a pack generated at 2am and never opened once was
   * presented as the thing they were in the middle of, above the title of a
   * pack they would not recognise. The honest sentence over a list sorted by
   * `created_at` is the one that says so.
   */
  const [newestPack, setNewestPack] = useState<{ id: number; title: string; cards: number } | null>(null);
  /**
   * The soonest exam the student has a date for, or null for none — which is
   * also what a failed exam read leaves behind, on purpose.
   *
   * The countdown is the one thing on this screen that is decoration rather
   * than a claim: everything else here answers "what should I do today" and
   * gets `loadFailed` treatment when it can't. A missing chip says nothing
   * false, so a dropped `exam_dates` read must not take the whole hero down
   * with it. See the read below.
   */
  const [nextExam, setNextExam] = useState<NextExam | null>(null);
  /**
   * How many cards the pack of `nextExam` holds, or null with no exam.
   *
   * Counted from the library read that named the exam's pack, so it costs no
   * request. It is here for `quizPackId`: an exam date outlives the cards of
   * its pack, and the bright button under the countdown opened a quiz of a
   * pack with nothing in it.
   */
  const [examPackCards, setExamPackCards] = useState<number | null>(null);
  // See the dashboard's copy of this: `null` is "we could not read it", and
  // an empty set is "you have not studied", and only one of them is a thing to
  // tell a returning student.
  const [studiedDates, setStudiedDates] = useState<Set<string> | null>(null);
  /**
   * What this screen knows about its own read, and what it has running.
   *
   * A machine rather than a boolean because the Retry below used to clear the
   * failure in its click handler and then start the read that might justify
   * clearing it. For the length of that round trip — on a connection that has
   * just failed, so not a short one, and forever if it fails silently — this
   * screen went back to answering out of the failed read's leftovers: zero due,
   * an uncounted library, and therefore the heading "You're all clear!", the
   * "you're ahead" line under it and a progress ring filled to 100% because
   * nothing was due. The banner three lines up says in so many words that those
   * are the two worst sentences available here. `lib/reload-state.ts` is where
   * the rest of this reasoning lives.
   */
  const [load, setLoad] = useState<ReloadState>(BEFORE_FIRST_READ);
  // Still the screen's word for "the numbers below are not this student's".
  // Every gate in the markup reads this and none of them had to change: the
  // fix is not that the flag means something new, it is that a click can no
  // longer put it down.
  const loadFailed = saysItCouldNotRead(load);
  const [reloadKey, setReloadKey] = useState(0);
  const scrolled = useScrolled();

  useEffect(() => {
    // Dev-only design preview: /?mockhome renders this page with sample data so
    // the layout can be inspected without an account (stripped from prod builds).
    if (process.env.NODE_ENV === "development" &&
        typeof window !== "undefined" && new URLSearchParams(window.location.search).has("mockhome")) {
      /* eslint-disable react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds */
      // ?mockhome=free previews the upgrade surfaces; any other value is pro.
      setUsername("Brandon");
      setPlan(new URLSearchParams(window.location.search).get("mockhome") === "free" ? "free" : "pro");
      setStreak(12); setDueCount(16); setReviewedToday(4); setPacksCount(8); setLibraryCount(8); setTotalCards(214); setCardsCreated(214);
      setNewestPack({ id: 1, title: "Organic Chemistry — Ch. 4 Substitution", cards: 25 });
      const ds = new Set<string>();
      for (let i = 0; i < 84; i++) {
        if (i < 3 || (i * 7) % 10 < 6) { const d = new Date(); d.setDate(d.getDate() - i); ds.add(localDateKey(d)); }
      }
      setStudiedDates(ds);
      setReady(true);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }

    let alive = true;
    void (async () => {
      try {
        const supabase = await loadSupabase();
        // The five reads, `readHome` above. On the first mount after a load of
        // `/` they are already in flight: the landing page started them beside
        // the session check that mounted this, for this id, and `takeHome`
        // hands them over once. On a Retry, a second mount, or a mount nothing
        // primed for, it answers null and they are read here, as they always
        // were.
        const { profileRes, packsRes, progressRes, sessionsRes, examRes } =
          await (takeHome<HomeReads>(userId) ?? readHome(supabase, userId));
        if (!alive) return;

        // Left null on a failure, so the plan-shaped chrome below stands down
        // rather than guessing. `usePlanRefresh` fills it in on the next tab
        // switch without this screen having to ask again.
        if (!profileRes.error) {
          setPlan(profileRes.row?.plan ?? "free");
          setPortalUrl(profileRes.row?.customer_portal_url ?? null);
          const uname: string = profileRes.row?.username || "";
          setUsername(uname ? uname.charAt(0).toUpperCase() + uname.slice(1) : "");
        }

        // supabase-js reports a dropped read in `error` rather than by
        // throwing, so an unchecked failure arrives as zero packs and zero
        // cards due — which this screen states as fact. See the hero below.
        setLoad(readSettled(!!profileRes.error || !!packsRes.error || !packsRes.complete || !progressRes.complete || !sessionsRes.complete));

        // Owned only, for the three numbers that are a claim about what this
        // student has made. XP is the sharp one: it is what the level, the
        // progress ring and the leaderboard are computed from, so counting a
        // pack somebody shared would let a student level up by accepting an
        // invite — and rank above the person whose cards they were.
        //
        // And only when the list is the whole list. `packsRes.rows` is empty
        // on a dropped read and a prefix on a capped one, so these two — and
        // the XP and the level rung derived from them — are counted over
        // whatever arrived unless this says otherwise. The rail below drew that
        // as "0 packs built, 0 cards created, 0 XP, 🌱 Curious" beside a streak
        // already honest enough to say "—", which is the same read, on the same
        // panel, answering the same question two different ways.
        //
        // The sample is a row here like any other, so "packs built" also
        // leaves it out — `ownPackCount` knows it by title. The whole owned
        // library, sample and all, is `libraryCount`, for the one link that
        // asks whether there is anything to open. See the state declaration.
        const libraryWhole = !packsRes.error && packsRes.complete;
        const packs = packsRes.rows.filter((p) => !packsRes.sharedIds.has(p.id));
        setPacksCount(ownPackCount(libraryWhole ? packsRes.rows : null, packsRes.sharedIds));
        setLibraryCount(libraryWhole ? packs.length : null);
        setTotalCards(libraryWhole ? packs.reduce((n, p) => n + storedCardCount(p.flashcards), 0) : null);
        // "cards created" is the cards in "packs built", so the same rows.
        setCardsCreated(libraryWhole ? packs.filter((p) => isOwnPack(p, packsRes.sharedIds)).reduce((n, p) => n + storedCardCount(p.flashcards), 0) : null);
        // `rows` is newest-first by `created_at`, so this is the newest pack
        // the student made — not the one they last had open, which nothing
        // here can know. See the state declaration.
        // `cardsLeft`, as the pack page and the dashboard count it: a removed
        // card is an emptied slot that stays in the list, and a pack with every
        // card removed read here as a pack of twenty, quiz button and all.
        if (packs[0]) setNewestPack({ id: packs[0].id, title: packs[0].title, cards: cardsLeft(coerceStoredCards(packs[0].flashcards)) });

        // Deliberately absent from the `readSettled` call above, and read over
        // every pack the student studies rather than only the ones they built:
        // an exam date can sit on a pack somebody shared with them, and a
        // countdown they set themselves is not a claim this screen is making.
        // A failed read leaves the chip off and the rest of the hero alone.
        //
        // Both halves have to be whole, and neither failure is loud. A capped
        // `exam_dates` read is a prefix, and the nearest exam is not reliably
        // in a prefix — so the chip would count down to the second-nearest and
        // be wrong about the only thing it says. A short `packs` read loses
        // titles instead, and `nearestExam` drops a row it cannot name, which
        // silently promotes the same wrong date. No chip says nothing; a
        // confident countdown to the wrong exam is worse than no countdown.
        const exam = examRes.complete && packsRes.complete && !packsRes.error
          ? nearestExam(examRes.rows, packsRes.rows)
          : null;
        setNextExam(exam);
        // The same rows `nearestExam` took the title from, so the pack is in
        // them. Counted like `newestPack.cards`, removed cards left out.
        const examPack = exam ? packsRes.rows.find((p) => p.id === exam.packId) : undefined;
        setExamPackCards(examPack ? cardsLeft(coerceStoredCards(examPack.flashcards)) : null);

        // The same builder the review screen runs, so the number on this button
        // is the length of the session it opens. Counting only rows with a due
        // date was how the home came to say "all clear — you're ahead" to
        // someone whose every card was still unseen.
        // Everything they study, shared packs included, because that is what
        // /review offers — the two have to be one number or the button lies.
        // And the same knowledge of the read, for the same reason: a card with
        // no `card_progress` row is only a never-seen card once the read has
        // reached its end, so /review is handed `complete` and introduces none
        // of them when it hasn't. Defaulted here, this counted up to twenty
        // cards the session it opens would refuse to deal.
        setDueCount(buildReviewQueue(packsRes.rows as QueuePack[], progressRes.rows, localDateKey(),
          { progressComplete: progressRes.complete }).length);
        // What today asked for, which is the smaller of the two and the one the
        // ring is about. The session's never-seen cards are capped per session,
        // so counting them as work outstanding meant the goal grew by whatever
        // the student had just finished and the day could not be closed while a
        // single card in the library was still unopened. See `scheduledToday`.
        setScheduledCount(scheduledToday(packsRes.rows as QueuePack[], progressRes.rows, localDateKey()));
        // Over every pack the review screen deals from, and only when both reads
        // reached their end: the soonest card is not reliably in a prefix of
        // `card_progress`, and a short `packs` read drops the rows of every
        // pack it missed — either way the day named would be a later one than
        // the schedule holds, and "come back on the 9th" to a student with
        // cards on the 4th is the promise this replaces, broken the other way.
        setNextUp(
          !packsRes.error && packsRes.complete && progressRes.complete
            ? nextReviewAcross(packsRes.rows as QueuePack[], progressRes.rows, localDateKey())
            : null,
        );
        // The same reading of the same column as the streak below. These two
        // lines took it two different ways for months: the streak sliced and
        // the heatmap did not, so a timestamp column would have drawn a
        // blank calendar under a correct streak.
        setStudiedDates(sessionsRes.complete
          ? new Set(sessionsRes.rows.map((s) => dayKey(s.studied_at)))
          : null);
        // Counted from the rows above rather than read again. `getStreak` used
        // to be a fifth promise here, asking `study_sessions` for the same days
        // this line already has — and asking unpaged, so on a big account the
        // two disagreed. Now the streak and the heatmap are one read, and when
        // that read comes back short the number says so instead of counting a
        // prefix, which is an arbitrary slice by `id` and not a shorter streak.
        setStreak(sessionsRes.complete
          ? streakFromDays(sessionsRes.rows.map((s) => dayKey(s.studied_at)))
          : null);
        setReviewedToday(getReviewedToday(userId));
      } catch (error) {
        // A dropped connection on the stats is not a reason to hide the app from
        // someone who is demonstrably signed in. This used to share a promise
        // chain with the auth check, so one failed `study_sessions` read bounced
        // a paying subscriber out to the sales page. Now the home renders, and
        // says so rather than presenting the zeroed counters as the truth.
        console.error("[home] could not load study data:", error);
        if (alive) setLoad(readSettled(true));
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => { alive = false; };
  }, [userId, reloadKey]);

  // Marks a read as running and nothing else. What this screen is telling the
  // student stays exactly as it was until the read it starts comes back and
  // says otherwise — the banner holds, the ring stays down, and the dashes in
  // the rail keep standing in for counts nobody has read yet.
  const retry = () => {
    setLoad(pressedRetry);
    setReloadKey((k) => k + 1);
  };
  // A tab or installed app left open overnight comes back to the front on
  // last night's reads: "Nothing is due" and yesterday's date over a morning's
  // queue. The same re-read as Retry, so the screen holds while it runs. And
  // the same again when the page comes back the same day after half a minute
  // or more away: a queue cleared on the phone left "14 cards ready for
  // review" here until a reload. See lib/use-new-day.ts.
  useNewDay(retry, retry);

  // Derived stats
  //
  // The rung comes off the card total and nothing else, so it is known exactly
  // when the total is. `xpFromCards` multiplies, and an unread library handed
  // to it as a zero multiplies to zero — a student on the bottom rung with an
  // empty bar, which is a demotion rendered as confidently as a real one.
  const level = totalCards === null ? null : levelStanding(xpFromCards(totalCards));
  const { goal, progress: goalProgress } = dailyGoal(reviewedToday, scheduledCount);
  // `studiedDates` is null for a read that failed, and a day nobody could read
  // is not a day nobody studied — every use of this below has to survive that.
  const studiedToday = studiedDates?.has(localDateKey()) ?? false;
  /**
   * The ring's other source.
   *
   * `reviewedToday` is counted in localStorage (lib/daily.ts says why at
   * length), so it is a fact about this browser rather than about this student.
   * A student who cleared their queue on the bus opens a laptop to a ring at
   * 0 — empty, on the screen whose entire job is to say the day counted, and
   * beside a streak the server got right from the same visit's `study_sessions`
   * read. `study_sessions` is the server's record that the day happened, and
   * when it says so with nothing left scheduled, the day is done: the ring
   * fills and the fraction gives way to a tick, because the honest thing to
   * print is not a number this browser never saw.
   */
  const dayDoneElsewhere = studiedToday && reviewedToday === 0 && scheduledCount === 0;
  // The rail's line under the streak. A study day that could not be read is
  // passed as unknown, not as "no". See lib/momentum-line.ts.
  const momentumLine = momentumLineKey(reviewedToday, studiedDates === null ? null : studiedToday);
  const ringProgress = dayDoneElsewhere ? 100 : goalProgress;
  /**
   * The streak that today will end, or null.
   *
   * The heading this replaces is "All clear — you're ahead", which is the
   * screen's way of sending a student away for the day, and it was being shown
   * to someone holding a streak with no session in it yet. `newestPack` is
   * required because the sentence promises somewhere to go, and `loadFailed`
   * because none of these numbers are this student's when it is set.
   */
  /**
   * Whether the streak on this screen is here because yesterday was forgiven.
   *
   * The sentence under the heading asked every student with a streak to "keep
   * it alive", in the same words whether they had studied six days running or
   * had missed yesterday and been carried. The second student is the one the
   * grace day exists for, and it did its work without a word: they never
   * learned the app had kept the number for them, or that today is the day it
   * can no longer do that. A read that failed is not a missed day, so a null
   * holds nothing.
   */
  const heldYesterday =
    !studiedToday && studiedDates !== null && graceHeldYesterday([...studiedDates]);
  const atRiskStreak: number | null =
    !loadFailed && dueCount === 0 && !studiedToday && newestPack && streak !== null && streak > 0
      ? streak
      : null;
  /**
   * The pack to hand the student whose streak has already gone, or null.
   *
   * `atRiskStreak` above covers the day before the streak breaks. This is the
   * day after — the student who missed two days, whose cards are all rated and
   * scheduled a week out, and who is therefore the returner this screen exists
   * for: 25 of the first 37 accounts to build a pack never came back to it.
   *
   * The copy for that state already names the action. `aheadNoStreakSub` is
   * "Nothing due. Study any pack today to light your streak." — and the row
   * below it offered "+ New pack" in the bright button and "Browse packs"
   * beside it, so the only sentence on the screen that says what to do was the
   * one sentence nothing on the screen did. The comment on the branch above
   * this one made the same objection about the day before, and this is the day
   * it was not applied to: building a pack is not what lights a streak —
   * studying one is.
   *
   * `streak === 0` rather than `streak !== null`, because null is a failed
   * read and a read that failed is not a student with no streak.
   */
  const lapsedPack =
    !loadFailed && dueCount === 0 && !studiedToday && atRiskStreak === null && streak === 0
      ? newestPack
      : null;
  /**
   * The pack to quiz the student on once today's work is done, or null.
   *
   * The two rows above that hand a student their own pack both need
   * `!studiedToday`, so the one who did study today fell through to the last
   * row: "+ New pack" in the bright button and "Browse packs" beside it, under
   * "All clear — you're ahead" and, with an exam set, right under the exam's
   * countdown. One tap after the review's "Back to dashboard", the screen's
   * answer to "what now" was to spend a pack slot. A quiz is the study left to
   * do on cards that are all scheduled out: it rates nothing and moves no
   * review day.
   *
   * On the pack the exam is for when there is one — the chip above the
   * heading names it — and on the newest otherwise. `packsCount > 0` because
   * `newestPack` can be the sample, and a sample-only student keeps the
   * first-pack row; `loadFailed` because none of this is known when it is set.
   *
   * And only on a pack with a card in it, asked of the pack the quiz would be
   * on. It was asked of the newest pack alone, so an exam set on a pack that
   * was empty, or had every card removed since, got the bright "Take a quiz"
   * under its countdown and a quiz that cannot be made. That exam's quiz is
   * now on the newest pack if it has cards, and nowhere if it has none; an
   * exam pack whose count is not known is treated as empty.
   */
  const quizPackId: number | null =
    loadFailed || packsCount === null || packsCount <= 0
      ? null
      : nextExam && examPackCards !== null && examPackCards > 0
        ? nextExam.packId
        : newestPack && newestPack.cards > 0
          ? newestPack.id
          : null;
  /**
   * Whether that quiz is on the pack the exam's countdown names.
   *
   * It is what makes the quiz the bright button. With the exam's own pack
   * empty the quiz is on some other pack, and a glow under "Exam in 9 days ·
   * Organic chemistry" that opens a quiz on cell biology says the wrong thing
   * about both; "+ New pack" keeps the glow then, as it does with no exam.
   */
  const quizIsForExam = nextExam !== null && quizPackId === nextExam.packId;
  /**
   * Whether the Today panel is asking for something: cards due, or a streak
   * that ends tonight.
   *
   * It decides which side of that panel the phone's plan banner is drawn on.
   * Above it, the banner is 120px at 320 wide, and on a 320x568 screen that
   * put "Start review" at y654–698: a greeting, an upsell and a count, and a
   * scroll to find the one press the screen is for. On a day with nothing to
   * do there is no such press, and the banner keeps its place.
   */
  const todayHasWork = dueCount > 0 || atRiskStreak !== null;
  // The sentence under the heading. A student back after a streak ended is
  // told so; a day list that could not be read greets nobody. See
  // lib/home-hero-sub.ts.
  const heroSub = homeHeroSub({
    dueCount,
    streak,
    studiedToday,
    heldYesterday,
    atRiskStreak,
    packsCount,
    hasLapsedPack: lapsedPack !== null,
    studiedDays: studiedDates === null ? null : studiedDates.size,
  });
  /**
   * The day to come back, on the all-clear screen only — the same branch that
   * draws "All clear — you're ahead" below, and nowhere else.
   *
   * Not with cards due (the button is the day) and not under the streak
   * heading, whose one instruction is to study now. And a day after today, or
   * nothing: the heading above has just said nothing is due, so a line saying
   * the next review is today would contradict it in the same breath.
   * `nextReviewAcross` drops the rows that could produce that, and this is the
   * belt for a schedule this screen cannot see.
   */
  const comeBack: ScheduledReview | null =
    !loadFailed && dueCount === 0 && atRiskStreak === null && !(packsCount === 0 && !lapsedPack)
      && nextUp && nextUp.day > localDateKey()
      ? nextUp
      : null;
  // Where the event sends them back to, days later and quite possibly on the
  // other device: the canonical origin, and the daily review rather than one
  // pack, because the count it names is across every pack.
  // Safari on an iPhone or iPad gets the calendar file instead — see
  // `appleFile`. The same day, and the daily review as the path the route puts
  // this site's origin in front of.
  const comeBackFile = comeBack && appleFile
    ? calendarFileHref({ day: comeBack.day, path: "/review", locale })
    : null;
  const comeBackCalendar = comeBack
    ? googleCalendarUrl({
        title: t("home.calendarReviewTitle", { count: comeBack.count }),
        day: comeBack.day,
        details: `${SITE_ORIGIN}/review`,
      })
    : null;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("home.goodMorning") : hour < 18 ? t("home.goodAfternoon") : t("home.goodEvening");
  // Not `locale === "si" ? "si-LK" : "en-US"`, which is what this was: nine
  // languages in the picker and two of them in the date under the greeting.
  const dateStr = formatDate(locale, new Date(), { weekday: "long", month: "long", day: "numeric" });

  const TOOLKIT = [
    { href: "/dashboard", icon: "book" as const, title: t("home.tkPacksTitle"), desc: t("home.tkPacksDesc"), access: "free" },
    { href: "/knowledge", icon: "map" as const, title: t("home.tkKnowledgeTitle"), desc: t("home.tkKnowledgeDesc"), access: "free" },
    { href: "/notes", icon: "mic" as const, title: t("home.tkNotesTitle"), desc: t("home.tkNotesDesc"), access: "free" },
    // Free since 2026-09-07. This card is the only thing in the tree that
    // dispatches the open-ai-tutor event, so while it wore a padlock the tutor
    // — two of the seven lines on the Pro card — was a feature no free account
    // had ever watched work. It is metered instead: PLAN_CHAT_QUOTA in
    // lib/plan.ts. So this row wears no badge — not the padlock, and not the
    // allowance pill the tutor button on /pack wears either: beside "Tuteur IA"
    // or its Sinhala name that pill outruns the 240px name column below
    // (`w-60`), and the chat this row opens puts its own meter on screen.
    { href: "#ai-tutor", icon: "chat" as const, title: t("home.tkTutorTitle"), desc: t("home.tkTutorDesc"), access: "free" },
    { href: "/deepdive", icon: "flask" as const, title: t("home.tkDeepDiveTitle"), desc: t("home.tkDeepDiveDesc"), access: "pro" },
    { href: "/friends", icon: "users" as const, title: t("home.tkFriendsTitle"), desc: t("home.tkFriendsDesc"), access: "free" },
    { href: "/leaderboard", icon: "trophy" as const, title: t("home.tkLeaderboardTitle"), desc: t("home.tkLeaderboardDesc"), access: "free" },
    { href: "/podcast", icon: "headphones" as const, title: t("home.tkPodcastTitle"), desc: t("home.tkPodcastDesc"), access: "max" },
  ];

  function canAccess(access: string) {
    if (access === "free") return true;
    // Unknown reads as open. The paywall these cards draw is decoration — the
    // routes behind them check the plan on the server (see the walls on
    // /deepdive and /podcast) — so a wrong guess here either sends a free
    // student to a screen that turns them away, or padlocks both features in
    // front of the person paying for them. Only one of those is worth risking.
    if (!plan) return true;
    // By rank, not by name. `plan === "pro" || plan === "max"` reads as "any
    // paid plan" and isn't — the plan is whatever the billing webhook wrote, so
    // the day a tier ships above Max its subscribers see a padlock on every
    // card here, which is the one direction the comment above rules out.
    return planRank(plan) >= planRank(access);
  }

  // The denominator for this screen's four upgrade buttons — the two
  // padlocked toolkit cards and the two in the free-plan banner. Every one of
  // them is a `CheckoutLink`, and until now not one of them counted as an offer
  // made, so every checkout this screen started was measured against nothing.
  //
  // The render condition, not the mount, and for the reason the whole file is
  // careful about: `plan` is null until the profile read answers, `canAccess`
  // opens every card while it is, and the banner draws nothing — so a mount-time
  // event counts an offer that was never on the screen, and counts it again for
  // the subscriber whose read came back "max". Both halves matter: `ready` is
  // false through the same wait, and this component returns null under it.
  //
  // And it is the *only* one this screen writes. `UpgradeNudge` fires the same
  // event from its own render condition, and that condition is strictly inside
  // this one — free plan, past the pack threshold, mounted only after the plan
  // read has answered — so a free user with enough packs used to write two rows
  // for one screen and halve the shown→checkout rate this surface is judged by.
  // The nudge is told the impression is already counted rather than being made
  // to compute the exclusion here, because its third condition (the dismissal)
  // is a localStorage read that lives inside it. Same shape as app/upload,
  // which keeps `LastFreePack` and its own line apart.
  //
  // Not while a purchase is pending: nothing below is drawn then, so there is
  // no offer to count, and the row would put a buyer in the denominator.
  const offersUpgrade = ready && plan === "free" && !pending;
  // Not while the AI is down, and not before /api/health/ai has said it is not
  // (lib/use-ai-health.ts). Through the outage of 2026-10-12 the dashboard,
  // the pack page and the walls stopped selling and this screen, the one every
  // free account lands on, went on drawing four checkout links: a plan bought
  // here opened with every AI feature failing. Asked only when there is an
  // offer, so a paying account causes no health request from this screen, and
  // a check that could not be read ("unknown") still sells, as `offerClear`
  // has it. `aiDown` is the other half of the same answer: the one line that
  // says why the padlocked rows have no button under them.
  const { clear, counted } = useOfferVerdict(offersUpgrade);
  const aiDown = useAiDown(offersUpgrade);
  // Drawn on `clear`, counted on `counted`, which is `clear` on an answer the
  // route has given (lib/use-ai-health.ts). They were one value, and `clear`
  // is also true on 2.5 s of silence and on an "ok" the tab heard hours ago:
  // through an outage with a slow check the four links were drawn, this row
  // was written, and the 503 that took the links back a moment later could
  // not take the row back. An offer withheld for the outage is not a row in
  // the denominator, and now neither is one drawn on a guess and withdrawn.
  useFunnelOnce("upgrade_shown", offersUpgrade && counted, { userId, email: userEmail ?? undefined, refusalCode: SURFACE });
  // The two price surfaces above the fold — the header's Upgrade and the phone
  // banner — wait for a pack. Eight of September's thirteen sign-ups never
  // made one, and four of those were on /upgrade inside a minute of signing
  // up: these two and the bottom nav's crown were the first things on their
  // screen, ahead of anything the app does. Packs they made only, the same
  // count as the rail, so a shared pack earns nothing here and neither does
  // the sample: it is a row we wrote for them, and a student who has only
  // studied our deck has not yet done the thing this banner waits for. And
  // `null`, a library nobody managed to read, holds them back too, which is
  // the smaller wrong. The event above is untouched: it is still the home's
  // only record that a free student arrived.
  const sellsPlan = plan === "free" && !pending && packsCount !== null && packsCount > 0;

  // Which of the two sites below draws the way-back strip: under the hero for
  // a library read whole and found holding no pack the student made — the
  // sample alone is empty here, as it is to the hero and the banner — and on
  // a day with cards due, when the hero's Start review is what they came for;
  // at the top otherwise. See lib/return-hint-slot.ts.
  // `null` stays at the top: nothing renders before the first read, so it can't jump, and it may be a pack owner's.
  const hintSlot = returnHintSlot(packsCount, loadFailed, dueCount);

  // Rendering the shell with zeros first would tell a student with a 40-day
  // streak that they have none, then correct itself. The wait is one round trip
  // and the page underneath is already hidden by the auth hint in layout.tsx.
  if (!ready) return null;

  const quickActions = [
    { href: "/upload", icon: "pencil" as const, label: t("home.qaNewPack") },
    { href: "/review", icon: "bolt" as const, label: t("home.qaDailyReview") },
    { href: "/weak-spots", icon: "target" as const, label: t("home.qaWeakSpots") },
    { href: "/solve", icon: "camera" as const, label: t("home.qaPhotoSolver") },
  ];
  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="sticky top-0 z-40 safe-top"
        style={{
          backdropFilter: scrolled ? "blur(16px)" : "none",
          WebkitBackdropFilter: scrolled ? "blur(16px)" : "none",
          background: scrolled ? "color-mix(in srgb, var(--bg) 82%, transparent)" : "transparent",
          borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
          transition: "background var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out)",
        }}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        {/* The mark alone on a phone, and the word back beside it from `sm` up.
            Measured at 320x812 with the logo loaded, this row asked for 318.3px
            in English and 344.5px in Hindi of a 272px content box, and flexbox
            paid the difference out of the only child that would yield: the
            group holding the brand, squeezed to 74.6px. `overflow-wrap:
            break-word` in app/globals.css puts a span's min-content at one
            character, so nothing stopped it — "Stydra" was painted from 72px to
            134.6px while its own group ended at 98.6px, straight under the
            language selector, which starts there. The header of every signed-in
            phone read "Sty" with a globe over the rest, in all ten languages;
            Japanese and Hindi spent what was left pushing the document to 321
            and 332px, which is the sideways scroll the sweep caught. There is no
            slack to find in the alternative: the gutter, both gaps, the gear's
            padding and the button's together come to 40px, and English alone
            was 46.3px over. So one thing goes, and it is the only one that says
            nothing the picture beside it doesn't. */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <NavLogo size={36} />
          <span className="truncate hidden sm:inline text-xl font-semibold tracking-tight font-display">Stydra</span>
        </div>
        {/* `gap-2` here for the same 320px: the three controls that survive it
            are fixed-width but for the sign-out label, and the shortest of the
            ten is 89.7px against Hindi's 115.9px — 8px a gap is what keeps the
            longest of them clear rather than only the one this was written in. */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* The one always-visible road to the pricing page. Strictly
              `=== "free"`: plan is null until the profile read answers, and a
              button drawn on a guess would flash at every subscriber. Desktop
              only — on a phone this bar has no room left, and the bottom nav's
              crown tab is the mobile answer. And only once there is a pack —
              see `sellsPlan`. */}
          {sellsPlan && (
            <Link href="/upgrade" className="hidden sm:inline-flex btn-glow px-4 py-2 text-sm">
              {t("nav.upgrade")}
            </Link>
          )}
          {/* `isPlan`, not `plan`: the ternary below ends in "Max", so a tier
              this build hasn't heard of wore the Max badge. A badge naming the
              wrong plan is worse than no badge — /settings and /profile draw
              the same line. And not while a purchase is pending: it read Free
              then, beside a line saying the payment had arrived. */}
          {isPlan(plan) && !pending && (
            <div className="hidden sm:block rounded-full px-3 py-1 text-xs font-medium"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
              {plan === "free" ? t("common.free") : plan === "pro" ? "Pro" : "Max"}
            </div>
          )}
          <Link href="/profile" className="hidden sm:block btn-ghost px-4 py-2 text-sm">{t("home.profile")}</Link>
          {/* Desktop only, and the last thing cut: with the word gone the row
              still wanted 286.2px of a 272px box in French, where "Se
              déconnecter" is 140.2px against English's 89.7px, and the logo
              was what yielded — squeezed from 36px to 21.8px, which is the
              same crush one element along. Sign-out stays because the gear
              beside it is the only other way off this screen and the bottom
              nav is not drawn on `/` (lib/bottom-nav.ts), so the globe is the
              one control here with somewhere else to be: /settings draws it at
              `variant="full"`, under a heading, one tap through that gear.
              Cutting it leaves 49.8px of slack in the widest of the ten
              languages rather than the 1.4px Spanish had. */}
          <div className="hidden sm:block">
            <LanguageSelector />
          </div>
          <Link href="/settings" aria-label={t("nav.settings")} className="btn-ghost p-2.5 flex items-center justify-center">
            <GearSix aria-hidden size={16} />
          </Link>
          {/* Was `signOut()` then `setLoggedIn(false)` in the parent: a state
              change, so a sign-out the server never confirmed left the session
              in storage AND the client holding it in memory. See lib/sign-out.ts. */}
          <button onClick={() => void signOutOfThisDevice(loadSupabase())}
            className="btn-ghost px-4 py-2 text-sm whitespace-nowrap">{t("home.signOut")}</button>
        </div>
      </div>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 pb-24 pt-8">
        {/* The one thing this screen can say that changes whether there is a
            second visit. Three quarters of paid traffic arrives inside
            Instagram's browser, and a session made in there lives in that
            app's cookie jar: it is thrown away when the app closes, the
            install prompt is suppressed so there is no icon either, and
            nothing signed-in has ever mentioned it. Twenty-five of the
            thirty-seven people who have built a pack built exactly one and
            never came back — this is the half of that we can actually do
            something about, said once, dismissibly, to the only people it
            applies to. Renders nothing in a real browser. Here for anyone
            with a pack and nothing due, or a library we could not read; an
            account with no pack yet, and any account on a day with cards
            due, gets it under the hero, the second site below. */}
        {hintSlot === "top" && <BrowserHint variant="return" />}

        {/* Greeting. 24px under 360 wide and 30px from there: at 30px a
            Sinhala "Good evening, Minji" is two lines on a 320 px phone, 72px
            of heading, and on a 320x568 screen that put the end of "Start
            review" at 584, under the fold. At 24px it is one line of 32. */}
        <div className="mb-8">
          <p className="text-sm mb-1.5" style={{ color: S.muted }}>{dateStr}</p>
          <h1 className="font-display text-2xl min-[360px]:text-3xl sm:text-4xl font-bold tracking-tight" style={{ color: S.text }}>
            {greeting}{username ? `, ${username}` : ""}
          </h1>
        </div>

        {/* Back from a finished checkout, and only once a read says the plan
            is paid: on Free, on a failed read, or on a webhook that never
            lands inside the wait, this says nothing rather than claim a plan
            no read has confirmed. Paid is the rank question the billing hint
            below asks too, and it sits behind isPlan because the line names
            the plan: a tier this build has not heard of is not told Pro.
            Under it, when the buy button left a record of where it was
            pressed, one 44px link back there (lib/checkout-origin.ts). */}
        {fromCheckout && isPlan(plan) && planRank(plan) > planRank("free") && (
          <p role="status" className="mb-6 rounded-xl px-4 py-3 text-sm font-semibold"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.text }}>
            {plan === "max" ? t("home.upgradedToMax") : t("home.upgradedToPro")}
            {checkoutOrigin && (
              <span className="block mt-3">
                <Link href={checkoutOrigin}
                  className="btn-glow inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-sm">
                  {t("home.backToWhereYouWere")}
                </Link>
              </span>
            )}
          </p>
        )}
        {/* The same place, for the wait before that read: the receipt says
            they paid and no read says a plan yet, so this says the payment
            arrived and names no plan — the rule above is kept. Once the long
            wait has run out it stops promising a minute and says what to do,
            with the address to write to. The address is a 44px line of its
            own: one tap opens a composer and copies it (components/CopyEmail). */}
        {pending && (
          <p role="status" className="mb-6 rounded-xl px-4 py-3 text-sm font-semibold"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.text }}>
            {waitedOut ? t("home.upgradeLate") : t("home.upgradePending")}
            {waitedOut && (
              <span className="block">
                <CopyEmail className="inline-flex min-h-[44px] items-center break-all" style={{ color: S.accent }}
                  words={{ ok: t("pack.copied"), failed: t("pack.copyFailed") }} />
              </span>
            )}
          </p>
        )}

        {/* A pack from the /try demo that never made it into the account */}
        <PendingPackBanner accountCreated={accountCreated} />

        {/* Action zone (left) + momentum rail (right) */}
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start mb-10">
        <div className="min-w-0 flex flex-col gap-5">

        {/* Today hero */}
        <div className="rounded-xl p-6 sm:p-8"
          style={{ background: S.surface, border: `1px solid ${dueCount > 0 ? TINT_BORDER : S.border}` }}>
          <div className="grid lg:grid-cols-[1fr_auto] gap-8 items-center">
            <div className="min-w-0">
              <p className="label mb-2.5">{t("home.today")}</p>
              {/* The exam chip. Above the heading because it is context for it
                  and not an instruction beside it — this hero gets one call to
                  action and the buttons below are it. Rendered only when the
                  read landed; see `nextExam`.

                  `ExamPill` draws the countdown itself, glyph and words and
                  urgency colour, because it is the same fact the dashboard card
                  and the pack page put on screen and there is exactly one set of
                  words for it — components/ExamPill.tsx opens with what it cost
                  to learn that. This screen adds the pack's name and a link to
                  it, which is the one thing the pill cannot know: the other two
                  screens are already standing on the pack they mean. */}
              {nextExam && !loadFailed && (
                <Link href={`/pack/${nextExam.packId}`}
                  className="inline-flex items-center gap-2 mb-3 max-w-full">
                  <ExamPill daysLeft={nextExam.days} />
                  <span className="min-w-0 truncate text-xs font-semibold" style={{ color: S.muted }}>
                    {nextExam.title}
                  </span>
                </Link>
              )}
              {/* Every claim in this hero is computed from reads that come
                  back empty when the connection drops, and the two things it
                  then says are the worst two available: "you're all clear"
                  sends a student away for the day and breaks the streak they
                  came back for, and "create your first pack" tells someone with
                  a full library that we lost it. Say what happened instead. */}
              {loadFailed ? (
                // No button while the read it would start is already running:
                // the message and every number on this screen are deliberately
                // holding still, so the button going away is the only signal
                // the student gets that their click landed. It comes back the
                // moment the attempt settles and fails again.
                <LoadFailed onRetry={offersRetry(load) ? retry : undefined} />
              ) : (
                <>
                  {/* The streak comes before the first pack, in the same order
                      as the buttons under it. Until the sample, the two never
                      met: a student with no pack had no `newestPack`, so no
                      streak to keep. The sample is a pack they can study and
                      not one they made, so a student who studied only it
                      yesterday is both — and the row below hands them
                      "Study anyway" on it. Heading, sentence and button say
                      one thing. `lapsedPack` holds the first-pack words back
                      for the same reason: its button is "Study anyway" too,
                      and `aheadNoStreakSub` is the sentence that asks for it. */}
                  <h2 className="font-display text-2xl sm:text-[2.1rem] font-bold leading-tight" style={{ color: S.text }}>
                    {dueCount > 0
                      ? t("home.dueHeading", { count: dueCount })
                      : atRiskStreak !== null
                        ? t("home.keepStreakHeading", { streak: atRiskStreak })
                        : packsCount === 0 && !lapsedPack
                          ? t("home.firstPackHeading")
                          : t("home.allClearHeading")}
                  </h2>
                  <p className="mt-3 max-w-[var(--measure)] text-sm sm:text-base leading-relaxed" style={{ color: S.prose }}>
                    {t(heroSub.key, heroSub.vars)}
                  </p>
                  {/* The day, said out loud — see `comeBack`. The sentence
                      above no longer says "tomorrow", because it is not always
                      true; this line is what says when, and the link beside it
                      is the one reminder this app can put on any phone. Not
                      drawn in the in-app browsers, for SessionNextSteps'
                      reason. NewTabLink, because it is the only thing in this
                      app allowed to open a tab. */}
                  {comeBack && (
                    <>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <p className="tnum flex items-center gap-2" style={{ color: S.text }}>
                        <Icon name="calendar" size={16} style={{ color: S.primary }} />
                        {t("home.nextReviewOn", { count: comeBack.count, day: reviewDayLabel(locale, comeBack.day) })}
                      </p>
                      {/* A plain anchor: the file is this site's own route and
                          opens the phone's sheet over this page, not a tab.
                          `min-h-11` because here the link is the reminder, and
                          on a phone it wraps under the date onto its own
                          line. */}
                      {comeBackFile && (
                        <a href={comeBackFile} className="relative tap flex min-h-11 items-center gap-1.5 underline" style={{ color: S.primary }}>
                          <Icon name="plus" size={14} /> {t("pack.addReviewToAppleCalendar")}
                        </a>
                      )}
                      {comeBackCalendar && !comeBackFile && !inApp && (
                        <NewTabLink href={comeBackCalendar} className="relative tap flex items-center gap-1.5 underline" style={{ color: S.primary }}>
                          <Icon name="plus" size={14} /> {t("pack.addReviewToCalendar")}
                        </NewTabLink>
                      )}
                    </div>
                    {/* The other reminder, and the only one that arrives by
                        itself — see `ReminderAsk`. On this branch and no other:
                        with cards due the button below is the reminder, and a
                        screen that could not read the schedule has no day to
                        attach one to. Not in the in-app browsers either:
                        PushAsk decides by feature detection, which says what
                        the engine has and not whose app it is running inside,
                        and those students get the handoff to a real browser
                        instead (components/BrowserHint.tsx). */}
                    {!inApp && <ReminderAsk userId={userId} />}
                    </>
                  )}
                </>
              )}
              <div className="mt-6 flex flex-wrap gap-3">
                {dueCount > 0 ? (
                  <>
                    <Link href="/review" className="btn-glow inline-flex items-center gap-2 px-5 py-2.5 text-sm">
                      {t("home.startReview")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                    </Link>
                    {/* Studying stays the bright button — cards are due. The
                        second one says what building a pack is to this
                        student: a sample-only library is almost always here,
                        because the review queue counts cards never seen as
                        due, and "+ New pack" beside our deck reads as another
                        of something they have never made. Same href either
                        way; no arrow, which is the glow button's. */}
                    <Link href="/upload" className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                      {packsCount === 0 && !loadFailed ? t("home.createFirstPack") : t("home.newPackPlus")}
                    </Link>
                  </>
                ) : atRiskStreak !== null && newestPack ? (
                  /* One button, and it is the only place on this screen where
                     that is true of the all-clear state.

                     The heading above has just told a student their streak
                     ends tonight; "+ New pack" and "Browse packs" beside it
                     answer a question nobody asked, and building a pack is not
                     what keeps a streak — studying one is. `?study=1` opens the
                     pack straight into a session and is ignored by a build that
                     doesn't know it.

                     `newestPack` is in the condition for the compiler's sake as
                     much as the student's: `atRiskStreak` is already computed
                     from it, but narrowing doesn't travel between two consts. */
                  <Link href={`/pack/${newestPack.id}?study=1`}
                    className="btn-glow inline-flex items-center gap-2 px-5 py-2.5 text-sm">
                    {t("home.keepStreakCta")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                  </Link>
                ) : lapsedPack ? (
                  /* Two buttons rather than the one above, and the difference
                     is the sentence each row is under. "Your streak ends
                     tonight" has one answer; "Nothing due" has two honest ones
                     — study what you have, or make something new — and only
                     the order of them was wrong. So the same label the streak
                     CTA uses, "Study anyway", takes the glow, and "+ New pack"
                     keeps its place as the ghost — as "Create your first
                     pack" when the pack to study is the sample and nothing
                     here is theirs, the due branch's rule.

                     No "Browse packs" here. It went to a dashboard whose own
                     bright button under nothing-due is "+ New pack" again, so
                     the way out of this state led back into it. */
                  <>
                    <Link href={`/pack/${lapsedPack.id}?study=1`}
                      className="btn-glow inline-flex items-center gap-2 px-5 py-2.5 text-sm">
                      {t("home.keepStreakCta")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                    </Link>
                    <Link href="/upload" className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                      {packsCount === 0 && !loadFailed ? t("home.createFirstPack") : t("home.newPackPlus")}
                    </Link>
                  </>
                ) : quizPackId !== null ? (
                  /* Today's work is done and the student owns a pack: see
                     `quizPackId`. Two buttons, and the exam decides their
                     order. With a date set, the quiz on that pack is the
                     bright one — the countdown is three lines up — and
                     "+ New pack" is the ghost; with none, or with the exam's
                     pack empty and the quiz on another (`quizIsForExam`),
                     making the next pack keeps the glow it had and the quiz
                     stands beside it.

                     "Browse packs" is not here: the library is one tap away
                     in the nav and in the newest-pack row under this panel.
                     The arrow goes with the glow that leads somewhere, never
                     with the label that opens with a typed plus. */
                  quizIsForExam ? (
                    <>
                      <Link href={`/quiz/${quizPackId}`} className="btn-glow inline-flex items-center gap-2 px-5 py-2.5 text-sm">
                        {t("upload.takeQuiz")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                      </Link>
                      <Link href="/upload" className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                        {t("home.newPackPlus")}
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link href="/upload" className="btn-glow inline-flex items-center px-5 py-2.5 text-sm">
                        {t("home.newPackPlus")}
                      </Link>
                      <Link href={`/quiz/${quizPackId}`} className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                        {t("upload.takeQuiz")}
                      </Link>
                    </>
                  )
                ) : (
                  <>
                    {/* The arrow belongs to "Create your first pack" and not
                        to "+ New pack". That second label opens with a typed
                        plus — lib/i18n/dictionaries/en.ts spells it `+ New
                        pack` — so a ternary inside one button put a glyph
                        meaning *make one* and a glyph meaning *go somewhere*
                        on the same 40 pixels, in two weights, from two
                        different fonts. One affordance each. */}
                    {packsCount === 0 && !loadFailed ? (
                      <Link href="/upload" className="btn-glow inline-flex items-center gap-2 px-5 py-2.5 text-sm">
                        {t("home.createFirstPack")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                      </Link>
                    ) : (
                      <Link href="/upload" className="btn-glow inline-flex items-center px-5 py-2.5 text-sm">
                        {t("home.newPackPlus")}
                      </Link>
                    )}
                    {/* The whole library, not `packsCount`: this link asks
                        whether there is anything to open, and the sample is
                        something to open even though it is not something the
                        student made. A sample-only student gets the first-pack
                        button and this one beside it — the way back to the
                        deck they were just studying.

                        `libraryCount === null` is the failed read, which is
                        the case `loadFailed` already covers — the link stays,
                        because a library we could not count is not a library
                        with nothing in it to browse. */}
                    {(libraryCount === null || libraryCount > 0 || loadFailed) && (
                      <Link href="/dashboard" className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                        {t("home.browsePacks")}
                      </Link>
                    )}
                  </>
                )}
              </div>
            </div>
            {/* The denominator is today's cards due, so a failed read fills
                the ring: someone who reviewed four cards is shown 4/4 done. */}
            {!loadFailed && (
              <div className="hidden sm:flex justify-center">
                {/* 132px of ring at an 11px stroke was the loudest object on a
                    screen whose job is to send someone into a review, and the
                    two buttons that actually do that sat beside it looking
                    smaller than the decoration. Same reading, less shouting. */}
                {/* The caption sits under the ring, not inside it. The ring's
                    children are absolutely centred in its box, so "reviewed
                    today" — 98px of it at the label size — was painting across
                    the 8px stroke on both sides at every ring diameter this
                    screen has ever used. Below it, the fraction gets the whole
                    interior and the words get as much width as they need. */}
                <div className="flex flex-col items-center gap-2.5">
                  <ProgressRing progress={ringProgress} size={108} stroke={8}>
                    {/* A tick rather than "0/0". When the server says the day
                        happened and this browser never saw it, the fraction has
                        no honest numerator to print — see `dayDoneElsewhere`.
                        The ring is full either way; this stops it being full
                        around a zero. */}
                    {dayDoneElsewhere ? (
                      <Icon name="check" weight={2.75} size={30} color="var(--primary)"
                        aria-label={t("home.reviewedToday")} />
                    ) : (
                      <p className="text-lg font-bold leading-tight" style={{ color: S.text }}>
                        {reviewedToday}<span className="text-sm" style={{ color: S.muted }}>/{goal}</span>
                      </p>
                    )}
                  </ProgressRing>
                  <p className="label">{t("home.reviewedToday")}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* The way-back strip again, for an account whose library came back
            holding no pack the student made — empty, or only the sample. At
            the top of this screen it took 331px of an 844px Instagram view —
            about 39% — above the hero and its button, and an account with
            nothing built has nothing of its own to come back to yet.
            Moved down here it was still 331px, from y511: the whole panel,
            still most of what was left of the first screen. So here it is
            the compact strip — one sentence, the copy button and the × —
            which draws 117px from the same y511, 14% of the screen, and ends
            at y628. And for any account on a day with cards due, where the
            strip at the top put Start review's bottom edge at y859 of 844 —
            see lib/return-hint-slot.ts. Straight into this column rather than
            in a wrapper: in a real browser it renders nothing, and an empty
            box here would still take the column's gap. */}
        {hintSlot === "belowHero" && <BrowserHint variant="return" compact />}

        {/* The phone counterpart of the nav's Upgrade button: the plan banner
            proper sits below the whole toolkit, which on a phone is a lot of
            thumb before the first mention of paying. Same strict `=== "free"`
            gate, same keys as the banner so there is one sentence to keep true,
            and held back like the nav's button until there is a pack.

            Under the Today panel on a day with something to do, and above it
            on a day with nothing — see `todayHasWork`. It is written once,
            here, after the panel and the way-back strip, which is where a
            busy day reads it; `-order-1` lifts it to the head of this column
            on a quiet one, and `mb-1` on top of the column's gap is the 24px
            it kept under itself when it stood outside the column. */}
        {sellsPlan && (
          <Link href="/upgrade"
            className={`sm:hidden rounded-xl p-4 flex items-center gap-3${todayHasWork ? "" : " -order-1 mb-1"}`}
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <Icon name="crown" aria-hidden size={20} color="var(--primary)" className="shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold" style={{ color: S.text }}>{t("home.planBannerTitle")}</span>
              <span className="block text-xs mt-0.5" style={{ color: S.muted }}>{t("home.planBannerSub")}</span>
            </span>
            <Icon name="arrowRight" aria-hidden size={16} color="var(--primary)" className="shrink-0" />
          </Link>
        )}

        {/* The newest pack in the library — see `newestPack` above for why the
            label names creation order rather than promising a resumed session. */}
        {newestPack && (
          <Link href={`/pack/${newestPack.id}`}
            className="group flex items-center gap-4 rounded-xl p-4 sm:p-5 transition-colors"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}
            onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
            onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
            <Icon name="book" aria-hidden size={22} color="var(--primary)" className="shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="label">{t("home.newestPack")}</p>
              <p className="text-sm sm:text-base font-semibold truncate" style={{ color: S.text }}>{newestPack.title}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="hidden sm:block text-xs" style={{ color: S.muted }}>{t("home.cardsLabel", { count: newestPack.cards })}</span>
              <Icon name="arrowRight" aria-hidden size={16} color="var(--primary)" className="transition-transform group-hover:translate-x-0.5" />
            </div>
          </Link>
        )}

        {/* Quick actions */}
        <div>
        <p className="label mb-3 mt-1">{t("home.quickActions")}</p>
        {/* Four tiles, two to a row on a phone. At 320 px a tile is 130 wide and
            its label had 70 of that, which no German compound fits: the browser
            cut "Wiederhol|ung", "Schwachs|tellen" and French "quotidien|ne"
            wherever the line ran out, with no mark that the word went on. So a
            phone's tile gives the label eight more pixels (out of the gap and
            the side padding, so no tile is shorter under a thumb than it was),
            and a word that still cannot fit breaks at a syllable with a hyphen:
            `hyphens-auto` reads the language from <body lang>, which is the
            reader's (app/language-provider.tsx). `break-words` stays for the
            word no dictionary knows. */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {quickActions.map((q) => {
            return (
              <Link key={q.href} href={q.href}
                className="flex items-center gap-2 rounded-xl px-3 py-3.5 transition-colors sm:gap-3 sm:px-3.5"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                <Icon name={q.icon} aria-hidden size={18} color="var(--primary)" className="shrink-0" />
                <span className="min-w-0 break-words hyphens-auto text-sm font-medium" style={{ color: S.text }}>{q.label}</span>
              </Link>
            );
          })}
        </div>
        </div>

        {/* Contextual upgrade nudge — engaged free users only, dismissible.
            The nudge is for a student who has built enough to be near the free
            limit, so an uncounted library is not evidence for it either way:
            below the threshold it would be silent about a real limit, above it
            it would sell a plan on a number nobody read. Packs they made, not
            the library: the sample was never a request against the monthly
            limit — lib/usage-month.ts counts requests, and we wrote that row —
            so counting it brought the nudge one pack early. */}
        {plan && !pending && packsCount !== null && (
          <UpgradeNudge plan={plan} packsCount={packsCount} userId={userId} email={userEmail} reported={offersUpgrade} />
        )}

        </div>{/* end left column */}

        {/* Momentum rail */}
        <aside className="rounded-xl p-6 flex flex-col gap-6 lg:row-span-2" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <div>
            <p className="label mb-2.5">{t("home.momentum")}</p>
            <div className="flex items-baseline gap-2">
              <span className="font-display tnum text-4xl font-bold leading-none" style={{ color: S.text }}>
                {/* This rail sits outside the hero's failure branch, so it is
                    the one place a dropped read could still print a streak of
                    zero in 3rem type. A dash is the honest width. */}
                {streak === null ? "—" : formatNumber(locale, streak)}
              </span>
              <span className="text-sm font-medium" style={{ color: S.muted }}>
                {t("home.dayStreak")} {streak !== null && streak > 0 && <Icon name="flame" weight={2.5} aria-hidden size={14} color="var(--primary)" style={{ display: "inline", verticalAlign: "-2px" }} />}
              </span>
            </div>
            <p className="mt-1.5 text-xs" style={{ color: S.muted }}>
              {momentumLine === "home.cardsReviewedToday" ? t(momentumLine, { count: reviewedToday }) : t(momentumLine)}
            </p>
          </div>

          {/* Two facts, not two trophies. These were bordered tiles with the
              number set large above its caption — the stat-card template, run
              twice, in a 340px rail that already opens with a streak figure.
              A label and its number on one line says exactly as much and
              stops competing with the number above it.

              Rendered before the pair goes into the list, so each row's dash
              is next to the count it stands in for. Through `formatNumber`
              too: these were the last two bare numbers on the screen, so the
              library totals were the one place still counting in ASCII
              digits under a heading that wasn't. */}
          <div className="rows">
            {([
              [packsCount === null ? "—" : formatNumber(locale, packsCount), t("home.packsBuilt")],
              [cardsCreated === null ? "—" : formatNumber(locale, cardsCreated), t("home.cardsCreated")],
            ] as [string, string][]).map(([n, label]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 py-2.5">
                <span className="text-sm" style={{ color: S.prose }}>{label}</span>
                <span className="tnum text-sm font-semibold" style={{ color: S.text }}>{n}</span>
              </div>
            ))}
          </div>

          <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
            <p className="label mb-3">{t("home.studyActivity")}</p>
            <StudyHeatmap studiedDates={studiedDates} weeks={12} />
          </div>

          {/* No rung at all rather than the bottom one. There is no honest badge
              for a library nobody read — a bar drawn at 0% and the word for
              "beginner" is a demotion the student can see, and the two dashes
              above plus the retry in the hero already say why the panel is
              short. */}
          {/* Both halves, and neither is spare: `level` is what the block
              draws, the total is what it counts the XP from, and knowing one
              of them is not null tells the compiler nothing about the other.
              It happens to read as the right pair too — the total is the read,
              and the rung is arithmetic over the total. */}
          {totalCards !== null && level && (
          <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
            <div className="flex items-center justify-between mb-2.5">
              {/* `levelName`, not `level.name`. The raw field is the English
                  string out of the LEVELS array, so the first thing a signed-in
                  student saw on the home page said "Scholar" in all ten
                  languages — the only screen showing a level that never asked
                  the dictionary for it. */}
              <span className="text-sm font-semibold inline-flex items-center gap-1.5" style={{ color: S.text }}><Icon name={level.icon} size={15} /> {levelName(t, level)}</span>
              <span className="text-xs" style={{ color: S.muted, fontVariantNumeric: "tabular-nums" }}>{formatNumber(locale, xpFromCards(totalCards))} XP</span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: S.border }}>
              <div className="h-full rounded-full" style={{ width: `${level.progress}%`, background: S.primary, transition: "width 900ms var(--ease-out)" }} />
            </div>
            <p className="mt-2 text-xs" style={{ color: S.muted }}>
              {/* No emoji in the interpolation — inside a translated sentence
                  there is no element to mark as decoration, and the same badge
                  is already on the line above. See app/dashboard/page.tsx. */}
              {level.next ? t("home.xpToNext", { xp: level.remaining, level: levelName(t, level.next) }) : t("home.maxLevel")}
            </p>
          </div>
          )}
        </aside>

        {/* Second row of the same grid rather than a full-width band below it.
            Four-across under the grid left the hero column stopping a hundred
            and forty pixels short of the rail beside it, and a column that
            ends early next to one that keeps going reads as a layout that
            broke, not as breathing room. Here the toolkit starts exactly where
            the hero column stops; the rail spans both rows and is allowed to
            finish first, which is what a sidebar is supposed to do — on a paid
            account the rail outruns the hero by about ninety pixels, and those
            ninety pixels sit beside the top of the list rather than beside
            nothing. Full width under the whole grid is the other option and it
            is the one that reopens this: the list would have to start below
            the rail, which puts the gap back where it was. */}
        <div className="min-w-0 lg:col-start-1">
        {/* Toolkit — a list, not a grid of eight identical boxes.

            Eight cards of one size, each an icon above a heading above two
            lines of grey, is the same card drawn eight times; and because grid
            rows equalise, the shortest of them — Leaderboard — carried ninety
            pixels of nothing so that it could match the Podcast card's badge
            and checkout button beside it. Rows are as tall as their own
            sentence, and there is nothing to equalise.

            `.rows` is the hairline list app/landing-page.tsx already uses for
            its comparison table, its difference rows and its FAQ, and the one
            the momentum rail beside this uses for the two library totals. The
            product and the page selling it now spell a list the same way.

            A <ul> of <li> rather than eight <h3>s: this is an index of eight
            destinations, and "list, 8 items" is what a screen reader should
            hear. It also makes the tutor entry valid for the first time — a
            <button> may hold phrasing content only, and that one held an <h3>
            and a <p>. */}
        <p className="label mb-3">{t("home.yourToolkit")}</p>
        <ul className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
          {TOOLKIT.map((item) => {
            const accessible = canAccess(item.access);
            const badge = item.access === "pro" ? "Pro" : item.access === "max" ? "Max" : null;
            const inner = (
              <>
                <Icon name={item.icon} aria-hidden size={18} className="mt-px shrink-0 sm:mt-0"
                  color={accessible ? "var(--primary)" : "var(--muted)"} />
                {/* Name and sentence side by side from `sm` up, stacked below
                    it. Stacked at every width was a 20px name with 490px of
                    nothing to its right and its own sentence underneath — the
                    card's inside, unpacked into a row and still shaped like a
                    card. Read across instead, the column of names becomes an
                    index and each row is one line tall.

                    `w-60` and not a grid column: the width has to hold ten
                    translations, and the one it is cut for is German —
                    "Podcast-Zusammenfassung" beside its Max badge measures
                    about 219px, so 240 is the first step of the scale that
                    holds it on one line. A name that outruns it wraps inside
                    its own column rather than pushing every sentence below it
                    out of line, which is what a `1fr` first column would
                    do. */}
                <span className="flex min-w-0 flex-1 flex-col gap-y-0.5 sm:flex-row sm:items-baseline sm:gap-x-4 sm:gap-y-0">
                  <span className="flex items-center gap-2 sm:w-60 sm:shrink-0">
                    {/* `decoration-1`, because the default underline under a
                        14px semibold line lands two pixels thick and reads as
                        a border rather than as a link. */}
                    <span className="text-sm font-semibold underline-offset-4 decoration-1 group-hover:underline"
                      style={{ color: accessible ? S.text : S.muted }}>{item.title}</span>
                    {!accessible && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                        style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                        <Icon name="lock" weight={2.25} aria-hidden size={10} /> {badge}
                      </span>
                    )}
                  </span>
                  {/* No dimming. The name beside it is painted `--muted`
                      instead of `--text` when the row is locked, which is all
                      the saying-so it needs — and the pitch for a paid feature
                      is the copy that has to convince somebody to pay for it.
                      Fading it to 2.5:1 made the one thing on this screen
                      asking for money the hardest thing on it to read. */}
                  <span className="min-w-0 flex-1 text-xs leading-relaxed" style={{ color: S.muted }}>{item.desc}</span>
                </span>
              </>
            );
            // The right-hand end of a row says one of two things, and the
            // difference is the one the padlock badge used to draw by floating
            // over a card corner: an arrow means this goes somewhere, a price
            // means it costs something.
            const arrow = (
              <Icon name="arrowRight" aria-hidden size={14} weight={2} color="var(--muted)"
                className="mt-1 shrink-0 transition-transform group-hover:translate-x-0.5 sm:mt-0" />
            );
            if (accessible) {
              if (item.href === "#ai-tutor") {
                // The one entry here that isn't a destination — the tutor is
                // already on this page, so this opens it rather than
                // navigating. It still has to be a real <button>: a <div
                // onClick> takes no focus and answers no key, which made the
                // one feature only paying students could see the one feature a
                // keyboard couldn't reach. As a button it gets Enter, Space
                // and the focus ring in globals.css for free; `text-left`
                // because a button centres its text and the <Link> rows beside
                // it don't.
                return (
                  <li key={item.href}>
                    <button type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("open-ai-tutor"))}
                      className="group flex w-full items-start gap-3.5 py-3.5 text-left sm:items-center">
                      {inner}
                      {arrow}
                    </button>
                  </li>
                );
              }
              return (
                <li key={item.href}>
                  <Link href={item.href} className="group flex items-start gap-3.5 py-3.5 sm:items-center">
                    {inner}
                    {arrow}
                  </Link>
                </li>
              );
            }
            return (
              <li key={item.href} className="flex flex-wrap items-start gap-x-3.5 gap-y-3 py-3.5 sm:flex-nowrap sm:items-center sm:gap-y-0">
                {inner}
                {/* On its own line under the name until `sm`, and the wrapper is
                    what puts it there. `flex-wrap` on the row was not enough:
                    the sentence beside this is `flex-1 min-w-0`, so the row
                    could always find the space by crushing that column instead
                    of moving anything down, and at 390px it did — measured, the
                    two locked rows gave their text about sixty pixels, broke
                    "Podcast recap" across two lines and set its sentence a word
                    to a line. `w-full` is a width the row cannot satisfy
                    alongside anything else, which is what actually forces the
                    wrap. The button keeps its own width inside it; stretching a
                    price across the full row would make the one thing nobody
                    asked for the heaviest object among eight destinations.
                    `ml-8` is 32px, the 18px icon plus the 14px `gap-x-3.5`, so
                    it begins under the name and not under the icon. */}
                {/* No price while a purchase is pending: the row stays locked
                    until a read unlocks it, and it does not ask for the money
                    a second time. */}
                {/* Nor while the AI is down: the padlock and the sentence stay,
                    the price goes, and the line under the list says why. */}
                {!pending && !aiDown && <span className="ml-8 w-full sm:ml-0 sm:w-auto sm:shrink-0">
                  {/* Anybody already paying who reaches for Max goes through the
                      portal, which prorates what they've already paid. A second
                      checkout would charge them twice for overlapping months —
                      and `plan === "pro"` was the wrong way to ask who is paying,
                      because a tier this build doesn't recognise fell to the
                      checkout branch and was sold a plan it may already outrank.
                      `planRank` of an unread plan is -1, so null still buys. */}
                  {/* `.tap-tall` on both buttons: `text-xs` with `py-1.5` draws
                      them 28px tall, and the region grows 12px each way. That
                      fills the `gap-y-3` above when the button sits under the
                      name, and stays inside the row's `py-3.5` below, so the
                      button draws where it did and covers nothing. */}
                  {badge === "Max" && planRank(plan) > planRank("free") ? (
                    <NewTabLink href={managePlanUrl(portalUrl)}
                      className="btn-glow relative tap tap-tall inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">
                      {t("home.switchToMaxProrated")} <Icon name="arrowRight" weight={2.25} aria-hidden size={11} />
                    </NewTabLink>
                  ) : plan === "free" && !clear ? (
                    // The health route has not answered yet. The button's own
                    // 44px is kept under the name on a phone, where it has a
                    // line to itself, so the answer on an ordinary day moves
                    // nothing below this row; from `sm` up the button sits
                    // beside the sentence and the row is no taller for it.
                    <span aria-hidden className="block h-11 sm:h-0" />
                  ) : (
                    <CheckoutLink plan={badge === "Pro" ? "pro" : "max"} userId={userId} email={userEmail} surface={SURFACE}
                      className="btn-glow relative tap tap-tall inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">
                      {/* The shared label, price and all. This card had a `home.`
                          label of its own that said "Upgrade to {badge}" with the
                          number nowhere on the button — the last place in the app
                          that asked for money without naming it; see the note over
                          `common.upgradePro`. Split on `badge` the same way the
                          `plan` prop above it is, so the label and the checkout it
                          opens cannot name different tiers. The price is the first
                          payment, the same as the banner's (see `proFirst`), and
                          the recurring label comes back only when no discount is
                          running. */}
                      {badge === "Pro"
                        ? (proFirst ? t("common.upgradeProFirst", { first: proFirst }) : t("common.upgradePro"))
                        : (maxFirst ? t("common.upgradeMaxFirst", { first: maxFirst }) : t("common.upgradeMax"))}{" "}
                      <Icon name="arrowRight" weight={2.25} aria-hidden size={11} />
                    </CheckoutLink>
                  )}
                </span>}
              </li>
            );
          })}
        </ul>
        </div>{/* end toolkit column */}
        </div>{/* end action zone grid */}

        {/* Plan banner. Not while a purchase is pending, like every other price
            on this screen, and not until the health route has said the AI is
            not down (`clear`). */}
        {plan === "free" && !pending && clear && (
          <div className="rounded-xl p-5 flex items-center justify-between gap-4 flex-wrap"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <div>
              <p className="font-semibold" style={{ color: S.text }}>{t("home.planBannerTitle")}</p>
              <p className="mt-1 text-sm leading-relaxed" style={{ color: S.prose }}>{t("home.planBannerSub")}</p>
            </div>
            {/* Pro alone. The banner's own sentence sells what Pro adds over
                free, and a Max button beside it asked a free account to pick
                between two prices before it had any reason to want either.
                /upgrade still carries all three, and this banner's twin at the
                top of the phone layout links there. */}
            <div className="flex gap-3 flex-wrap">
              <CheckoutLink plan="pro" userId={userId} email={userEmail} surface={SURFACE}
                className="btn-glow relative tap tap-tall px-4 py-2 text-sm">
                {/* `.tap-tall`: where this label fits one line (English and
                    Sinhala at 390) the button is drawn 35px tall, and it is
                    the banner's one control. The region grows 12px each way,
                    into the banner's 16px row gap above and the 20px down to
                    the trust block, so it answers 57px and nothing moves
                    (tests/pay-path-thumb). */}
                {/* The first payment, because that is the number the form this
                    opens will charge. The recurring one moves to the line
                    below, where a second number reads as an answer rather than
                    as a choice. */}
                {proFirst ? t("common.upgradeProFirst", { first: proFirst }) : t("common.upgradePro")}
              </CheckoutLink>
            </div>
            {/* `basis-full` is a width the row cannot satisfy beside anything
                else, so this lands under both columns instead of squeezing the
                banner's own sentence into a column of single words — the same
                trick, and the same reason, as the locked rows above. */}
            <div className="basis-full">
              {/* The year, once, under the banner's button — not on each
                  locked row above, where the same line three times over would
                  be the loudest thing on the screen. Nothing at all unless a
                  yearly variant is configured (components/YearlyAlt.tsx), and
                  then the trust block keeps the margin it had. `mt-1` on top
                  of the banner's 16px row gap is 20px under the button: the
                  button's region grows 12px down and this one 8px up, so they
                  meet. The 16px it grows down is the trust block's margin. */}
              <YearlyAlt surface={SURFACE} userId={userId} email={userEmail}
                className="mt-1 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
              <CheckoutTrust className={YEARLY_AVAILABLE ? "mt-4" : "mt-1"} plan="pro" />
            </div>
          </div>
        )}
        {/* Where the banner was, while the AI is down: the one sentence that
            explains the padlocked rows above it with no price under them. The
            same words /upgrade says, so the two screens cannot disagree. */}
        {aiDown && <AiDownNote text={t("upgrade.aiDownNote")} />}
        {plan === "pro" && (
          <p className="text-xs" style={{ color: S.muted }}>
            {t("home.onProPrefix")}{" "}
            <NewTabLink href={managePlanUrl(portalUrl)} className="underline" style={{ color: S.accent }}>
              {t("home.onProLink")}
            </NewTabLink>{" "}
            {t("home.onProSuffix")}
          </p>
        )}
        {/* Not inside that block: the switch-to-Max button in the toolkit rows
            opens the same URL for anybody already paying, including a Max
            subscriber, and the sentence above is Pro-only. Gated on paying so
            a free account is never told what to do on a billing page it has no
            reason to open. */}
        {planRank(plan) > planRank("free") && <BillingHint portalUrl={portalUrl} className="mt-2 text-xs" />}
      </main>
    </div>
  );
}
