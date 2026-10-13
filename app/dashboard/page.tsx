"use client";

import { supabase } from "@/lib/supabase";
// Aliased: this file already has a local saveExamDate for the UI flow.
import { readProfile, saveExamDate as storeExamDate } from "@/lib/profile";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { getDaysUntilExam, getReadinessScore, examUrgency, toEase, type Ease } from "@/lib/spaced-repetition";
import { bySoonestDeadline } from "@/lib/library-order";
import {
  consumeDashboardScroll, landingTop, packOfHref, rememberDashboardScroll, DASHBOARD_RETURN_SETTLE_MS,
} from "@/lib/dashboard-scroll";
import { fetchAllRows } from "@/lib/paged";
import { isSessionOutage } from "@/lib/supabase-errors";
import { useOutboxFlush } from "@/lib/use-outbox-flush";
import { readOutbox, streakWithQueuedDays, withQueuedDays, withQueuedRatings } from "@/lib/rating-outbox";
import { sharedGetUser } from "@/lib/shared-user";
import { speculate, storedUserId } from "@/lib/pack-load";
import { needsOnboarding, ONBOARDING_PATH } from "@/lib/needs-onboarding";
import { useCheckoutPlanRefresh } from "@/app/upgrade/use-checkout-plan";
import { coerceStoredPacks } from "@/lib/pack-shape";
import { matchingPacks } from "@/lib/pack-search";
import { readStudyPacks, type StudyPack } from "@/lib/study-packs";
import { cardCount } from "@/lib/pack-counts";
import { cardsLeft } from "@/lib/pack-edit";
import { ownPackCount } from "@/lib/own-pack-count";
import { bestStreakFromDays, dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import {
  NO_EDITOR, openEditor, closeEditor, typeDate, submitEditor, refuseSave, acceptSave,
  isOpen, showsFailure, type ExamEditor,
} from "@/lib/exam-editor";
import { buildReviewQueue, dueCardsByPack, flattenCards, ratedCardsByPack, scheduledToday } from "@/lib/review-queue";
import { xpFromCards, levelStanding, levelName } from "@/lib/gamification";
import { getReviewedToday, claimMilestoneOnce, dailyGoal, STREAK_MILESTONES } from "@/lib/daily";
import { ACHIEVEMENTS, achievementDescKey, achievementTitleKey, isUnlocked, nextAchievement, unlockedCount, type AchievementStats } from "@/lib/achievements";
import { claimNewBadges, unseenBadges } from "@/lib/badge-seen";
import { S } from "@/lib/theme-tokens";
import { ExamPill } from "@/components/ExamPill";
import { NavLogo } from "@/components/NavLogo";
import { Confetti } from "@/components/Confetti";
import { ProgressRing } from "@/components/ProgressRing";
import { StudyHeatmap } from "@/components/StudyHeatmap";
import LoadFailed from "@/components/LoadFailed";
import UpgradeNudge from "@/components/UpgradeNudge";
import { useI18n } from "@/app/language-provider";
import { useFunnelOnce } from "@/lib/use-funnel";
import { formatDate, formatNumber } from "@/lib/i18n";
import { useFullscreenDialog } from "@/lib/use-fullscreen-dialog";
import { NOT_MISSPELLED } from "@/lib/field-keyboard";
import { Icon, type IconName } from "@/components/Icon";
import { BrowserHint } from "@/components/BrowserHint";
import { NewTabLink } from "@/components/NewTabLink";
import { PushAsk } from "@/components/PushAsk";
import { comeBackCalendar, dashboardComeBack } from "@/lib/dashboard-return";
import { reviewDayLabel, type ScheduledReview } from "@/lib/next-review";
import { pushDismissed, pushSupport } from "@/lib/push-client";
import { isInAppBrowser } from "@/lib/webview";
import { useNewDay } from "@/lib/use-new-day";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { isShareCancel, streakShareUrl } from "@/lib/streak-share";

// How long the badge strip is on screen before a newly earned badge is said.
const BADGE_BEAT_MS = 400;

/**
 * The day the next cards come back, and the ways to be brought back on it.
 *
 * Drawn under the hero's status line on a day with nothing left to study, and
 * only then — `dashboardComeBack` (lib/dashboard-return.ts) is what decides,
 * and this is mounted with its answer. It is the signed-in home's all-clear
 * row, on the screen the phone's Home button actually opens: the day, one
 * calendar link for the browser in hand, and the reminder offer.
 *
 * Its own component for the reason the home's `ReminderAsk` is. Which calendar
 * link to draw and whether there is a reminder to offer are both read off the
 * browser, in state initialisers, and this page is prerendered: read from the
 * dashboard's own first render they would disagree with the server's markup.
 * The hero is behind `loading`, which only an effect clears, so nothing in
 * here renders before hydration has finished.
 *
 * The link is 44px tall on its own (`min-h-11`) rather than by `.tap`'s
 * invisible reach: the row wraps at 320px, and a link that wraps under the day
 * would have its reach lying over the line above it.
 *
 * Inside an app's browser neither the link nor the offer is drawn. Google
 * signs nobody in there and a file cannot be downloaded; feature detection
 * says push is there on Android's Instagram and the permission prompt then
 * never opens. Those students get the way out instead — the strip under the
 * hero — and it takes the day with it.
 *
 * The offer's row keeps its height when it is answered, like the home's:
 * PushAsk draws nothing once dismissed, which would pull the hero's buttons
 * up under the thumb that just pressed "Not now".
 */
function ComeBack({ review, userId }: { review: ScheduledReview; userId: string | null }) {
  const { t, locale } = useI18n();
  const [browser] = useState(() => ({
    userAgent: navigator.userAgent,
    standalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true,
  }));
  const [offered] = useState(
    () => userId !== null && !isInAppBrowser(navigator.userAgent) && pushSupport() === "ready" && !pushDismissed(userId),
  );
  const [held, setHeld] = useState<number | null>(null);
  const calendar = comeBackCalendar(review, browser, {
    locale,
    title: t("home.calendarReviewTitle", { count: review.count }),
  });
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 text-sm">
        <p className="tnum flex items-center gap-2" style={{ color: S.text }}>
          <Icon name="calendar" size={16} style={{ color: S.primary }} />
          {t("home.nextReviewOn", { count: review.count, day: reviewDayLabel(locale, review.day) })}
        </p>
        {calendar?.kind === "file" && (
          <a href={calendar.href} className="flex min-h-11 items-center gap-1.5 underline" style={{ color: S.primary }}>
            <Icon name="plus" size={14} /> {t("pack.addReviewToAppleCalendar")}
          </a>
        )}
        {calendar?.kind === "google" && (
          <NewTabLink href={calendar.href} className="flex min-h-11 items-center gap-1.5 underline" style={{ color: S.primary }}>
            <Icon name="plus" size={14} /> {t("pack.addReviewToCalendar")}
          </NewTabLink>
        )}
      </div>
      {offered && (
        <div
          className="flex min-h-11 items-center text-sm"
          style={held === null ? undefined : { minHeight: held }}
          onClickCapture={(e) => setHeld(e.currentTarget.getBoundingClientRect().height)}
        >
          <PushAsk userId={userId} />
        </div>
      )}
    </>
  );
}

/**
 * Streak milestone celebration.
 *
 * Its own component so `useFullscreenDialog` mounts with it — the hook reads
 * the control that opened the dialog as it renders, and restores focus to it
 * when it unmounts, neither of which it can do from a parent that outlives it.
 *
 * Nothing behind it is reachable while it is up, which is what makes it a
 * dialog and not a banner: it covers the page, dismissing it was a mouse-only
 * click on the backdrop, and focus stayed wherever the student left it —
 * somewhere underneath.
 */
function MilestoneModal({ days, onClose }: { days: number; onClose: () => void }) {
  const { t, locale } = useI18n();
  const dialogRef = useFullscreenDialog<HTMLDivElement>(onClose);
  const [copied, setCopied] = useState<CopyState>("idle");
  // The link, once the clipboard has refused it, so it can be copied by hand —
  // nothing else in this dialog shows it. See components/InviteClassmate.tsx.
  const [handCopy, setHandCopy] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  /**
   * The proudest moment the app has, and the one success screen that used to
   * end on a button that only closed it. Text and a link only, built here in
   * the press: nothing is fetched first, so the share sheet still has the tap's
   * user activation. The same three rules as InviteClassmate — the sheet, the
   * clipboard where there is none, and a cancelled sheet counts as handled.
   * Sharing leaves the dialog up; the CTA is still what closes it.
   */
  async function share() {
    const text = t("dashboard.milestoneShareText", { count: days });
    const url = streakShareUrl(window.location.origin, locale);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Stydra", text, url });
        return;
      } catch (e) {
        if (isShareCancel(e)) return;
      }
    }
    const ok = await copyText(`${text}\n\n${url}`);
    if (!ok) setHandCopy(url);
    reportCopy(copyTimer, setCopied, ok ? "ok" : "failed");
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-6"
      style={{ background: "rgba(0,0,0,0.6)" }} onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("dashboard.milestoneTitle", { count: days })}
        className="rounded-xl p-8 max-w-sm w-full text-center"
        style={{ background: S.surface, border: `1px solid ${S.border}` }}
        onClick={(e) => e.stopPropagation()}>
        <Icon name="flame" size={40} weight={1.5} className="mx-auto mb-3" style={{ color: S.primary }} />
        <h2 className="font-display text-2xl font-bold" style={{ color: S.text }}>
          {t("dashboard.milestoneTitle", { count: days })}
        </h2>
        <p className="mx-auto mt-2 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
          {days >= 100 ? t("dashboard.milestone100") :
           days >= 30 ? t("dashboard.milestone30") :
           days >= 7 ? t("dashboard.milestone7") :
           t("dashboard.milestoneDefault")}
        </p>
        <button onClick={onClose} className="btn-glow mt-6 w-full px-5 py-2.5 text-sm">
          {t("dashboard.milestoneCta")}
        </button>
        <button
          onClick={() => void share()}
          className="btn-ghost mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 py-2 text-sm"
        >
          <Icon name="share" size={16} aria-hidden />
          {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.share")}
        </button>
        {handCopy && (
          <input
            readOnly
            name="streak-share-link"
            inputMode="none"
            aria-label={t("pack.shareLink")}
            value={handCopy}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-2 w-full min-w-0 rounded-lg px-3 py-2 text-sm"
            style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.accent }}
          />
        )}
      </div>
    </div>
  );
}

// `packs` below is already the owned half of the library read, so the upgrade
// nudge's count has no shared pack left to set aside.
const NO_SHARED: ReadonlySet<number> = new Set();

type Pack = {
  id: number;
  title: string;
  created_at: string;
  flashcards: { question: string; answer: string }[];
};

/**
 * A pack somebody shared with me, as this screen renders it: a title, a date
 * and a number. Not `Pack` — the cards are the difference, and the whole point
 * of this type is that they don't arrive. See lib/pack-counts.ts.
 */
// The cards come with it now. This row used to be title/date/count only, read
// through `readCounted` so the cards themselves never crossed the wire — worth
// it on a screen that only prints "12 flashcards" under a link. But the review
// button above counts over these packs too, and there is no counting a due card
// without the deck it is in. The owned read beside it has always shipped its
// cards for the same reason; this is the joined half catching up.
type SharedPack = StudyPack;

type ExamDate = {
  pack_id: number;
  exam_date: string;
};

type CardProgress = {
  pack_id: number;
  /** null for a card with no readable rating — see `toEase`. */
  ease: Ease | null;
  card_index: number;
  next_review?: string;
};

