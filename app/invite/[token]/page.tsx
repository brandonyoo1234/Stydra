"use client";

import Link from "next/link";
import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type InviteInfo = {
  pack_id: number;
  expires_at: string;
  packs: {
    title: string;
    flashcards: { question: string; answer: string }[];
    user_id: string;
  };
};

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [alreadyMember, setAlreadyMember] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    async function load() {
      // Check auth
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) setUserId(userData.user.id);

      // Load invite + pack
      const { data, error: inviteErr } = await supabase
        .from("pack_invites")
        .select("pack_id, expires_at, packs(title, flashcards, user_id)")
        .eq("token", token)
        .single();

      if (inviteErr || !data) {
        setError("This invite link is invalid or has expired.");
        setLoading(false);
        return;
      }

      // Check expiry
      if (new Date(data.expires_at) < new Date()) {
        setError("This invite link has expired.");
        setLoading(false);
        return;
      }

      setInvite(data as unknown as InviteInfo);

      if (userData.user) {
        const pack = (Array.isArray(data.packs) ? data.packs[0] : data.packs) as InviteInfo["packs"];
        // Check if already owner
        if (pack.user_id === userData.user.id) {
          setIsOwner(true);
          setLoading(false);
          return;
        }
        // Check if already a member
        const { data: existing } = await supabase
          .from("pack_members")
          .select("id")
          .eq("pack_id", data.pack_id)
          .eq("user_id", userData.user.id)
          .single();
        if (existing) setAlreadyMember(true);
      }

      setLoading(false);
    }
    load();
  }, [token]);

  async function joinPack() {
    if (!userId) {
      // Send them to auth, come back after
      router.push(`/auth?redirect=/invite/${token}`);
      return;
    }
    if (!invite) return;
    setJoining(true);
    const { error: joinErr } = await supabase.from("pack_members").insert({
      pack_id: invite.pack_id,
      user_id: userId,
      invited_by: null,
    });
    if (joinErr && !joinErr.message.includes("duplicate")) {
      setError("Something went wrong. Please try again.");
      setJoining(false);
      return;
    }
    router.push(`/pack/${invite.pack_id}`);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <div className="h-6 w-6 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-lg items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={32} />
          <span className="text-lg font-semibold tracking-tight">Stydra</span>
        </Link>
        {!userId && (
          <Link href="/auth" className="text-sm font-medium" style={{ color: S.accent }}>Sign in</Link>
        )}
      </nav>

      <main className="mx-auto max-w-lg px-6 pb-24 pt-8">
        {error ? (
          <div className="text-center mt-16">
            <div className="text-5xl mb-5">🔗</div>
            <h1 className="text-2xl font-semibold" style={{ color: S.text }}>Invalid invite</h1>
            <p className="mt-3 text-sm" style={{ color: S.muted }}>{error}</p>
            <Link href="/dashboard" className="mt-8 inline-flex rounded-full px-6 py-3 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Go to dashboard
            </Link>
          </div>
        ) : invite ? (() => {
          const pack = (Array.isArray(invite.packs) ? invite.packs[0] : invite.packs) as InviteInfo["packs"];
          return (
          <div className="text-center mt-8">
            <div className="text-5xl mb-5">📚</div>
            <p className="text-sm font-medium mb-2" style={{ color: S.muted }}>You&rsquo;ve been invited to study</p>
            <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
              {pack.title}
            </h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {pack.flashcards.length} flashcards · study guide · AI quiz included
            </p>

            <div className="mt-8 rounded-2xl p-5 text-left space-y-3"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.muted }}>What you get</p>
              {[
                "Full access to all flashcards and study guide",
                "Your own spaced repetition progress — tracked separately",
                "AI quiz mode on this pack",
                "Synced if the owner updates the pack",
              ].map((item) => (
                <div key={item} className="flex items-start gap-3 text-sm" style={{ color: S.accent }}>
                  <span style={{ color: S.primary, marginTop: 1 }}>✓</span>
                  {item}
                </div>
              ))}
            </div>

            {isOwner ? (
              <div className="mt-6 rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <p className="text-sm font-medium" style={{ color: S.primary }}>This is your own pack</p>
                <Link href={`/pack/${invite.pack_id}`} className="mt-2 inline-flex text-sm underline" style={{ color: S.accent }}>
                  Open pack →
                </Link>
              </div>
            ) : alreadyMember ? (
              <div className="mt-6 space-y-3">
                <div className="rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                  <p className="text-sm font-medium" style={{ color: S.primary }}>You already have access to this pack</p>
                </div>
                <Link href={`/pack/${invite.pack_id}`}
                  className="flex items-center justify-center rounded-full py-3.5 text-base font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  Open pack →
                </Link>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                <button onClick={joinPack} disabled={joining}
                  className="w-full rounded-full py-3.5 text-base font-semibold transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {joining ? "Joining..." : userId ? "Join pack" : "Sign in to join"}
                </button>
                {!userId && (
                  <p className="text-xs text-center" style={{ color: S.muted }}>
                    You&rsquo;ll be redirected back here after signing in
                  </p>
                )}
              </div>
            )}
          </div>
          );
        })() : null}
      </main>
    </div>
  );
}
