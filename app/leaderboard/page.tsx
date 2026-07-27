"use client";

import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { storedCardCount } from "@/lib/pack-shape";
import { readProfiles } from "@/lib/profile";



const LEVELS = [
  { name: "Curious", min: 0 },
  { name: "Beginner", min: 100 },
  { name: "Student", min: 300 },
  { name: "Scholar", min: 600 },
  { name: "Expert", min: 1000 },
  { name: "Master", min: 1500 },
];

const LEVEL_KEYS = ["lvlCurious", "lvlBeginner", "lvlStudent", "lvlScholar", "lvlExpert", "lvlMaster"];

function getLevel(xp: number) {
  let level = LEVELS[0];
  for (const l of LEVELS) { if (xp >= l.min) level = l; }
  return { ...level, index: LEVELS.indexOf(level) };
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
  const { t } = useI18n();
  const lvlName = (i: number) => t(`profile.${LEVEL_KEYS[i] ?? "lvlCurious"}`);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  // Both reads below fail to an empty result, and the board is built from them:
  // no friend rows puts you alone at the top, and no packs puts everyone —
  // including you — on 0 XP. Standings nobody earned aren't worth showing.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const myId = userData.user.id;

      // Get my friends
      const { data: friendRows, error: friendsError } = await supabase
        .from("friends")
        .select("user_id, friend_id")
        .eq("status", "accepted")
        .or(`user_id.eq.${myId},friend_id.eq.${myId}`);

      // supabase-js reports failure in `error` rather than by throwing.
      if (friendsError) {
        console.error("[leaderboard] couldn't load the friend list:", friendsError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      const friendIds = (friendRows ?? []).map((r) =>
        r.user_id === myId ? r.friend_id : r.user_id
      );

      // Include myself
      const allIds = [myId, ...friendIds];

      // Profiles and packs are independent reads — awaiting them in turn just
      // made the slower one wait for the faster one first.
      const [{ rows: profiles }, { data: packs, error: packsError }] = await Promise.all([
        // Shared with the friends list, so duplicate profile rows resolve the
        // same way on both screens. `.find()` took whichever row PostgREST
        // returned first, which is a different person's display name on a
        // different day.
        readProfiles<{ user_id: string; username?: string; avatar_url?: string }>(
          supabase, allIds, "user_id, username, avatar_url"
        ),
        supabase.from("packs").select("user_id, flashcards").in("user_id", allIds),
      ]);

      if (packsError) {
        console.error("[leaderboard] couldn't load the packs:", packsError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      const packList = packs ?? [];

      const leaderboard: LeaderboardEntry[] = allIds.map((uid) => {
        const profile = profiles.get(uid);
        const userPacks = packList.filter((p) => p.user_id === uid);
        const totalCards = userPacks.reduce((acc, p) => acc + storedCardCount(p.flashcards), 0);
        const xp = totalCards * 10;

        return {
          user_id: uid,
          // Empty, not a translated placeholder: this runs once on load, and a
          // sentence baked in here would still be in the old language after the
          // student switched. Filled in at render instead.
          username: profile?.username || "",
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
  }, [reloadKey]);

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
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/friends" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          {t("leaderboard.friends")}
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">{t("leaderboard.title")}</h1>
        <p className="mt-2" style={{ color: S.muted }}>
          {t("leaderboard.subtitle")}
        </p>

        {loadFailed && !loading && (
          <LoadFailed onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey((k) => k + 1); }} />
        )}

        {loading && (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("leaderboard.loading")}</p>
        )}

        {!loading && entries.length === 1 && (
          <div className="mt-16 text-center">
            <p className="text-4xl mb-4">👥</p>
            <p className="font-medium" style={{ color: S.text }}>{t("leaderboard.noFriends")}</p>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {t("leaderboard.noFriendsSub")}
            </p>
            <Link href="/friends"
              className="mt-6 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("leaderboard.findFriends")}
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
                    background: entry.isYou ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.surface,
                    border: `1px solid ${entry.isYou ? S.primary : isTop3 ? S.border : S.border}`,
                  }}>

                  {/* Rank */}
                  <div className="text-2xl w-10 text-center shrink-0">
                    {getRankEmoji(rank)}
                  </div>

                  {/* Avatar */}
                  <div className="h-12 w-12 rounded-full flex items-center justify-center overflow-hidden shrink-0 text-xl"
                    style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${entry.isYou ? S.primary : S.border}` }}>
                    {entry.avatar_url
                      // eslint-disable-next-line @next/next/no-img-element -- arbitrary user-set avatar host; next/image would need remotePatterns and would hard-fail (400) on any unlisted host, breaking the avatar entirely.
                      ? <img src={entry.avatar_url} alt={entry.username} className="h-full w-full object-cover" />
                      : "🎓"}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold truncate" style={{ color: entry.isYou ? S.primary : S.text }}>
                        {entry.username || t("friends.noUsername")}
                      </p>
                      {entry.isYou && (
                        <span className="text-xs px-2 py-0.5 rounded-full shrink-0"
                          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                          {t("leaderboard.you")}
                        </span>
                      )}
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                      {t("leaderboard.levelPacks", { level: lvlName(level.index), count: entry.packs })}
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
            {t("leaderboard.footer")}
          </p>
        )}
      </main>
    </div>
  );
}