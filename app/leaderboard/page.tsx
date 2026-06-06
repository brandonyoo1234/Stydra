"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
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
  return level;
}

type LeaderboardEntry = {
  user_id: string;
  username: string;
  avatar_url: string;
  xp: number;
  packs: number;
  isYou: boolean;
};

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const myId = userData.user.id;
      setCurrentUserId(myId);

      // Get my friends
      const { data: friendRows } = await supabase
        .from("friends")
        .select("*")
        .eq("status", "accepted")
        .or(`user_id.eq.${myId},friend_id.eq.${myId}`);

      const friendIds = (friendRows ?? []).map((r) =>
        r.user_id === myId ? r.friend_id : r.user_id
      );

      // Include myself
      const allIds = [myId, ...friendIds];

      // Get profiles
      const { data: profiles } = await supabase
        .from("profiles")
        .select("user_id, username, avatar_url")
        .in("user_id", allIds);

      // Get packs for XP calculation
      const { data: packs } = await supabase
        .from("packs")
        .select("user_id, flashcards")
        .in("user_id", allIds);

      const packList = packs ?? [];
      const profileList = profiles ?? [];

      const leaderboard: LeaderboardEntry[] = allIds.map((uid) => {
        const profile = profileList.find((p) => p.user_id === uid);
        const userPacks = packList.filter((p) => p.user_id === uid);
        const totalCards = userPacks.reduce((acc, p) => acc + (p.flashcards?.length ?? 0), 0);
        const xp = totalCards * 10;

        return {
          user_id: uid,
          username: profile?.username || "No username",
          avatar_url: profile?.avatar_url || "",
          xp,
          packs: userPacks.length,
          isYou: uid === myId,
        };
      });

      // Sort by XP descending
      leaderboard.sort((a, b) => b.xp - a.xp);
      setEntries(leaderboard);
      setLoading(false);
    }
    load();
  }, []);

  const getRankEmoji = (rank: number) => {
    if (rank === 1) return "🥇";
    if (rank === 2) return "🥈";
    if (rank === 3) return "🥉";
    return `#${rank}`;
  };

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/friends" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          Friends
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">Leaderboard</h1>
        <p className="mt-2" style={{ color: S.muted }}>
          You and your friends, ranked by XP.
        </p>

        {loading && (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>Loading leaderboard...</p>
        )}

        {!loading && entries.length === 1 && (
          <div className="mt-16 text-center">
            <p className="text-4xl mb-4">👥</p>
            <p className="font-medium" style={{ color: S.text }}>No friends yet</p>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              Add friends to see how you rank against each other.
            </p>
            <Link href="/friends"
              className="mt-6 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Find friends
            </Link>
          </div>
        )}

        {!loading && entries.length > 1 && (
          <div className="mt-8 space-y-3">
            {entries.map((entry, i) => {
              const rank = i + 1;
              const level = getLevel(entry.xp);
              const isTop3 = rank <= 3;

              return (
                <div key={entry.user_id}
                  className="rounded-2xl p-5 flex items-center gap-4 transition"
                  style={{
                    background: entry.isYou ? "#0F2318" : S.surface,
                    border: `1px solid ${entry.isYou ? S.primary : isTop3 ? S.border : S.border}`,
                  }}>

                  {/* Rank */}
                  <div className="text-2xl w-10 text-center shrink-0">
                    {getRankEmoji(rank)}
                  </div>

                  {/* Avatar */}
                  <div className="h-12 w-12 rounded-full flex items-center justify-center overflow-hidden shrink-0 text-xl"
                    style={{ background: "#0F2318", border: `1px solid ${entry.isYou ? S.primary : S.border}` }}>
                    {entry.avatar_url
                      ? <img src={entry.avatar_url} alt={entry.username} className="h-full w-full object-cover" />
                      : "🎓"}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold truncate" style={{ color: entry.isYou ? S.primary : S.text }}>
                        {entry.username}
                      </p>
                      {entry.isYou && (
                        <span className="text-xs px-2 py-0.5 rounded-full shrink-0"
                          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                      {level.name} · {entry.packs} pack{entry.packs !== 1 ? "s" : ""}
                    </p>
                  </div>

                  {/* XP */}
                  <div className="text-right shrink-0">
                    <p className="font-semibold" style={{ color: entry.isYou ? S.primary : S.text }}>
                      {entry.xp.toLocaleString()}
                    </p>
                    <p className="text-xs" style={{ color: S.muted }}>XP</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Weekly reset note */}
        {!loading && entries.length > 1 && (
          <p className="mt-8 text-center text-xs" style={{ color: S.muted }}>
            XP is calculated from total flashcards studied · Add more friends to grow the leaderboard
          </p>
        )}
      </main>
    </div>
  );
}