"use client";

import { supabase } from "@/lib/supabase";
import { useState, useEffect, useCallback, type ReactNode } from "react";
import { gradeCard } from "@/lib/spaced-repetition";
import type { QueuedCard } from "@/lib/review-queue";
import { logStudySession } from "@/lib/streak";
import { incrementReviewedToday } from "@/lib/daily";
import { S } from "@/lib/theme-tokens";
import { Confetti } from "@/components/Confetti";
import { useI18n } from "@/app/language-provider";
import { isShortcutBlocked } from "@/lib/keyboard";


/** Named here because this is the component that consumes it. */
export type SessionCard = QueuedCard;

export function ReviewSession({
  userId,
  cards,
  title,
  completionTitle = "Session complete",
  completionEmoji = "✅",
  completionSubtitle,
  empty,
}: {
  userId: string | null;
  cards: SessionCard[];
  title: string;
  completionTitle?: string;
  completionEmoji?: string;
  completionSubtitle?: (rated: number, easy: number) => string;
  empty: ReactNode;
}) {
  const { t } = useI18n();
  const [current, setCurrent] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratedCount, setRatedCount] = useState(0);
  const [easyCount, setEasyCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [confetti, setConfetti] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  const total = cards.length;
  const card = cards[current];

  const rate = useCallback(
    async (ease: "easy" | "medium" | "hard") => {
      if (!userId || !card) return;
      const { reviewCount, nextReview } = gradeCard(ease, card.reviewCount);

      // The session carries on either way — interrupting a review over a
      // failed write would be worse than a stale schedule. But it gets said:
      // the whole point of rating a card is that the scheduler remembers, and
      // a card that silently comes back tomorrow reads as spaced repetition
      // not working. The pack screen's rating already reports this; this one,
      // the daily review, is where most ratings actually happen.
      //
      // Insert or update, the same branch the pack screen has. A card the
      // student is seeing for the first time has no row yet, and an `update`
      // matching nothing is not an error — PostgREST returns success for zero
      // rows — so the rating would vanish and the card would come back new
      // tomorrow, and every tomorrow after. Not an upsert: that needs a unique
      // constraint on (user_id, pack_id, card_index) which this table does not
      // have yet, and without one it inserts a second row instead of merging.
      const { error } = card.isNew
        ? await supabase.from("card_progress").insert({
            user_id: userId,
            pack_id: card.packId,
            card_index: card.cardIndex,
            ease,
            review_count: reviewCount,
            next_review: nextReview,
          })
        : await supabase
            .from("card_progress")
            .update({ ease, review_count: reviewCount, next_review: nextReview })
            .eq("user_id", userId)
            .eq("pack_id", card.packId)
            .eq("card_index", card.cardIndex);
      // Same sentence as the pack screen — the same thing went wrong.
      setWriteError(error ? t("pack.progressNotSaved") : null);

      incrementReviewedToday(1);
      logStudySession(userId);
      setRatedCount((n) => n + 1);
      if (ease === "easy") setEasyCount((n) => n + 1);

      setFlipped(false);
      if (current < total - 1) {
        setCurrent((c) => c + 1);
      } else {
        setFinished(true);
        setConfetti(true);
      }
    },
    [userId, card, current, total, t]
  );

  useEffect(() => {
    if (finished || total === 0) return;
    function onKey(e: KeyboardEvent) {
      // Same reason as the pack screen: the tutor's chat box is mounted over
      // this session, and Space is both "flip the card" and a character.
      if (isShortcutBlocked(e)) return;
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
  }, [finished, total, flipped, rate]);

  if (total === 0 && !finished) return <>{empty}</>;

  if (finished) {
    return (
      <>
        <Confetti fire={confetti} onDone={() => setConfetti(false)} />
        <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
          style={{ background: S.surface, border: `1px solid ${S.primary}` }}>
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent 60%)" }} />
          <div className="relative">
            <div className="text-6xl mb-4">{completionEmoji}</div>
            <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>{completionTitle}</h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {completionSubtitle
                ? completionSubtitle(ratedCount, easyCount)
                : t("review.completeSub", { rated: ratedCount, easy: easyCount })}
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 max-w-xs mx-auto">
              <div className="rounded-2xl p-4" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <p className="text-2xl font-bold" style={{ color: S.primary }}>{ratedCount}</p>
                <p className="text-xs" style={{ color: S.muted }}>{t("review.reviewed")}</p>
              </div>
              <div className="rounded-2xl p-4" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <p className="text-2xl font-bold" style={{ color: S.primary }}>{easyCount}</p>
                <p className="text-xs" style={{ color: S.muted }}>{t("review.mastered")}</p>
              </div>
            </div>
            <a href="/dashboard" className="btn-glow mt-7 inline-flex rounded-full px-8 py-3.5 text-sm font-semibold"
              style={{ background: S.primary, color: S.primaryDark }}>
              {t("review.backToDashboardArrow")}
            </a>
          </div>
        </div>
      </>
    );
  }

  return (
    <div>
      {/* Header + progress */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="text-xs mt-0.5 flex flex-wrap items-center gap-2" style={{ color: S.muted }}>
              <span>{t("review.from")} <span style={{ color: S.accent }}>{card.packTitle}</span></span>
              {/* Said out loud, because otherwise the three rating buttons ask
                  how well you remembered something nobody has shown you yet,
                  and getting it wrong looks like your own failure. */}
              {card.isNew && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  style={{ background: "color-mix(in srgb, var(--primary) 14%, transparent)", border: `1px solid ${S.primary}`, color: S.primary }}>
                  {t("review.newCard")}
                </span>
              )}
            </p>
          </div>
          <span className="text-sm font-medium" style={{ color: S.primary }}>{current + 1} / {total}</span>
        </div>
        <div className="h-2 w-full rounded-full" style={{ background: S.border }}>
          <div className="h-2 rounded-full transition-all duration-300"
            style={{ width: `${((current + 1) / total) * 100}%`, background: S.primary }} />
        </div>
      </div>

      {writeError && (
        <p role="status" className="mb-4 rounded-2xl px-4 py-3 text-sm"
          style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.muted }}>
          {writeError}
        </p>
      )}

      {/* Card */}
      {/* Both faces stay mounted for the 3D flip, so without aria-hidden a
          screen reader reads the answer straight after the question and the
          card stops being a flashcard at all. */}
      <button type="button" onClick={() => setFlipped((f) => !f)} aria-expanded={flipped} className="w-full [perspective:1200px] text-left">
        <div className={`relative h-72 sm:h-80 w-full rounded-3xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}>
          <div aria-hidden={flipped} className="absolute inset-0 flex flex-col justify-between rounded-3xl p-7 [backface-visibility:hidden]"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("review.question")}</span>
            <p className="text-xl sm:text-2xl font-medium leading-relaxed" style={{ color: S.text }}>{card.question}</p>
            <span className="text-xs" style={{ color: S.muted }}>{t("review.flipHint")}</span>
          </div>
          <div aria-hidden={!flipped} className="absolute inset-0 flex flex-col justify-between rounded-3xl p-7 [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
            <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("review.answer")}</span>
            <p className="text-lg sm:text-xl leading-relaxed" style={{ color: S.text }}>{card.answer}</p>
            <span className="text-xs" style={{ color: S.muted }}>{t("review.ratePrompt")}</span>
          </div>
        </div>
      </button>

      {/* Rating */}
      <div className="mt-6">
        {flipped ? (
          <div className="flex gap-3">
            <button onClick={() => rate("hard")} className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
              style={{ background: "#1A0A0A", border: "1px solid #F87171", color: "#F87171" }}>
              {t("review.hard")} <span className="opacity-60 text-xs">1</span>
            </button>
            <button onClick={() => rate("medium")} className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
              style={{ background: "#1A1000", border: "1px solid #F59E0B", color: "#F59E0B" }}>
              {t("review.medium")} <span className="opacity-60 text-xs">2</span>
            </button>
            <button onClick={() => rate("easy")} className="flex-1 rounded-2xl py-4 text-sm font-semibold transition"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
              {t("review.easy")} <span className="opacity-60 text-xs">3</span>
            </button>
          </div>
        ) : (
          <button onClick={() => setFlipped(true)} className="w-full rounded-2xl py-4 text-sm font-semibold transition"
            style={{ background: S.primary, color: S.primaryDark }}>
            {t("review.showAnswer")}
          </button>
        )}
      </div>

      <p className="mt-5 text-center text-xs" style={{ color: S.muted }}>
        {t("review.sessionFooter", { reviewed: ratedCount, left: total - current - 1 })}
      </p>
    </div>
  );
}
