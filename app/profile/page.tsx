"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";
import { getStreak } from "@/lib/streak";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

const LEVELS = [
  { name: "Curious", min: 0 },
  { name: "Beginner", min: 100 },
  { name: "Student", min: 300 },
  { name: "Scholar", min: 600 },
  { name: "Expert", min: 1000 },
  { name: "Master", min: 1500 },
];

function getLevel(xp: number) {
  let level = LEVELS[0];
  for (const l of LEVELS) { if (xp >= l.min) level = l; }
  const index = LEVELS.indexOf(level);
  const next = LEVELS[index + 1];
  const progress = next ? ((xp - level.min) / (next.min - level.min)) * 100 : 100;
  return { ...level, next, progress, index };
}

export default function ProfilePage() {
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [editingUsername, setEditingUsername] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [packs, setPacks] = useState(0);
  const [totalCards, setTotalCards] = useState(0);
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setEmail(userData.user.email ?? "");
      setUserId(userData.user.id);

      const { data: profile } = await supabase.from("profiles").select("*").eq("user_id", userData.user.id).single();
      if (profile) { setUsername(profile.username ?? ""); setAvatarUrl(profile.avatar_url ?? ""); }

      const { data: packsData } = await supabase.from("packs").select("*").eq("user_id", userData.user.id);
      const packList = packsData ?? [];
      setPacks(packList.length);
      const cards = packList.reduce((acc: number, p: { flashcards: unknown[] }) => acc + p.flashcards.length, 0);
      setTotalCards(cards);
      setXp(cards * 10);

      const currentStreak = await getStreak(userData.user.id);
      setStreak(currentStreak);
      setLoading(false);
    }
    load();
  }, []);

  async function saveUsername() {
    setSaving(true);
    const { data: existing } = await supabase.from("profiles").select("*").eq("user_id", userId).single();
    if (existing) {
      await supabase.from("profiles").update({ username: newUsername }).eq("user_id", userId);
    } else {
      await supabase.from("profiles").insert({ user_id: userId, username: newUsername });
    }
    setUsername(newUsername);
    setEditingUsername(false);
    setSaving(false);
  }

  async function uploadAvatar(file: File) {
    const ext = file.name.split(".").pop();
    const path = `${userId}.${ext}`;
    await supabase.storage.from("avatars").upload(path, file, { upsert: true });
    const { data } = supabase.storage.from("avatars").getPublicUrl(path);
    const url = data.publicUrl;
    const { data: existing } = await supabase.from("profiles").select("*").eq("user_id", userId).single();
    if (existing) {
      await supabase.from("profiles").update({ avatar_url: url }).eq("user_id", userId);
    } else {
      await supabase.from("profiles").insert({ user_id: userId, avatar_url: url });
    }
    setAvatarUrl(url);
  }

  const level = getLevel(xp);

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>My packs</Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading ? (
          <p className="text-sm" style={{ color: S.muted }}>Loading profile...</p>
        ) : (
          <>
            <div className="rounded-2xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="mx-auto mb-4 flex h-20 w-20 cursor-pointer items-center justify-center rounded-full text-3xl overflow-hidden hover:opacity-80 transition"
                style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}
                onClick={() => fileRef.current?.click()}>
                {avatarUrl ? <img src={avatarUrl} alt="avatar" className="h-full w-full object-cover" /> : "🎓"}
              </div>
              <p className="text-xs mb-3 cursor-pointer" style={{ color: S.muted }}
                onClick={() => fileRef.current?.click()}>Click to change photo</p>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadAvatar(file); }} />

              {editingUsername ? (
                <div className="flex items-center justify-center gap-2 mt-2">
                  <input type="text" value={newUsername} onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Enter username"
                    className="rounded-full px-4 py-2 text-sm outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                  <button onClick={saveUsername} disabled={saving}
                    className="rounded-full px-4 py-2 text-sm font-medium disabled:opacity-50"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {saving ? "Saving..." : "Save"}
                  </button>
                  <button onClick={() => setEditingUsername(false)}
                    className="rounded-full px-4 py-2 text-sm"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}>Cancel</button>
                </div>
              ) : (
                <div className="mt-2">
                  <h1 className="text-xl font-semibold" style={{ color: S.text }}>{username || email}</h1>
                  <button onClick={() => { setNewUsername(username); setEditingUsername(true); }}
                    className="mt-1 text-xs transition" style={{ color: S.muted }}>
                    {username ? "Edit username" : "Set username"}
                  </button>
                </div>
              )}

              <div className="mt-3 inline-block rounded-full px-3 py-1 text-sm font-medium"
                style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                Level {level.index + 1} · {level.name}
              </div>

              {streak > 0 && (
                <div className="mt-2 inline-block rounded-full px-3 py-1 text-sm font-medium ml-2"
                  style={{ background: "#1A0F00", border: "1px solid #F59E0B", color: "#F59E0B" }}>
                  🔥 {streak} day streak
                </div>
              )}

              <div className="mt-6">
                <div className="mb-1 flex justify-between text-xs" style={{ color: S.muted }}>
                  <span>{xp} XP</span>
                  <span>{level.next ? `${level.next.min} XP to ${level.next.name}` : "Max level!"}</span>
                </div>
                <div className="h-2 w-full rounded-full" style={{ background: S.border }}>
                  <div className="h-2 rounded-full transition-all" style={{ width: `${level.progress}%`, background: S.primary }} />
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                { value: packs, label: "Packs created" },
                { value: totalCards, label: "Total flashcards" },
                { value: xp, label: "Total XP" },
                { value: `${streak}🔥`, label: "Day streak" },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl p-6 text-center" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                  <p className="text-3xl font-semibold" style={{ color: S.primary }}>{stat.value}</p>
                  <p className="mt-1 text-sm" style={{ color: S.muted }}>{stat.label}</p>
                </div>
              ))}
            </div>

            <div className="mt-6 rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <h2 className="font-semibold mb-4" style={{ color: S.text }}>Your levels</h2>
              <div className="space-y-3">
                {LEVELS.map((l, i) => (
                  <div key={l.name} className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full" style={{ background: xp >= l.min ? S.primary : S.border }} />
                    <span className="text-sm font-medium" style={{ color: xp >= l.min ? S.text : S.muted }}>
                      Level {i + 1} · {l.name}
                    </span>
                    <span className="ml-auto text-xs" style={{ color: S.muted }}>{l.min} XP</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 text-center">
              <button onClick={async () => { await supabase.auth.signOut(); window.location.href = "/"; }}
                className="rounded-full px-6 py-2.5 text-sm font-medium transition"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                Sign out
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}