"use client";

import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { coerceStoredPack, type Flashcard } from "@/lib/pack-shape";


/** The invite, after the embedded pack has been settled into one shape. */
type InviteInfo = {
  pack_id: number;
  expires_at: string;
  packs: {
    title: string;
    flashcards: Flashcard[];
    user_id: string;
  };
};

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const { t } = useI18n();

  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  // The key, not the sentence. Holding the translated string meant `t` had to
  // be a dependency of the load effect, so changing language mid-invite
  // refetched the invite and re-read the session to say the same thing again.
  const [errorKey, setErrorKey] = useState<string | null>(null);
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
        setErrorKey("invite.invalidLink");
        setLoading(false);
        return;
      }

      // Check expiry
      if (new Date(data.expires_at) < new Date()) {
        setErrorKey("invite.expiredLink");
        setLoading(false);
        return;
      }

      // An embedded row comes back as an object or as a one-element array
      // depending on how PostgREST reads the relationship, and `flashcards` is
      // jsonb holding whatever the model wrote the day the pack was made.
      // Settle both here, so everything below is just a render.
      const embedded = Array.isArray(data.packs) ? data.packs[0] : data.packs;
      if (!embedded) {
        // The invite outlived the pack it points at, or RLS hid the pack. Not
        // a crash on `pack.title` — from the visitor's side it's a dead link.
        setErrorKey("invite.invalidLink");
        setLoading(false);
        return;
      }
      const pack = coerceStoredPack(
        embedded as { title: string; flashcards: unknown; user_id: string },
      );
      setInvite({ pack_id: data.pack_id, expires_at: data.expires_at, packs: pack });

      if (userData.user) {
        // Check if already owner
        if (pack.user_id === userData.user.id) {
          setIsOwner(true);
          setLoading(false);
          return;
        }
        // Check if already a member.
        //
        // A list read, not .single(): PostgREST answers .single() with an
        // error for "no rows" AND for "more than one row", so a duplicate
        // membership read as "not a member" and put the Join button back in
        // front of someone who was already in — adding another duplicate.
        const { data: existing } = await supabase
          .from("pack_members")
          .select("id")
          .eq("pack_id", data.pack_id)
          .eq("user_id", userData.user.id);
        if (existing && existing.length > 0) setAlreadyMember(true);
      }

      setLoading(false);
    }
    load();
  }, [token]);

  async function joinPack() {
    if (!userId) {
      // Send them to auth, come back after. The token is a URL segment, so it
      // gets encoded rather than pasted into the query string as-is.
      router.push(`/auth?redirect=${encodeURIComponent(`/invite/${token}`)}`);
      return;
    }
    if (!invite) return;
    // Re-check on the click, not just on load. An invite page left open past
    // its expiry still had a working Join button, and someone who signed in
    // and came back had been away for exactly as long as that takes.
    if (new Date(invite.expires_at) < new Date()) {
      setErrorKey("invite.expiredLink");
      return;
    }
    setJoining(true);
    const { error: joinErr } = await supabase.from("pack_members").insert({
      pack_id: invite.pack_id,
      user_id: userId,
      invited_by: null,
    });
    // 23505 is the unique violation — they're already a member, which is a
    // success from here. Matching the word "duplicate" in the message meant
    // relying on wording Postgres is free to change, and every other kind of
    // failure that happened to mention it was swallowed as success.
    if (joinErr && joinErr.code !== "23505") {
      setErrorKey("common.error");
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
          <Link href="/auth" className="text-sm font-medium" style={{ color: S.accent }}>{t("common.signIn")}</Link>
        )}
      </nav>

      <main className="mx-auto max-w-lg px-6 pb-24 pt-8">
        {errorKey ? (
          <div className="text-center mt-16">
            <div className="text-5xl mb-5">🔗</div>
            <h1 className="text-2xl font-semibold" style={{ color: S.text }}>{t("invite.invalidTitle")}</h1>
            <p className="mt-3 text-sm" style={{ color: S.muted }}>{t(errorKey)}</p>
            <Link href="/dashboard" className="mt-8 inline-flex rounded-full px-6 py-3 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("invite.goToDashboard")}
            </Link>
          </div>
        ) : invite ? (
          <div className="text-center mt-8">
            <div className="text-5xl mb-5">📚</div>
            <p className="text-sm font-medium mb-2" style={{ color: S.muted }}>{t("invite.invitedToStudy")}</p>
            <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
              {invite.packs.title}
            </h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {t("invite.meta", { count: invite.packs.flashcards.length })}
            </p>

            <div className="mt-8 rounded-2xl p-5 text-left space-y-3"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <p className="text-xs font-medium uppercase tracking-wide" style={{ color: S.muted }}>{t("invite.whatYouGet")}</p>
              {["perkAccess", "perkProgress", "perkQuiz", "perkSync"].map((key) => (
                // `key` not `t` — the i18n `t` is in scope here and must not be shadowed.
                <div key={key} className="flex items-start gap-3 text-sm" style={{ color: S.accent }}>
                  <span style={{ color: S.primary, marginTop: 1 }}>✓</span>
                  {t(`invite.${key}`)}
                </div>
              ))}
            </div>

            {isOwner ? (
              <div className="mt-6 rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.ownPack")}</p>
                <Link href={`/pack/${invite.pack_id}`} className="mt-2 inline-flex text-sm underline" style={{ color: S.accent }}>
                  {t("invite.openPack")}
                </Link>
              </div>
            ) : alreadyMember ? (
              <div className="mt-6 space-y-3">
                <div className="rounded-2xl p-4" style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                  <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.alreadyAccess")}</p>
                </div>
                <Link href={`/pack/${invite.pack_id}`}
                  className="flex items-center justify-center rounded-full py-3.5 text-base font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {t("invite.openPack")}
                </Link>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                <button onClick={joinPack} disabled={joining}
                  className="w-full rounded-full py-3.5 text-base font-semibold transition disabled:opacity-60"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {joining ? t("invite.joining") : userId ? t("invite.joinPack") : t("invite.signInToJoin")}
                </button>
                {!userId && (
                  <p className="text-xs text-center" style={{ color: S.muted }}>
                    {t("invite.redirectNote")}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
