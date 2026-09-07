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
import { useScrolled } from "@/lib/use-scrolled";
import LoadFailed from "@/components/LoadFailed";
import { getReviewedToday, dailyGoal } from "@/lib/daily";
import { BEFORE_FIRST_READ, readSettled, pressedRetry, saysItCouldNotRead, offersRetry, type ReloadState } from "@/lib/reload-state";
import { xpFromCards, levelStanding, levelName } from "@/lib/gamification";
import { dayKey, localDateKey, streakFromDays } from "@/lib/dates";
import { managePlanUrl } from "@/lib/checkout";
import { CheckoutLink } from "@/components/CheckoutLink";
import { NewTabLink } from "@/components/NewTabLink";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { useFunnelOnce } from "@/lib/use-funnel";
import { readProfile } from "@/lib/profile";
import { isPlan, planRank } from "@/lib/plan";
import { fetchAllRows } from "@/lib/paged";
import { readStudyPacks } from "@/lib/study-packs";
import { storedCardCount } from "@/lib/pack-shape";
import { buildReviewQueue, scheduledToday, type QueuePack, type QueueProgress } from "@/lib/review-queue";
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
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, setPlan);
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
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
  const [reviewedToday, setReviewedToday] = useState(0);
  /**
   * The library, or `null` for a library nobody managed to read.
   *
   * Same distinction as the streak below and the calendar beside it, and for
   * the same reason: these two are counted over `packsRes.rows`, which arrives
   * empty when the read failed and short when it was capped. Zero packs and
   * zero cards is a sentence about a student who has not started, and it was
   * being said to students with a hundred decks whose wifi dropped.
   */
  const [packsCount, setPacksCount] = useState<number | null>(null);
  const [totalCards, setTotalCards] = useState<number | null>(null);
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
      setStreak(12); setDueCount(16); setReviewedToday(4); setPacksCount(8); setTotalCards(214);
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
        const [profileRes, packsRes, progressRes, sessionsRes] = await Promise.all([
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
        ]);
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
        const libraryWhole = !packsRes.error && packsRes.complete;
        const packs = packsRes.rows.filter((p) => !packsRes.sharedIds.has(p.id));
        setPacksCount(libraryWhole ? packs.length : null);
        setTotalCards(libraryWhole ? packs.reduce((n, p) => n + storedCardCount(p.flashcards), 0) : null);
        // `rows` is newest-first by `created_at`, so this is the newest pack
        // the student made — not the one they last had open, which nothing
        // here can know. See the state declaration.
        if (packs[0]) setNewestPack({ id: packs[0].id, title: packs[0].title, cards: storedCardCount(packs[0].flashcards) });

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

  // Derived stats
  //
  // The rung comes off the card total and nothing else, so it is known exactly
  // when the total is. `xpFromCards` multiplies, and an unread library handed
  // to it as a zero multiplies to zero — a student on the bottom rung with an
  // empty bar, which is a demotion rendered as confidently as a real one.
  const level = totalCards === null ? null : levelStanding(xpFromCards(totalCards));
  const { goal, progress: goalProgress } = dailyGoal(reviewedToday, scheduledCount);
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
    // lib/plan.ts.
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
  const offersUpgrade = ready && plan === "free";
  useFunnelOnce("upgrade_shown", offersUpgrade, { userId, email: userEmail ?? undefined });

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
          transition: "background 0.3s ease, border-color 0.3s ease",
        }}>
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <NavLogo size={36} />
          <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
        </div>
        <div className="flex items-center gap-3">
          {/* The one always-visible road to the pricing page. Strictly
              `=== "free"`: plan is null until the profile read answers, and a
              button drawn on a guess would flash at every subscriber. Desktop
              only — on a phone this bar has no room left, and the bottom nav's
              crown tab is the mobile answer. */}
          {plan === "free" && (
            <Link href="/upgrade" className="hidden sm:inline-flex btn-glow rounded-full px-4 py-2 text-sm transition"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("nav.upgrade")}
            </Link>
          )}
          {/* `isPlan`, not `plan`: the ternary below ends in "Max", so a tier
              this build hasn't heard of wore the Max badge. A badge naming the
              wrong plan is worse than no badge — /settings and /profile draw
              the same line. */}
          {isPlan(plan) && (
            <div className="hidden sm:block rounded-full px-3 py-1 text-xs font-medium"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
              {plan === "free" ? t("common.free") : plan === "pro" ? "Pro" : "Max"}
            </div>
          )}
          <Link href="/profile" className="hidden sm:block btn-ghost rounded-full px-4 py-2 text-sm font-medium"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("home.profile")}</Link>
          <LanguageSelector />
          <Link href="/settings" aria-label={t("nav.settings")} className="btn-ghost rounded-full p-2.5 flex items-center justify-center"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            <GearSix aria-hidden size={16} />
          </Link>
          {/* Was `signOut()` then `setLoggedIn(false)` in the parent: a state
              change, so a sign-out the server never confirmed left the session
              in storage AND the client holding it in memory. See lib/sign-out.ts. */}
          <button onClick={() => void signOutOfThisDevice(loadSupabase())}
            className="btn-ghost rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("home.signOut")}</button>
        </div>
      </div>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 pb-24 pt-8">
        {/* Greeting */}
        <div className="mb-8">
          <p className="text-sm mb-1.5" style={{ color: S.muted }}>{dateStr}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight" style={{ color: S.text }}>
            {greeting}{username ? `, ${username}` : ""}
          </h1>
        </div>

        {/* The phone counterpart of the nav's Upgrade button: the plan banner
            proper sits below the whole toolkit, which on a phone is a lot of
            thumb before the first mention of paying. Same strict `=== "free"`
            gate, same keys as the banner so there is one sentence to keep true. */}
        {plan === "free" && (
          <Link href="/upgrade"
            className="sm:hidden mb-6 rounded-2xl p-4 flex items-center gap-3"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <Icon name="crown" aria-hidden size={20} color="var(--primary)" className="shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold" style={{ color: S.text }}>{t("home.planBannerTitle")}</span>
              <span className="block text-xs mt-0.5" style={{ color: S.muted }}>{t("home.planBannerSub")}</span>
            </span>
            <span aria-hidden className="text-lg" style={{ color: S.primary }}>→</span>
          </Link>
        )}

        {/* A pack from the /try demo that never made it into the account */}
        <PendingPackBanner accountCreated={accountCreated} />

        {/* Action zone (left) + momentum rail (right) */}
        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start mb-10">
        <div className="min-w-0 flex flex-col gap-5">

        {/* Today hero */}
        <div className="rounded-3xl p-7 sm:p-9 relative overflow-hidden"
          style={{ background: S.surface, border: `1px solid ${dueCount > 0 ? TINT_BORDER : S.border}` }}>
          <div className="pointer-events-none absolute inset-0" aria-hidden
            style={{ background: "radial-gradient(560px 300px at 8% 0%, color-mix(in srgb, var(--primary) 11%, transparent), transparent 70%)" }} />
          <div className="relative grid lg:grid-cols-[1fr_auto] gap-8 items-center">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>{t("home.today")}</p>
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
                  <h2 className="font-display text-2xl sm:text-[2.1rem] font-bold leading-tight" style={{ color: S.text }}>
                    {dueCount > 0
                      ? t("home.dueHeading", { count: dueCount })
                      : packsCount === 0
                        ? t("home.firstPackHeading")
                        : t("home.allClearHeading")}
                  </h2>
                  <p className="mt-3 text-sm sm:text-base max-w-md leading-relaxed" style={{ color: S.muted }}>
                    {dueCount > 0
                      ? streak !== null && streak > 0
                        ? t("home.dueStreakSub", { streak, mins: Math.max(2, Math.ceil(dueCount / 6)) })
                        : t("home.dueNoStreakSub")
                      : packsCount === 0
                        ? t("home.firstPackSub")
                        : streak === null || streak > 0
                          ? t("home.aheadStreakSub")
                          : t("home.aheadNoStreakSub")}
                  </p>
                </>
              )}
              <div className="mt-6 flex flex-wrap gap-3">
                {dueCount > 0 ? (
                  <>
                    <Link href="/review" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      {t("home.startReview")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                    </Link>
                    <Link href="/upload" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                      {t("home.newPackPlus")}
                    </Link>
                  </>
                ) : (
                  <>
                    <Link href="/upload" className="btn-glow inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      {packsCount === 0 && !loadFailed ? t("home.createFirstPack") : t("home.newPackPlus")} <Icon name="arrowRight" weight={2.25} aria-hidden size={15} />
                    </Link>
                    {/* `packsCount === null` is the failed read, which is the
                        case `loadFailed` already covers — the link stays,
                        because a library we could not count is not a library
                        with nothing in it to browse. */}
                    {(packsCount === null || packsCount > 0 || loadFailed) && (
                      <Link href="/dashboard" className="btn-ghost inline-flex items-center rounded-full px-5 py-3 text-sm font-medium"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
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
                <ProgressRing progress={goalProgress} size={132} stroke={11}>
                  <p className="text-xl font-bold leading-tight" style={{ color: S.text }}>
                    {reviewedToday}<span className="text-sm" style={{ color: S.muted }}>/{goal}</span>
                  </p>
                  <p className="text-[10px] uppercase tracking-wide" style={{ color: S.muted }}>{t("home.reviewedToday")}</p>
                </ProgressRing>
              </div>
            )}
          </div>
        </div>

        {/* The newest pack in the library — see `newestPack` above for why the
            label names creation order rather than promising a resumed session. */}
        {newestPack && (
          <Link href={`/pack/${newestPack.id}`}
            className="group flex items-center gap-4 rounded-2xl p-4 sm:p-5 transition-colors"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}
            onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
            onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
            <div className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: TINT, border: `1px solid ${S.border}` }}>
              <Icon name="book" aria-hidden size={20} color="var(--primary)" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider" style={{ color: S.muted }}>{t("home.newestPack")}</p>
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
        <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4 mt-1" style={{ color: S.muted }}>{t("home.quickActions")}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {quickActions.map((q) => {
            return (
              <Link key={q.href} href={q.href}
                className="flex items-center gap-3 rounded-2xl p-4 transition-colors"
                style={{ background: S.surface, border: `1px solid ${S.border}` }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: TINT }}>
                  <Icon name={q.icon} aria-hidden size={17} color="var(--primary)" />
                </div>
                <span className="text-sm font-medium" style={{ color: S.text }}>{q.label}</span>
              </Link>
            );
          })}
        </div>
        </div>

        {/* Contextual upgrade nudge — engaged free users only, dismissible.
            The nudge is for a student who has built enough to be near the free
            limit, so an uncounted library is not evidence for it either way:
            below the threshold it would be silent about a real limit, above it
            it would sell a plan on a number nobody read. */}
        {plan && packsCount !== null && (
          <UpgradeNudge plan={plan} packsCount={packsCount} userId={userId} email={userEmail} reported={offersUpgrade} />
        )}

        </div>{/* end left column */}

        {/* Momentum rail */}
        <aside className="rounded-3xl p-6 flex flex-col gap-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.muted }}>{t("home.momentum")}</p>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-5xl font-bold leading-none" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>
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
              {reviewedToday > 0 ? t("home.cardsReviewedToday", { count: reviewedToday }) : t("home.nothingReviewed")}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Rendered before the pair goes into the list, so each tile's dash
                is next to the count it stands in for. Through `formatNumber`
                too: these were the last two bare numbers on the screen, so the
                library totals were the one place still counting in ASCII
                digits under a heading that wasn't. */}
            {([
              [packsCount === null ? "—" : formatNumber(locale, packsCount), t("home.packsBuilt")],
              [totalCards === null ? "—" : formatNumber(locale, totalCards), t("home.cardsCreated")],
            ] as [string, string][]).map(([n, label]) => (
              <div key={label} className="rounded-xl px-3.5 py-3" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <p className="font-display text-xl font-bold leading-tight" style={{ color: S.text, fontVariantNumeric: "tabular-nums" }}>{n}</p>
                <p className="text-[11px] mt-0.5" style={{ color: S.muted }}>{label}</p>
              </div>
            ))}
          </div>

          <div className="pt-5" style={{ borderTop: `1px solid ${S.border}` }}>
            <p className="text-[11px] font-medium uppercase tracking-wider mb-3" style={{ color: S.muted }}>{t("home.studyActivity")}</p>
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
              <div className="h-full rounded-full" style={{ width: `${level.progress}%`, background: S.primary, transition: "width 0.9s cubic-bezier(0.22,1,0.36,1)" }} />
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
        </div>{/* end action zone grid */}

        {/* Toolkit */}
        <p className="text-xs font-medium uppercase tracking-[0.2em] mb-4" style={{ color: S.muted }}>{t("home.yourToolkit")}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 mb-10">
          {TOOLKIT.map((item) => {
            const accessible = canAccess(item.access);
            const badge = item.access === "pro" ? "Pro" : item.access === "max" ? "Max" : null;
            const inner = (
              <>
                <div className="h-10 w-10 rounded-xl flex items-center justify-center mb-3.5"
                  style={{ background: TINT, border: `1px solid ${S.border}` }}>
                  <Icon name={item.icon} aria-hidden size={19} color="var(--primary)" />
                </div>
                <h3 className="text-sm font-semibold" style={{ color: accessible ? S.text : S.muted }}>{item.title}</h3>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: S.muted }}>{item.desc}</p>
              </>
            );
            if (accessible) {
              if (item.href === "#ai-tutor") {
                // The one card here that isn't a destination — the tutor is
                // already on this page, so this opens it rather than navigating.
                // It still has to be a real <button>: a <div onClick> takes no
                // focus and answers no key, which made the single card only
                // paying students can see the single card a keyboard couldn't
                // reach. As a button it gets Enter, Space and the focus ring in
                // globals.css for free; `text-left` because a button centres its
                // text and the <Link> siblings beside it don't.
                return (
                  <button key={item.href} type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("open-ai-tutor"))}
                    className="w-full text-left rounded-2xl p-5 transition-colors"
                    style={{ background: S.surface, border: `1px solid ${S.border}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                    {inner}
                  </button>
                );
              }
              return (
                <Link key={item.href} href={item.href}
                  className="rounded-2xl p-5 transition-colors"
                  style={{ background: S.surface, border: `1px solid ${S.border}` }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary)")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}>
                  {inner}
                </Link>
              );
            }
            return (
              <div key={item.href} className="rounded-2xl p-5 relative" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                  <Icon name="lock" weight={2.25} aria-hidden size={10} /> {badge}
                </div>
                {/* No dimming. `inner` already says locked — its heading is
                    painted `--muted` instead of `--text` when `accessible` is
                    false — and the pitch for a feature is the copy that has to
                    convince somebody to pay for it. Fading it to 2.5:1 made the
                    one thing on this screen asking for money the hardest thing
                    on it to read. */}
                {inner}
                {/* Anybody already paying who reaches for Max goes through the
                    portal, which prorates what they've already paid. A second
                    checkout would charge them twice for overlapping months —
                    and `plan === "pro"` was the wrong way to ask who is paying,
                    because a tier this build doesn't recognise fell to the
                    checkout branch and was sold a plan it may already outrank.
                    `planRank` of an unread plan is -1, so null still buys. */}
                {badge === "Max" && planRank(plan) > planRank("free") ? (
                  <NewTabLink href={managePlanUrl(portalUrl)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] transition"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("home.switchToMaxProrated")} <Icon name="arrowRight" weight={2.25} aria-hidden size={11} />
                  </NewTabLink>
                ) : (
                  <CheckoutLink plan={badge === "Pro" ? "pro" : "max"} userId={userId} email={userEmail}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] transition"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {/* The shared label, price and all. This card had a `home.`
                        label of its own that said "Upgrade to {badge}" with the
                        number nowhere on the button — the last place in the app
                        that asked for money without naming it; see the note over
                        `common.upgradePro`. Split on `badge` the same way the
                        `plan` prop above it is, so the label and the checkout it
                        opens cannot name different tiers. */}
                    {t(badge === "Pro" ? "common.upgradePro" : "common.upgradeMax")} <Icon name="arrowRight" weight={2.25} aria-hidden size={11} />
                  </CheckoutLink>
                )}
              </div>
            );
          })}
        </div>

        {/* Plan banner */}
        {plan === "free" && (
          <div className="rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
            <div>
              <p className="font-semibold" style={{ color: S.text }}>{t("home.planBannerTitle")}</p>
              <p className="text-sm mt-0.5" style={{ color: S.muted }}>{t("home.planBannerSub")}</p>
            </div>
            <div className="flex gap-3 flex-wrap">
              <CheckoutLink plan="pro" userId={userId} email={userEmail}
                className="rounded-full px-4 py-2 text-sm transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                {t("common.upgradePro")}
              </CheckoutLink>
              <CheckoutLink plan="max" userId={userId} email={userEmail}
                className="btn-ghost rounded-full px-4 py-2 text-sm font-medium"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {t("common.upgradeMax")}
              </CheckoutLink>
            </div>
          </div>
        )}
        {plan === "pro" && (
          <p className="text-xs" style={{ color: S.muted }}>
            {t("home.onProPrefix")}{" "}
            <NewTabLink href={managePlanUrl(portalUrl)} className="underline" style={{ color: S.accent }}>
              {t("home.onProLink")}
            </NewTabLink>{" "}
            {t("home.onProSuffix")}
          </p>
        )}
      </main>
    </div>
  );
}
