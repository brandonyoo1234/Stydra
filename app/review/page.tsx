"use client";

import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/paged";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { localDateKey } from "@/lib/dates";
import { NavLogo } from "@/components/NavLogo";
import { ReviewSession, type SessionCard } from "@/components/ReviewSession";
import { useI18n } from "@/app/language-provider";


import { coerceCard, type Flashcard } from "@/lib/pack-shape";
type Pack = { id: number; title: string; flashcards: Flashcard[] };
type CardProgress = {
  pack_id: number;
  card_index: number;
  ease: string;
  review_count: number;
  next_review?: string;
};

export default function ReviewPage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<SessionCard[]>([]);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      const today = localDateKey();
      const [packsRes, progressRes] = await Promise.all([
        supabase.from("packs").select("id, title, flashcards").eq("user_id", userData.user.id),
        // Paged. This is the review queue itself, and PostgREST caps a select
        // at 1000 rows without saying so — the cards past the cut-off simply
        // weren't offered, and nothing anywhere reported a shorter session.
        fetchAllRows<CardProgress>((from, to) =>
          supabase.from("card_progress")
            .select("pack_id, card_index, ease, review_count, next_review")
            .eq("user_id", userData.user.id).range(from, to)
        ),
      ]);

      const packs = (packsRes.data ?? []) as Pack[];
      const progress = progressRes.rows;

      const due: SessionCard[] = [];
      for (const p of progress) {
        if (p.next_review && p.next_review <= today) {
          const pack = packs.find((pk) => pk.id === p.pack_id);
          const card = coerceCard(pack?.flashcards?.[p.card_index]);
          if (pack && card) {
            due.push({
              packId: pack.id,
              packTitle: pack.title,
              cardIndex: p.card_index,
              question: card.question,
              answer: card.answer,
              reviewCount: p.review_count ?? 0,
            });
          }
        }
      }

      // Shuffle
      for (let i = due.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [due[i], due[j]] = [due[j], due[i]];
      }

      setQueue(due);
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  const emptyState = (
    <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
      style={{ background: S.surface, border: `1px solid ${S.border}` }}>
      <div className="absolute inset-0 pointer-events-none"
        style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 60%)" }} />
      <div className="relative">
        <div className="text-6xl mb-4">🎉</div>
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

      <main className="mx-auto max-w-2xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        <ReviewSession
          userId={userId}
          cards={queue}
          title={t("review.dailyReview")}
          completionEmoji="✅"
          completionTitle={t("review.complete")}
          completionSubtitle={(rated, easy) => t("review.completeSub", { rated, easy })}
          empty={emptyState}
        />
      </main>
    </div>
  );
}