export default function Dashboard() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [examDates, setExamDates] = useState<ExamDate[]>([]);
  // As read from the table. What the screen counts is `cardProgress`, below.
  const [progressRead, setCardProgress] = useState<CardProgress[]>([]);
  // Which pack's exam-date editor is open, what its box holds, and whether it
  // is admitting a refusal — one value, because the third fact is only ever
  // true *about* the other two. See lib/exam-editor.ts.
  const [examEditor, setExamEditor] = useState<ExamEditor>(NO_EDITOR);
  // Set when a read came back incomplete. Rendering a smaller number as if it
  // were the truth is worse than saying the page isn't showing everything.
  // Holds the message KEY, not the message: translating inside the mount effect
  // would put `t` in its dependencies and reload the whole dashboard every time
  // the language changes.
  const [loadError, setLoadError] = useState<"loadIncomplete" | "loadFailed" | null>(null);
  // The banner's ✕, and which message it was pressed on. Its own state, not a
  // write to `loadError`: that value also decides between the LoadFailed panel
  // and "Let's build your first pack", so a ✕ that cleared it turned a library
  // that never arrived into an invitation to start one. Closing a message
  // hides that message and nothing else. A different verdict from the loader,
  // or none (which is also what Retry writes), is a new message: put back
  // here, while rendering, so no read has to remember to do it.
  const [bannerClosed, setBannerClosed] = useState<"loadIncomplete" | "loadFailed" | null>(null);
  if (bannerClosed !== null && bannerClosed !== loadError) setBannerClosed(null);
  // Whose library is on screen: the account id of the last run whose pack read
  // was answered, and `null` while none has been. A re-read that starts over a
  // drawn library (the same-day return, the morning) and comes back failed or
  // short keeps what is drawn, see `keepPacks` in the loader. Every write of
  // "loadFailed" leaves this `null`, and Retry is only offered under that
  // verdict, so a Retry never runs as a re-read over a kept library.
  const libraryOf = useRef<string | null>(null);
  // Whether today's queue could be counted at all: the packs and the schedule
  // rows, both, in full. Its own state rather than a reading of `loadError`,
  // because that banner has a ✕ on it — closing a warning is not learning
  // anything, and the ring must not come back on when it is dismissed.
  //
  // Starts true rather than `null`-and-unknown because nothing reads it before
  // the load lands — the hero it gates is behind `loading` — and because the
  // `?mock` preview below sets its packs and its progress directly and never
  // reaches the read this is written from. Every path through the real loader
  // writes it: the success below and the `catch` at the end.
  const [queueWhole, setQueueWhole] = useState(true);
  // Bumped by the Retry below, and read by the loader's dependency list, so a
  // student whose library didn't arrive has something to press other than the
  // browser's reload button. Same shape as app/pack/[id] and the three screens
  // in tests/failed-read-study.test.ts.
  const [reloadKey, setReloadKey] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  // A new account's library, and until it held a pack this screen wrote
  // nothing: the trail ended at `complete_registration`. Only once the real
  // read has put an account id here — the `?mock` preview sets "mock", which
  // is no account at all.
  useFunnelOnce("page_view", userId !== null && userId !== "mock", {
    locale,
    userId: userId ?? undefined,
    refusalCode: "app_dashboard",
  });
  // The ratings and study days a review done offline couldn't send, sent the
  // moment the student is back here online — the place they land after closing
  // the tab on the train (lib/rating-outbox.ts). Not for the `?mock` preview.
  useOutboxFlush(supabase, userId === "mock" ? null : userId);
  const [hoveredExam, setHoveredExam] = useState<number | null>(null);
  const [sharedPacks, setSharedPacks] = useState<SharedPack[]>([]);
  const [streak, setStreak] = useState<number | null>(0);
  const [firstName, setFirstName] = useState<string>("");
  const [reviewedToday, setReviewedToday] = useState(0);
  const [confetti, setConfetti] = useState(false);
  const [milestone, setMilestone] = useState<number | null>(null);
  // The account whose last read landed whole, and null from the moment a run
  // starts writing until it has said so. It is what the badge claim below
  // waits on: lib/badge-seen.ts writes down everything lit on its first call
  // and says nothing, so a first call made over a read that stopped short
  // would write down a prefix and the next whole read would announce the rest
  // of an old account's badges as new.
  const [wholeReadFor, setWholeReadFor] = useState<string | null>(null);
  // The badge this visit found newly earned, and whose it is.
  const [badgeMoment, setBadgeMoment] = useState<{ user: string; id: string } | null>(null);
  // The account and the lit badges the question below was last asked for, so
  // the row kept for an answer is given back once the answer is in.
  const [badgeAsked, setBadgeAsked] = useState<string | null>(null);
  const badgeStrip = useRef<HTMLDivElement | null>(null);
  // `null` until the read comes back, and again if it comes back short — the
  // starting value is "nobody has looked", which is what the calendar has to
  // draw before it can honestly draw anything else.
  const [datesRead, setStudiedDates] = useState<Set<string> | null>(null);
  // What a review done offline is still waiting to send, counted as done.
  //
  // The loader's reads leave before the account id that starts the flush is
  // known, so after a review in a tunnel they came back with the streak short
  // of the day and every rated card still due, and the screen stayed that way
  // until a reload. The rating was given and the day was studied, whatever the
  // table says yet, so the box is laid over what the loader read from the two
  // tables a flush writes: the progress rows, the days, and the streak counted
  // from the days (lib/rating-outbox.ts has all three). No request, so an
  // empty box costs nothing and nothing is read a second time; every read on
  // this screen is still the loader's.
  //
  // The box is read once, in the render that first knows the account, which
  // is before the flush's effect can empty it. Laid over rows the flush has
  // already written, it says what they say.
  const outboxUser = userId === "mock" ? null : userId;
  const queued = useMemo(() => (outboxUser ? readOutbox(outboxUser) : null), [outboxUser]);
  const cardProgress = useMemo(
    () => (queued && Object.keys(queued.ratings).length > 0
      ? withQueuedRatings(progressRead, queued) as CardProgress[]
      : progressRead),
    [progressRead, queued],
  );
  const studiedDates = useMemo(
    () => (queued ? withQueuedDays(datesRead, queued) : datesRead),
    [datesRead, queued],
  );
  // The streak is the loader's own state, set in the same turn as the days,
  // so the queued day is counted into it each time the days are read (the
  // first load, Retry, the reload at midnight), in a turn of its own because
  // an effect's body may not set state. Counting twice gives the same number,
  // and an unknown streak (`null`) stays unknown.
  useEffect(() => {
    if (!queued || queued.days.length === 0 || datesRead === null) return;
    queueMicrotask(() => setStreak((read) => streakWithQueuedDays(read, datesRead, queued)));
  }, [queued, datesRead]);
  // The longest run of days ever studied in a row, for the badges and nothing
  // else. From the days this screen already holds (the loader's one read of
  // `study_sessions`, with a day still waiting in the offline box laid over
  // it), so nothing is read for it. `studiedDates` is null until that read
  // lands in full, and an unknown calendar unlocks nothing.
  const bestStreak = useMemo(
    () => (studiedDates ? bestStreakFromDays([...studiedDates]) : 0),
    [studiedDates],
  );
  // How many packs this student has, which is not `packs.length`.
  //
  // `packs` is an empty array before the read runs, and an empty array again
  // after a read that failed — so the "{count} total" beside the heading was
  // counting a library the screen had never seen. It printed "0 total" over
  // six skeleton cards on every visit, and then went on printing it beside the
  // panel that says the library could not be loaded: a student with forty
  // packs was told the app had lost them and that they had none, in the same
  // row, by the same screen. A truncated read is the quieter half of it — the
  // rows in hand are a prefix, and a prefix counted is a smaller library
  // reported as the whole one.
  //
  // So `null` is the starting value and the answer to any read that did not
  // land in full, exactly as it is for `streak` and `studiedDates` above: a
  // total nobody has counted is not zero.
  const [packTotal, setPackTotal] = useState<number | null>(null);
  // The plan and the address, for the upgrade nudge and nothing else. The
  // home screen has asked at three packs for as long as the nudge has
  // existed and this screen never did, though it is the one a student with a
  // library opens most. `null` until the profile read answers and `null`
  // again after one that failed: the nudge's guard is `plan === "free"`, and
  // an account whose plan did not arrive is an unread one, not a free one —
  // lib/upgrade-nudge.ts says why the positive test is the only safe one.
  const [plan, setPlan] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  // Somebody who pays in the checkout tab and comes back to this one: the
  // nudge goes away, instead of asking a subscriber to subscribe.
  // Through useCheckoutPlanRefresh, so the hook's own first read — which can
  // beat this page's — is not taken for the purchase while `plan` is null.
  useCheckoutPlanRefresh(userId, plan, setPlan);

  useEffect(() => {
    // This effect ran once per mount until the Retry below gave it a dep, and a
    // dep is a second run that does not stop the first. The student pressing
    // Retry is by definition the one whose first attempt is failing slowly, so
    // the abandoned run is the one that lands last: its `catch` would put the
    // banner back over a dashboard that had already loaded. The flag is cleared
    // in the teardown React runs before the next run — see
    // tests/stale-effect.test.ts, which is where the rest of this reasoning is.
    let alive = true;
    // Dev-only design preview: /dashboard?mock renders this screen with sample
    // data and no account. It is the screen the app opens on and the one most
    // of the app's counting is printed on — the due badges, the two rating
    // stats, a readiness bar per pack, the level, the goal ring, the calendar
    // — and until this it was the one screen none of that could be looked at
    // on without an account and a library behind it. `process.env` is inlined
    // at build time, so this whole branch is gone from production.
    //
    // The numbers are chosen to be distinct and to add up, so they can be read
    // off against each other: pack 1 is 20 cards, 8 rated easy, 4 medium and 3
    // hard, which is a 50% bar, 7 due today and 5 never seen.
    if (process.env.NODE_ENV === "development" &&
        typeof window !== "undefined" && new URLSearchParams(window.location.search).has("mock")) {
      /* eslint-disable react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds */
      const inDays = (n: number) => localDateKey(new Date(Date.now() + n * 86_400_000));
      const deck = (id: number, n: number) =>
        Array.from({ length: n }, (_, i) => ({ question: `Q${id}.${i + 1}`, answer: `A${id}.${i + 1}` }));
      const ratings = (packId: number, from: number, count: number, ease: Ease, next: string) =>
        Array.from({ length: count }, (_, i) => ({
          pack_id: packId, card_index: from + i, ease, next_review: next,
        }));
      setUserId("mock");
      setFirstName("Brandon");
      setPacks([
        { id: 1, title: "Organic Chemistry — Ch. 4 Substitution", created_at: inDays(-9), flashcards: deck(1, 20) },
        { id: 2, title: "Cell Biology — Mitosis and Meiosis", created_at: inDays(-4), flashcards: deck(2, 12) },
        { id: 3, title: "Spanish — Irregular Preterites", created_at: inDays(-1), flashcards: deck(3, 8) },
      ]);
      setPackTotal(3);
      // One exam close enough to be urgent and one further out, so both of the
      // pill's states are on screen at the same time to be compared.
      setExamDates([
        { pack_id: 1, exam_date: inDays(2) },
        { pack_id: 2, exam_date: inDays(21) },
      ]);
      setCardProgress([
        ...ratings(1, 0, 8, "easy", inDays(6)),
        ...ratings(1, 8, 4, "medium", inDays(0)),
        ...ratings(1, 12, 3, "hard", inDays(0)),
        ...ratings(2, 0, 1, "medium", inDays(0)),
        ...ratings(2, 1, 1, "hard", inDays(0)),
      ]);
      setStreak(12);
      setReviewedToday(4);
      const studied = new Set<string>();
      for (let i = 0; i < 84; i++) {
        if (i < 3 || (i * 7) % 10 < 6) studied.add(inDays(-i));
      }
      setStudiedDates(studied);
      setLoading(false);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }

    async function loadAll() {
      // Everything the screen is drawn from, for one student. None of it waits
      // on anything but that student's id. The five answers keep their names on
      // the way out, so each read is still followed to the check of whether it
      // landed in full (tests/failed-read-study.test.ts).
      const readAll = async (uid: string) => {
        const [packsRes, examRes, progressRes, profileRes, sessionsRes] = await Promise.all([
          // Everything this student can study — the packs they made and the ones
          // they joined, in one read, tagged so the screen can still tell them
          // apart. See lib/study-packs.ts for why they arrive together: every
          // number on this page is a join between `card_progress` and a pack, and
          // the progress read below has never been filtered to owned packs.
          //
          // Only the columns this page reads: select("*") also ships study_guide
          // and key_concepts — the two biggest fields on the row — for every pack,
          // on a screen that never renders either. Paged as well: readiness, the
          // card totals and the review button all count over this list, and
          // PostgREST stops at 1000 rows in silence.
          readStudyPacks(supabase, uid),
          // Same reason as the packs read above: the countdown needs the date
          // and the pack it belongs to, which is the whole ExamDate type. Paged
          // for the same reason too — one exam date per pack, and the library
          // above it is already a list this screen expects to run past a thousand.
          fetchAllRows<ExamDate>(() =>
            supabase.from("exam_dates").select("pack_id, exam_date").eq("user_id", uid), "id",
          ),
          // Paged: PostgREST caps a select at 1000 rows silently, and a student
          // with about seventeen full packs is already past that. The cut-off
          // rows read as "never studied", so every readiness bar under them was
          // low — worst for the heaviest users, who are the paying ones.
          // Read as the raw row and narrowed below: `ease` is a text column with
          // no constraint on it, so the generic would be an assertion rather than
          // a fact, and every count and colour downstream rests on it.
          fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>(() =>
            supabase.from("card_progress")
              .select("pack_id, card_index, ease, next_review")
              .eq("user_id", uid), "id",
          ),
          // Through readProfile: not .single(), which answers PGRST116 for "more
          // than one row" exactly as it does for "no rows" — a duplicate profile
          // made the greeting fall back to the email local-part — and not a bare
          // read either, which takes whichever of the duplicates came back first.
          // `plan` is not asked for here: readProfile appends it to the columns
          // itself, because it is what duplicate rows are ranked by — and the
          // upgrade nudge below reads it off the same row, at no extra trip.
          readProfile<{ username?: string | null; plan?: string }>(supabase, uid, "username"),
          fetchAllRows<{ studied_at: string }>(() =>
            supabase.from("study_sessions").select("studied_at").eq("user_id", uid), "id",
          ),
        ]);
        return { packsRes, examRes, progressRes, profileRes, sessionsRes };
      };
      // Started now, beside the session check below, not after it. The five
      // reads used to wait for GET /auth/v1/user to come back before the first
      // of them left: one whole round trip in a row, on every open of this
      // screen, and 400 to 800 ms of it on a slow link. They need only the
      // student's id, and the stored session has that without a request (see
      // lib/pack-load.ts, which does the same for the pack page).
      //
      // What they bring back is not used until getUser has named the same id.
      // On any other answer (signed out, an outage, another account) the
      // rows are dropped unread, and a failure among them is swallowed by
      // `speculate` instead of surfacing as an unhandled rejection. RLS decides
      // what each read may see either way, so this moves when the rows arrive
      // and never which rows a student can get. With no stored id nothing
      // starts here, and the reads run after getUser exactly as before.
      const reads = speculate(storedUserId(supabase), readAll);
      // Through sharedGetUser, not the client's own getUser: the language
      // provider mounts in the same commit and asks the same question with the
      // same token, so a hard load of /dashboard sends one GET /auth/v1/user
      // where it sent two. A Home tap from /pack is spared its request only
      // within SHARED_USER_KEEP_MS (10 s) of the pack page's answer; a student
      // who studied first gets a fresh check, as before, and that is on
      // purpose: getUser is the one read that notices a session revoked on
      // the server, and a kept answer must not hide that for longer. A failed
      // answer is never kept, so the signed-out and outage branches below see
      // exactly what getUser returned.
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      if (!userData.user) {
        // Used to return with `loading` still true, so a session read that
        // failed left the dashboard spinning forever with no way out. The
        // signed-out case is handled by the redirect in the layout; this is
        // the failure case, and it needs to say something. Telling the two
        // apart is isSessionOutage's whole job — this screen was where the
        // distinction was first worked out, and now nine others share it.
        if (isSessionOutage(userError)) {
          console.error("[dashboard] couldn't read the session:", userError);
          // Over a library already drawn the screen is not replaced, so it
          // is the banner that speaks, and it says what is true: the screen
          // may be behind. "loadFailed" stays the word for nothing arriving.
          if (libraryOf.current) setLoadError("loadIncomplete");
          else setLoadError("loadFailed");
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      // The reads started above when the stored session named this same
      // student; started here, as they always were, when it named nobody or
      // somebody else.
      const { packsRes, examRes, progressRes, profileRes, sessionsRes } = await reads(userData.user.id);
      if (!alive) return;

      // A signup that left /onboarding's first screen — Back, a closed tab, a
      // confirmation opened on another device — is signed in, so /auth sends
      // it here, and here used to greet it by the front of its email address
      // over an empty library: no name, no `complete_registration` for the
      // advert that paid for it, and none of the second screen's offers. Sent
      // back instead, off the two reads already in hand and only when both
      // landed whole — see lib/needs-onboarding.ts. Before the library is set
      // and without clearing `loading`: the skeleton stays up until the other
      // screen takes over, so the empty library is never drawn for an account
      // that is not staying. `replace`, so Back from there is not this again.
      if (needsOnboarding({
        profileOk: !profileRes.error,
        username: profileRes.row?.username,
        packsOk: packsRes.complete && !packsRes.error,
        packCount: packsRes.rows.length,
      })) {
        router.replace(ONBOARDING_PATH);
        return;
      }

      // Split here, once, rather than filtered again at each of the places that
      // means one or the other. The library grid, the XP total and the
      // achievement counts are claims about what this student has made — a pack
      // somebody shared belongs in neither — and the two lists render as
      // different things further down, one of them without a Delete button.
      //
      // This run is a re-read when this same student's library is already on
      // screen. Then a read that failed or stopped short has nothing better
      // than what is drawn: `owned` is empty or a prefix, and writing it took
      // three packs off the screen and put the LoadFailed panel in their
      // place after one dropped request on a train. So each of the three
      // lists is replaced only by a read that landed whole, and kept
      // otherwise; the banner says the screen may be behind. A first load, a
      // Retry and another account have nothing to keep and write as before.
      const kept = libraryOf.current === userData.user.id;
      // Nothing is whole while it is being written: a throw below leaves this
      // standing, and the run's last line is the only one that names a student.
      setWholeReadFor(null);
      const keepPacks = kept && (!!packsRes.error || !packsRes.complete);
      const keepProgress = kept && (!!progressRes.error || !progressRes.complete);
      const keepExams = kept && (!!examRes.error || !examRes.complete);
      const owned = packsRes.rows.filter((r) => !packsRes.sharedIds.has(r.id));
      if (!keepPacks) {
        setPacks(coerceStoredPacks(owned));
        setSharedPacks(packsRes.rows.filter((r) => packsRes.sharedIds.has(r.id)));
        // The total only becomes a number here, and only for a read that landed
        // in full. `complete` is false when a page stopped short and `error` is
        // set when the read never landed at all; either one leaves `owned` a
        // prefix, and the header is the one place on this screen that speaks for
        // the whole library rather than for the cards it happens to be holding.
        setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);
        libraryOf.current = packsRes.error ? null : userData.user.id;
      }
      // The ring's denominator is counted from these two lists together, so it
      // is known exactly when both of them are whole. A prefix of either is a
      // shorter queue than the student has, and the shorter it gets the more
      // finished the day looks — see `dailyGoal` and the ring below.
      //
      // With either list kept, the answer already held is the one about what
      // is on screen: a whole list beside a kept one is as whole as it was.
      if (!keepPacks && !keepProgress) {
        setQueueWhole(packsRes.complete && !packsRes.error && progressRes.complete && !progressRes.error);
      }
      if (!keepExams) setExamDates(examRes.rows);
      if (!keepProgress) setCardProgress(progressRes.rows.map((row) => ({ ...row, ease: toEase(row.ease) })));
      // From the rows already in hand. `getStreak` used to run here as a
      // seventh promise, reading `study_sessions` a second time — the same table
      // this screen pages two lines up — and it read it unpaged, so it was also
      // the last read in the app still sitting under PostgREST's silent cap.
      //
      // Deriving it here buys the honesty as well as the round trip. A prefix of
      // the days is not a shorter streak, it is an unknown one, so a truncated
      // read has to say so rather than count what arrived; and now that the
      // streak comes from `sessionsRes`, the check below already covers it.
      const streakVal = sessionsRes.complete
        ? streakFromDays(sessionsRes.rows.map((s) => dayKey(s.studied_at)))
        : null;
      setStreak(streakVal);
      // supabase-js reports failure in `error` rather than by throwing, and
      // every one of these reads can fail on its own. A truncated progress read
      // would render every readiness bar too low, a failed exam read would drop
      // the countdowns, and a failed members read would hide packs shared with
      // this student — all silently, all indistinguishable from having none.
      // A truncated pack read belongs here rather than below: the library did
      // arrive, just not all of it, and every number on the screen is then
      // counted over a slice.
      //
      // Said once per run, and for a read that worked too. The run used to
      // write the banner only when it had something to complain of, so whoever
      // started a re-read had to clear the last one first, and a read that
      // failed again took the banner down and put it back: on a bad
      // connection, a blink (and an alert read out again) at every return to
      // the tab. Now the run's own verdict is the one write. A read that
      // worked clears a banner left standing, and one that failed the same way
      // hands React the value it already holds, which is no render at all.
      let verdict: "loadIncomplete" | "loadFailed" | null = null;
      if (!packsRes.complete || !progressRes.complete || !sessionsRes.complete
          || examRes.error || !examRes.complete) {
        console.error("[dashboard] part of the dashboard didn't load:",
          packsRes.error ?? progressRes.error ?? sessionsRes.error ?? examRes.error);
        verdict = "loadIncomplete";
      }
      // Checked last because it outranks the above: an empty `packs` is the
      // "create your first pack" screen, shown to a student whose library is
      // perfectly intact and simply didn't arrive.
      if (packsRes.error) {
        console.error("[dashboard] couldn't load the packs:", packsRes.error);
        // A kept library is on screen and intact, so the panel that stands in
        // for one is never asked for: the banner, over the packs.
        if (keepPacks) verdict = "loadIncomplete";
        else verdict = "loadFailed";
      }
      setLoadError(verdict);
      const uname = profileRes.row?.username || userData.user.email?.split("@")[0] || "";
      setFirstName(uname.charAt(0).toUpperCase() + uname.slice(1));
      // Off the row the greeting just read. A profile read that failed leaves
      // the plan unknown, which is the one value the nudge stays hidden on; a
      // row with no plan on it is a free account, as /upgrade reads it.
      setPlan(profileRes.error ? null : (profileRes.row?.plan ?? "free"));
      setUserEmail(userData.user.email ?? null);

      // Study activity calendar
      // Read the way the streak above reads the same rows — StudyHeatmap
      // looks each cell up by a bare YYYY-MM-DD key, so anything longer is
      // a day the calendar can never find.
      // Answered exactly as the streak above answers, off the same `complete`:
      // a prefix of the days is not a shorter history, and drawing it as one
      // tells a student with months behind them that they have never started.
      setStudiedDates(sessionsRes.complete
        ? new Set(sessionsRes.rows.map((s) => dayKey(s.studied_at)))
        : null);

      // Daily progress + milestone celebration
      // `userData.user.id` rather than the `userId` state: the state is set
      // in this same pass and a stale read here would count the day against
      // nobody. Both are the same account.
      const me = userData.user.id;
      setReviewedToday(getReviewedToday(me));
      if (streakVal && STREAK_MILESTONES.includes(streakVal) && claimMilestoneOnce(me, streakVal)) {
        setMilestone(streakVal);
        setConfetti(true);
      }
      // Badges are claimed from the render these writes produce (the effect
      // under `achStats`), and only when every read above landed whole.
      setWholeReadFor(verdict === null ? me : null);

      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    loadAll().catch((e) => {
      console.error("[dashboard] couldn't load the dashboard:", e);
      if (!alive) return;
      // Whatever was half written is not a library to keep on the next read.
      libraryOf.current = null;
      setLoadError("loadFailed");
      // A throw partway through the writes above leaves the library set and the
      // schedule empty, which is the one arrangement that fills the ring.
      setQueueWhole(false);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey, router]);

  // Coming back from a pack lands where the student left (lib/dashboard-scroll.ts).
  //
  // The press: one listener on the document rather than an onClick on every
  // Link, so the library rows, the "Shared with me" rows and the hero's pack
  // link are all covered and none of their markup has to know. A click is
  // what a tap, a mouse and Enter on a focused link all end in. One with a
  // modifier key or another mouse button opens a new tab and leaves this one
  // where it is, so it buys no return.
  useEffect(() => {
    if (!userId) return;
    const rememberPackPress = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      const packId = packOfHref(link?.getAttribute("href"));
      if (!link || !packId) return;
      // The row is only worth finding again when the press was on a row, and
      // where it sat in the window is what the return puts back.
      const row = link.closest(".rows") ? link.closest(".rows > *") ?? link : null;
      rememberDashboardScroll(userId, {
        packId: row ? packId : null,
        y: window.scrollY,
        rowTop: row ? row.getBoundingClientRect().top : null,
      });
    };
    document.addEventListener("click", rememberPackPress);
    return () => document.removeEventListener("click", rememberPackPress);
  }, [userId]);

  // The return: in a layout effect, so the library is never painted at the
  // top and then moved. `loading` going false is the commit the rows arrive
  // in, and the account is in state by then (it is set earlier in the same
  // load). The marker is taken, not read, so this happens once per press.
  //
  // Then it is held for a second, a frame at a time. Two things move the page
  // after the first scroll and neither is the student: on Back the browser is
  // still gliding toward the offset it tried to restore on the loading screen
  // (the page scrolls smoothly, and a glide in flight adds its next step on
  // top of an instant scroll: measured 15 to 56 px past the row), and the
  // panels above the library can arrive a commit later, which moves every row
  // in a browser that does not anchor its scroll. The first touch, wheel or
  // key ends the hold: from there the page is the student's.
  useLayoutEffect(() => {
    if (loading || !userId) return;
    const left = consumeDashboardScroll(userId);
    if (!left) return;
    const land = () => {
      const link = left.packId
        ? [...document.querySelectorAll<HTMLElement>(".rows a")].find((a) => packOfHref(a.getAttribute("href")) === left.packId)
        : undefined;
      const box = (link?.closest<HTMLElement>(".rows > *") ?? link)?.getBoundingClientRect();
      const top = landingTop({
        y: left.y,
        rowTop: left.rowTop,
        maxScroll: document.documentElement.scrollHeight - window.innerHeight,
        viewport: window.innerHeight,
        row: box ? { top: box.top + window.scrollY, height: box.height } : null,
      });
      if (Math.abs(top - window.scrollY) > 1) window.scrollTo(0, top);
    };
    // A return is a jump, not a glide: 4,000 px of library sliding past is
    // movement nobody asked for, and a frame-by-frame hold cannot aim at a
    // page that is still gliding. The stylesheet makes the page scroll
    // smoothly, so the root's own behaviour is pinned for the hold and given
    // back when it ends.
    const root = document.documentElement;
    const smooth = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    const HANDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const hand of HANDS) window.removeEventListener(hand, stop, true);
      root.style.scrollBehavior = smooth;
    };
    const until = performance.now() + DASHBOARD_RETURN_SETTLE_MS;
    const hold = () => {
      // A browser that will not scroll leaves the page where it opened.
      try { land(); } catch { stop(); return; }
      if (performance.now() < until) frame = requestAnimationFrame(hold);
      else stop();
    };
    for (const hand of HANDS) window.addEventListener(hand, stop, { capture: true, passive: true });
    hold();
    return stop;
  }, [loading, userId]);

  // The skeleton comes back with it: the second attempt is a load like the
  // first one, and leaving the failed screen up underneath a spinner-less
  // pause is how a Retry comes to look like a button that does nothing.
  const retry = () => {
    setLoadError(null);
    setLoading(true);
    // Back to not knowing, in the same breath as starting the read again. A
    // total left over from the attempt that failed is the screen answering the
    // second read with the first one's conclusion — the same mistake
    // tests/library-not-yet-read.test.ts makes about the empty state, and the
    // reason both have to be put back at the button rather than in the effect.
    setPackTotal(null);
    setReloadKey((k) => k + 1);
  };
  // A tab or installed app left open overnight comes back to the front on
  // last night's reads: "Nothing due right now" over a morning's queue. The
  // loader runs again with no skeleton: the library on screen is still the
  // student's and only the schedule is a day old, so neither the spinner nor
  // Retry's `packTotal` reset is wanted. Last night's "couldn't load" banner
  // is cleared, as Retry clears it, or it stays over a morning read that
  // worked; a morning read that fails sets it again. Except when last night's
  // pack read failed outright: then no library is on screen, only the
  // LoadFailed panel, and clearing the error without the skeleton draws
  // "Let's build your first pack" over an intact library until the read
  // lands. That one is a Retry. See lib/use-new-day.ts.
  //
  // The hook's second trigger, the page back the same day after half a minute
  // or more away, has a callback of its own, and it starts the read and does
  // nothing else. A queue cleared on another device left "14 cards ready for
  // review" on this screen until a reload, so the read is wanted. But a
  // student on a bad connection goes between this tab and their notes all
  // evening, and through the morning's callback each return took the
  // "couldn't load" banner down and put it back, and a library that had never
  // arrived drew its skeleton again every time. So whatever the last read left
  // on screen stays exactly as it is while this one is out. That includes the
  // LoadFailed panel, and it is why the empty-library hero cannot be drawn
  // here: the error that panel is gated on is not touched. The loader's one
  // `setLoadError` at the end of its run is what changes the screen: to no
  // banner when the read worked, and to the value already held, which is no
  // render, when it failed the same way.
  useNewDay(() => {
    // `studyPacks`, the gate's own list, is declared further down.
    if (loadError === "loadFailed" && packs.length === 0 && sharedPacks.length === 0) {
      retry();
      return;
    }
    setLoadError(null);
    setReloadKey((k) => k + 1);
  }, () => {
    setReloadKey((k) => k + 1);
  });

  // Derived, not stored. Mirroring this into state meant every keystroke
  // rendered the old list once before the effect corrected it.
  const filtered = useMemo(() => matchingPacks(packs, search), [search, packs]);

  // The same box, over the other half of the library.
  //
  // There is one search field on this screen and it sits above both grids, so
  // it is a claim about both. It only ever filtered the owned one. A student
  // with three packs of their own and a class group's five typed "bio" and the
  // owned grid emptied, "No packs match "bio"" appeared, and three
  // inches below it the Shared-with-me grid went on listing Biology 101
  // unfiltered — the screen naming a pack it had just said it could not
  // find. And a student whose whole library is shared had a search box that did
  // nothing at all no matter what they typed into it: `packs` is empty for
  // them forever, so the only list the box could reach was one they will never
  // have. A control that cannot act on what is in front of it is a claim the
  // screen cannot keep.
  const sharedFiltered = useMemo(() => matchingPacks(sharedPacks, search), [search, sharedPacks]);

  async function saveExamDate(packId: number) {
    if (!userId) return;
    // The token this attempt answers with. `submitEditor` returns the state
    // untouched when there is nothing to save, and mints a fresh token
    // otherwise — so every answer below can be checked against what is on
    // screen when it lands, instead of being applied to whatever is there.
    const sent = submitEditor(examEditor);
    if (sent === examEditor) return;
    setExamEditor(sent);
    // The error was discarded, so the countdown appeared on the card and then
    // vanished on the next load — and the exam-reminder cron never knew about
    // the date at all. Check-then-insert was the other half of that: two rows
    // for one pack make the pack page's .single() read fail exactly as it does
    // for no rows, so the date reads back as never set.
    const { error } = await storeExamDate(supabase, userId, packId, sent.date);
    if (error) {
      setExamEditor((s) => refuseSave(s, sent.attempt));
      return;
    }
    setExamDates((prev) => {
      const f = prev.filter((e) => e.pack_id !== packId);
      return [...f, { pack_id: packId, exam_date: sent.date }];
    });
    setExamEditor((s) => acceptSave(s, sent.attempt));
  }

  function getExamForPack(packId: number) {
    return examDates.find((e) => e.pack_id === packId);
  }

  const today = localDateKey();

  // Everything this student studies, which is not the same list as everything
  // they own. Two of the numbers below are about a screen somewhere else —
  // /review's session and /weak-spots' list — and both of those work across
  // shared packs, so counting them here over the owned library alone put a
  // smaller number on the button than the screen it opens holds. The rest of
  // this page is about the library, and stays on `packs`.
  const studyPacks = useMemo(
    () => [...packs, ...coerceStoredPacks(sharedPacks)],
    [packs, sharedPacks],
  );

  // The badge on a pack card: cards of that pack the review would offer today.
  // It used to count `card_progress` rows instead, which is the same number
  // only while the table holds exactly one row per card and every card it
  // points at is still there to ask — see `dueCardsByPack`. One pass over the
  // rows here, rather than a filter over all of them per pack per render.
  const dueByPack = dueCardsByPack(packs, cardProgress, today);
  const getDueCount = (packId: number) => dueByPack.get(packId)?.length ?? 0;

  // What the pack list below is holding, which is the sum of the badges on it.
  // The pill in that list's header used to print `totalDue` — the size of the
  // daily review, twenty never-seen cards included — so it said "29 cards due
  // today" over three packs whose own badges added up to nine. Both numbers
  // are right about something; only one of them is about the list it heads.
  const packsDue = flattenCards(dueByPack).length;

  // How many cards the daily review will actually offer — everything due plus
  // the never-seen cards it introduces. This used to be the sum of the badges
  // above, which counts only cards that already have a schedule: a student
  // whose whole library was still unopened saw "you're all caught up" and was
  // offered "upload a new pack" instead of a link to the review at all.
  // Deliberately not the sum of the badges — new cards are capped per session,
  // and it's the number on the button that has to match what the button opens.
  //
  // Over `studyPacks`, not `packs`: this is the number on the button that opens
  // /review, and /review offers shared packs too. `packsDue` above is over the
  // owned list on purpose — it heads that list — and these two being counted
  // differently is the point rather than an oversight.
  //
  // And built from what this screen knows about its own read, because that is
  // the other half of "the number has to match what the button opens". The
  // never-seen cards are the half of this count that comes from an *absence* of
  // `card_progress` rows, and after a read that stopped partway an absent row
  // means nothing at all — /review is told so and deals none of them. Left to
  // its default here, the builder read the prefix as the whole history: the
  // button said "Daily review (29)" and opened a session of nine, on the run
  // where the banner above was already admitting the schedule hadn't all
  // arrived. `queueWhole` is the same fact the ring below stands down for.
  const totalDue = buildReviewQueue(studyPacks, cardProgress, today,
    { progressComplete: queueWhole }).length;

  // The day to come back on, when today holds nothing: the soonest card across
  // everything this student studies, from the rows already in hand. Null with
  // cards on the button, with a schedule that did not all arrive, and for a
  // library with nothing scheduled — see lib/dashboard-return.ts.
  const comeBack = dashboardComeBack(studyPacks, cardProgress, today, { totalDue, queueWhole });

  // Gamification — XP from total flashcards, level + progress. Slots, removed
  // ones included: XP was earned when the card was made, and Remove takes
  // nothing earned back (the note above `libraryCards` says the same of badges).
  const totalCards = packs.reduce((sum, p) => sum + p.flashcards.length, 0);
  const xp = xpFromCards(totalCards);
  // One call for the standing and one for the name, the same two every screen
  // that draws a level now makes. This screen had the arithmetic right and its
  // own spelling of the name; /profile had a different spelling and the
  // arithmetic wrong, and the signed-in home had no spelling at all.
  const level = levelStanding(xp);

  // Every card this account has rated, by rating and then by pack. Three passes
  // over the rows for the whole screen, and the one place that decides what a
  // progress row is worth — see `ratedCardsByPack`.
  const easyByPack = ratedCardsByPack(packs, cardProgress, "easy");
  const mediumByPack = ratedCardsByPack(packs, cardProgress, "medium");
  // Over `studyPacks`, unlike the two above it. This one is only read as
  // `weakCount`, which is the number on the "Practice N weak spots" button, and
  // /weak-spots lists a student's hard-rated cards across everything they
  // study. The easy and medium maps stay on the owned list because what they
  // feed is per-pack readiness, drawn on the owned pack cards.
  const hardByPack = ratedCardsByPack(studyPacks, cardProgress, "hard");

  // Cards mastered (rated easy) for a sense of accomplishment, and cards rated
  // hard — the Mistake Journal. Both were `cardProgress.filter(...).length`,
  // which counts rows: a card with two rows twice, a card that has since been
  // blanked or had its pack deleted at all. That put a number on the weak-spot
  // button that /weak-spots then disagreed with, and let a duplicate row unlock
  // a "25 cards mastered" badge over 24 cards.
  const masteredCount = flattenCards(easyByPack).length;
  const weakCount = flattenCards(hardByPack).length;

  // The three numbers the hero's strip prints, over everything this student
  // studies rather than everything they made. The hero is about today's study
  // and its ring, its goal line and its button are all counted that way; the
  // strip underneath was the one part still counting the owned library, so a
  // student working entirely out of packs somebody shared with them read
  // "Packs 0 · Total cards 0 · Mastered 0" directly above a list of three
  // packs and a review button offering forty cards.
  //
  // The achievement inputs above stay owned-only on purpose. A badge is for
  // building a library, `sharedJoined` is the axis that credits joining one,
  // and a badge already unlocked cannot be taken back — so nothing here moves
  // XP, the level or the strip of badges.
  //
  // `cardsLeft`, not the length of the list: a removed card is an emptied slot
  // that stays in the list (lib/pack-edit.ts), and it is not a card to study.
  const libraryCards = studyPacks.reduce((sum, p) => sum + cardsLeft(p.flashcards), 0);
  const libraryMastered = flattenCards(ratedCardsByPack(studyPacks, cardProgress, "easy")).length;

  // The readiness bar under a pack, beside its exam countdown — the number a
  // student reads to decide whether to keep studying. Easy and medium were
  // counted as rows and divided by a card count, so anything that makes a row
  // stop being a card raised it: a duplicate row, a row past the end of a deck
  // that was regenerated shorter, a row for a card since edited blank. Enough
  // of them and the numerator passes the denominator, and `getReadinessScore`
  // clamps — so the bar read "100%" over a deck the student half knows.
  //
  // The denominator drifted the other way once a card could be removed: the
  // numerator already passes over an emptied slot, the length of the list does
  // not, so a deck with one card removed and every other card rated easy
  // stopped short of 100% the week of its exam. `cardsLeft` is the count the
  // pack page prints.
  const getReadiness = (pack: Pack) =>
    getReadinessScore(
      cardsLeft(pack.flashcards),
      easyByPack.get(pack.id)?.length ?? 0,
      mediumByPack.get(pack.id)?.length ?? 0
    );

  // First pack with cards due today (for the "Study now" CTA target). Owned,
  // matching the badges `getDueCount` draws — the CTA points at a pack card on
  // this screen, and the shared ones are further down in a list of their own.
  const nextDuePack = packs.find((p) => getDueCount(p.id) > 0);

  // Daily goal — clearing today's due queue. Ring fills as you review.
  //
  // What is scheduled, not what the session offers. This read `totalDue`, which
  // carries twenty never-seen cards that come back the moment they're cleared:
  // a student who did the twenty they were shown watched the target go from 20
  // to 40 and the ring stop at half, and because `dailyGoal` treats a queue with
  // anything left in it as a day not finished, one unopened card anywhere in the
  // library held the celebration shut. `dailyGoal`'s own note is about the last
  // version of this — three cards due, all three reviewed, 3/10 and no tick —
  // and the number handed to it is where it came back.
  //
  // And only when there is a queue to score against. `scheduledToday` counts
  // rows, so a read that stopped short subtracts from the day's work and adds
  // to how done it looks — at the limit, a truncated schedule is nothing due,
  // which `dailyGoal` reads as a queue cleared. This screen kept drawing that:
  // a full ring, 🎉, "Daily goal smashed", next to a review button offering the
  // hundred cards it had just said were finished. `null` is the queue nobody
  // counted, and it takes the ring and the celebration with it.
  const { goal, progress: goalProgress, met: goalMet } =
    dailyGoal(reviewedToday, queueWhole ? scheduledToday(studyPacks, cardProgress, today) : null);
  // Whether today is actually on record — which is a different question from
  // whether the ring is full, and the goal line has been answering it with the
  // ring. `reviewedToday` is a localStorage counter that has never heard from
  // the database (lib/daily.ts says so in its first line), so "your streak is
  // locked in for today" was a claim about a `study_sessions` row made by
  // something that cannot see one. The row is written by `logStudySession`,
  // which can fail — and on the run where it does, this screen tells the
  // student the opposite of what tomorrow will.
  //
  // The rows are already here: `studiedDates` is the same read the calendar and
  // the streak above are drawn from, keyed by `localDateKey` at both ends. So
  // `true` is today in that set, `false` is a read that arrived without it, and
  // `null` is nobody having read it — which is not the same as no, and doesn't
  // get to warn.
  const todayOnRecord = studiedDates === null ? null : studiedDates.has(localDateKey());

  /**
   * The day the server already has and this browser never saw.
   *
   * `reviewedToday` is a localStorage counter, so it is a fact about this
   * browser and not about this student. Clear the queue on a phone in the
   * morning, open the dashboard on a laptop in the afternoon, and the largest
   * thing on the panel reads "0/10 today" under a grey target — beside a lit
   * flame counting a streak that includes today, read from `study_sessions` on
   * this same load. Two numbers about one day, from one visit, disagreeing.
   *
   * app/signed-in-home.tsx has answered this since the ring went in
   * (`dayDoneElsewhere` there), and the two signed-in screens were giving
   * opposite answers on the same afternoon. The fact that settles it was
   * already computed one line above and only ever consulted in the branch
   * where the ring is full anyway.
   *
   * Gated on `queueWhole` like the denominator above it: a schedule read that
   * stopped short looks like nothing due, and "nothing due" is half of what
   * this claims. `scheduledToday` is called a second time rather than hoisted
   * because tests/review-queue.test.ts and tests/unknown-queue-ring.test.ts
   * both assert the literal call inside `dailyGoal`, and it is a pure walk
   * over arrays already in memory.
   */
  const dayDoneElsewhere =
    todayOnRecord === true &&
    reviewedToday === 0 &&
    queueWhole &&
    scheduledToday(studyPacks, cardProgress, today) === 0;

  // Whether the library read landed in full.
  //
  // The same fact the "{n} total" pill beside the pack list already stands down
  // on: `packTotal` is a number only for a read that was complete and had no
  // error, and `null` for every other outcome including the loader's own throw.
  // `packs` and `studyPacks` are that read's rows, so everything counted over
  // them — the strip's Packs and Total cards, the XP the rung is derived from —
  // is a count of a prefix whenever this is false.
  //
  // Read off `packTotal` rather than kept as a second flag on purpose. The two
  // have to answer together or the screen contradicts itself in one column: the
  // pill vanishing while the strip four inches above it prints a number counted
  // from the same rows is precisely the state this is about.
  const libraryWhole = packTotal !== null;

  // What the upgrade nudge counts: the packs the student made, which leaves
  // out the ready-made sample as well — lib/own-pack-count.ts, the count the
  // home's nudge is given. `packTotal` is every owned row, the sample among
  // them, and a student who has only studied our deck has built nothing to be
  // asked to pay for more of. Derived rather than stored, so it is `null`
  // exactly when `packTotal` is.
  const ownPackTotal = libraryWhole ? ownPackCount(packs, NO_SHARED) : null;

  // Achievement stats (durable, derived)
  const achStats: AchievementStats = {
    packs: packs.length,
    totalCards,
    mastered: masteredCount,
    // A badge is permanent once it unlocks, so an unknown streak counts as no
    // streak rather than as a guess. Nothing here is lost by waiting for the
    // next load; a "30 day streak" badge awarded on a failed read cannot be
    // taken back.
    //
    // Permanent is also why this is not the current streak alone. It was, so
    // a student who had studied twelve days running and then missed a weekend
    // found "3 day streak" and "7 day streak" back behind padlocks. The
    // larger of the two, because the flame forgives one missed day and can be
    // the longer.
    streak: Math.max(streak ?? 0, bestStreak),
    xp,
    sharedJoined: sharedPacks.length,
  };
  const achUnlocked = unlockedCount(achStats);
  const nextBadge = nextAchievement(achStats);

  // Said once when a badge is earned (lib/badge-seen.ts). As a string so the
  // effect below runs when the set of lit badges changes and not on every
  // render that rebuilds the array.
  const unlockedKey = ACHIEVEMENTS.filter((a) => isUnlocked(a, achStats)).map((a) => a.id).join(",");
  // The strip is where the moment is drawn, so a library with no pack to draw
  // it for waits, except to write down that nothing is lit yet, which is what
  // lets the first pack's badge be said on the visit after it is made.
  const badgeStripDrawn = studyPacks.length > 0;
  const badgeAsk = wholeReadFor && !loading && loadError === null && badgeStripDrawn
    ? `${wholeReadFor}|${unlockedKey}`
    : null;
  // The line is said a beat after the row is drawn, and a line that arrives a
  // beat late in a row of its own moves the calendar and the whole library
  // down under a student who is already looking at them (and under a thumb, in
  // a webview with no scroll anchoring). So the same question is asked here,
  // without writing the answer down, in the render that first draws the row,
  // and the line's place is kept from that paint. `wholeReadFor` is null until
  // a read made in the browser has landed, so the server never asks.
  const badgePendingId = badgeAsk && wholeReadFor
    ? unseenBadges(wholeReadFor, unlockedKey === "" ? [] : unlockedKey.split(","))[0] ?? null
    : null;
  useEffect(() => {
    if (!wholeReadFor || loading || loadError !== null) return;
    if (!badgeStripDrawn && unlockedKey !== "") return;
    // A beat after the row is drawn, and the claim inside it: the status line
    // has to be in the page, empty, before its words arrive or a screen reader
    // says nothing, and a student who leaves inside the beat has been told
    // nothing, so nothing is written down and the next visit says it.
    const beat = window.setTimeout(() => {
      const fresh = claimNewBadges(wholeReadFor, unlockedKey === "" ? [] : unlockedKey.split(","));
      // Asked, whatever the answer: a place kept for a badge another tab said
      // inside the beat is given back and not left as a gap.
      setBadgeAsked(`${wholeReadFor}|${unlockedKey}`);
      // One moment, for the first. The rest are written down with it and are
      // lit in the row; five lines at once is a list, not a moment.
      if (fresh.length === 0) return;
      setBadgeMoment({ user: wholeReadFor, id: fresh[0] });
      // One celebration at a time, and the streak milestone's modal wins.
      if (milestone === null) setConfetti(true);
    }, BADGE_BEAT_MS);
    return () => window.clearTimeout(beat);
  }, [wholeReadFor, loading, loadError, badgeStripDrawn, unlockedKey, milestone]);
  const badgeNow = badgeMoment && badgeMoment.user === userId
    ? ACHIEVEMENTS.find((a) => a.id === badgeMoment.id) ?? null
    : null;
  const badgeNowId = badgeNow?.id ?? null;
  const badgeKept = badgeAsk !== null && badgeAsked !== badgeAsk && wholeReadFor === userId
    ? ACHIEVEMENTS.find((a) => a.id === badgePendingId) ?? null
    : null;
  // The row is wider than a phone and the new tile may be off its right edge.
  // The row is scrolled, never the page: `scrollIntoView` would move both.
  useEffect(() => {
    const strip = badgeStrip.current;
    if (!badgeNowId || !strip) return;
    const tile = strip.querySelector<HTMLElement>(`[data-badge="${badgeNowId}"]`);
    if (!tile) return;
    const box = strip.getBoundingClientRect();
    const at = tile.getBoundingClientRect();
    strip.scrollLeft += at.left - box.left - (box.width - at.width) / 2;
  }, [badgeNowId]);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return t("dashboard.goodMorning");
    if (h < 18) return t("dashboard.goodAfternoon");
    return t("dashboard.goodEvening");
  })();

  // The one reading of a pack's deadline on this screen. The grid is ordered on
  // it and every card's pill is drawn from it, so the queue cannot put a card at
  // the front for a deadline the pill on that same card calls over.
  function daysLeftFor(packId: number) {
    const exam = getExamForPack(packId);
    return exam ? getDaysUntilExam(exam.exam_date) : null;
  }

  const sortedFiltered = [...filtered].sort(bySoonestDeadline((pack) => daysLeftFor(pack.id)));

  // The LoadFailed panel is on screen: the library gate below, on the branch
  // that draws it. Named so the banner can stand down while it is.
  const libraryFailed = !loading && studyPacks.length === 0 && loadError === "loadFailed";

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <Confetti fire={confetti} onDone={() => setConfetti(false)} />

      {/* Not over the LoadFailed panel: that says the same thing in the page,
          with the Try again this overlay has no room for, and two alerts for
          one failure is one too many. */}
      {loadError && bannerClosed !== loadError && !libraryFailed && (
        <div role="alert" className="fixed inset-x-0 top-0 z-[80] flex items-start justify-center px-4 pt-4 safe-top">
          <div className="flex max-w-md items-start gap-3 rounded-xl px-4 py-3 text-sm" style={{
            background: "color-mix(in srgb, #F87171 14%, var(--surface))",
            border: "1px solid color-mix(in srgb, #F87171 45%, var(--surface))",
            color: "#F87171",
          }}>
            <span className="flex-1">{t(`dashboard.${loadError}`)}</span>
            {/* Full opacity. This is the only way to dismiss the banner, and
                at `opacity-70` the glyph sat at 3.25:1 on its own tint. */}
            <button onClick={() => setBannerClosed(loadError)} aria-label={t("common.close")}
              className="shrink-0 font-medium"><Icon name="x" size={16} weight={2} /></button>
          </div>
        </div>
      )}

      {milestone !== null && (
        <MilestoneModal days={milestone} onClose={() => setMilestone(null)} />
      )}

      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate font-display text-lg font-bold">Stydra</span>
        </Link>
        <Link href="/upload" className="btn-glow px-4 py-2 text-sm">
          {t("dashboard.newPack")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {/* Skeleton hero while loading */}
        {loading && (
          <div className="mb-6 rounded-xl p-5 sm:p-7 skeleton" style={{ height: 220 }}>
            <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
              <div className="h-32 w-32 rounded-full shrink-0" style={{ background: S.border }} />
              <div className="flex-1 space-y-3">
                <div className="h-3 w-32 rounded" style={{ background: S.border }} />
                <div className="h-8 w-40 rounded" style={{ background: S.border }} />
                <div className="h-3 w-3/4 rounded" style={{ background: S.border }} />
                <div className="mt-2 h-10 w-44 rounded-lg" style={{ background: S.border }} />
              </div>
              <div className="h-24 w-full rounded-lg lg:w-56" style={{ background: S.border }} />
            </div>
          </div>
        )}

        {/* ── Welcome-back hero ─────────────────────────────────── */}
        {/* Over `studyPacks`, not `packs`. This panel is the day's study — the
            ring, the goal line and the review button are all counted across
            shared packs — and it was drawn only for a student who owned at
            least one pack. A student whose whole library was shared with them
            (a class group, a friend's deck) had a real queue and no ring, no
            goal, no streak and no button to start it, on every visit forever.
            The complement below draws the "build your first pack" panel, and
            the two have to be asking the same question or they both appear. */}
        {!loading && studyPacks.length > 0 && (
          <div className="mb-6 panel p-5 sm:p-7">
            <div className="flex flex-col gap-6 lg:flex-row lg:gap-8">
              {/* Daily goal ring */}
              <div className="flex items-center gap-5 lg:flex-col lg:items-center lg:justify-center shrink-0">
                <ProgressRing progress={dayDoneElsewhere ? 100 : goalProgress} size={128} stroke={11}>
                  <Icon name={goalMet || dayDoneElsewhere ? "burst" : "target"} size={28} weight={1.6}
                    style={{ color: goalMet || dayDoneElsewhere ? S.primary : S.muted }} />
                  {/* A tick rather than "0/10". When the server has the day and
                      this browser never saw it, the fraction has no honest
                      numerator — see `dayDoneElsewhere`. Same answer as the
                      ring on app/signed-in-home.tsx, which is the other screen
                      a student can open on the second device. */}
                  {dayDoneElsewhere ? (
                    <Icon name="check" size={28} weight={2.75} color="var(--primary)"
                      aria-label={t("dashboard.todayLabel")} />
                  ) : (
                    <p className="mono tnum mt-1 text-lg font-semibold leading-tight" style={{ color: S.text }}>
                      {reviewedToday}<span className="text-sm" style={{ color: S.muted }}>/{goal}</span>
                    </p>
                  )}
                  <p className="label text-[10px]">{t("dashboard.todayLabel")}</p>
                </ProgressRing>
              </div>

              {/* Greeting + streak + status */}
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <p className="text-sm" style={{ color: S.muted }}>
                  {firstName
                    ? t("dashboard.greetingName", { greeting, name: firstName })
                    : t("dashboard.greetingPlain", { greeting })}
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Icon name="flame" size={24} weight={1.8}
                    style={{ color: streak !== null && streak > 0 ? S.primary : S.muted }} />
                  <p className="tnum font-display text-2xl sm:text-3xl font-bold leading-none" style={{ color: S.text }}>
                    {/* A dash, not a zero. This is the largest number on the
                        screen, and rendering an unknown streak as `0 days` next
                        to a dead flame tells a student on a long streak that
                        they lost it — over a dropped request. The banner above
                        already says the load didn't finish. */}
                    {streak === null ? "—" : <>
                      {formatNumber(locale, streak)} <span className="text-base font-semibold" style={{ color: S.muted }}>
                        {t("dashboard.dayUnit", { count: streak })}
                      </span>
                    </>}
                  </p>
                </div>
                <p className="mt-3 max-w-[var(--measure)] text-sm" style={{
                  color: goalMet
                    ? todayOnRecord === false ? "#F59E0B" : S.primary
                    : totalDue > 0 ? S.accent : S.muted,
                }}>
                  {/* The tick is the claim in punctuation, so it goes when the
                      claim does. A ✓ over "today isn't on record yet" is the
                      screen agreeing with itself and disagreeing at once. */}
                  {goalMet && todayOnRecord !== false && <Icon name="check" size={16} weight={2.25} />}
                  {goalMet
                    ? todayOnRecord === true
                      ? t("dashboard.goalMet")
                      : todayOnRecord === false
                        ? t("dashboard.goalMetNotRecorded")
                        : t("dashboard.goalMetOnly")
                    : totalDue > 0
                      ? t("dashboard.dueLine", { count: totalDue })
                      : streak === null || streak > 0
                        // "come back tomorrow to keep your streak going" is true
                        // whether or not we know the number. "You have no
                        // streak" is a claim, so it needs one.
                        // And "tomorrow" is a claim as well. With the day
                        // of the next card known and printed under this line,
                        // it is said only when no day is.
                        ? comeBack ? t("home.aheadStreakSub") : t("dashboard.caughtUp")
                        : t("dashboard.noStreak")}
                </p>

                {/* The all-clear day. Never beside the Daily Review button:
                    `comeBack` is null with anything on it. */}
                {comeBack && <ComeBack review={comeBack} userId={userId === "mock" ? null : userId} />}

                {/* CTAs */}
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  {totalDue > 0 ? (
                    <Link href="/review" className="btn-glow inline-flex items-center px-5 py-2.5 text-sm">
                      {t("dashboard.dailyReview", { count: totalDue })}
                    </Link>
                  ) : (
                    <Link href="/upload" className="btn-glow inline-flex items-center px-5 py-2.5 text-sm">
                      {t("dashboard.newPack")}
                    </Link>
                  )}
                  {weakCount > 0 && (
                    <Link href="/weak-spots" className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm"
                      style={{ color: "#F87171" }}>
                      {t("dashboard.weakSpotsCta", { count: weakCount })}
                    </Link>
                  )}
                  {weakCount === 0 && nextDuePack && (
                    <Link href={`/pack/${nextDuePack.id}`} className="btn-ghost inline-flex items-center px-5 py-2.5 text-sm">
                      {t("dashboard.jumpToPack")}
                    </Link>
                  )}
                </div>
              </div>

              {/* Level progress.
                  No rung at all rather than the bottom one. `xp` is
                  `xpFromCards` over the packs in hand, so a library that came
                  back short multiplies to a smaller number and a read that
                  never landed multiplies to zero — and the bar, the badge and
                  the "{n} XP to {level}" line under it are then a demotion
                  drawn as confidently as a real promotion, beside a streak
                  already saying "—" and a total pill that has already gone.
                  The signed-in home drops its copy of this block on the same
                  condition and says so in the same words. */}
              {libraryWhole && (
                <div className="w-full shrink-0 self-center lg:w-56 lg:border-l lg:pl-6" style={{ borderColor: S.border }}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-sm font-medium" style={{ color: S.text }}>
                      <Icon name={level.icon} size={15} /> {levelName(t, level)}
                    </span>
                    <span className="mono tnum text-xs" style={{ color: S.muted }}>{formatNumber(locale, xp)} XP</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: S.border }}>
                    <div className="h-full rounded-full"
                      style={{ width: `${level.progress}%`, background: S.primary }} />
                  </div>
                  <p className="mt-2 text-xs" style={{ color: S.muted }}>
                    {level.next
                      ? // No emoji in the interpolation. Inside a translated
                        // sentence there is no element to mark as decoration, so
                        // it came out as "120 XP to graduation cap Scholar" — and
                        // the same badge is already on the line above this one.
                        t("dashboard.xpToNext", { xp: level.remaining, level: levelName(t, level.next) })
                      : t("dashboard.maxLevel")}
                  </p>
                </div>
              )}
            </div>

            {/* Quick stats strip.
                A dash where the read is, exactly as the streak two columns over
                has drawn one since it started answering null. Each of these
                three is a count over rows that arrive short on a capped read
                and empty on a dropped one, so each stands down on the read it
                is counted from: the two library totals on the pack read, and
                Mastered on both, because it is a join of a rating row with the
                pack that still holds the card. Printed anyway, they said
                "Packs 0 · Mastered 0 · Total cards 0" over a library the same
                panel was already refusing to put a streak or a ring beside —
                one screen, one read, two answers.

                Badges is deliberately not among them. `unlockedCount` reads a
                short library as fewer achievements, which is the direction this
                screen has already chosen for a badge and says so where
                `achStats` is built: an unlocked badge cannot be taken back, so
                an unknown one waits for the next load rather than being
                guessed. Under-claiming there is the fix, not the defect. */}
            <div className="mt-6 flex flex-wrap gap-x-8 gap-y-2 pt-4" style={{ borderTop: `1px solid ${S.border}` }}>
              {[
                { label: t("dashboard.statPacks"), value: libraryWhole ? formatNumber(locale, studyPacks.length) : "—" },
                { label: t("dashboard.statMastered"), value: queueWhole ? formatNumber(locale, libraryMastered) : "—" },
                { label: t("dashboard.statTotalCards"), value: libraryWhole ? formatNumber(locale, libraryCards) : "—" },
                { label: t("dashboard.statBadges"), value: `${achUnlocked}/${ACHIEVEMENTS.length}` },
              ].map((stat) => (
                <div key={stat.label} className="flex items-baseline gap-2">
                  <span className="label">{stat.label}</span>
                  <span className="mono tnum text-sm font-medium" style={{ color: S.text }}>{stat.value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* The way out of an app's browser, on the all-clear day and under the
            hero, compact. It draws nothing anywhere else. With cards due the
            Daily Review button is the screen, and the session it opens ends on
            this same strip; here nothing else on the page can bring an
            Instagram student back, since the calendar link and the reminder
            above are both withheld from them. */}
        {!loading && studyPacks.length > 0 && totalDue === 0 && (
          <BrowserHint variant="return" compact reviewDay={comeBack?.day ?? null} />
        )}

        {/* ── Achievements strip ────────────────────────────────── */}
        {/* Drawn for the same student the hero is, which is what makes it the
            detail of a number the hero already prints. `achUnlocked` is in the
            hero's strip as "Badges {n}/14", and this row is the only place that
            says which {n}. Gated on `packs.length` it asked a narrower question
            than the tally above it — did this student *make* a pack — and three
            of the fourteen badges do not need one: `collab` is `sharedJoined`,
            which is exactly a library somebody else built, and the streak
            badges are `study_sessions` rows that count a shared pack like any
            other. So a student studying out of a class group's decks read
            "Badges 3/14" in the panel above and had no row under it to find
            them in, on every visit, because joining more packs never moves
            `packs.length`.

            Which badges are lit is a separate question and does not move: see
            `achStats`, where the inputs stay owned-only on purpose. This is
            about whether the student is shown the strip at all. */}
        {!loading && studyPacks.length > 0 && (
          <div className="mb-8 panel p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("dashboard.achievements")}</h2>
                <span className="label tnum">
                  {achUnlocked}/{ACHIEVEMENTS.length}
                </span>
              </div>
              <Link href="/profile" className="relative tap text-sm underline underline-offset-4" style={{ color: S.accent }}>
                {t("dashboard.viewAll")}
              </Link>
            </div>
            {/* Twelve 64px tiles in a row is wider than a phone, `no-scrollbar`
                takes away even the bar that would say so, and every tile in
                here is a plain <div> — so before `tabIndex` there was no way
                to reach the locked half of this strip without a finger or a
                mouse (WCAG 2.1.1). Named as a group because a focus stop that
                announces nothing is its own problem; the name is the same one
                the <h2> above carries, which is what a reader tabbing in is
                looking for. */}
            <div ref={badgeStrip} className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1"
              tabIndex={0} role="group" aria-label={t("dashboard.achievements")}>
              {ACHIEVEMENTS.map((a) => {
                const unlocked = isUnlocked(a, achStats);
                const title = t(achievementTitleKey(a));
                const desc = t(achievementDescKey(a), { n: a.goal });
                return (
                  // Locked is carried by the background, the border, the
                  // greyed icon and the muted name — four cues. It used to
                  // carry a fifth, `opacity: 0.55` on the card, and that one
                  // took the name down to 2.47:1. A locked achievement is the
                  // half of this strip that is meant to be read: it is the
                  // thing a student has not done yet.
                  // `relative` is load-bearing, not decoration. The `sr-only`
                  // span below is `position: absolute`, and until this every
                  // ancestor up to <body> was static — so its containing block
                  // was the page itself, not the strip, and an absolutely
                  // positioned box whose containing block sits outside an
                  // `overflow` ancestor is not clipped by it. Fourteen of them
                  // laid out along a 1026px row therefore stretched the
                  // *document* to 1032px on a 375px phone: the whole dashboard
                  // scrolled 657px sideways into blank space, because six
                  // invisible one-pixel words were parked out there.
                  // components/StudyHeatmap.tsx does the same thing correctly
                  // for its month labels; this is that idiom, applied here.
                  <div key={a.id}
                    data-badge={a.id}
                    title={`${title} — ${desc}`}
                    className={`relative shrink-0 w-16 sm:w-20 rounded-lg p-2.5 flex flex-col items-center gap-1 text-center${badgeNowId === a.id ? " badge-ring" : ""}`}
                    style={{
                      background: unlocked ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.bg,
                      border: `1px solid ${unlocked ? S.primary : S.border}`,
                    }}>
                    <Icon name={unlocked ? a.icon : "lock"} size={24} weight={unlocked ? 1.7 : 1.5}
                      style={{ color: unlocked ? S.primary : S.muted }} />
                    {/* `wrap-anywhere` and not `break-words`: the tile is 64px
                        wide and a badge name is a single word in half the
                        languages we ship, so "Wissensspeicher" is 76px of text
                        with nowhere to break in a 44px content box. The
                        inherited `overflow-wrap: break-word` from globals.css
                        does not save it — that property is defined not to change
                        an element's min-content width, and this span is a
                        centred column-flex item, so it is *sized* to that width
                        and then has no line to overflow. It painted straight
                        across the tile's own border and into the gap beside it.
                        `anywhere` is the one value that does shrink min-content,
                        and like `break-word` it only ever breaks a word that
                        cannot fit on a line of its own — so every name that fits
                        today is untouched. */}
                    <span className="wrap-anywhere text-[9px] leading-tight font-medium" style={{ color: unlocked ? S.accent : S.muted }}>
                      {title}
                    </span>
                    {/* Locked was carried by the padlock, the grey and the
                        border — three things a screen reader cannot see. The
                        padlock does get announced, but as its Unicode name, in
                        English, on a screen that is otherwise translated. */}
                    <span className="sr-only">
                      {unlocked ? t("common.unlocked") : t("common.locked")}
                    </span>
                  </div>
                );
              })}
            </div>
            {/* Always in the panel and empty until there is something to say:
                a status region that arrives already holding its words is not
                read out, one that is filled later is. The margin is on the
                span so the empty region has no height.

                Its words arrive a beat after the row, so their place is kept
                from the row's first paint by the same sentence, unseen and
                unread, in the same grid cell: the cell is as tall as the
                taller of the two, which is the same height before and after,
                and nothing under the panel moves when the line is said. */}
            <div className="grid">
              {badgeKept && (
                <span aria-hidden="true" className="invisible col-start-1 row-start-1 block mt-3 text-sm font-medium">
                  {t("dashboard.badgeUnlocked", { title: t(achievementTitleKey(badgeKept)) })}
                </span>
              )}
              <p role="status" className="col-start-1 row-start-1 text-sm font-medium" style={{ color: S.accent }}>
                {badgeNow && (
                  <span className="block mt-3">{t("dashboard.badgeUnlocked", { title: t(achievementTitleKey(badgeNow)) })}</span>
                )}
              </p>
            </div>
            {/* Drawn with the row, from the stats the row is drawn from, so
                nothing under the panel moves when it arrives. Absent when
                every badge is lit. */}
            {nextBadge && (
              <p className="mt-3 text-xs" style={{ color: S.muted }}>
                {t("dashboard.nextBadge", {
                  title: t(achievementTitleKey(nextBadge.achievement)),
                  have: nextBadge.have,
                  goal: nextBadge.goal,
                })}
              </p>
            )}
          </div>
        )}

        {/* ── Study activity calendar ───────────────────────────── */}
        {/* Same gate, for the same reason and a plainer one: nothing in here is
            counted over packs at all. `studiedDates` and the streak beside it
            are `study_sessions` rows, and a session studying a pack somebody
            shared writes the same row as any other. So this calendar is the
            picture of the streak the hero prints in the largest type on the
            screen, and on `packs.length` it was withheld from precisely the
            students whose whole streak was earned in shared packs — a "🔥 12
            days" with nowhere to see the twelve. */}
        {!loading && studyPacks.length > 0 && (
          <div className="mb-8 panel p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("dashboard.studyActivity")}</h2>
                <span className="label">{t("dashboard.dontBreakChain")}</span>
              </div>
              <div className="label flex items-center gap-2">
                <span>{t("dashboard.less")}</span>
                <span className="rounded-[3px]" style={{ width: 11, height: 11, background: S.border, opacity: 0.5, display: "inline-block" }} />
                <span className="rounded-[3px]" style={{ width: 11, height: 11, background: S.primary, display: "inline-block" }} />
                <span>{t("dashboard.more")}</span>
              </div>
            </div>
            <StudyHeatmap studiedDates={studiedDates} />
            {/* Nothing under the calendar when the calendar is saying it
                couldn't be read. "Study on a day to light up your first
                square" is an invitation, and offering it to someone whose
                history simply didn't arrive is the sentence this whole change
                is about — the streak line beside it has held its tongue on the
                same condition since it started answering null. */}
            {studiedDates !== null && (
            <p className="mt-4 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>
              {studiedDates.size > 0
                ? <>
                    {/* The sentence arrives translated and pluralised with the number
                        already in it, then splits back apart on that number so it can
                        keep its highlight. Split on the formatted number rather than
                        the digits: a Hindi reader's sentence says १२, and `String(12)`
                        would find nothing to split on and quietly drop the colour. */}
                    {t("dashboard.studiedOn", { count: studiedDates.size })
                      .split(formatNumber(locale, studiedDates.size))
                      .map((part, i) => (
                        <span key={i}>
                          {i > 0 && (
                            <span style={{ color: S.primary, fontWeight: 600 }}>
                              {formatNumber(locale, studiedDates.size)}
                            </span>
                          )}
                          {part}
                        </span>
                      ))}{" "}
                    {streak !== null &&
                      (streak > 0 ? t("dashboard.currentStreak", { count: streak }) : t("dashboard.startNewStreak"))}
                  </>
                : t("dashboard.firstSquare")}
            </p>
            )}
          </div>
        )}

        {/* The ask the home screen makes at three packs, on the screen a
            student with three packs actually opens. Both numbers have to be
            known first: the count is `null` while the library is in flight
            and after a read that came back short (see `packTotal`), and
            asking somebody to pay for a library the screen has not counted
            is exactly the sentence that comment is about. The count is the
            packs they made, not the sample — see `ownPackTotal`. The
            component decides the rest — free plan, enough packs, not
            dismissed — from what is true now, not from what was true at
            mount. */}
        {plan !== null && ownPackTotal !== null && (
          <div className="mb-6">
            <UpgradeNudge plan={plan} packsCount={ownPackTotal} userId={userId} email={userEmail} />
          </div>
        )}

        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("dashboard.myPacks")}</h1>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            {packsDue > 0 && (
              <div className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ background: "color-mix(in srgb, #38BDF8 14%, var(--bg))", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "#38BDF8" }} />
                <span className="hidden sm:inline">{t("dashboard.dueTodayLong", { count: packsDue })}</span>
                <span className="sm:hidden">{t("dashboard.dueTodayShort", { count: packsDue })}</span>
              </div>
            )}
            {/* Nothing at all until the library has been counted. There is no
                honest number to put here while the read is in flight or after
                one that came back short, and the skeleton below is already
                saying the list is on its way. */}
            {packTotal !== null && (
              <span className="label tnum">{t("dashboard.totalPacks", { count: packTotal })}</span>
            )}
          </div>
        </div>

        <div className="relative mb-6 max-w-md">
          <Icon name="search" size={16} className="absolute left-4 top-1/2 -translate-y-1/2" style={{ color: S.muted }} />
          {/* The placeholder is the only thing that says what this box is,
              and a placeholder is not a name: it is gone the moment there is
              anything in the box. Same string, so the name matches what a
              sighted student reads — WCAG 2.5.3. */}
          {/* NOT_MISSPELLED rather than NOT_A_SENTENCE: a pack is called
              "Photosynthesis", and the match folds case anyway, so a capital
              first letter costs nothing. And `enterKeyHint="done"` rather than
              "search", because this filters as you type: the key closes the
              keyboard and there is nothing further for it to do. */}
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
            {...NOT_MISSPELLED} enterKeyHint="done"
            aria-label={t("dashboard.searchPlaceholder")}
            placeholder={t("dashboard.searchPlaceholder")}
            className="w-full rounded-lg py-2.5 pl-11 pr-10 text-sm outline-none"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
          {search && (
            <button onClick={() => setSearch("")} aria-label={t("dashboard.clearSearch")}
              className="tap absolute right-4 top-1/2 -translate-y-1/2 text-sm"
              style={{ color: S.muted }}><Icon name="x" size={16} weight={2} /></button>
          )}
        </div>

        {loading && (
          <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between gap-6 py-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="skeleton h-4 w-2/3 rounded" style={{ background: S.border }} />
                  <div className="skeleton h-3 w-1/3 rounded" style={{ background: S.border }} />
                </div>
                <div className="skeleton h-8 w-28 rounded-lg" style={{ background: S.border }} />
              </div>
            ))}
          </div>
        )}

        {/* The other half of the hero's gate: "Let's build your first pack"
            over three packs somebody shared is the screen telling a student
            their library is empty while listing it.

            An empty library and a library we couldn't read look identical from
            here — `studyPacks` is `[]` on a session outage, on a failed pack
            read and on anything thrown inside `loadAll` — so the branch inside
            the gate is what tells them apart. The banner at the top of the
            screen is not a substitute: it is a dismissible overlay with its own
            ✕, and that ✕ once cleared the very value this branch reads, so one
            tap left a student with a full library invited to start it over.
            The ✕ now hides the banner and writes nothing here; `loadError` is
            the loader's and Retry's. The gate itself stays
            exactly as it was, because the hero is drawn on its complement and
            the two have to keep asking one question — see
            tests/dashboard-shared-library.test.ts. */}
        {!loading && studyPacks.length === 0 && (
          loadError === "loadFailed" ? (
            <LoadFailed onRetry={retry} />
          ) : (
            <div className="mt-8 panel p-6 sm:p-8">
              <Icon name="book" size={24} weight={1.3} className="mb-3" style={{ color: S.muted }} />
              <h2 className="font-display text-2xl sm:text-3xl font-semibold" style={{ color: S.text }}>
                {t("dashboard.emptyTitle")}
              </h2>
              <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>
                {t("dashboard.emptyBody")}
              </p>
              <div className="rows mt-6 max-w-xl">
                {/* `label` not `t` — the i18n `t` is in scope and must not be shadowed. */}
                {[
                  { icon: "doc" as IconName, label: t("dashboard.step1") },
                  { icon: "bolt" as IconName, label: t("dashboard.step2") },
                  { icon: "target" as IconName, label: t("dashboard.step3") },
                ].map((s, i) => (
                  <div key={s.label} className="flex items-center gap-3 py-3">
                    <span className="mono text-xs" style={{ color: S.muted }}>{i + 1}</span>
                    <Icon name={s.icon} size={16} style={{ color: S.muted }} />
                    <span className="text-sm" style={{ color: S.prose }}>{s.label}</span>
                  </div>
                ))}
              </div>
              <Link href="/upload" className="btn-glow mt-6 inline-flex items-center px-5 py-2.5 text-sm">
                {t("dashboard.emptyCta")}
              </Link>
              <p className="label mt-3">{t("dashboard.emptyTime")}</p>
            </div>
          )
        )}

        {/* "No packs match" is a claim about the library, so it waits until
            nothing in the library matches. On `packs.length` and the owned grid
            alone it was a claim about half of one: a student searching "bio"
            read that nothing matched, directly above a Shared-with-me grid
            listing Biology 101 — one screen naming the pack it had just failed
            to find. It asks the hero's question now (is there anything here to
            search) and answers on both grids, which is the only arrangement
            where the sentence and the packs under it can't contradict each
            other. With an empty box both lists are their whole selves, so this
            cannot fire over a library that simply hasn't been searched. */}
        {!loading && studyPacks.length > 0 && sortedFiltered.length === 0 && sharedFiltered.length === 0 && (
          <div className="mt-12 text-center">
            <p className="text-sm" style={{ color: S.prose }}>{t("dashboard.noMatch")} &ldquo;<span style={{ color: S.text }}>{search}</span>&rdquo;</p>
            <button onClick={() => setSearch("")} className="relative tap mt-3 text-sm underline underline-offset-4" style={{ color: S.accent }}>
              {t("dashboard.clearSearch")}
            </button>
          </div>
        )}

        <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
          {sortedFiltered.map((pack) => {
            const exam = getExamForPack(pack.id);
            const daysLeft = daysLeftFor(pack.id);
            const readiness = getReadiness(pack);
            const isUrgent = examUrgency(daysLeft) === "soon";

            return (
              <div key={pack.id}
                className="flex flex-col gap-3 py-4 pl-3 sm:flex-row sm:items-center sm:gap-6"
                style={{ borderLeft: `2px solid ${isUrgent ? "#F59E0B" : "transparent"}` }}>

                <div className="min-w-0 flex-1">
                  {/* The link is the title AND the line under it. It used to
                      close after the h2: a 28 px strip in a 129 px row on a
                      phone, with the card count, the date and the due badge
                      under it looking like part of the same row and doing
                      nothing when pressed. Everything in the line is a span.
                      The exam editor, which has buttons, is the column after
                      this one and stays outside. The negative margins with
                      the same padding move nothing: they let the link reach
                      into the row's own padding, so a thumb a little above
                      the title or left of it still lands on it. */}
                  <Link href={`/pack/${pack.id}`} className="group -my-2 -ml-3 block py-2 pl-3">
                    <h2 className="truncate font-display text-lg font-semibold underline-offset-4 group-hover:underline"
                      style={{ color: S.text }}>
                      {pack.title}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="label tnum">{t("dashboard.flashcardsCount", { count: cardsLeft(pack.flashcards) })}</span>
                      <span className="label tnum">{formatDate(locale, pack.created_at)}</span>
                      <ExamPill daysLeft={daysLeft} />
                      {getDueCount(pack.id) > 0 && (
                        <span className="tnum rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{ background: "color-mix(in srgb, #38BDF8 14%, var(--bg))", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                          {t("dashboard.dueBadge", { count: getDueCount(pack.id) })}
                        </span>
                      )}
                    </div>
                  </Link>
                </div>

                <div className="w-full shrink-0 sm:w-64">
                  {exam && (
                    <div className="mb-2">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="label">{t("dashboard.readiness")}</span>
                        <span className="mono tnum text-xs" style={{ color: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171" }}>
                          {readiness}%
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full" style={{ background: S.border }}>
                        <div className="h-1 rounded-full"
                          style={{
                            width: `${readiness}%`,
                            background: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171",
                          }} />
                      </div>
                    </div>
                  )}

                  {isOpen(examEditor, pack.id) ? (
                    <div>
                    {showsFailure(examEditor, pack.id) && (
                      <p role="alert" className="mb-2 text-xs" style={{ color: "#F87171" }}>{t("dashboard.examDateFailed")}</p>
                    )}
                    <div className="flex gap-2">
                      <input type="date" value={examEditor.date} aria-label={t("common.examDate")}
                        onChange={(e) => { const typed = e.target.value; setExamEditor((s) => typeDate(s, typed)); }}
                        className="min-w-0 flex-1 rounded-lg px-3 py-1.5 text-xs outline-none"
                        style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                      <button onClick={() => saveExamDate(pack.id)}
                        className="btn-glow px-3 py-1.5 text-xs"
                        >
                        {t("common.save")}
                      </button>
                      <button onClick={() => setExamEditor(closeEditor)} aria-label={t("common.cancel")}
                        className="btn-ghost px-3 py-1.5 text-xs"
                        >
                        <Icon name="x" size={16} weight={2} />
                      </button>
                    </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setExamEditor((s) => openEditor(s, pack.id, dayKey(exam?.exam_date)))}
                      onMouseEnter={() => setHoveredExam(pack.id)}
                      onMouseLeave={() => setHoveredExam(null)}
                      className="transition-colors duration-fast ease-out w-full rounded-lg px-3 py-2 text-left text-xs font-medium"
                      style={{
                        background: hoveredExam === pack.id ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : "transparent",
                        color: hoveredExam === pack.id ? S.accent : S.muted,
                        border: `1px solid ${hoveredExam === pack.id ? S.primary : S.border}`,
                      }}>
                      {exam ? t("dashboard.changeExam") : t("dashboard.setExam")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Shared with me.
            Gated and counted on the filtered list, like the owned grid above:
            a heading with a "5" beside it over an empty grid is the pill
            disagreeing with the list it heads, and the number here is a bare
            count next to a title — it has no "total" on it to make it a claim
            about anything but what is drawn underneath. */}
        {sharedFiltered.length > 0 && (
          <div className="mt-12">
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold">{t("dashboard.sharedWithMe")}</h2>
              <span className="label tnum">
                {formatNumber(locale, sharedFiltered.length)}
              </span>
            </div>
            <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
              {sharedFiltered.map((pack) => (
                <Link key={pack.id} href={`/pack/${pack.id}`}
                  className="group flex items-center gap-4 py-4">
                  <Icon name="users" size={16} style={{ color: S.muted }} />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-display text-lg font-semibold underline-offset-4 group-hover:underline"
                      style={{ color: S.text }}>{pack.title}</h3>
                    <p className="label tnum">{t("dashboard.flashcardsCount", { count: cardCount(pack) })}</p>
                  </div>
                  <span className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", color: S.primary, border: `1px solid ${S.primary}` }}>
                    {t("dashboard.sharedBadge")}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}