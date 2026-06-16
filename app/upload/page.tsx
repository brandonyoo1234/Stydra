"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION, checkoutWithUser } from "@/lib/checkout";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type StudyStep = { step: number; heading: string; content: string };
type KeyConcept = { term: string; definition: string };
type Flashcard = { question: string; answer: string };


type InputMode = "text" | "pdf" | "youtube";

const LOADING_STEPS = [
  { icon: "📖", label: "Reading your notes..." },
  { icon: "🧠", label: "Building your study guide..." },
  { icon: "🃏", label: "Creating flashcards..." },
  { icon: "✨", label: "Almost ready..." },
];

export default function UploadPage() {
  const [mode, setMode] = useState<InputMode>("text");
  const [notes, setNotes] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [packId, setPackId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<StudyStep[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<KeyConcept[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const [editingConcept, setEditingConcept] = useState<number | null>(null);
  const [editingCard, setEditingCard] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
    });
    // Pre-fill sample notes when arriving from onboarding's "try a sample" path.
    try {
      const sample = sessionStorage.getItem("stydra-sample-notes");
      if (sample) {
        setNotes(sample);
        setMode("text");
        sessionStorage.removeItem("stydra-sample-notes");
      }
    } catch {}
  }, []);

  // Cycle through loading steps while generating
  useEffect(() => {
    if (!loading) { setLoadingStep(0); return; }
    let step = 0;
    const iv = setInterval(() => {
      step = Math.min(step + 1, LOADING_STEPS.length - 1);
      setLoadingStep(step);
      if (step === LOADING_STEPS.length - 1) clearInterval(iv);
    }, 2400);
    return () => clearInterval(iv);
  }, [loading]);

  async function extractFromPdf() {
    if (!pdfFile) return;
    setExtracting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", pdfFile);
      const authHdrs = await getAuthHeaders();
      const res = await fetch("/api/extract-pdf", { method: "POST", headers: authHdrs, body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to extract PDF");
      setNotes(data.text);
      setMode("text");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract PDF");
    }
    setExtracting(false);
  }

  async function extractFromYoutube() {
    if (!youtubeUrl.trim()) return;
    setExtracting(true);
    setError(null);
    try {
      const res = await fetch("/api/extract-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ url: youtubeUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to extract transcript");
      setNotes(data.text);
      setMode("text");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract transcript");
    }
    setExtracting(false);
  }

  async function handleGenerate() {
    if (!notes.trim()) { setError("Please add your content first."); return; }
    setLoading(true);
    setError(null);

    // Resolve the user from the session (reads local storage — the same
    // reliable source the API calls use). getUser() makes a network round-trip
    // that can transiently return null and silently skip the save.
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user?.id ?? userId ?? null;
    if (uid) {
      const { data: profile } = await supabase.from("profiles").select("plan").eq("user_id", uid).single();
      const userPlan = profile?.plan ?? "free";

      // Count generations this month from api_usage (not current packs), so the
      // quota can't be reset by deleting packs — matches the server's check.
      const thisMonth = new Date();
      thisMonth.setDate(1);
      thisMonth.setHours(0, 0, 0, 0);
      const { count: usedThisMonth } = await supabase
        .from("api_usage")
        .select("id", { count: "exact", head: true })
        .eq("user_id", uid)
        .eq("route", "generate")
        .gte("created_at", thisMonth.toISOString());
      const used = usedThisMonth ?? 0;

      if (userPlan === "free" && used >= 3) {
        setError("You've used all 3 free packs this month. Upgrade to Pro or Max for more — your existing packs are safe.");
        setLoading(false);
        return;
      }

      if (userPlan === "pro" && used >= 10) {
        setError("You've reached your 10 packs for this month on Pro. Upgrade to Max for unlimited packs.");
        setLoading(false);
        return;
      }
    }

    setStudyGuide([]); setKeyConcepts([]); setFlashcards([]);
    setSaved(false); setPackId(null);

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to generate");
      setTitle(data.title);
      setStudyGuide(data.study_guide ?? []);
      setKeyConcepts(data.key_concepts ?? []);
      setFlashcards(data.flashcards ?? []);

      // Persist the pack using the session-derived uid, so the save never
      // silently skips because auth state hadn't resolved yet.
      if (!uid) {
        setError("You appear to be signed out, so this pack couldn't be saved. Please sign in and try again.");
      } else {
        const { data: savedData, error: saveError } = await supabase.from("packs").insert({
          user_id: uid, title: data.title,
          study_guide: data.study_guide, key_concepts: data.key_concepts, flashcards: data.flashcards,
        }).select().single();
        if (saveError) {
          setError(`Your pack was generated but couldn't be saved: ${saveError.message}`);
        } else if (savedData) {
          setPackId(savedData.id);
          setSaved(true);
          if (!userId) setUserId(uid);
        }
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

  // Re-attempt saving the currently-shown pack (used by the "couldn't save"
  // banner). Resolves the user from the session every time so it works even
  // if the original save was skipped.
  async function retrySave() {
    setRetrying(true);
    setError(null);
    const { data: { session } } = await supabase.auth.getSession();
    const uid = session?.user?.id;
    if (!uid) {
      setError("You're signed out — please sign in again, then retry.");
      setRetrying(false);
      return;
    }
    const { data: savedData, error: saveError } = await supabase.from("packs").insert({
      user_id: uid, title, study_guide: studyGuide, key_concepts: keyConcepts, flashcards,
    }).select().single();
    if (saveError) setError(`Couldn't save: ${saveError.message}`);
    else if (savedData) { setPackId(savedData.id); setSaved(true); }
    setRetrying(false);
  }

  const hasContent = studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-4 sm:px-6 pb-24">

        {/* ── Loading overlay ─────────────────────────────────────── */}
        {loading && (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6"
            style={{ background: S.bg }}>
            <div className="w-full max-w-sm">
              {/* Animated orb */}
              <div className="flex justify-center mb-10">
                <div className="relative h-20 w-20">
                  <div className="absolute inset-0 rounded-full"
                    style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--primary) 35%, transparent), transparent 70%)", animation: "orbPulse 2s ease-in-out infinite" }} />
                  <div className="absolute inset-3 rounded-full flex items-center justify-center text-3xl"
                    style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                    {LOADING_STEPS[loadingStep].icon}
                  </div>
                </div>
              </div>

              {/* Step label */}
              <p className="text-center text-lg font-medium mb-8" style={{ color: S.text }}>
                {LOADING_STEPS[loadingStep].label}
              </p>

              {/* Step dots */}
              <div className="flex items-center justify-center gap-3 mb-10">
                {LOADING_STEPS.map((s, i) => (
                  <div key={i} className="flex flex-col items-center gap-2">
                    <div className="h-2 w-2 rounded-full transition-all duration-500"
                      style={{
                        background: i <= loadingStep ? S.primary : S.border,
                        transform: i === loadingStep ? "scale(1.4)" : "scale(1)",
                      }} />
                  </div>
                ))}
              </div>

              {/* Step list */}
              <div className="space-y-3">
                {LOADING_STEPS.map((s, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-xl px-4 py-2.5 transition-all duration-300"
                    style={{
                      background: i === loadingStep ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : "transparent",
                      border: `1px solid ${i === loadingStep ? S.primary : "transparent"}`,
                      opacity: i > loadingStep ? 0.3 : 1,
                    }}>
                    <span className="text-base">{s.icon}</span>
                    <span className="text-sm" style={{ color: i <= loadingStep ? S.accent : S.muted }}>{s.label}</span>
                    {i < loadingStep && <span className="ml-auto text-xs" style={{ color: S.primary }}>✓</span>}
                    {i === loadingStep && (
                      <div className="ml-auto h-3 w-3 animate-spin rounded-full border-2 border-t-transparent shrink-0"
                        style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                    )}
                  </div>
                ))}
              </div>

              <p className="text-center text-xs mt-8" style={{ color: S.muted }}>
                This usually takes 10–20 seconds
              </p>
            </div>
          </div>
        )}

        {/* ── Input form ──────────────────────────────────────────── */}
        {!hasContent && !loading && (
          <>
            <div className="mb-8">
              <h1 className="text-3xl font-semibold tracking-tight">Turn your notes into a study pack</h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                Flashcards, study guide, key concepts — generated in seconds.
              </p>
            </div>

            <div className="flex gap-2 mb-6">
              {([
                { key: "text", label: "📝 Paste notes" },
                { key: "pdf", label: "📄 Upload PDF" },
                { key: "youtube", label: "▶️ YouTube" },
              ] as const).map((m) => (
                <button key={m.key} onClick={() => { setMode(m.key); setError(null); }}
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={mode === m.key
                    ? { background: S.primary, color: S.primaryDark, fontWeight: 600 }
                    : { border: `1px solid ${S.border}`, color: S.accent }}>
                  {m.label}
                </button>
              ))}
            </div>

            {mode === "text" && (
              <>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
                  placeholder="Paste your lecture notes, textbook excerpts, or study material here..."
                  className="min-h-64 w-full resize-y rounded-2xl p-4 text-base leading-relaxed outline-none"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
                <div className="mt-3 flex items-center justify-between">
                  <p className="text-xs" style={{ color: S.muted }}>
                    {notes.length > 0 ? `${notes.length} characters` : "Minimum ~200 characters for best results"}
                  </p>
                  <button onClick={handleGenerate} disabled={loading || notes.trim().length < 50}
                    className="btn-glow rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    Generate study pack →
                  </button>
                </div>
              </>
            )}

            {mode === "pdf" && (
              <div>
                <div onClick={() => fileRef.current?.click()}
                  className="rounded-2xl p-12 text-center cursor-pointer transition"
                  style={{ background: S.surface, border: `2px dashed ${pdfFile ? S.primary : S.border}` }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files[0];
                    if (file?.type === "application/pdf") setPdfFile(file);
                  }}>
                  <div className="text-4xl mb-3">📄</div>
                  {pdfFile ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{pdfFile.name}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{(pdfFile.size / 1024 / 1024).toFixed(2)} MB</p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium" style={{ color: S.text }}>Drop your PDF here</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>or click to browse</p>
                    </>
                  )}
                </div>
                <input ref={fileRef} type="file" accept=".pdf" className="hidden"
                  onChange={(e) => { const file = e.target.files?.[0]; if (file) setPdfFile(file); }} />
                {pdfFile && (
                  <button onClick={extractFromPdf} disabled={extracting}
                    className="mt-4 rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {extracting ? "Extracting text..." : "Extract & generate pack →"}
                  </button>
                )}
              </div>
            )}

            {mode === "youtube" && (
              <div>
                <div className="rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <label className="block text-sm font-medium mb-2" style={{ color: S.accent }}>YouTube URL</label>
                  <input type="text" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded-xl px-4 py-3 text-sm outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
                  <p className="mt-2 text-xs" style={{ color: S.muted }}>Works with videos that have captions/subtitles enabled.</p>
                </div>
                <button onClick={extractFromYoutube} disabled={extracting || !youtubeUrl.trim()}
                  className="mt-4 rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {extracting ? "Fetching transcript..." : "Extract & generate pack →"}
                </button>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-2xl px-4 py-3"
                style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
                <p className="text-sm" style={{ color: "#F87171" }}>{error}</p>
                {/* Free user at their monthly limit → checkout links */}
                {error.includes("3 free packs") && (
                  <div className="mt-3 flex gap-2 flex-wrap">
                    <a href={userId ? checkoutWithUser(CHECKOUT_PRO, userId) : CHECKOUT_PRO}
                      target="_blank" rel="noopener noreferrer"
                      className="rounded-full px-4 py-2 text-xs"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      Upgrade to Pro
                    </a>
                    <a href={userId ? checkoutWithUser(CHECKOUT_MAX, userId) : CHECKOUT_MAX}
                      target="_blank" rel="noopener noreferrer"
                      className="rounded-full px-4 py-2 text-xs font-medium"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                      Upgrade to Max
                    </a>
                  </div>
                )}
                {/* Pro user at their limit → prorated switch, not a second subscription */}
                {error.includes("on Pro") && (
                  <div className="mt-3 flex items-center gap-2 flex-wrap">
                    <a href={MANAGE_SUBSCRIPTION}
                      target="_blank" rel="noopener noreferrer"
                      className="rounded-full px-4 py-2 text-xs"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      Switch to Max — prorated
                    </a>
                    <span className="text-xs" style={{ color: S.muted }}>
                      Change plan in your customer portal; unused Pro time is credited.
                    </span>
                  </div>
                )}
              </div>
            )}

            {extracting && (
              <div className="mt-6 flex items-center gap-3">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                <p className="text-sm" style={{ color: S.muted }}>
                  {mode === "pdf" ? "Reading your PDF..." : "Fetching YouTube transcript..."}
                </p>
              </div>
            )}
          </>
        )}

        {/* ── Results ─────────────────────────────────────────────── */}
        {hasContent && !loading && (
          <>
            {/* Celebration banner */}
            {saved && packId && (
              <div className="mb-8 rounded-2xl p-6 relative overflow-hidden"
                style={{ background: "color-mix(in srgb, var(--primary) 14%, var(--bg))", border: `1px solid ${S.primary}` }}>
                {/* Subtle glow */}
                <div className="absolute -top-10 -right-10 h-32 w-32 rounded-full pointer-events-none"
                  style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--primary) 20%, transparent), transparent 70%)" }} />

                <div className="relative">
                  <div className="flex items-center gap-3 mb-1">
                    <span className="text-2xl">🎉</span>
                    <h2 className="text-lg font-semibold" style={{ color: S.text }}>
                      Your study pack is ready
                    </h2>
                  </div>
                  <p className="text-sm mb-5 ml-9" style={{ color: S.muted }}>
                    <span style={{ color: S.primary }}>{flashcards.length} flashcards</span>
                    {" · "}
                    <span style={{ color: S.primary }}>{studyGuide.length} study steps</span>
                    {" · "}
                    <span style={{ color: S.primary }}>{keyConcepts.length} key concepts</span>
                  </p>

                  <div className="flex gap-3 flex-wrap ml-9">
                    <Link href={`/pack/${packId}`}
                      className="btn-glow rounded-full px-5 py-2.5 text-sm font-semibold transition"
                      style={{ background: S.primary, color: S.primaryDark }}>
                      Start studying →
                    </Link>
                    <Link href={`/quiz/${packId}`}
                      className="rounded-full px-5 py-2.5 text-sm font-medium transition"
                      style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                      Take a quiz
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {/* Not-saved warning — visible in the results view so a failed
                save is never silent. One tap retries the insert. */}
            {!saved && (
              <div className="mb-8 rounded-2xl p-5" style={{ background: "#1A0F0F", border: "1px solid #F87171" }}>
                <div className="flex items-start gap-3">
                  <span className="text-xl shrink-0">⚠️</span>
                  <div className="flex-1">
                    <p className="text-sm font-semibold" style={{ color: "#F87171" }}>
                      This pack isn&rsquo;t saved yet
                    </p>
                    <p className="text-xs mt-1" style={{ color: S.muted }}>
                      {error ?? "It generated fine but didn't save to My Packs. Your pack is still here — tap retry to save it."}
                    </p>
                    <button onClick={retrySave} disabled={retrying}
                      className="mt-3 rounded-full px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                      style={{ background: S.primary, color: S.primaryDark }}>
                      {retrying ? "Saving..." : "Retry save"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between mb-8">
              <div>
                <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveEdits}
                  className="text-3xl font-semibold tracking-tight bg-transparent border-none outline-none w-full"
                  style={{ color: S.text }} />
              </div>
              <button onClick={() => { setStudyGuide([]); setKeyConcepts([]); setFlashcards([]); setNotes(""); setSaved(false); setYoutubeUrl(""); setPdfFile(null); setPackId(null); }}
                className="rounded-full px-4 py-2 text-sm transition shrink-0 ml-4"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                + New pack
              </button>
            </div>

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

            {/* Bottom CTA */}
            {packId && (
              <div className="mt-12 flex gap-3 justify-center">
                <Link href={`/pack/${packId}`}
                  className="btn-glow rounded-full px-8 py-3.5 text-base font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  Start studying →
                </Link>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
