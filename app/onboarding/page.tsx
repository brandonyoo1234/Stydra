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
          <div className="text-6xl mb-6">🎓</div>
          <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
            Welcome to Stydra, <span style={{ color: S.primary }}>{username}</span>!
          </h1>
          <p className="mt-4 text-lg" style={{ color: S.muted }}>
            You're all set. Let's start studying smarter.
          </p>

          <div className="mt-8 rounded-2xl p-6 text-left space-y-3"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <p className="text-sm font-medium mb-4" style={{ color: S.accent }}>Here's what you can do:</p>
            {[
              { icon: "📝", text: "Paste notes and generate a full study pack with AI" },
              { icon: "🃏", text: "Flip through flashcards and test yourself with quizzes" },
              { icon: "🔬", text: "Deep dive into any topic for expert-level explanations" },
              { icon: "🎓", text: "Earn XP, level up, and track everything you learn" },
            ].map((item) => (
              <div key={item.text} className="flex items-center gap-3">
                <span className="text-xl">{item.icon}</span>
                <span className="text-sm" style={{ color: S.muted }}>{item.text}</span>
              </div>
            ))}
          </div>

          <button
            onClick={() => router.push("/upload")}
            className="mt-8 w-full rounded-full py-4 text-base font-medium transition"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
            Create my first study pack →
          </button>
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