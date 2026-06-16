"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { createClient } from "@supabase/supabase-js";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

// A ready-made topic so new users can see a pack generate in seconds
// without hunting for their own notes — the fastest path to the "aha".
const SAMPLE_NOTES = `Photosynthesis is the process by which green plants, algae, and some bacteria convert light energy into chemical energy stored in glucose.

It occurs mainly in the chloroplasts, which contain the pigment chlorophyll that absorbs light (mostly red and blue wavelengths, reflecting green).

The overall equation: 6CO2 + 6H2O + light energy -> C6H12O6 + 6O2.

There are two main stages:
1. The light-dependent reactions, which occur in the thylakoid membranes. Light splits water (photolysis), releasing oxygen, and produces ATP and NADPH.
2. The light-independent reactions (Calvin cycle), which occur in the stroma. They use ATP and NADPH to fix carbon dioxide into glucose.

Key factors affecting the rate of photosynthesis: light intensity, carbon dioxide concentration, and temperature. Each can become the limiting factor.`;


export default function OnboardingPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(1);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) { router.push("/auth"); return; }
      setUserId(data.user.id);
    });
  }, [router]);

  async function saveUsername() {
    if (!username.trim()) { setError("Please enter a username."); return; }
    if (username.length < 3) { setError("Username must be at least 3 characters."); return; }
    if (username.length > 20) { setError("Username must be under 20 characters."); return; }
    if (!/^[a-zA-Z0-9_]+$/.test(username)) { setError("Only letters, numbers and underscores allowed."); return; }

    setSaving(true);
    setError(null);

    // Check if username is taken
    const { data: existing } = await supabase
      .from("profiles")
      .select("username")
      .eq("username", username)
      .single();

    if (existing) {
      setError("That username is already taken. Try another.");
      setSaving(false);
      return;
    }

    // Save profile
    await supabase.from("profiles").upsert({
      user_id: userId,
      username: username.trim(),
    });

    setSaving(false);
    setStep(2);
  }

  function startWithSample() {
    try { sessionStorage.setItem("stydra-sample-notes", SAMPLE_NOTES); } catch {}
    router.push("/upload");
  }

  if (step === 2) {
    return (
      <div className="min-h-screen font-sans flex items-center justify-center px-6"
        style={{ background: S.bg, color: S.text }}>
        <div className="max-w-md w-full text-center">
          {/* Progress */}
          <div className="flex items-center justify-center gap-2 mb-6">
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          </div>
          {/* Glow orb */}
          <div className="relative flex justify-center mb-8">
            <div className="absolute h-32 w-32 rounded-full"
              style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--primary) 25%, transparent), transparent 70%)", filter: "blur(20px)" }} />
            <div className="relative text-5xl">🎓</div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 mb-4 text-xs font-medium"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
            ✓ Account created
          </div>

          <h1 className="text-3xl font-semibold tracking-tight mb-2" style={{ color: S.text }}>
            You&rsquo;re in, <span style={{ color: S.primary }}>@{username}</span>.
          </h1>
          <p className="text-base mb-8" style={{ color: S.muted }}>
            Paste your notes. Get flashcards, a study guide, quizzes, and a study plan — in seconds.
          </p>

          {/* What happens next */}
          <div className="rounded-2xl p-5 text-left mb-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <p className="text-xs font-semibold uppercase tracking-wide mb-4" style={{ color: S.muted }}>
              What happens when you generate your first pack
            </p>
            <div className="space-y-4">
              {[
                { icon: "🃏", title: "Flashcards generated", desc: "Smart cards that test understanding, not memorisation" },
                { icon: "📖", title: "Step-by-step study guide", desc: "Breaks down the topic so it actually makes sense" },
                { icon: "🧠", title: "Quiz with explanations", desc: "Get wrong answers explained using your own notes" },
                { icon: "🎯", title: "Weak spots tracked", desc: "Stydra remembers what you struggle with and surfaces it" },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3">
                  <span className="text-xl shrink-0 mt-0.5">{item.icon}</span>
                  <div>
                    <p className="text-sm font-medium" style={{ color: S.text }}>{item.title}</p>
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={() => router.push("/upload")}
            className="w-full rounded-full py-4 text-base font-medium transition"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
            Create my first study pack →
          </button>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1" style={{ background: S.border }} />
            <span className="text-xs" style={{ color: S.muted }}>or</span>
            <div className="h-px flex-1" style={{ background: S.border }} />
          </div>

          <button
            onClick={startWithSample}
            className="w-full rounded-full py-3.5 text-sm font-medium transition flex items-center justify-center gap-2"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            ✨ See it work with a sample topic
          </button>
          <p className="mt-3 text-xs" style={{ color: S.muted }}>
            No notes handy? We&rsquo;ll pre-fill a sample so you can watch a pack build in seconds.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans flex items-center justify-center px-6"
      style={{ background: S.bg, color: S.text }}>
      <div className="max-w-md w-full">
        {/* Progress */}
        <div className="flex items-center justify-center gap-2 mb-6">
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.border }} />
        </div>
        <div className="text-center mb-8">
          <div className="flex justify-center mb-2"><NavLogo size={56} /></div>
          <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
            Choose your username
          </h1>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            This is how friends will find you on Stydra. Just one quick step.
          </p>
        </div>

        <div className="rounded-2xl p-8" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <label className="block text-sm font-medium mb-2" style={{ color: S.accent }}>
            Username
          </label>
          <div className="flex items-center rounded-2xl overflow-hidden mb-2"
            style={{ background: S.bg, border: `1px solid ${S.border}` }}>
            <span className="px-4 text-sm" style={{ color: S.muted }}>@</span>
            <input
              type="text"
              value={username}
              onChange={(e) => { setUsername(e.target.value.toLowerCase()); setError(null); }}
              onKeyDown={(e) => e.key === "Enter" && saveUsername()}
              placeholder="yourusername"
              maxLength={20}
              className="flex-1 py-3 pr-4 text-sm bg-transparent outline-none"
              style={{ color: S.text }}
              autoFocus
            />
          </div>
          <p className="text-xs mb-6" style={{ color: S.muted }}>
            Letters, numbers and underscores only. 3-20 characters.
          </p>

          {error && (
            <p className="mb-4 rounded-xl px-4 py-3 text-sm"
              style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
              {error}
            </p>
          )}

          <button
            onClick={saveUsername}
            disabled={saving || !username.trim()}
            className="w-full rounded-full py-3.5 text-sm font-medium transition disabled:opacity-50"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
            {saving ? "Saving..." : "Continue →"}
          </button>
        </div>
      </div>
    </div>
  );
}