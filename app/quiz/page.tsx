"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { cardCount, readCounted, type CountedPack } from "@/lib/pack-counts";
import { readOwnedAndShared } from "@/lib/study-packs";
import { isSessionOutage } from "@/lib/supabase-errors";
import { Icon } from "@/components/Icon";
import { readQuizPickerLabel, type QuizPickerLabel } from "@/lib/quiz-picker-label";

const LINE = `1px solid ${S.border}`;

/**
 * Which pack to be quizzed on.
 *
 * The mobile bottom nav has carried a "Quiz" tab since the redesign that
 * introduced the bar, and it pointed at `/quiz` — which was never a page. A
 * quiz is always a quiz *of a pack*, `/quiz/[id]`, so one of the four tabs
 * every signed-in student sees on a phone opened a 404, and had done since the
 * day the bar shipped. `/quiz` was in PROTECTED_ROUTES the whole time, which is
 * why the guard on that list never caught it: the gate matches a route's
 * children, so `/quiz/[id]` satisfied it.
 *
 * A picker rather than a redirect to the dashboard. The dashboard's cards open
 * the pack, so sending the tab there would leave "quiz me" two more taps away —
 * and quizzing has had no top-level door at all until now, only a button
 * partway down a pack screen.
 *
 * A pack with no cards is listed but not linked. The quiz is built by joining
 * every card into one prompt, so an empty pack sends an empty prompt to
 * /api/quiz: a request that spends the student's quota and can only come back
 * with nothing to answer.
 *
 * A row says what pressing it does. A pack with a quiz left part-way says
 * "Resume" and the question it opens on, a pack whose quiz was finished says
 * the score to beat, and only a pack with neither says "Start quiz". See
 * lib/quiz-picker-label.ts.
 */
type Pack = { id: number; title: string; created_at: string } & CountedPack;

export default function QuizPickerPage() {
  const { t } = useI18n();
  const [packs, setPacks] = useState<Pack[]>([]);
  // What each row says in place of "Start quiz", by pack id. Empty on the
  // server and on the first paint; filled by the load below, from this
  // account's own keys in this browser.
  const [labels, setLabels] = useState<Record<number, QuizPickerLabel>>({});
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // Signed out is handled once, globally, by the gate in
      // app/loading-wrapper.tsx — this route is in PROTECTED_ROUTES and gets
      // sent to /auth with a redirect back here. A session read that *failed*
      // is not that: it used to leave the picker reporting an empty library.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[quiz] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }

      // Not select("*"): a picker needs a title and a card count, not the study
      // guide and key concepts of every pack the student owns — and not the
      // cards either, which is what `readCounted` is for. See lib/pack-counts.ts.
      // `created_at` isn't drawn; it is the order the list is in.
      const userId = userData.user.id;
      // Owned and shared, because a pack a study group shared is a pack this
      // tab offers to quiz you on — see lib/study-packs.ts. Paged inside the
      // count fallback: PostgREST caps a select at 1000 rows in silence, and
      // the packs past the cut-off simply aren't offered.
      const { rows, complete, error } = await readCounted((column) =>
        readOwnedAndShared<Pack>(supabase, userId, (scope) => {
          const q = supabase.from("packs").select(`id, title, created_at, ${column}`);
          return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
        })
      );
      if (!alive) return;

      // supabase-js reports failure in `error` rather than by throwing, so an
      // unchecked read arrives as an empty list — and an empty list here reads
      // as "you have no packs" to a student whose library is full.
      if (error || !complete) console.error("[quiz] couldn't load the packs:", error ?? "incomplete");
      setLoadFailed(!!error || !complete);
      setPacks(rows);
      // Read here, inside the effect and in the same batch as the rows, so a
      // row is never drawn as "Start quiz" and then corrected. Browser storage
      // only: no request is made for it, and it is keyed by this account, so
      // the next student on a shared computer reads none of it. A pack with no
      // cards is not a link and has nothing to say.
      const read: Record<number, QuizPickerLabel> = {};
      for (const pack of rows) if (cardCount(pack) > 0) read[pack.id] = readQuizPickerLabel(userId, pack.id);
      setLabels(read);
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[quiz] couldn't load the packs:", e);
      if (!alive) return;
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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={36} />
          <span className="truncate font-display text-lg font-bold">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
          {t("review.dashboardNav")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("quiz.pickTitle")}</h1>
        <p className="mt-2 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t("quiz.pickSub")}</p>

        {/* Above the packs that did arrive; in place of the empty state when
            none did, because "you have no packs" is a claim about data we
            don't have. */}
        {loadFailed && <LoadFailed onRetry={retry} />}

        {!loadFailed && packs.length === 0 && (
          <div className="panel mt-10 p-8 text-center sm:p-10">
            <h2 className="font-display text-xl font-semibold" style={{ color: S.text }}>{t("quiz.noPacks")}</h2>
            <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t("quiz.noPacksSub")}</p>
            <Link href="/upload" className="btn-glow mt-7 inline-flex items-center justify-center px-5 py-2.5 text-sm">
              {t("quiz.noPacksCta")}
            </Link>
          </div>
        )}

        {packs.length > 0 && (
          <ul className="rows mt-8" style={{ borderTop: LINE, borderBottom: LINE }}>
            {packs.map((pack) => {
              const count = cardCount(pack);
              const label = labels[pack.id];
              const card = (
                <div className="min-w-0">
                  <h2 className="truncate text-base font-medium" style={{ color: S.text }}>{pack.title}</h2>
                  <p className="tnum mt-0.5 text-sm" style={{ color: S.muted }}>
                    {count > 0 ? t("quiz.pickCards", { count }) : t("quiz.noCards")}
                  </p>
                </div>
              );
              // An empty pack stays on the list — it is theirs and hiding it
              // would read as lost work — but as a row, not a link. A link
              // that opens a quiz with nothing in it is worse than no link.
              return count === 0 ? (
                <li key={pack.id} className="py-4">
                  {card}
                </li>
              ) : (
                <li key={pack.id}>
                  <Link href={`/quiz/${pack.id}`} className="group flex items-center justify-between gap-4 py-4 no-underline">
                    {card}
                    {/* Capped as well as `shrink-0`: "Resume · question 4 of 10"
                        is twice the width of "Start quiz", and uncapped on a
                        320 px phone it leaves the title a few letters a line.
                        The words wrap inside the cap and the title keeps the
                        rest of the row. */}
                    <span className="inline-flex max-w-[55%] shrink-0 items-center gap-1.5 text-end text-sm font-medium underline-offset-4 group-hover:underline" style={{ color: S.primary }}>
                      <span className="tnum min-w-0">
                        {label?.kind === "resume"
                          ? t("quiz.resumeAt", { n: label.n, total: label.total })
                          : label?.kind === "score"
                            ? t("quiz.lastScore", { score: label.score, total: label.total })
                            : t("quiz.startQuiz")}
                      </span>
                      {/* "Start quiz →" carries its own arrow in all ten
                          languages (it is the Start button's label too), and
                          the row used to draw a second one after it. */}
                      {label && label.kind !== "start" && <Icon name="arrowRight" aria-hidden size={14} weight={2.25} className="shrink-0" />}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
