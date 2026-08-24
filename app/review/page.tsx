"use client";

import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/paged";
import { isSessionOutage } from "@/lib/supabase-errors";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { localDateKey } from "@/lib/dates";
import { NavLogo } from "@/components/NavLogo";
import { ReviewSession, useSessionWarnings, type SessionCard } from "@/components/ReviewSession";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";


import { buildReviewQueue, type QueueProgress } from "@/lib/review-queue";
import { readStudyPacks } from "@/lib/study-packs";
import { Icon } from "@/components/Icon";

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
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Held here rather than inside the session, because the Retry below is
  // what destroys the session. See `useSessionWarnings`.
  const warnings = useSessionWarnings();

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      if (process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).has("mock")) {
        setQueue(MOCK_QUEUE);
        setLoading(false);
        return;
      }

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!alive) return;
      // The spinner did clear here, but on a failed session read the screen
      // then said the queue was empty — a done-for-today message on an outage.
      // Signed out is the gate's job and still says nothing.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[review] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      const [packsRes, progressRes] = await Promise.all([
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
        readStudyPacks(supabase, userData.user.id),
        // Paged. This is the review queue itself, and PostgREST caps a select
        // at 1000 rows without saying so — the cards past the cut-off simply
        // weren't offered, and nothing anywhere reported a shorter session.
        fetchAllRows<QueueProgress>(() =>
          supabase.from("card_progress")
            .select("pack_id, card_index, review_count, next_review")
            .eq("user_id", userData.user.id), "id",
        ),
      ]);
      if (!alive) return;

      // supabase-js reports a dropped connection in `error`, not by throwing,
      // so an unchecked failure arrives here as an empty queue and this screen
      // answers it with "All caught up!". That is the one message that makes a
      // student close the tab without studying, and the streak they lose to it
      // is most of why they came back today. A partial page is the same lie in
      // miniature: the cards past the cut-off were never offered.
      setLoadFailed(!!packsRes.error || !packsRes.complete || !progressRes.complete);

      setQueue(buildReviewQueue(
        packsRes.rows,
        progressRes.rows,
        localDateKey(),
        { progressComplete: progressRes.complete },
      ));
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[review] couldn't load today's queue:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  // Same retry as every other screen that can fail to load: clear the banner,
  // put the spinner back, and run the effect again.
  const retry = () => {
    setLoadFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const emptyState = (
    <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}>
      <div className="absolute inset-0 pointer-events-none"
        style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 60%)" }} />
      <div className="relative">
        <Icon name="burst" size={56} weight={1.2} className="mx-auto mb-4" style={{ color: S.primary }} />
        <h1 className="text-2xl font-semibold tracking-tight">{t("review.allCaughtUp")}</h1>
        <p className="mt-2 text-sm" style={{ color: S.muted }}>
          {t("review.allCaughtUpSub")}
        </p>
        <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/dashboard" className="rounded-full px-6 py-3 text-sm font-semibold"
            style={{ background: S.primary, color: S.primaryDark }}>{t("review.backToDashboard")}</Link>
          <Link href="/upload" className="rounded-full px-6 py-3 text-sm font-medium"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("review.newPack")}</Link>
        </div>
      </div>
    </div>
  );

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
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={36} />
          <span className="text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-3 sm:px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("review.dashboardNav")}</Link>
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
          cards={queue}
          title={t("review.dailyReview")}
          completionIcon="check"
          completionTitle={t("review.complete")}
          completionSubtitle={(s) => t("review.completeSub", { rated: s.rated, easy: s.easy })}
          empty={loadFailed ? <LoadFailed onRetry={retry} /> : emptyState}
          banner={sessionBanner}
          queueIncomplete={loadFailed}
          warnings={warnings}
        />
      </main>
    </div>
  );
}
