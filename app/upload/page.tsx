"use client";

import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION, checkoutWithUser } from "@/lib/checkout";
import { useI18n } from "@/app/language-provider";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type StudyStep = { step: number; heading: string; content: string };
type KeyConcept = { term: string; definition: string };
type Flashcard = { question: string; answer: string };

// Streamed JSONL item shapes emitted by /api/generate when { stream: true }.
type GenItem =
  | { t: "title"; title: string }
  | { t: "step"; step: number; heading: string; content: string }
  | { t: "concept"; term: string; definition: string }
  | { t: "card"; question: string; answer: string };


type InputMode = "text" | "pdf" | "youtube";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_PHOTOS = 5;

// Browsers are inconsistent about the MIME type they report for Office files
// (Windows especially often sends ""), so match on the extension too.
const OFFICE_EXT = /\.(pptx|docx)$/i;

function isDoc(f: File) {
  return f.type === "application/pdf" || OFFICE_EXT.test(f.name);
}

/** Which extraction route handles this file. */
function routeFor(f: File) {
  if (f.type === "application/pdf") return "/api/extract-pdf";
  if (OFFICE_EXT.test(f.name)) return "/api/extract-doc";
  return "/api/extract-image";
}

export default function UploadPage() {
  const { locale, t } = useI18n();
  const [mode, setMode] = useState<InputMode>("text");
  const [notes, setNotes] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  // A PDF (one) or photos of notes (up to MAX_PHOTOS) — never a mix, since the
  // two go to different extraction routes.
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [streaming, setStreaming] = useState(false);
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


  /** Validate a drop/browse selection before it becomes state. */
  function acceptFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;

    const docs = picked.filter(isDoc);
    const images = picked.filter((f) => IMAGE_TYPES.includes(f.type) && !isDoc(f));

    if (docs.length > 0 && images.length > 0) {
      setError(t("uploads.mixedTypes"));
      return;
    }
    if (docs.length === 0 && images.length === 0) {
      setError(t("uploads.unsupported"));
      return;
    }
    if (images.length > MAX_PHOTOS) {
      setError(t("uploads.tooMany", { n: MAX_PHOTOS }));
      return;
    }

    setError(null);
    // Merging several documents would have to happen server-side; take the first.
    setDocFiles(docs.length > 0 ? [docs[0]] : images);
  }

  async function extractFromFiles() {
    if (docFiles.length === 0) return;
    setExtracting(true);
    setError(null);
    try {
      const formData = new FormData();
      for (const f of docFiles) formData.append("file", f);
      const authHdrs = await getAuthHeaders();
      const res = await fetch(routeFor(docFiles[0]), {
        method: "POST",
        headers: authHdrs,
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t("uploads.failed"));
      setNotes(data.text);
      setMode("text");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("uploads.failed"));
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

      // Only the free plan has a visible pack cap now — Pro and Max are
      // unlimited, guarded server-side by the fair-use caps in lib/rate-limit.
      if (userPlan === "free" && used >= 3) {
        setError("You've used all 3 free packs this month. Upgrade to Pro for unlimited packs — your existing packs are safe.");
        return;
      }
    }

    // Reset and switch to the live streaming view — cards appear as the model writes them.
    setStudyGuide([]); setKeyConcepts([]); setFlashcards([]);
    setSaved(false); setPackId(null); setTitle("");
    setStreaming(true);

    // Accumulate in locals (React state is async and would go stale across the read loop).
    const acc = { title: "", steps: [] as StudyStep[], concepts: [] as KeyConcept[], cards: [] as Flashcard[] };

    const handleLine = (line: string) => {
      const s = line.trim();
      if (!s) return;
      let obj: GenItem;
      try { obj = JSON.parse(s) as GenItem; } catch { return; }
      if (obj.t === "title") { acc.title = obj.title; setTitle(obj.title); }
      else if (obj.t === "step") { acc.steps.push({ step: obj.step, heading: obj.heading, content: obj.content }); setStudyGuide([...acc.steps]); }
      else if (obj.t === "concept") { acc.concepts.push({ term: obj.term, definition: obj.definition }); setKeyConcepts([...acc.concepts]); }
      else if (obj.t === "card") { acc.cards.push({ question: obj.question, answer: obj.answer }); setFlashcards([...acc.cards]); }
    };

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ notes, stream: true, language: locale }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error ?? "Failed to generate");
      }
      if (!res.body) throw new Error("No response stream received.");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) handleLine(line);
      }
      if (buf.trim()) handleLine(buf);

      if (acc.cards.length === 0 && acc.steps.length === 0) {
        throw new Error("Generation didn't return any content. Please try again.");
      }

      const finalTitle = acc.title || "Study Pack";
      setTitle(finalTitle);

      // Persist using the session-derived uid, so the save never silently skips
      // because auth state hadn't resolved yet.
      if (!uid) {
        setError("You appear to be signed out, so this pack couldn't be saved. Please sign in and try again.");
      } else {
        const { data: savedData, error: saveError } = await supabase.from("packs").insert({
          user_id: uid, title: finalTitle,
          study_guide: acc.steps, key_concepts: acc.concepts, flashcards: acc.cards,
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
    setStreaming(false);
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
          {t("upload.myPacks")}
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-4 sm:px-6 pb-24">

        {/* ── Input form ──────────────────────────────────────────── */}
        {!hasContent && !streaming && (
          <>
            <div className="mb-8">
              <h1 className="text-3xl font-semibold tracking-tight">{t("upload.heading")}</h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                {t("upload.headingSub")}
              </p>
            </div>

            <div className="flex gap-2 mb-6">
              {([
                { key: "text", label: t("upload.tabNotes") },
                { key: "pdf", label: t("uploads.tabFile") },
                { key: "youtube", label: t("upload.tabYoutube") },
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
                  placeholder={t("upload.notesPlaceholder")}
                  className="min-h-64 w-full resize-y rounded-2xl p-4 text-base leading-relaxed outline-none"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
                <div className="mt-3 flex items-center justify-between">
                  <p className="text-xs" style={{ color: S.muted }}>
                    {notes.length > 0 ? t("upload.charCount", { n: notes.length }) : t("upload.minChars")}
                  </p>
                  <button onClick={handleGenerate} disabled={streaming || notes.trim().length < 50}
                    className="btn-glow rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("upload.generateBtn")}
                  </button>
                </div>
              </>
            )}

            {mode === "pdf" && (
              <div>
                <div onClick={() => fileRef.current?.click()}
                  className="rounded-2xl p-12 text-center cursor-pointer transition"
                  style={{ background: S.surface, border: `2px dashed ${docFiles.length > 0 ? S.primary : S.border}` }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); acceptFiles(e.dataTransfer.files); }}>
                  <div className="text-4xl mb-3">{docFiles[0]?.type.startsWith("image/") ? "🖼️" : "📄"}</div>
                  {docFiles.length === 1 ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{docFiles[0].name}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{(docFiles[0].size / 1024 / 1024).toFixed(2)} MB</p>
                    </>
                  ) : docFiles.length > 1 ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{t("uploads.selectedPhotos", { n: docFiles.length })}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>
                        {(docFiles.reduce((sum, f) => sum + f.size, 0) / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium" style={{ color: S.text }}>{t("uploads.dropFile")}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{t("uploads.browseHint")}</p>
                    </>
                  )}
                </div>
                <input ref={fileRef} type="file" multiple accept=".pdf,.pptx,.docx,image/jpeg,image/png,image/webp"
                  className="hidden" onChange={(e) => acceptFiles(e.target.files)} />
                {docFiles.length > 0 && (
                  <button onClick={extractFromFiles} disabled={extracting}
                    className="mt-4 rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {extracting ? t("upload.extracting") : t("upload.extractGenerate")}
                  </button>
                )}
                {extracting && docFiles[0]?.type.startsWith("image/") && (
                  <p className="mt-3 text-xs" style={{ color: S.muted }}>{t("uploads.readingPhotos")}</p>
                )}
              </div>
            )}

            {mode === "youtube" && (
              <div>
                <div className="rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <label className="block text-sm font-medium mb-2" style={{ color: S.accent }}>{t("upload.youtubeLabel")}</label>
                  <input type="text" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder={t("upload.youtubePlaceholder")}
                    className="w-full rounded-xl px-4 py-3 text-sm outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
                  <p className="mt-2 text-xs" style={{ color: S.muted }}>{t("upload.youtubeHint")}</p>
                </div>
                <button onClick={extractFromYoutube} disabled={extracting || !youtubeUrl.trim()}
                  className="mt-4 rounded-full px-8 py-3.5 text-base font-medium transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {extracting ? t("upload.fetchingTranscript") : t("upload.extractGenerate")}
                </button>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-2xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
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
                  {mode === "pdf" ? t("upload.readingPdf") : t("upload.fetchingYoutube")}
                </p>
              </div>
            )}
          </>
        )}

        {/* ── Results (also renders live while streaming) ──────────── */}
        {(hasContent || streaming) && (
          <>
            {/* Live streaming banner — cards appear underneath as the AI writes them */}
            {streaming && (
              <div className="mb-8 rounded-2xl p-5 flex items-center gap-4 relative overflow-hidden"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="h-10 w-10 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "color-mix(in srgb, var(--primary) 22%, var(--bg))" }}>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-t-transparent"
                    style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: S.text }}>
                    {flashcards.length > 0
                      ? "Writing your flashcards…"
                      : keyConcepts.length > 0
                        ? "Pulling out the key concepts…"
                        : studyGuide.length > 0
                          ? "Building your study guide…"
                          : "Reading your material…"}
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                    {studyGuide.length} steps · {keyConcepts.length} concepts · {flashcards.length} cards so far
                  </p>
                </div>
              </div>
            )}

            {/* Celebration banner */}
            {saved && packId && !streaming && (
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
                save is never silent. One tap retries the insert. Hidden while
                streaming (the pack only saves once generation finishes). */}
            {!saved && !streaming && (
              <div className="mb-8 rounded-2xl p-5" style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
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
              <button onClick={() => { setStudyGuide([]); setKeyConcepts([]); setFlashcards([]); setNotes(""); setSaved(false); setYoutubeUrl(""); setDocFiles([]); setPackId(null); }}
                className="rounded-full px-4 py-2 text-sm transition shrink-0 ml-4"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                + New pack
              </button>
            </div>

            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">{t("upload.stepByStepHeading")}</h2>
              <div className="space-y-3">
                {studyGuide.map((step, i) => (
                  <div key={i} className="rounded-2xl p-5" style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "splashRise 0.35s ease both" }}>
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
                          style={{ background: S.primary, color: S.primaryDark }}>{t("upload.save")}</button>
                      </div>
                    ) : (
                      // A real <button>, not a clickable <div>: this is the only
                      // way to edit a generated step, and a div gets no keyboard
                      // focus, no Enter/Space, and no role for a screen reader.
                      // Children are <span className="block"> because <p> is not
                      // valid content inside a button.
                      <button type="button" onClick={() => setEditingStep(i)} className="w-full text-left cursor-pointer">
                        <span className="block text-xs font-medium" style={{ color: S.primary }}>{t("upload.stepLabel", { n: step.step })}</span>
                        <span className="block font-semibold mt-1" style={{ color: S.text }}>{step.heading}</span>
                        <span className="block mt-1 text-sm" style={{ color: S.muted }}>{step.content}</span>
                        <span className="block mt-2 text-xs" style={{ color: S.border }}>{t("upload.clickToEdit")}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">{t("upload.keyConceptsHeading")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {keyConcepts.map((concept, i) => (
                  <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "splashRise 0.35s ease both" }}>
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
                          style={{ background: S.primary, color: S.primaryDark }}>{t("upload.save")}</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setEditingConcept(i)} className="w-full text-left cursor-pointer">
                        <span className="block font-semibold" style={{ color: S.text }}>{concept.term}</span>
                        <span className="block mt-1 text-sm" style={{ color: S.muted }}>{concept.definition}</span>
                        <span className="block mt-2 text-xs" style={{ color: S.border }}>{t("upload.clickToEdit")}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h2 className="text-xl font-semibold mb-4">{t("upload.flashcardsHeading")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {flashcards.map((card, i) => (
                  <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}`, animation: "splashRise 0.35s ease both" }}>
                    {editingCard === i ? (
                      <div className="space-y-2">
                        <textarea value={card.question}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], question: e.target.value }; setFlashcards(u); }}
                          placeholder={t("upload.question")}
                          className="w-full text-sm font-medium bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.text, border: `1px solid ${S.border}` }} rows={2} />
                        <textarea value={card.answer}
                          onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], answer: e.target.value }; setFlashcards(u); }}
                          placeholder={t("upload.answer")}
                          className="w-full text-sm bg-transparent rounded-xl p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                        <button onClick={() => { setEditingCard(null); saveEdits(); }}
                          className="rounded-full px-3 py-1 text-xs font-medium"
                          style={{ background: S.primary, color: S.primaryDark }}>{t("upload.save")}</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setEditingCard(i)} className="w-full text-left cursor-pointer">
                        <span className="block text-xs font-medium uppercase tracking-wide mb-1" style={{ color: S.primary }}>{t("upload.question")}</span>
                        <span className="block text-sm font-medium" style={{ color: S.text }}>{card.question}</span>
                        <span className="block text-xs font-medium uppercase tracking-wide mt-3 mb-1" style={{ color: S.primary }}>{t("upload.answer")}</span>
                        <span className="block text-sm" style={{ color: S.muted }}>{card.answer}</span>
                        <span className="block mt-2 text-xs" style={{ color: S.border }}>{t("upload.clickToEdit")}</span>
                      </button>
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
