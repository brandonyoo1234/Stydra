"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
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

type Friend = {
  id: string;
  username: string;
  avatar_url: string;
  status: string;
  direction: "sent" | "received";
  friend_row_id: number;
};

export default function FriendsPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ user_id: string; username: string; avatar_url: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [tab, setTab] = useState<"friends" | "requests" | "search">("friends");
  const [plan, setPlan] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);

      const { data: profile } = await supabase.from("profiles").select("plan").eq("user_id", userData.user.id).single();
      setPlan(profile?.plan ?? "free");

      await loadFriends(userData.user.id);
      setLoading(false);
    }
    load();
  }, []);

  async function loadFriends(uid: string) {
    const { data } = await supabase.from("friends").select("*").or(`user_id.eq.${uid},friend_id.eq.${uid}`);
    const rows = data ?? [];
    const enriched: Friend[] = [];
    for (const row of rows) {
      const isSender = row.user_id === uid;
      const otherId = isSender ? row.friend_id : row.user_id;
      const { data: profile } = await supabase.from("profiles").select("username, avatar_url").eq("user_id", otherId).single();
      enriched.push({
        id: otherId,
        username: profile?.username || "No username set",
        avatar_url: profile?.avatar_url || "",
        status: row.status,
        direction: isSender ? "sent" : "received",
        friend_row_id: row.id,
      });
    }
    setFriends(enriched);
  }

  async function searchUsers() {
    if (!searchQuery.trim()) return;
    setSearching(true);
    const { data } = await supabase.from("profiles").select("user_id, username, avatar_url")
      .ilike("username", `%${searchQuery}%`).neq("user_id", userId).limit(10);
    setSearchResults(data ?? []);
    setSearching(false);
  }

  async function sendRequest(toUserId: string) {
    if (!userId) return;
    await supabase.from("friends").insert({ user_id: userId, friend_id: toUserId, status: "pending" });
    await loadFriends(userId);
  }

  async function acceptRequest(friendRowId: number) {
    await supabase.from("friends").update({ status: "accepted" }).eq("id", friendRowId);
    if (userId) await loadFriends(userId);
  }

  async function removeFriend(friendRowId: number) {
    await supabase.from("friends").delete().eq("id", friendRowId);
    if (userId) await loadFriends(userId);
  }

  const acceptedFriends = friends.filter((f) => f.status === "accepted");
  const pendingReceived = friends.filter((f) => f.status === "pending" && f.direction === "received");
  const pendingSent = friends.filter((f) => f.status === "pending" && f.direction === "sent");

  const Avatar = ({ url, name }: { url: string; name: string }) => (
    <div className="h-10 w-10 rounded-full flex items-center justify-center overflow-hidden text-lg shrink-0"
      style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
      {url ? <img src={url} alt={name} className="h-full w-full object-cover" /> : "🎓"}
    </div>
  );

  const HoverButton = ({ onClick, children, variant = "outline" }: {
    onClick: () => void;
    children: React.ReactNode;
    variant?: "primary" | "outline" | "danger";
  }) => {
    const [hovered, setHovered] = useState(false);
    const styles = {
      primary: { background: hovered ? "#059669" : S.primary, color: S.primaryDark, border: "none", fontWeight: 600, cursor: "pointer" },
      outline: { background: hovered ? S.surface : "transparent", color: S.accent, border: `1px solid ${hovered ? S.primary : S.border}`, cursor: "pointer" },
      danger: { background: "transparent", color: hovered ? "#F87171" : S.muted, border: hovered ? "1px solid #F87171" : `1px solid transparent`, cursor: "pointer" },
    };
    return (
      <button onClick={onClick} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        className="rounded-full px-3 py-1.5 text-xs font-medium transition-all" style={styles[variant]}>
        {children}
      </button>
    );
  };

  if (plan === null) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
      <p className="text-sm" style={{ color: S.muted }}>Loading...</p>
    </div>
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/leaderboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            🏆 Leaderboard
          </Link>
          <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            My packs
          </Link>
        </div>
      </nav>

      {plan === "free" ? (
        <UpgradeWall
          feature="Friends & Leaderboard"
          requiredPlan="pro"
          description="Add friends, study together and compete on the XP leaderboard. Available on Pro and Max plans."
        />
      ) : (
        <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
          <h1 className="text-3xl font-semibold tracking-tight">Friends</h1>
          <p className="mt-2" style={{ color: S.muted }}>Study together and see what your friends are learning.</p>

          <div className="mt-8 flex gap-2">
            {([
              { key: "friends", label: `Friends (${acceptedFriends.length})` },
              { key: "requests", label: `Requests${pendingReceived.length > 0 ? ` (${pendingReceived.length})` : ""}` },
              { key: "search", label: "Find friends" },
            ] as const).map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className="rounded-full px-4 py-2 text-sm font-medium transition"
                style={tab === t.key
                  ? { background: S.primary, color: S.primaryDark, fontWeight: 600 }
                  : { border: `1px solid ${S.border}`, color: S.accent }}>
                {t.label}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="mt-8 text-sm" style={{ color: S.muted }}>Loading...</p>
          ) : (
            <>
              {tab === "friends" && (
                <div className="mt-6">
                  {acceptedFriends.length === 0 ? (
                    <div className="text-center mt-12">
                      <p style={{ color: S.muted }}>No friends yet.</p>
                      <button onClick={() => setTab("search")}
                        className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        Find friends
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {acceptedFriends.map((f) => (
                        <div key={f.id} className="flex items-center justify-between rounded-2xl p-4"
                          style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                          <div className="flex items-center gap-3">
                            <Avatar url={f.avatar_url} name={f.username} />
                            <span className="font-medium" style={{ color: S.text }}>{f.username}</span>
                          </div>
                          <HoverButton onClick={() => removeFriend(f.friend_row_id)} variant="danger">Remove</HoverButton>
                        </div>
                      ))}
                    </div>
                  )}
                  {pendingSent.length > 0 && (
                    <div className="mt-8">
                      <h2 className="text-sm font-medium mb-3" style={{ color: S.muted }}>Pending requests sent</h2>
                      <div className="space-y-3">
                        {pendingSent.map((f) => (
                          <div key={f.id} className="flex items-center justify-between rounded-2xl p-4"
                            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                            <div className="flex items-center gap-3">
                              <Avatar url={f.avatar_url} name={f.username} />
                              <span className="font-medium" style={{ color: S.text }}>{f.username}</span>
                            </div>
                            <span className="text-xs px-3 py-1.5 rounded-full"
                              style={{ border: `1px solid ${S.border}`, color: S.muted }}>Pending</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === "requests" && (
                <div className="mt-6">
                  {pendingReceived.length === 0 ? (
                    <p className="text-sm" style={{ color: S.muted }}>No pending requests.</p>
                  ) : (
                    <div className="space-y-3">
                      {pendingReceived.map((f) => (
                        <div key={f.id} className="flex items-center justify-between rounded-2xl p-4"
                          style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                          <div className="flex items-center gap-3">
                            <Avatar url={f.avatar_url} name={f.username} />
                            <span className="font-medium" style={{ color: S.text }}>{f.username}</span>
                          </div>
                          <div className="flex gap-2">
                            <HoverButton onClick={() => acceptRequest(f.friend_row_id)} variant="primary">Accept</HoverButton>
                            <HoverButton onClick={() => removeFriend(f.friend_row_id)} variant="danger">Decline</HoverButton>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "search" && (
                <div className="mt-6">
                  <div className="flex gap-2">
                    <input type="text" value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && searchUsers()}
                      placeholder="Search by username..."
                      className="flex-1 rounded-full px-4 py-2.5 text-sm outline-none"
                      style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
                    <button onClick={searchUsers} disabled={searching}
                      className="rounded-full px-5 py-2.5 text-sm font-medium disabled:opacity-50"
                      style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                      {searching ? "Searching..." : "Search"}
                    </button>
                  </div>
                  <div className="mt-4 space-y-3">
                    {searchResults.map((user) => {
                      const existingFriend = friends.find((f) => f.id === user.user_id);
                      return (
                        <div key={user.user_id} className="flex items-center justify-between rounded-2xl p-4"
                          style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                          <div className="flex items-center gap-3">
                            <Avatar url={user.avatar_url} name={user.username} />
                            <span className="font-medium" style={{ color: S.text }}>{user.username}</span>
                          </div>
                          {existingFriend ? (
                            <span className="text-xs px-3 py-1.5 rounded-full"
                              style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                              {existingFriend.status === "accepted" ? "Friends" : "Pending"}
                            </span>
                          ) : (
                            <HoverButton onClick={() => sendRequest(user.user_id)} variant="primary">Add friend</HoverButton>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}