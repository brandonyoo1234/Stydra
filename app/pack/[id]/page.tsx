"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, use } from "react";
import { createClient } from "@supabase/supabase-js";
import { logStudySession } from "@/lib/streak";
import { getNextReviewDate } from "@/lib/spaced-repetition";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type StudyStep = { step: number; heading: string; content: string };
type KeyConcept = { term: string; definition: string };
type Flashcard = { question: string; answer: string };

type Pack = {
  id: number;
  title: string;
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
  share_id: string | null;
};

type CardProgress = {
  card_index: number;
  ease: string;
  review_count: number;
};

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

function FlashcardItem({
  question, answer, index, onRate, progress
}: Flashcard & {
  index: number;
  onRate: (index: number, ease: "easy" | "medium" | "hard") => void;
  progress?: CardProgress;
}) {
  const [flipped, setFlipped] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={() => setFlipped((prev) => !prev)}
        className="h-48 w-full [perspective:1000px] text-left">
        <div className={`relative h-full w-full rounded-2xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
          style={{ border: `1px solid ${S.border}` }}>
          <div className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden]"
            style={{ background: S.surface }}>
            <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Question</span>
            <p className="text-base font-medium leading-relaxed" style={{ color: S.text }}>{question}</p>
            <span className="text-xs" style={{ color: S.muted }}>Click to reveal answer</span>
          </div>
          <div className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
            <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Answer</span>
            <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
            <span className="text-xs" style={{ color: S.muted }}>Rate how well you knew this</span>
          </div>
        </div>
      </button>

      {/* Rating buttons — show after flipping */}
      {flipped && (
        <div className="flex gap-2">
          <button onClick={() => { onRate(index, "hard"); setFlipped(false); }}
            className="flex-1 rounded-xl py-2 text-xs font-medium transition"
            style={{ background: "#1A0A0A", border: "1px solid #F87171", color: "#F87171" }}>
            Hard
          </button>
          <button onClick={() => { onRate(index, "medium"); setFlipped(false); }}
            className="flex-1 rounded-xl py-2 text-xs font-medium transition"
            style={{ background: "#1A1000", border: "1px solid #F59E0B", color: "#F59E0B" }}>
            Medium
          </button>
          <button onClick={() => { onRate(index, "easy"); setFlipped(false); }}
            className="flex-1 rounded-xl py-2 text-xs font-medium transition"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
            Easy
          </button>
        </div>
      )}

      {/* Show previous rating */}
      {progress && !flipped && (
        <p className="text-xs text-center" style={{ color: S.muted }}>
          Last rated:{" "}
          <span style={{
            color: progress.ease === "easy" ? S.primary : progress.ease === "medium" ? "#F59E0B" : "#F87171"
          }}>
            {progress.ease}
          </span>
        </p>
      )}
    </div>
  );
}

export default function PackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [pack, setPack] = useState<Pack | null>(null);
  const [loading, setLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [cardProgress, setCardProgress] = useState<CardProgress[]>([]);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<StudyStep[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<KeyConcept[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);

  useEffect(() => {
    async function loadPack() {
      const { data } = await supabase.from("packs").select("*").eq("id", id).single();
      if (data) {
        setPack(data);
        setTitle(data.title);
        setStudyGuide(data.study_guide ?? []);
        setKeyConcepts(data.key_concepts ?? []);
        setFlashcards(data.flashcards ?? []);
        if (data.share_id) setShareUrl(`${window.location.origin}/share/${data.share_id}`);
      }

      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        setUserId(userData.user.id);
        logStudySession(userData.user.id);

        const { data: progress } = await supabase
          .from("card_progress")
          .select("*")
          .eq("user_id", userData.user.id)
          .eq("pack_id", id);

        setCardProgress(progress ?? []);
      }

      setLoading(false);
    }
    loadPack();
  }, [id]);

  async function rateCard(cardIndex: number, ease: "easy" | "medium" | "hard") {
    if (!userId) return;

    const existing = cardProgress.find((p) => p.card_index === cardIndex);
    const reviewCount = existing ? existing.review_count + 1 : 1;
    const nextReview = getNextReviewDate(ease, reviewCount);

    if (existing) {
      await supabase.from("card_progress")
        .update({ ease, review_count: reviewCount, next_review: nextReview })
        .eq("user_id", userId)
        .eq("pack_id", id)
        .eq("card_index", cardIndex);
    } else {
      await supabase.from("card_progress").insert({
        user_id: userId,
        pack_id: parseInt(id),
        card_index: cardIndex,
        ease,
        review_count: reviewCount,
        next_review: nextReview,
      });
    }

    setCardProgress((prev) => {
      const filtered = prev.filter((p) => p.card_index !== cardIndex);
      return [...filtered, { card_index: cardIndex, ease, review_count: reviewCount }];
    });
  }

  async function saveEdits() {
    setSaving(true);
    await supabase.from("packs").update({ title, study_guide: studyGuide, key_concepts: keyConcepts, flashcards }).eq("id", id);
    setSaving(false);
    setEditMode(false);
  }

  async function generateShareLink() {
    if (!pack) return;
    setSharing(true);
    const shareId = Math.random().toString(36).substring(2, 10);
    await supabase.from("packs").update({ share_id: shareId }).eq("id", pack.id);
    setShareUrl(`${window.location.origin}/share/${shareId}`);
    setSharing(false);
  }

  function copyLink() {
    if (!shareUrl) return;
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          ← My packs
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>Loading pack...</p>}
        {!loading && !pack && <p className="text-sm" style={{ color: S.muted }}>Pack not found.</p>}

        {!loading && pack && (
          <>
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="flex-1">
                {editMode ? (
                  <input value={title} onChange={(e) => setTitle(e.target.value)}
                    className="text-3xl font-semibold tracking-tight bg-transparent outline-none w-full pb-1"
                    style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                ) : (
                  <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
                )}
                <p className="text-sm mt-1" style={{ color: S.muted }}>
                  {flashcards.length} flashcards ·{" "}
                  {cardProgress.filter(p => p.ease === "easy").length} easy ·{" "}
                  {cardProgress.filter(p => p.ease === "medium").length} medium ·{" "}
                  {cardProgress.filter(p => p.ease === "hard").length} hard
                </p>
              </div>
              <div className="flex gap-2 shrink-0 flex-wrap justify-end">
                {editMode ? (
                  <>
                    <button onClick={() => setEditMode(false)}
                      className="rounded-full px-4 py-2 text-sm font-medium transition"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>Cancel</button>
                    <button onClick={saveEdits} disabled={saving}
                      className="rounded-full px-4 py-2 text-sm font-medium transition disabled:opacity-50"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      {saving ? "Saving..." : "Save changes"}
                    </button>
                  </>
                ) : (
                  <>
                    <Link href={`/quiz/${id}`}
                      className="rounded-full px-4 py-2 text-sm font-medium transition"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      Quiz me
                    </Link>
                    <button onClick={() => setEditMode(true)}
                      className="rounded-full px-4 py-2 text-sm font-medium transition"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>Edit</button>
                    {shareUrl ? (
                      <button onClick={copyLink}
                        className="rounded-full px-4 py-2 text-sm font-medium transition"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                        {copied ? "Copied!" : "Copy link"}
                      </button>
                    ) : (
                      <button onClick={generateShareLink} disabled={sharing}
                        className="rounded-full px-4 py-2 text-sm font-medium transition disabled:opacity-50"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                        {sharing ? "..." : "Share"}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {shareUrl && !editMode && (
              <div className="mb-6 rounded-2xl p-4" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                <p className="text-xs font-medium mb-1" style={{ color: S.primary }}>Share link</p>
                <p className="text-sm break-all" style={{ color: S.accent }}>{shareUrl}</p>
              </div>
            )}

            {/* Study Guide */}
            {studyGuide.length > 0 && (
              <section className="mb-10">
                <h2 className="text-xl font-semibold mb-4">📖 Step by step breakdown</h2>
                <div className="space-y-3">
                  {studyGuide.map((step, i) => (
                    <div key={i} className="rounded-2xl p-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                      {editMode ? (
                        <div className="space-y-2">
                          <input value={step.heading}
                            onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], heading: e.target.value }; setStudyGuide(u); }}
                            className="w-full font-semibold bg-transparent outline-none pb-1"
                            style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                          <textarea value={step.content}
                            onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], content: e.target.value }; setStudyGuide(u); }}
                            className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={3} />
                        </div>
                      ) : (
                        <>
                          <span className="text-xs font-medium" style={{ color: S.primary }}>Step {step.step}</span>
                          <p className="font-semibold mt-1" style={{ color: S.text }}>{step.heading}</p>
                          <p className="mt-1 text-sm" style={{ color: S.muted }}>{step.content}</p>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Key Concepts */}
            {keyConcepts.length > 0 && (
              <section className="mb-10">
                <h2 className="text-xl font-semibold mb-4">🔑 Key concepts</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {keyConcepts.map((concept, i) => (
                    <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                      {editMode ? (
                        <div className="space-y-2">
                          <input value={concept.term}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], term: e.target.value }; setKeyConcepts(u); }}
                            className="w-full font-semibold bg-transparent outline-none pb-1"
                            style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                          <textarea value={concept.definition}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], definition: e.target.value }; setKeyConcepts(u); }}
                            className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                        </div>
                      ) : (
                        <>
                          <p className="font-semibold" style={{ color: S.text }}>{concept.term}</p>
                          <p className="mt-1 text-sm" style={{ color: S.muted }}>{concept.definition}</p>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Flashcards */}
            {flashcards.length > 0 && (
              <section>
                <h2 className="text-xl font-semibold mb-4">🃏 Flashcards</h2>
                <div className="grid gap-6 sm:grid-cols-2">
                  {flashcards.map((card, i) => (
                    editMode ? (
                      <div key={i} className="rounded-2xl p-4 space-y-2" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                        <textarea value={card.question}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], question: e.target.value }; setFlashcards(u); }}
                          placeholder="Question"
                          className="w-full text-sm font-medium bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.text, border: `1px solid ${S.border}` }} rows={2} />
                        <textarea value={card.answer}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], answer: e.target.value }; setFlashcards(u); }}
                          placeholder="Answer"
                          className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                      </div>
                    ) : (
                      <FlashcardItem
                        key={i}
                        question={card.question}
                        answer={card.answer}
                        index={i}
                        onRate={rateCard}
                        progress={cardProgress.find((p) => p.card_index === i)}
                      />
                    )
                  ))}
                </div>
              </section>
            )}

            {studyGuide.length === 0 && keyConcepts.length === 0 && flashcards.length === 0 && (
              <div className="text-center mt-16">
                <p style={{ color: S.muted }}>This pack was created before study guides were added.</p>
                <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Create new pack
                </Link>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}