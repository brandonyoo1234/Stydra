"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";
import UpgradeWall from "@/components/UpgradeWall";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);


type Pack = {
  id: number;
  title: string;
  study_guide: { step: number; heading: string; content: string }[];
  key_concepts: { term: string; definition: string }[];
  flashcards: { question: string; answer: string }[];
};

export default function PodcastPage() {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [plan, setPlan] = useState<string | null>(null);
  const [podcastsUsed, setPodcastsUsed] = useState(0);
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null);
  const [script, setScript] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Pick the most natural-sounding English voice the device offers.
  function pickVoice(): SpeechSynthesisVoice | null {
    if (typeof window === "undefined" || !window.speechSynthesis) return null;
    const voices = window.speechSynthesis.getVoices();
    return (
      voices.find((v) => /en[-_]US/i.test(v.lang) && /natural|google|samantha|zoe|aaron/i.test(v.name)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang)) ||
      voices.find((v) => v.lang.startsWith("en")) ||
      voices[0] ||
      null
    );
  }

  function speak(text: string) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      setError("Your browser doesn't support audio playback.");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.0;
    u.pitch = 1.0;
    const v = pickVoice();
    if (v) u.voice = v;
    u.onboundary = (e) => setProgress(Math.min(99, Math.round((e.charIndex / text.length) * 100)));
    u.onend = () => { setPlaying(false); setProgress(100); };
    u.onerror = () => setPlaying(false);
    utterRef.current = u;
    window.speechSynthesis.speak(u);
    setPlaying(true);
  }

  // Stop any narration when leaving the page.
  useEffect(() => {
    return () => { if (typeof window !== "undefined") window.speechSynthesis?.cancel(); };
  }, []);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;

      const { data: profile } = await supabase
        .from("profiles")
        .select("plan")
        .eq("user_id", userData.user.id)
        .single();
      setPlan(profile?.plan ?? "free");

      const thisMonth = new Date();
      thisMonth.setDate(1);
      thisMonth.setHours(0, 0, 0, 0);
      const { data: usageData } = await supabase
        .from("podcast_usage")
        .select("id")
        .eq("user_id", userData.user.id)
        .gte("created_at", thisMonth.toISOString());
      setPodcastsUsed(usageData?.length ?? 0);

      const { data } = await supabase
        .from("packs")
        .select("*")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });
      setPacks(data ?? []);
    }
    load();
  }, []);

  async function generateScript(pack: Pack) {
    if (podcastsUsed >= 7) {
      setError("You've used all 7 podcast recaps for this month. Resets on the 1st!");
      return;
    }

    setSelectedPack(pack);
    setGenerating(true);
    setScript(null);
    setError(null);
    setPlaying(false);
    setProgress(0);
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();

    const notes = [
      ...pack.study_guide.map((s) => `${s.heading}: ${s.content}`),
      ...pack.key_concepts.map((c) => `${c.term}: ${c.definition}`),
      ...pack.flashcards.map((f) => `${f.question} - ${f.answer}`),
    ].join("\n");

    try {
      const res = await fetch("/api/podcast", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ notes, title: pack.title }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to generate");
      setScript(data.script);
      setPodcastsUsed((prev) => prev + 1);
      speak(data.script);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSelectedPack(null);
    }
    setGenerating(false);
  }

  function playScript() {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setPlaying(true);
    } else if (script) {
      speak(script);
    }
  }
  function pauseScript() {
    window.speechSynthesis?.pause();
    setPlaying(false);
  }
  function stopScript() {
    window.speechSynthesis?.cancel();
    setPlaying(false);
    setProgress(0);
  }
  function resetAll() {
    stopScript();
    setSelectedPack(null);
    setScript(null);
    setProgress(0);
    setError(null);
  }

  if (plan === null) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
      <p className="text-sm" style={{ color: S.muted }}>Loading...</p>
    </div>
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      {plan !== "max" ? (
        <UpgradeWall
          feature="Podcast Recap"
          requiredPlan="max"
          currentPlan={(plan as "free" | "pro" | "max") ?? "free"}
          description="Turn your study packs into audio recaps you can listen to while walking, commuting, or relaxing. Available exclusively on the Max plan — with premium human-like voice coming soon."
        />
      ) : (
        <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
          <div className="mb-8">
            <h1 className="text-3xl font-semibold tracking-tight">Podcast Recap</h1>
            <p className="mt-2" style={{ color: S.muted }}>
              Turn any study pack into a 2-3 minute audio recap you can listen to anywhere.
            </p>
          </div>

          {!selectedPack && !generating && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-medium" style={{ color: S.accent }}>
                  Choose a pack to listen to:
                </p>
                <div className="flex items-center gap-2">
                  <p className="text-xs" style={{ color: podcastsUsed >= 7 ? "#F87171" : S.muted }}>
                    {podcastsUsed}/7 this month
                  </p>
                  <div className="h-1.5 w-20 rounded-full" style={{ background: S.border }}>
                    <div className="h-1.5 rounded-full transition-all"
                      style={{
                        width: `${(podcastsUsed / 7) * 100}%`,
                        background: podcastsUsed >= 7 ? "#F87171" : podcastsUsed >= 5 ? "#F59E0B" : S.primary
                      }} />
                  </div>
                </div>
              </div>

              {podcastsUsed >= 7 && (
                <div className="rounded-2xl p-4 mb-4"
                  style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
                  <p className="text-sm" style={{ color: "#F87171" }}>
                    You've used all 7 podcast recaps for this month. Resets on the 1st!
                  </p>
                </div>
              )}

              {packs.length === 0 && (
                <div className="text-center mt-16">
                  <p style={{ color: S.muted }}>No packs yet.</p>
                  <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    Create a pack first
                  </Link>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                {packs.map((pack) => (
                  <button key={pack.id}
                    onClick={() => podcastsUsed < 7 && generateScript(pack)}
                    disabled={podcastsUsed >= 7}
                    className="rounded-2xl p-5 text-left transition disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: S.surface, border: `1px solid ${S.border}` }}
                    onMouseEnter={(e) => { if (podcastsUsed < 7) e.currentTarget.style.borderColor = S.primary; }}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                    <div className="text-2xl mb-2">🎧</div>
                    <p className="font-semibold" style={{ color: S.text }}>{pack.title}</p>
                    <p className="text-xs mt-1" style={{ color: S.muted }}>
                      {pack.flashcards.length} flashcards · ~2 min recap
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {generating && (
            <div className="text-center mt-16">
              <div className="relative mx-auto mb-6 h-24 w-24">
                <div className="h-24 w-24 rounded-full flex items-center justify-center text-4xl"
                  style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `2px solid ${S.primary}` }}>
                  🎙️
                </div>
                <div className="absolute inset-0 rounded-full animate-ping opacity-20"
                  style={{ background: S.primary }} />
              </div>
              <p className="font-medium" style={{ color: S.text }}>Generating your podcast...</p>
              <p className="text-sm mt-1" style={{ color: S.muted }}>Writing your recap script...</p>
            </div>
          )}

          {error && !generating && (
            <div className="mt-4 rounded-2xl px-4 py-3"
              style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
              <p className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              <button onClick={resetAll} className="mt-2 text-xs underline" style={{ color: S.muted }}>
                Go back
              </button>
            </div>
          )}

          {script && selectedPack && !generating && (
            <div className="space-y-4">
              <div className="rounded-2xl p-6" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="flex items-center gap-2 mb-1">
                  <div className="h-2 w-2 rounded-full animate-pulse"
                    style={{ background: playing ? S.primary : S.muted }} />
                  <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>
                    {playing ? "Now playing" : "Paused"}
                  </p>
                </div>
                <h2 className="text-xl font-semibold mt-1" style={{ color: S.text }}>{selectedPack.title}</h2>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>Beta voice · ~2-3 min recap</p>

                <div className="mt-4 h-1.5 w-full rounded-full" style={{ background: S.border }}>
                  <div className="h-1.5 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%`, background: S.primary }} />
                </div>
                <div className="flex justify-between text-xs mt-1" style={{ color: S.muted }}>
                  <span>{progress}%</span>
                  <span>~2-3 min</span>
                </div>

                <div className="mt-5 flex items-center gap-3">
                  {!playing ? (
                    <button onClick={playScript}
                      className="rounded-full h-14 w-14 flex items-center justify-center text-2xl transition hover:scale-105"
                      style={{ background: S.primary, color: S.primaryDark }}>▶</button>
                  ) : (
                    <button onClick={pauseScript}
                      className="rounded-full h-14 w-14 flex items-center justify-center text-2xl transition hover:scale-105"
                      style={{ background: S.primary, color: S.primaryDark }}>⏸</button>
                  )}
                  <button onClick={stopScript}
                    className="rounded-full h-10 w-10 flex items-center justify-center text-lg transition"
                    style={{ border: `1px solid ${S.border}`, color: S.muted }}>⏹</button>
                  <button onClick={() => { stopScript(); setTimeout(playScript, 100); }}
                    className="rounded-full h-10 w-10 flex items-center justify-center text-lg transition"
                    style={{ border: `1px solid ${S.border}`, color: S.muted }}>↩</button>
                  <span className="ml-auto text-xs px-3 py-1.5 rounded-full"
                    style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                    🎧 Beta voice
                  </span>
                </div>
              </div>

              {/* Beta voice note — sets expectation + teases the upgrade */}
              <div className="rounded-2xl p-4 flex items-start gap-3"
                style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.border}` }}>
                <span className="text-lg shrink-0">🚧</span>
                <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                  <span style={{ color: S.accent, fontWeight: 600 }}>Voice quality is in beta.</span> Right now recaps use your device&rsquo;s built-in voice. We&rsquo;re rolling out a premium, human-like AI voice soon — it&rsquo;ll only get better.
                </p>
              </div>

              <div className="rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                <p className="text-xs font-medium uppercase tracking-wide mb-3" style={{ color: S.muted }}>Script</p>
                <p className="text-sm leading-relaxed" style={{ color: S.text }}>{script}</p>
              </div>

              <div className="flex gap-3">
                <button onClick={resetAll}
                  className="flex-1 rounded-full py-3 text-sm font-medium transition"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  ← Choose another pack
                </button>
                <Link href={`/pack/${selectedPack.id}`}
                  className="flex-1 rounded-full py-3 text-sm font-medium text-center transition"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Study this pack
                </Link>
              </div>
            </div>
          )}
        </main>
      )}
    </div>
  );
}