"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type StudyStep = { step: number; heading: string; content: string };
type KeyConcept = { term: string; definition: string };
type Flashcard = { question: string; answer: string };

const S = {
  bg: "#0A1510",
  surface: "#111D16",
  border: "#1E3028",
  primary: "#10B981",
  primaryDark: "#0A1510",
  text: "#F0FDF4",
  muted: "#4B7A5E",
  accent: "#86EFAC",
};

export default function UploadPage() {
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [packId, setPackId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<StudyStep[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<KeyConcept[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const [editingConcept, setEditingConcept] = useState<number | null>(null);
  const [editingCard, setEditingCard] = useState<number | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
    });
  }, []);

  async function handleGenerate() {
    if (!notes.trim()) { setError("Please paste your notes first."); return; }
    setLoading(true); setError(null);
    setStudyGuide([]); setKeyConcepts([]); setFlashcards([]);
    setSaved(false); setPackId(null);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to generate");
      setTitle(data.title);
      setStudyGuide(data.study_guide ?? []);
      setKeyConcepts(data.key_concepts ?? []);
      setFlashcards(data.flashcards ?? []);
      if (userId) {
        const { data: savedData } = await supabase.from("packs").insert({
          user_id: userId, title: data.title,
          study_guide: data.study_guide, key_concepts: data.key_concepts, flashcards: data.flashcards,
        }).select().single();
        if (savedData) { setPackId(savedData.id); setSaved(true); }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
    setLoading(false);
  }

  async function saveEdits() {
    if (!packId) return;
    await supabase.from("packs").update({ title, study_guide: studyGuide, key_concepts: keyConcepts, flashcards }).eq("id", packId);
  }

  const hasContent = studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24">
        {!hasContent && (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Paste your notes</h1>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Paste your lecture notes, textbook excerpts, or study material here..."
              className="mt-6 min-h-64 w-full resize-y rounded-2xl p-4 text-base leading-relaxed outline-none"
              style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
            />
            <button onClick={handleGenerate} disabled={loading}
              className="mt-4 rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {loading ? "Generating your study pack..." : "Generate study pack"}
            </button>
            {error && (
              <p className="mt-4 rounded-2xl px-4 py-3 text-sm"
                style={{ background: "#1A0F0F", border: "1px solid #3B1A1A", color: "#F87171" }}>
                {error}
              </p>
            )}
          </>
        )}

        {hasContent && (
          <>
            <div className="flex items-center justify-between mb-8">
              <div>
                <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveEdits}
                  className="text-3xl font-semibold tracking-tight bg-transparent border-none outline-none w-full"
                  style={{ color: S.text }} />
                {saved && <p className="text-sm font-medium mt-1" style={{ color: S.primary }}>✓ Saved to your library</p>}
              </div>
              <button onClick={() => { setStudyGuide([]); setKeyConcepts([]); setFlashcards([]); setNotes(""); setSaved(false); }}
                className="rounded-full px-4 py-2 text-sm transition shrink-0 ml-4"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                New pack
              </button>
            </div>

            {/* Study Guide */}
            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">📖 Step by step breakdown</h2>
              <div className="space-y-3">
                {studyGuide.map((step, i) => (
                  <div key={i} className="rounded-2xl p-5" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                    {editingStep === i ? (
                      <div className="space-y-2">
                        <input value={step.heading}
                          onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], heading: e.target.value }; setStudyGuide(u); }}
                          className="w-full font-semibold bg-transparent outline-none pb-1"
                          style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                        <textarea value={step.content}
                          onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], content: e.target.value }; setStudyGuide(u); }}
                          className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={3} />
                        <button onClick={() => { setEditingStep(null); saveEdits(); }}
                          className="rounded-full px-3 py-1 text-xs font-medium"
                          style={{ background: S.primary, color: S.primaryDark }}>Save</button>
                      </div>
                    ) : (
                      <div onClick={() => setEditingStep(i)} className="cursor-pointer">
                        <span className="text-xs font-medium" style={{ color: S.primary }}>Step {step.step}</span>
                        <p className="font-semibold mt-1" style={{ color: S.text }}>{step.heading}</p>
                        <p className="mt-1 text-sm" style={{ color: S.muted }}>{step.content}</p>
                        <p className="mt-2 text-xs" style={{ color: S.border }}>Click to edit</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Key Concepts */}
            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">🔑 Key concepts</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {keyConcepts.map((concept, i) => (
                  <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                    {editingConcept === i ? (
                      <div className="space-y-2">
                        <input value={concept.term}
                          onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], term: e.target.value }; setKeyConcepts(u); }}
                          className="w-full font-semibold bg-transparent outline-none pb-1"
                          style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                        <textarea value={concept.definition}
                          onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], definition: e.target.value }; setKeyConcepts(u); }}
                          className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                        <button onClick={() => { setEditingConcept(null); saveEdits(); }}
                          className="rounded-full px-3 py-1 text-xs font-medium"
                          style={{ background: S.primary, color: S.primaryDark }}>Save</button>
                      </div>
                    ) : (
                      <div onClick={() => setEditingConcept(i)} className="cursor-pointer">
                        <p className="font-semibold" style={{ color: S.text }}>{concept.term}</p>
                        <p className="mt-1 text-sm" style={{ color: S.muted }}>{concept.definition}</p>
                        <p className="mt-2 text-xs" style={{ color: S.border }}>Click to edit</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Flashcards */}
            <section>
              <h2 className="text-xl font-semibold mb-4">🃏 Flashcards</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {flashcards.map((card, i) => (
                  <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                    {editingCard === i ? (
                      <div className="space-y-2">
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
                        <button onClick={() => { setEditingCard(null); saveEdits(); }}
                          className="rounded-full px-3 py-1 text-xs font-medium"
                          style={{ background: S.primary, color: S.primaryDark }}>Save</button>
                      </div>
                    ) : (
                      <div onClick={() => setEditingCard(i)} className="cursor-pointer">
                        <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: S.primary }}>Question</p>
                        <p className="text-sm font-medium" style={{ color: S.text }}>{card.question}</p>
                        <p className="text-xs font-medium uppercase tracking-wide mt-3 mb-1" style={{ color: S.primary }}>Answer</p>
                        <p className="text-sm" style={{ color: S.muted }}>{card.answer}</p>
                        <p className="mt-2 text-xs" style={{ color: S.border }}>Click to edit</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}