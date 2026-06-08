"use client";

import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";
import { getNextReviewDate } from "@/lib/spaced-repetition";
import { logStudySession } from "@/lib/streak";
import { incrementReviewedToday } from "@/lib/daily";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { Confetti } from "@/components/Confetti";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type Flashcard = { question: string; answer: string };
type Pack = { id: number; title: string; flashcards: Flashcard[] };
type CardProgress = {
  pack_id: number;
  card_index: number;
  ease: string;
  review_count: number;
  next_review?: string;
};

type DueCard = {
  packId: number;
  packTitle: string;
  cardIndex: number;
  question: string;
  answer: string;
  reviewCount: number;
};

export default function ReviewPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState<DueCard[]>([]);
  const [current, setCurrent] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratedCount, setRatedCount] = useState(0);
  const [easyCount, setEasyCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [confetti, setConfetti] = useState(false);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      const today = new Date().toISOString().split("T")[0];
      const [packsRes, progressRes] = await Promise.all([
        supabase.from("packs").select("id, title, flashcards").eq("user_id", userData.user.id),
        supabase.from("card_progress").select("*").eq("user_id", userData.user.id),
      ]);

      const packs = (packsRes.data ?? []) as Pack[];
      const progress = (progressRes.data ?? []) as CardProgress[];

      // Build the due queue across every pack.
      const due: DueCard[] = [];
      for (const p of progress) {
        if (p.next_review && p.next_review <= today) {
          const pack = packs.find((pk) => pk.id === p.pack_id);
          const card = pack?.flashcards?.[p.card_index];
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

      // Shuffle so you don't always review in the same order.
      for (let i = due.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [due[i], due[j]] = [due[j], due[i]];
      }

      setQueue(due);
      setLoading(false);
    }
    load();
  }, []);

  const rate = useCallback(
    async (ease: "easy" | "medium" | "hard") => {
      if (!userId) return;
      const card = queue[current];
      if (!card) return;

      const reviewCount = card.reviewCount + 1;
      const nextReview = getNextReviewDate(ease, reviewCount);

      // Update DB (card_progress already exists for due cards).
      await supabase
        .from("card_progress")
        .update({ ease, review_count: reviewCount, next_review: nextReview })
        .eq("user_id", userId)
        .eq("pack_id", card.packId)
        .eq("card_index", card.cardIndex);

      incrementReviewedToday(1);
      logStudySession(userId);
      setRatedCount((n) => n + 1);
      if (ease === "easy") setEasyCount((n) => n + 1);

      setFlipped(false);
      if (current < queue.length - 1) {
        setCurrent((c) => c + 1);
      } else {
        setFinished(true);
        setConfetti(true);
      }
    },
    [userId, queue, current]
  );

  // Keyboard shortcuts
  useEffect(() => {
    if (loading || finished || queue.length === 0) return;
    function onKey(e: KeyboardEvent) {
      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped) {
        if (e.key === "1") rate("hard");
        if (e.key === "2") rate("medium");
        if (e.key === "3") rate("easy");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loading, finished, queue.length, flipped, rate]);

  // ── Loading ──
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  const total = queue.length;
  const card = queue[current];

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <Confetti fire={confetti} onDone={() => setConfetti(false)} />

      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={36} />
          <span className="text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-3 sm:px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          ← Dashboard
        </Link>
      </nav>

      <main className="mx-auto max-w-2xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {/* Empty — nothing due */}
        {!finished && total === 0 && (
          <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 50% 0%, rgba(16,185,129,0.12), transparent 60%)" }} />
            <div className="relative">
              <div className="text-6xl mb-4">🎉</div>
              <h1 className="text-2xl font-semibold tracking-tight">You&rsquo;re all caught up</h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                No cards are due for review right now. Come back tomorrow to keep your streak going — or study a pack ahead of schedule.
              </p>
              <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
                <Link href="/dashboard" className="rounded-full px-6 py-3 text-sm font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  Back to dashboard
                </Link>
                <Link href="/upload" className="rounded-full px-6 py-3 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  + New pack
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Completion */}
        {finished && (
          <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.primary}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 50% 0%, rgba(16,185,129,0.18), transparent 60%)" }} />
            <div className="relative">
              <div className="text-6xl mb-4">✅</div>
              <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
                Daily review complete
              </h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                You reviewed {ratedCount} card{ratedCount !== 1 ? "s" : ""} and locked in {easyCount}. Your streak is safe. 🔥
              </p>
              <div className="mt-6 grid grid-cols-2 gap-3 max-w-xs mx-auto">
                <div className="rounded-2xl p-4" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="text-2xl font-bold" style={{ color: S.primary }}>{ratedCount}</p>
                  <p className="text-xs" style={{ color: S.muted }}>reviewed</p>
                </div>
                <div className="rounded-2xl p-4" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  <p className="text-2xl font-bold" style={{ color: S.primary }}>{easyCount}</p>
                  <p className="text-xs" style={{ color: S.muted }}>mastered</p>
                </div>
              </div>
              <Link href="/dashboard" className="btn-glow mt-7 inline-flex rounded-full px-8 py-3.5 text-sm font-semibold"
                style={{ background: S.primary, color: S.primaryDark }}>
                Back to dashboard →
              </Link>
            </div>
          </div>
        )}

        {/* Active session */}
        {!finished && total > 0 && card && (
          <div>
            {/* Header + progress */}
            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight">Daily Review</h1>
                  <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                    from <span style={{ color: S.accent }}>{card.packTitle}</span>
                  </p>
                </div>
                <span className="text-sm font-medium" style={{ color: S.primary }}>
                  {current + 1} / {total}
                </span>
              </div>
              <div className="h-2 w-full rounded-full" style={{ background: S.border }}>
                <div className="h-2 rounded-full transition-all duration-300"
                  style={{ width: `${((current + 1) / total) * 100}%`, background: S.primary }} />
              </div>
            </div>

            {/* Card */}
            <button type="button" onClick={() => setFlipped((f) => !f)}
              className="w-full [perspective:1200px] text-left">
              <div className={`relative h-72 sm:h-80 w-full rounded-3xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}>
                {/* Front */}
                <div className="absolute inset-0 flex flex-col justify-between rounded-3xl p-7 [backface-visibility:hidden]"
                  style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Question</span>
                  <p className="text-xl sm:text-2xl font-medium leading-relaxed" style={{ color: S.text }}>{card.question}</p>
                  <span className="text-xs" style={{ color: S.muted }}>Tap or press Space to flip</span>
                </div>
                {/* Back */}
                <div className="absolute inset-0 flex flex-col justify-between rounded-3xl p-7 [backface-visibility:hidden] [transform:rotateY(180deg)]"
                  style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                  <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Answer</span>
                  <p className="text-lg sm:text-xl leading-relaxed" style={{ color: S.text }}>{card.answer}</p>
                  <span className="text-xs" style={{ color: S.muted }}>How well did you know it?</span>
                </div>
              </div>
            </button>

            {/* Rating */}
            <div className="mt-6">
              {flipped ? (
                <div className="flex gap-3">
                  <button onClick={() => rate("hard")}
                    className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
                    style={{ background: "#1A0A0A", border: "1px solid #F87171", color: "#F87171" }}>
                    Hard <span className="opacity-60 text-xs">1</span>
                  </button>
                  <button onClick={() => rate("medium")}
                    className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
                    style={{ background: "#1A1000", border: "1px solid #F59E0B", color: "#F59E0B" }}>
                    Medium <span className="opacity-60 text-xs">2</span>
                  </button>
                  <button onClick={() => rate("easy")}
                    className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
                    style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                    Easy <span className="opacity-60 text-xs">3</span>
                  </button>
                </div>
              ) : (
                <button onClick={() => setFlipped(true)}
                  className="w-full rounded-2xl py-4 text-sm font-semibold transition"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  Show answer
                </button>
              )}
            </div>

            <p className="mt-5 text-center text-xs" style={{ color: S.muted }}>
              {ratedCount} reviewed this session · {total - current - 1} left after this
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
