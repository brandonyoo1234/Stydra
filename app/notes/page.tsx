"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

export default function LiveNotesPage() {
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saved, setSaved] = useState(false);
  const [packId, setPackId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<{ step: number; heading: string; content: string }[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<{ term: string; definition: string }[]>([]);
  const [flashcards, setFlashcards] = useState<{ question: string; answer: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [timer, setTimer] = useState(0);
  const [supported, setSupported] = useState(true);
  const recognitionRef = useRef<InstanceType<typeof window.SpeechRecognition> | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const transcriptRef = useRef("");

  useEffect(() => {
    if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
      setSupported(false);
    }
  }, []);

  function startRecording() {
    const SpeechRecognition = (window as Window & { SpeechRecognition?: typeof window.SpeechRecognition; webkitSpeechRecognition?: typeof window.SpeechRecognition }).SpeechRecognition || (window as Window & { webkitSpeechRecognition?: typeof window.SpeechRecognition }).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let interim = "";
      let final = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          final += result[0].transcript + " ";
        } else {
          interim += result[0].transcript;
        }
      }

      if (final) {
        transcriptRef.current += final;
        setTranscript(transcriptRef.current);
      }
      setInterimTranscript(interim);
    };

    recognition.onerror = () => {
      setError("Microphone error. Make sure you've allowed microphone access.");
      stopRecording();
    };

    recognition.onend = () => {
      if (recording) recognition.start();
    };

    recognition.start();
    recognitionRef.current = recognition;
    setRecording(true);
    setError(null);

    timerRef.current = setInterval(() => {
      setTimer((t) => t + 1);
    }, 1000);
  }

  function stopRecording() {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setRecording(false);
    setInterimTranscript("");
    if (timerRef.current) clearInterval(timerRef.current);
  }

  async function generateFromTranscript() {
    if (!transcript.trim()) { setError("No transcript to generate from."); return; }
    setGenerating(true);
    setError(null);

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: transcript }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to generate");

      setTitle(data.title);
      setStudyGuide(data.study_guide ?? []);
      setKeyConcepts(data.key_concepts ?? []);
      setFlashcards(data.flashcards ?? []);

      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        const { data: savedData } = await supabase.from("packs").insert({
          user_id: userData.user.id,
          title: data.title,
          study_guide: data.study_guide,
          key_concepts: data.key_concepts,
          flashcards: data.flashcards,
        }).select().single();
        if (savedData) { setPackId(savedData.id); setSaved(true); }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }

    setGenerating(false);
  }

  function reset() {
    setTranscript("");
    setInterimTranscript("");
    setTitle("");
    setStudyGuide([]);
    setKeyConcepts([]);
    setFlashcards([]);
    setSaved(false);
    setPackId(null);
    setTimer(0);
    transcriptRef.current = "";
  }

  function formatTime(seconds: number) {
    const m = Math.floor(seconds / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  const hasResults = studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0;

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

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">Live Notes</h1>
          <p className="mt-2" style={{ color: S.muted }}>
            Record your lecture. Stydra transcribes it and turns it into flashcards automatically.
          </p>
        </div>

        {!supported && (
          <div className="rounded-2xl p-6 mb-6" style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
            <p className="font-medium mb-1" style={{ color: "#F87171" }}>Browser not supported</p>
            <p className="text-sm" style={{ color: S.muted }}>
              Live Notes requires Chrome or Edge. Please open Stydra in Chrome to use this feature.
            </p>
          </div>
        )}

        {!hasResults && (
          <>
            {/* Recording controls */}
            <div className="rounded-2xl p-8 text-center mb-6"
              style={{ background: S.surface, border: `1px solid ${recording ? S.primary : S.border}` }}>

              {/* Animated mic */}
              <div className="relative mx-auto mb-6 h-24 w-24">
                <div className="h-24 w-24 rounded-full flex items-center justify-center text-4xl"
                  style={{ background: recording ? "#0F2318" : S.bg, border: `2px solid ${recording ? S.primary : S.border}` }}>
                  🎙️
                </div>
                {recording && (
                  <>
                    <div className="absolute inset-0 rounded-full animate-ping opacity-20"
                      style={{ background: S.primary }} />
                    <div className="absolute -inset-2 rounded-full animate-ping opacity-10"
                      style={{ background: S.primary, animationDelay: "0.5s" }} />
                  </>
                )}
              </div>

              {recording ? (
                <>
                  <p className="text-2xl font-semibold mb-1" style={{ color: S.primary }}>
                    {formatTime(timer)}
                  </p>
                  <p className="text-sm mb-6" style={{ color: S.muted }}>Recording in progress...</p>
                  <button onClick={stopRecording}
                    className="rounded-full px-8 py-3.5 text-sm font-medium transition"
                    style={{ background: "#F87171", color: "#fff", fontWeight: 700 }}>
                    ⏹ Stop recording
                  </button>
                </>
              ) : (
                <>
                  <p className="font-medium mb-1" style={{ color: S.text }}>
                    {transcript ? "Recording stopped" : "Ready to record"}
                  </p>
                  <p className="text-sm mb-6" style={{ color: S.muted }}>
                    {transcript ? "Generate your study pack or continue recording" : "Click to start recording your lecture"}
                  </p>
                  <button onClick={startRecording} disabled={!supported}
                    className="rounded-full px-8 py-3.5 text-sm font-medium transition disabled:opacity-50"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                    🎙️ Start recording
                  </button>
                </>
              )}
            </div>

            {/* Live transcript */}
            {(transcript || interimTranscript) && (
              <div className="rounded-2xl p-5 mb-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <p className="text-xs font-medium uppercase tracking-wide mb-3" style={{ color: S.primary }}>
                  Live transcript
                </p>
                <p className="text-sm leading-relaxed" style={{ color: S.text }}>
                  {transcript}
                  <span style={{ color: S.muted }}>{interimTranscript}</span>
                </p>
              </div>
            )}

            {error && (
              <div className="rounded-2xl px-4 py-3 mb-4"
                style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
                <p className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              </div>
            )}

            {transcript && !recording && (
              <div className="flex gap-3">
                <button onClick={generateFromTranscript} disabled={generating}
                  className="flex-1 rounded-full py-3.5 text-sm font-medium transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
                  {generating ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="h-4 w-4 rounded-full border-2 animate-spin"
                        style={{ borderColor: S.primaryDark, borderTopColor: "transparent" }} />
                      Generating study pack...
                    </span>
                  ) : "✨ Generate study pack"}
                </button>
                <button onClick={reset}
                  className="rounded-full px-5 py-3.5 text-sm font-medium transition"
                  style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                  ✕ Clear
                </button>
              </div>
            )}
          </>
        )}

        {/* Results */}
        {hasResults && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
                {saved && (
                  <p className="text-sm mt-1" style={{ color: S.primary }}>✓ Saved to your library</p>
                )}
              </div>
              <div className="flex gap-2">
                {packId && (
                  <Link href={`/pack/${packId}`}
                    className="rounded-full px-4 py-2 text-sm font-medium transition"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    Open pack
                  </Link>
                )}
                <button onClick={reset}
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                  New recording
                </button>
              </div>
            </div>

            {studyGuide.length > 0 && (
              <section className="mb-8">
                <h3 className="text-lg font-semibold mb-3">📖 Study guide</h3>
                <div className="space-y-3">
                  {studyGuide.map((step, i) => (
                    <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                      <span className="text-xs font-medium" style={{ color: S.primary }}>Step {step.step}</span>
                      <p className="font-semibold mt-1" style={{ color: S.text }}>{step.heading}</p>
                      <p className="mt-1 text-sm" style={{ color: S.muted }}>{step.content}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {keyConcepts.length > 0 && (
              <section className="mb-8">
                <h3 className="text-lg font-semibold mb-3">🔑 Key concepts</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {keyConcepts.map((concept, i) => (
                    <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                      <p className="font-semibold" style={{ color: S.text }}>{concept.term}</p>
                      <p className="mt-1 text-sm" style={{ color: S.muted }}>{concept.definition}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {flashcards.length > 0 && (
              <section>
                <h3 className="text-lg font-semibold mb-3">🃏 Flashcards ({flashcards.length})</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {flashcards.map((card, i) => (
                    <div key={i} className="rounded-2xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                      <p className="text-xs font-medium uppercase tracking-wide mb-1" style={{ color: S.primary }}>Q</p>
                      <p className="text-sm font-medium" style={{ color: S.text }}>{card.question}</p>
                      <p className="text-xs font-medium uppercase tracking-wide mt-3 mb-1" style={{ color: S.primary }}>A</p>
                      <p className="text-sm" style={{ color: S.muted }}>{card.answer}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}