"use client";

import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/paged";
import { oneRowPerCard } from "@/lib/review-queue";
import { isSessionOutage } from "@/lib/supabase-errors";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { ReviewSession, type SessionCard } from "@/components/ReviewSession";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";


import { coerceCard, type Flashcard } from "@/lib/pack-shape";
type Pack = { id: number; title: string; flashcards: Flashcard[] };
// No `ease`: the filter below is what this screen wants the column for, and
// PostgREST is happy to filter on a column that isn't in the select list. Read
// back it would only be the string "hard" repeated once per weak card.
type CardProgress = {
  pack_id: number;
  card_index: number;
  review_count: number;
};

export default function WeakSpotsPage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    async function load() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      // The spinner did clear here, but on a failed session read the screen
      // then said the student has no weak spots — congratulating them on an
      // outage. Signed out is the gate's job and still says nothing.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[weak-spots] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      const [packsRes, progressRes] = await Promise.all([
        supabase.from("packs").select("id, title, flashcards").eq("user_id", userData.user.id),
        fetchAllRows<CardProgress>(() =>
          supabase.from("card_progress")
            .select("pack_id, card_index, review_count")
            .eq("user_id", userData.user.id)
            .eq("ease", "hard"), "id",
        ),
      ]);

      // A failed read is an empty queue, and an empty queue here reads as
      // "no weak spots" — congratulating a student for having fixed nothing,
      // about the cards they got wrong, which is the list they came to see.
      setLoadFailed(!!packsRes.error || !progressRes.complete);

      const packs = (packsRes.data ?? []) as Pack[];
      const progress = progressRes.rows;

      // One entry per card, not per row: `card_progress` has no unique index
      // on (user, pack, card) yet, and a duplicate row here is the same weak
      // card asked twice in a row. See `oneRowPerCard`.
      const weak: SessionCard[] = [];
      for (const p of oneRowPerCard(progress)) {
        const pack = packs.find((pk) => pk.id === p.pack_id);
        const card = coerceCard(pack?.flashcards?.[p.card_index]);
        if (pack && card) {
          weak.push({
            packId: pack.id,
            packTitle: pack.title,
            cardIndex: p.card_index,
            question: card.question,
            answer: card.answer,
            reviewCount: p.review_count ?? 0,
            // Every card here came from a progress row — that's what `ease`
            // filtered on — so the rating updates that row, never inserts.
            isNew: false,
          });
        }
      }

      // Shuffle so you don't memorise the order
      for (let i = weak.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [weak[i], weak[j]] = [weak[j], weak[i]];
      }

      setQueue(weak);
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[weak-spots] couldn't load the journal:", e);
      setLoadFailed(true);
      setLoading(false);
    });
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
        <div className="text-6xl mb-4" aria-hidden>🎯</div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("weakSpots.noWeakSpots")}</h1>
        <p className="mt-2 text-sm max-w-md mx-auto" style={{ color: S.muted }}>
          {t("weakSpots.noWeakSpotsSub")
            .split(/(\{hard\})/)
            .map((part, i) => (part === "{hard}" ? <span key={i} style={{ color: "#F87171" }}>{t("weakSpots.hard")}</span> : <span key={i}>{part}</span>))}
        </p>
        <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/review" className="rounded-full px-6 py-3 text-sm font-semibold"
            style={{ background: S.primary, color: S.primaryDark }}>{t("weakSpots.goToReview")}</Link>
          <Link href="/dashboard" className="rounded-full px-6 py-3 text-sm font-medium"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("weakSpots.backToDashboard")}</Link>
        </div>
      </div>
    </div>
  );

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
        {/* Above the cards that did arrive; in place of the trophy when none
            did, because "no weak spots" is a claim about data we don't have. */}
        {loadFailed && queue.length > 0 && <LoadFailed onRetry={retry} />}
        {queue.length > 0 && (
          <div className="mb-5 rounded-2xl p-4 flex items-start gap-3"
            style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
            <span className="text-xl shrink-0" aria-hidden>🎯</span>
            <div>
              <p className="text-sm font-semibold" style={{ color: "#F87171" }}>{t("weakSpots.mistakeJournal")}</p>
              <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                {t("weakSpots.journalSub", { count: queue.length })}
              </p>
            </div>
          </div>
        )}

        <ReviewSession
          userId={userId}
          cards={queue}
          title={t("weakSpots.mistakeJournal")}
          completionEmoji="💪"
          completionTitle={t("weakSpots.crushed")}
          completionSubtitle={(rated, easy) => t("weakSpots.crushedSub", { rated, easy })}
          empty={loadFailed ? <LoadFailed onRetry={retry} /> : emptyState}
        />
      </main>
    </div>
  );
}
