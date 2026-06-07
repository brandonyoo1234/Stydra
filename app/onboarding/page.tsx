"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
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

  if (step === 2) {
    return (
      <div className="min-h-screen font-sans flex items-center justify-center px-6"
        style={{ background: S.bg, color: S.text }}>
        <div className="max-w-md w-full text-center">
          {/* Glow orb */}
          <div className="relative flex justify-center mb-8">
            <div className="absolute h-32 w-32 rounded-full"
              style={{ background: "radial-gradient(circle, rgba(16,185,129,0.25), transparent 70%)", filter: "blur(20px)" }} />
            <div className="relative text-5xl">🎓</div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 mb-4 text-xs font-medium"
            style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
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
          <p className="mt-3 text-xs" style={{ color: S.muted }}>Takes about 15 seconds</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans flex items-center justify-center px-6"
      style={{ background: S.bg, color: S.text }}>
      <div className="max-w-md w-full">
        <div className="text-center mb-8">
          <Image src="/logo.png" alt="Stydra" width={56} height={56} className="rounded-xl mx-auto mb-4" />
          <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
            Choose your username
          </h1>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            This is how friends will find you on Stydra.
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
              style={{ background: "#1A0F0F", border: "1px solid #3B1A1A", color: "#F87171" }}>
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