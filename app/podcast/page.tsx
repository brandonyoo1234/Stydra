"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import UpgradeWall from "@/components/UpgradeWall";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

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
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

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
    setAudioUrl(null);
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }

    const notes = [
      ...pack.study_guide.map((s) => `${s.heading}: ${s.content}`),
      ...pack.key_concepts.map((c) => `${c.term}: ${c.definition}`),
      ...pack.flashcards.map((f) => `${f.question} - ${f.answer}`),
    ].join("\n");

    try {
      const { data: userData } = await supabase.auth.getUser();
      const res = await fetch("/api/podcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes, title: pack.title, userId: userData.user?.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to generate");
      setScript(data.script);
      setPodcastsUsed((prev) => prev + 1);

      const audioBlob = new Blob(
        [Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0))],
        { type: "audio/mpeg" }
      );
      const url = URL.createObjectURL(audioBlob);
      setAudioUrl(url);

      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => { setPlaying(false); setProgress(100); };
      audio.ontimeupdate = () => {
        if (audio.duration) setProgress(Math.round((audio.currentTime / audio.duration) * 100));
      };
      audio.play();
      setPlaying(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSelectedPack(null);
    }
    setGenerating(false);
  }

  function playScript() { if (!audioRef.current) return; audioRef.current.play(); setPlaying(true); }
  function pauseScript() { audioRef.current?.pause(); setPlaying(false); }
  function stopScript() {
    if (!audioRef.current) return;
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    setPlaying(false);
    setProgress(0);
  }
  function resetAll() {
    stopScript();
    setSelectedPack(null);
    setScript(null);
    setAudioUrl(null);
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
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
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
          description="Turn your study packs into human-voiced audio recaps. Listen while walking, commuting, or relaxing. Available exclusively on the Max plan."
        />
      ) : (
        <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
          <div className="mb-8">
            <h1 className="text-3xl font-semibold tracking-tight">Podcast Recap</h1>
            <p className="mt-2" style={{ color: S.muted }}>
              Turn any study pack into a 2-3 minute human-voiced audio recap.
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
                  style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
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
                      {pack.flashcards.length} flashcards · ~2 min recap · Human voice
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
                  style={{ background: "#0F2318", border: `2px solid ${S.primary}` }}>
                  🎙️
                </div>
                <div className="absolute inset-0 rounded-full animate-ping opacity-20"
                  style={{ background: S.primary }} />
              </div>
              <p className="font-medium" style={{ color: S.text }}>Generating your podcast...</p>
              <p className="text-sm mt-1" style={{ color: S.muted }}>Writing script + converting to human voice</p>
            </div>
          )}

          {error && !generating && (
            <div className="mt-4 rounded-2xl px-4 py-3"
              style={{ background: "#1A0F0F", border: "1px solid #3B1A1A" }}>
              <p className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              <button onClick={resetAll} className="mt-2 text-xs underline" style={{ color: S.muted }}>
                Go back
              </button>
            </div>
          )}

          {script && selectedPack && !generating && (
            <div className="space-y-4">
              <div className="rounded-2xl p-6" style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
                <div className="flex items-center gap-2 mb-1">
                  <div className="h-2 w-2 rounded-full animate-pulse"
                    style={{ background: playing ? S.primary : S.muted }} />
                  <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>
                    {playing ? "Now playing" : "Paused"}
                  </p>
                </div>
                <h2 className="text-xl font-semibold mt-1" style={{ color: S.text }}>{selectedPack.title}</h2>
                <p className="text-sm mt-0.5" style={{ color: S.muted }}>Human voice · ~2-3 min recap</p>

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
                    style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                    🎙 ElevenLabs AI
                  </span>
                </div>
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