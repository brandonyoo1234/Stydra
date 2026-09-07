"use client";

import { supabase } from "@/lib/supabase";
// Aliased: this file already has a local saveExamDate for the UI flow.
import { readProfile, saveExamDate as storeExamDate } from "@/lib/profile";
import Link from "next/link";
import { useState, useEffect, useMemo } from "react";
import { getDaysUntilExam, getReadinessScore, examUrgency, toEase, type Ease } from "@/lib/spaced-repetition";
import { bySoonestDeadline } from "@/lib/library-order";
import { fetchAllRows } from "@/lib/paged";
import { isSessionOutage } from "@/lib/supabase-errors";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { coerceStoredPacks } from "@/lib/pack-shape";
import { matchingPacks } from "@/lib/pack-search";
import { readStudyPacks, type StudyPack } from "@/lib/study-packs";
import { cardCount } from "@/lib/pack-counts";
import { dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import {
  NO_EDITOR, openEditor, closeEditor, typeDate, submitEditor, refuseSave, acceptSave,
  isOpen, showsFailure, type ExamEditor,
} from "@/lib/exam-editor";
import { buildReviewQueue, dueCardsByPack, flattenCards, ratedCardsByPack, scheduledToday } from "@/lib/review-queue";
import { xpFromCards, levelStanding, levelName } from "@/lib/gamification";
import { getReviewedToday, claimMilestoneOnce, dailyGoal, STREAK_MILESTONES } from "@/lib/daily";
import { ACHIEVEMENTS, achievementDescKey, achievementTitleKey, isUnlocked, unlockedCount, type AchievementStats } from "@/lib/achievements";
import { S } from "@/lib/theme-tokens";
import { ExamPill } from "@/components/ExamPill";
import { NavLogo } from "@/components/NavLogo";
import { Confetti } from "@/components/Confetti";
import { ProgressRing } from "@/components/ProgressRing";
import { StudyHeatmap } from "@/components/StudyHeatmap";
import LoadFailed from "@/components/LoadFailed";
import UpgradeNudge from "@/components/UpgradeNudge";
import { useI18n } from "@/app/language-provider";
import { formatDate, formatNumber } from "@/lib/i18n";
import { useFullscreenDialog } from "@/lib/use-fullscreen-dialog";
import { NOT_MISSPELLED } from "@/lib/field-keyboard";
import { Icon, type IconName } from "@/components/Icon";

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
  const { t } = useI18n();
  const dialogRef = useFullscreenDialog<HTMLDivElement>(onClose);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-6"
      style={{ background: "rgba(0,0,0,0.6)" }} onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("dashboard.milestoneTitle", { count: days })}
        className="rounded-3xl p-8 max-w-sm w-full text-center relative overflow-hidden"
        style={{ background: S.surface, border: `1px solid ${S.primary}` }}
        onClick={(e) => e.stopPropagation()}>
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 25%, transparent), transparent 65%)" }} />
        <div className="relative">
          <Icon name="flame" size={56} weight={1.2} className="mx-auto mb-3" style={{ color: S.primary }} />
          <h2 className="text-2xl font-bold tracking-tight" style={{ color: S.text }}>
            {t("dashboard.milestoneTitle", { count: days })}
          </h2>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            {days >= 100 ? t("dashboard.milestone100") :
             days >= 30 ? t("dashboard.milestone30") :
             days >= 7 ? t("dashboard.milestone7") :
             t("dashboard.milestoneDefault")}
          </p>
          <button onClick={onClose}
            className="btn-glow mt-6 w-full rounded-full py-3 text-sm font-semibold"
            style={{ background: S.primary, color: S.primaryDark }}>
            {t("dashboard.milestoneCta")}
          </button>
        </div>
      </div>
    </div>
  );
}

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
  const [packs, setPacks] = useState<Pack[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [examDates, setExamDates] = useState<ExamDate[]>([]);
  const [cardProgress, setCardProgress] = useState<CardProgress[]>([]);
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
  const [hoveredExam, setHoveredExam] = useState<number | null>(null);
  const [sharedPacks, setSharedPacks] = useState<SharedPack[]>([]);
  const [streak, setStreak] = useState<number | null>(0);
  const [firstName, setFirstName] = useState<string>("");
  const [reviewedToday, setReviewedToday] = useState(0);
  const [confetti, setConfetti] = useState(false);
  const [milestone, setMilestone] = useState<number | null>(null);
  // `null` until the read comes back, and again if it comes back short — the
  // starting value is "nobody has looked", which is what the calendar has to
  // draw before it can honestly draw anything else.
  const [studiedDates, setStudiedDates] = useState<Set<string> | null>(null);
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
  usePlanRefresh(userId, plan, setPlan);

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
      const { data: userData, error: userError } = await supabase.auth.getUser();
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
          setLoadError("loadFailed");
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      const uid = userData.user.id;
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
      if (!alive) return;

      // Split here, once, rather than filtered again at each of the places that
      // means one or the other. The library grid, the XP total and the
      // achievement counts are claims about what this student has made — a pack
      // somebody shared belongs in neither — and the two lists render as
      // different things further down, one of them without a Delete button.
      const owned = packsRes.rows.filter((r) => !packsRes.sharedIds.has(r.id));
      setPacks(coerceStoredPacks(owned));
      setSharedPacks(packsRes.rows.filter((r) => packsRes.sharedIds.has(r.id)));
      // The total only becomes a number here, and only for a read that landed
      // in full. `complete` is false when a page stopped short and `error` is
      // set when the read never landed at all; either one leaves `owned` a
      // prefix, and the header is the one place on this screen that speaks for
      // the whole library rather than for the cards it happens to be holding.
      setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);
      // The ring's denominator is counted from these two lists together, so it
      // is known exactly when both of them are whole. A prefix of either is a
      // shorter queue than the student has, and the shorter it gets the more
      // finished the day looks — see `dailyGoal` and the ring below.
      setQueueWhole(packsRes.complete && !packsRes.error && progressRes.complete && !progressRes.error);
      setExamDates(examRes.rows);
      setCardProgress(progressRes.rows.map((row) => ({ ...row, ease: toEase(row.ease) })));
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
      if (!packsRes.complete || !progressRes.complete || !sessionsRes.complete
          || examRes.error || !examRes.complete) {
        console.error("[dashboard] part of the dashboard didn't load:",
          packsRes.error ?? progressRes.error ?? sessionsRes.error ?? examRes.error);
        setLoadError("loadIncomplete");
      }
      // Checked last because it outranks the above: an empty `packs` is the
      // "create your first pack" screen, shown to a student whose library is
      // perfectly intact and simply didn't arrive.
      if (packsRes.error) {
        console.error("[dashboard] couldn't load the packs:", packsRes.error);
        setLoadError("loadFailed");
      }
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

      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    loadAll().catch((e) => {
      console.error("[dashboard] couldn't load the dashboard:", e);
      if (!alive) return;
      setLoadError("loadFailed");
      // A throw partway through the writes above leaves the library set and the
      // schedule empty, which is the one arrangement that fills the ring.
      setQueueWhole(false);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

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

  // Gamification — XP from total flashcards, level + progress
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
  const libraryCards = studyPacks.reduce((sum, p) => sum + p.flashcards.length, 0);
  const libraryMastered = flattenCards(ratedCardsByPack(studyPacks, cardProgress, "easy")).length;

  // The readiness bar under a pack, beside its exam countdown — the number a
  // student reads to decide whether to keep studying. Easy and medium were
  // counted as rows and divided by a card count, so anything that makes a row
  // stop being a card raised it: a duplicate row, a row past the end of a deck
  // that was regenerated shorter, a row for a card since edited blank. Enough
  // of them and the numerator passes the denominator, and `getReadinessScore`
  // clamps — so the bar read "100%" over a deck the student half knows.
  const getReadiness = (pack: Pack) =>
    getReadinessScore(
      pack.flashcards.length,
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

  // Achievement stats (durable, derived)
  const achStats: AchievementStats = {
    packs: packs.length,
    totalCards,
    mastered: masteredCount,
    // A badge is permanent once it unlocks, so an unknown streak counts as no
    // streak rather than as a guess. Nothing here is lost by waiting for the
    // next load; a "30 day streak" badge awarded on a failed read cannot be
    // taken back.
    streak: streak ?? 0,
    xp,
    sharedJoined: sharedPacks.length,
  };
  const achUnlocked = unlockedCount(achStats);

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

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <Confetti fire={confetti} onDone={() => setConfetti(false)} />

      {loadError && (
        <div role="alert" className="fixed inset-x-0 top-0 z-[80] flex items-start justify-center px-4 pt-4 safe-top">
          <div className="flex max-w-md items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-lg" style={{
            background: "color-mix(in srgb, #F87171 14%, var(--surface))",
            border: "1px solid color-mix(in srgb, #F87171 45%, var(--surface))",
            color: "#F87171",
          }}>
            <span className="flex-1">{t(`dashboard.${loadError}`)}</span>
            {/* Full opacity. This is the only way to dismiss the banner, and
                at `opacity-70` the glyph sat at 3.25:1 on its own tint. */}
            <button onClick={() => setLoadError(null)} aria-label={t("common.close")}
              className="shrink-0 font-medium"><Icon name="x" size={16} weight={2} /></button>
          </div>
        </div>
      )}

      {milestone !== null && (
        <MilestoneModal days={milestone} onClose={() => setMilestone(null)} />
      )}

      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={36} />
          <span className="text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/upload" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
          {t("dashboard.newPack")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {/* Skeleton hero while loading */}
        {loading && (
          <div className="mb-6 rounded-3xl p-5 sm:p-7 skeleton" style={{ height: 220 }}>
            <div className="flex flex-col lg:flex-row gap-6">
              <div className="h-32 w-32 rounded-full shrink-0" style={{ background: S.border }} />
              <div className="flex-1 space-y-3">
                <div className="h-3 w-32 rounded-md" style={{ background: S.border }} />
                <div className="h-8 w-40 rounded-md" style={{ background: S.border }} />
                <div className="h-3 w-3/4 rounded-md" style={{ background: S.border }} />
                <div className="h-10 w-44 rounded-full mt-2" style={{ background: S.border }} />
              </div>
              <div className="lg:w-60 h-24 rounded-2xl" style={{ background: S.border }} />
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
          <div className="mb-6 rounded-3xl p-5 sm:p-7 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 0% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 55%)" }} />

            <div className="relative flex flex-col lg:flex-row gap-6 lg:gap-8">
              {/* Daily goal ring */}
              <div className="flex items-center gap-5 lg:flex-col lg:items-center lg:justify-center shrink-0">
                <ProgressRing progress={goalProgress} size={128} stroke={11}>
                  <Icon name={goalMet ? "burst" : "target"} size={28} weight={1.6} style={{ color: goalMet ? S.primary : S.muted }} />
                  <p className="text-lg font-bold leading-tight mt-1" style={{ color: S.text }}>
                    {reviewedToday}<span className="text-sm" style={{ color: S.muted }}>/{goal}</span>
                  </p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: S.muted }}>{t("dashboard.todayLabel")}</p>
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
                  <Icon name="flame" size={32} weight={1.6} className="sm:h-9 sm:w-9"
                    style={{ color: streak !== null && streak > 0 ? S.primary : S.muted }} />
                  <p className="text-2xl sm:text-3xl font-bold leading-none" style={{ color: S.text }}>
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
                <p className="mt-3 text-sm max-w-md" style={{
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
                        ? t("dashboard.caughtUp")
                        : t("dashboard.noStreak")}
                </p>

                {/* CTAs */}
                <div className="mt-4 flex flex-wrap gap-2.5">
                  {totalDue > 0 ? (
                    <Link href="/review"
                      className="btn-glow rounded-full px-6 py-3 text-sm font-semibold transition"
                      style={{ background: S.primary, color: S.primaryDark }}>
                      {t("dashboard.dailyReview", { count: totalDue })}
                    </Link>
                  ) : (
                    <Link href="/upload"
                      className="rounded-full px-6 py-3 text-sm font-semibold transition"
                      style={{ background: S.primary, color: S.primaryDark }}>
                      {t("dashboard.newPack")}
                    </Link>
                  )}
                  {weakCount > 0 && (
                    <Link href="/weak-spots"
                      className="rounded-full px-5 py-3 text-sm font-medium transition flex items-center gap-1.5"
                      style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171", color: "#F87171" }}>
                      {t("dashboard.weakSpotsCta", { count: weakCount })}
                    </Link>
                  )}
                  {weakCount === 0 && nextDuePack && (
                    <Link href={`/pack/${nextDuePack.id}`}
                      className="rounded-full px-5 py-3 text-sm font-medium transition"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>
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
                <div className="lg:w-60 shrink-0 rounded-2xl p-4 self-center w-full" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold flex items-center gap-1.5" style={{ color: S.text }}>
                      <Icon name={level.icon} size={15} /> {levelName(t, level)}
                    </span>
                    <span className="text-xs font-medium" style={{ color: S.primary }}>{formatNumber(locale, xp)} XP</span>
                  </div>
                  <div className="h-2 w-full rounded-full overflow-hidden" style={{ background: S.border }}>
                    <div className="h-full rounded-full transition-all duration-700"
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
            <div className="relative mt-5 pt-4 grid grid-cols-4 gap-3" style={{ borderTop: `1px solid ${S.border}` }}>
              {[
                { label: t("dashboard.statPacks"), value: libraryWhole ? formatNumber(locale, studyPacks.length) : "—" },
                { label: t("dashboard.statMastered"), value: queueWhole ? formatNumber(locale, libraryMastered) : "—" },
                { label: t("dashboard.statTotalCards"), value: libraryWhole ? formatNumber(locale, libraryCards) : "—" },
                { label: t("dashboard.statBadges"), value: `${achUnlocked}/${ACHIEVEMENTS.length}` },
              ].map((stat) => (
                <div key={stat.label} className="text-center">
                  <p className="text-lg sm:text-2xl font-bold" style={{ color: S.text }}>{stat.value}</p>
                  <p className="text-[11px] sm:text-xs" style={{ color: S.muted }}>{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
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
          <div className="mb-8 rounded-3xl p-5 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold" style={{ color: S.text }}>{t("dashboard.achievements")}</h2>
                <span className="rounded-full px-2 py-0.5 text-xs font-medium"
                  style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                  {achUnlocked}/{ACHIEVEMENTS.length}
                </span>
              </div>
              <Link href="/profile" className="relative tap text-xs font-medium transition" style={{ color: S.accent }}>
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
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1"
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
                  <div key={a.id}
                    title={`${title} — ${desc}`}
                    className="shrink-0 w-16 sm:w-20 rounded-2xl p-2.5 flex flex-col items-center gap-1 text-center transition"
                    style={{
                      background: unlocked ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.bg,
                      border: `1px solid ${unlocked ? S.primary : S.border}`,
                    }}>
                    <Icon name={unlocked ? a.icon : "lock"} size={24} weight={unlocked ? 1.7 : 1.5}
                      style={{ color: unlocked ? S.primary : S.muted }} />
                    <span className="text-[9px] leading-tight font-medium" style={{ color: unlocked ? S.accent : S.muted }}>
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
          <div className="mb-8 rounded-3xl p-5 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold" style={{ color: S.text }}>{t("dashboard.studyActivity")}</h2>
                <span className="text-xs" style={{ color: S.muted }}>{t("dashboard.dontBreakChain")}</span>
              </div>
              <div className="flex items-center gap-2 text-xs" style={{ color: S.muted }}>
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
            <p className="mt-4 text-sm" style={{ color: S.muted }}>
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
            is exactly the sentence that comment is about. The component
            decides the rest — free plan, enough packs, not dismissed — from
            what is true now, not from what was true at mount. */}
        {plan !== null && packTotal !== null && (
          <div className="mb-6">
            <UpgradeNudge plan={plan} packsCount={packTotal} userId={userId} email={userEmail} />
          </div>
        )}

        <div className="flex items-center justify-between gap-3 mb-5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">{t("dashboard.myPacks")}</h1>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
            {packsDue > 0 && (
              <div className="flex items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-1 text-xs font-medium"
                style={{ background: "color-mix(in srgb, #38BDF8 14%, var(--bg))", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping" style={{ background: "#38BDF8" }} />
                  <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: "#38BDF8" }} />
                </span>
                <span className="hidden sm:inline">{t("dashboard.dueTodayLong", { count: packsDue })}</span>
                <span className="sm:hidden">{t("dashboard.dueTodayShort", { count: packsDue })}</span>
              </div>
            )}
            {/* Nothing at all until the library has been counted. There is no
                honest number to put here while the read is in flight or after
                one that came back short, and the skeleton below is already
                saying the list is on its way. */}
            {packTotal !== null && (
              <span className="text-xs sm:text-sm" style={{ color: S.muted }}>{t("dashboard.totalPacks", { count: packTotal })}</span>
            )}
          </div>
        </div>

        <div className="relative mb-8">
          <Icon name="search" size={19} className="absolute left-4 top-1/2 -translate-y-1/2" />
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
            className="w-full rounded-2xl pl-11 pr-4 py-3 text-sm outline-none transition"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
          {search && (
            <button onClick={() => setSearch("")} aria-label={t("dashboard.clearSearch")}
              className="tap absolute right-4 top-1/2 -translate-y-1/2 text-sm"
              style={{ color: S.muted }}><Icon name="x" size={16} weight={2} /></button>
          )}
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl p-5 flex flex-col gap-3 skeleton" style={{ height: 168 }}>
                <div className="h-4 w-2/3 rounded-md" style={{ background: S.border }} />
                <div className="h-3 w-1/3 rounded-md" style={{ background: S.border }} />
                <div className="mt-auto h-8 w-full rounded-xl" style={{ background: S.border }} />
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
            ✕, and once it is gone the only thing left on the page invites a
            student with a full library to start it over. The gate itself stays
            exactly as it was, because the hero is drawn on its complement and
            the two have to keep asking one question — see
            tests/dashboard-shared-library.test.ts. */}
        {!loading && studyPacks.length === 0 && (
          loadError === "loadFailed" ? (
            <LoadFailed onRetry={retry} />
          ) : (
            <div className="mt-8 rounded-3xl p-8 sm:p-12 text-center relative overflow-hidden"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="absolute inset-0 pointer-events-none"
                style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 60%)" }} />
              <div className="relative">
                <Icon name="book" size={48} weight={1.3} className="mx-auto mb-4" style={{ color: S.primary }} />
                <h2 className="text-2xl font-semibold tracking-tight" style={{ color: S.text }}>
                  {t("dashboard.emptyTitle")}
                </h2>
                <p className="mt-2 text-sm max-w-md mx-auto" style={{ color: S.muted }}>
                  {t("dashboard.emptyBody")}
                </p>
                <div className="mt-6 grid sm:grid-cols-3 gap-3 max-w-xl mx-auto text-left">
                  {/* `label` not `t` — the i18n `t` is in scope and must not be shadowed. */}
                  {[
                    { icon: "doc" as IconName, label: t("dashboard.step1") },
                    { icon: "bolt" as IconName, label: t("dashboard.step2") },
                    { icon: "target" as IconName, label: t("dashboard.step3") },
                  ].map((s, i) => (
                    <div key={s.label} className="rounded-2xl p-3 flex items-center gap-2"
                      style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                      <Icon name={s.icon} size={18} style={{ color: S.primary }} />
                      <span className="text-xs font-medium" style={{ color: S.accent }}>
                        <span style={{ color: S.muted }}>{i + 1}. </span>{s.label}
                      </span>
                    </div>
                  ))}
                </div>
                <Link href="/upload" className="btn-glow mt-7 inline-flex rounded-full px-8 py-3.5 text-sm font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {t("dashboard.emptyCta")}
                </Link>
                <p className="mt-3 text-xs" style={{ color: S.muted }}>{t("dashboard.emptyTime")}</p>
              </div>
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
          <div className="mt-16 text-center">
            <p style={{ color: S.muted }}>{t("dashboard.noMatch")} &ldquo;<span style={{ color: S.text }}>{search}</span>&rdquo;</p>
            <button onClick={() => setSearch("")} className="relative tap mt-3 text-sm" style={{ color: S.primary }}>
              {t("dashboard.clearSearch")}
            </button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedFiltered.map((pack) => {
            const exam = getExamForPack(pack.id);
            const daysLeft = daysLeftFor(pack.id);
            const readiness = getReadiness(pack);
            const isUrgent = examUrgency(daysLeft) === "soon";

            return (
              <div key={pack.id}
                className="rounded-2xl p-5 flex flex-col gap-3"
                style={{
                  background: S.surface,
                  border: `1px solid ${isUrgent ? "#F59E0B" : S.border}`,
                }}>

                <ExamPill daysLeft={daysLeft} />

                <Link href={`/pack/${pack.id}`} className="block group">
                  <h2 className="font-semibold truncate group-hover:text-emerald-400 transition"
                    style={{ color: S.text }}>
                    {pack.title}
                  </h2>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <p className="text-sm" style={{ color: S.muted }}>{t("dashboard.flashcardsCount", { count: pack.flashcards.length })}</p>
                    {getDueCount(pack.id) > 0 && (
                      <span className="rounded-full px-2 py-0.5 text-xs font-medium"
                        style={{ background: "color-mix(in srgb, #38BDF8 14%, var(--bg))", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                        {t("dashboard.dueBadge", { count: getDueCount(pack.id) })}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs" style={{ color: S.muted }}>
                    {formatDate(locale, pack.created_at)}
                  </p>
                </Link>

                {exam && (
                  <div>
                    <div className="flex justify-between text-xs mb-1.5" style={{ color: S.muted }}>
                      <span>{t("dashboard.readiness")}</span>
                      <span style={{ color: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171" }}>
                        {readiness}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full" style={{ background: S.border }}>
                      <div className="h-1.5 rounded-full transition-all"
                        style={{
                          width: `${readiness}%`,
                          background: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171",
                        }} />
                    </div>
                  </div>
                )}

                <div className="pt-2" style={{ borderTop: `1px solid ${S.border}` }}>
                  {isOpen(examEditor, pack.id) ? (
                    <div>
                    {showsFailure(examEditor, pack.id) && (
                      <p role="alert" className="mb-2 text-xs" style={{ color: "#F87171" }}>{t("dashboard.examDateFailed")}</p>
                    )}
                    <div className="flex gap-2">
                      <input type="date" value={examEditor.date} aria-label={t("common.examDate")}
                        onChange={(e) => { const typed = e.target.value; setExamEditor((s) => typeDate(s, typed)); }}
                        className="flex-1 rounded-xl px-3 py-1.5 text-xs outline-none"
                        style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                      <button onClick={() => saveExamDate(pack.id)}
                        className="rounded-xl px-3 py-1.5 text-xs font-medium"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        {t("common.save")}
                      </button>
                      <button onClick={() => setExamEditor(closeEditor)} aria-label={t("common.cancel")}
                        className="rounded-xl px-3 py-1.5 text-xs"
                        style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                        <Icon name="x" size={16} weight={2} />
                      </button>
                    </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setExamEditor((s) => openEditor(s, pack.id, dayKey(exam?.exam_date)))}
                      onMouseEnter={() => setHoveredExam(pack.id)}
                      onMouseLeave={() => setHoveredExam(null)}
                      className="w-full rounded-xl px-3 py-2 text-xs font-medium text-left transition-all"
                      style={{
                        background: hoveredExam === pack.id ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : "transparent",
                        color: hoveredExam === pack.id ? S.accent : S.muted,
                        border: `1px solid ${hoveredExam === pack.id ? S.primary : "transparent"}`,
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
            <div className="flex items-center gap-2 mb-5">
              <h2 className="text-xl font-semibold tracking-tight">{t("dashboard.sharedWithMe")}</h2>
              <span className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                {formatNumber(locale, sharedFiltered.length)}
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sharedFiltered.map((pack) => (
                <Link key={pack.id} href={`/pack/${pack.id}`}
                  className="rounded-2xl p-5 flex flex-col gap-2 transition group"
                  style={{ background: S.surface, border: `1px solid ${S.border}` }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                  <div className="flex items-center gap-2">
                    <Icon name="users" size={19} />
                    <span className="text-xs font-medium rounded-full px-2 py-0.5"
                      style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", color: S.primary, border: `1px solid ${S.primary}` }}>
                      {t("dashboard.sharedBadge")}
                    </span>
                  </div>
                  <h3 className="font-semibold truncate group-hover:text-emerald-400 transition"
                    style={{ color: S.text }}>{pack.title}</h3>
                  <p className="text-sm" style={{ color: S.muted }}>{t("dashboard.flashcardsCount", { count: cardCount(pack) })}</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}