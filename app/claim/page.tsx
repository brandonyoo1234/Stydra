"use client";

/**
 * Landing spot after signing up from the public /try demo: saves the pack the
 * visitor already watched being built to their brand-new account, so the first
 * thing they see logged in is their own material — not an empty dashboard.
 *
 * Reached as /auth?redirect=/claim. Handles the OAuth round-trip too: the
 * Supabase browser client exchanges the code on mount, so we listen for the
 * session rather than reading it once.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readPendingPack, clearPendingPack } from "@/lib/pending-pack";
import { readProfile } from "@/lib/profile";

export default function ClaimPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  // Claiming inserts a row, so it must never run twice (auth events can fire
  // more than once during the OAuth exchange).
  const claiming = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function claim(userId: string) {
      if (claiming.current) return;
      claiming.current = true;

      const pending = readPendingPack();
      if (!pending) {
        router.replace("/upload");
        return;
      }

      const { data, error: insertError } = await supabase
        .from("packs")
        .insert({
          user_id: userId,
          title: pending.title,
          // The demo only generates flashcards; the guide and concepts fill in
          // when they generate a full pack from the app.
          study_guide: [],
          key_concepts: [],
          flashcards: pending.flashcards,
        })
        .select()
        .single();

      if (cancelled) return;

      if (insertError || !data) {
        // Not insertError.message: PostgREST's text is English regardless of
        // the visitor's language, and it names our columns and policies. This
        // is the first screen of a brand-new account — say what happened, in
        // their language, and offer the way forward.
        setError(t("growth.claim.failed"));
        claiming.current = false;
        return;
      }

      clearPendingPack();

      // New accounts still need a username before the social features work, so
      // route them through onboarding — but hand it the destination so they end
      // up in their own pack rather than the generic demo.
      // Not .maybeSingle() — that fails with PGRST116 for two rows just as
      // .single() does, which would march a user who already has a username
      // back through onboarding.
      const { row: profile } = await readProfile<{ username?: string | null }>(
        supabase, userId, "username"
      );

      if (cancelled) return;
      router.replace(
        profile?.username ? `/pack/${data.id}` : `/onboarding?next=/pack/${data.id}`,
      );
    }

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session?.user) void claim(data.session.user.id);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      if (session?.user) void claim(session.user.id);
    });

    // If no session materialises, the visitor needs to sign in first.
    const timeout = setTimeout(() => {
      if (!cancelled && !claiming.current) router.replace("/auth?redirect=/claim");
    }, 4000);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      sub.subscription.unsubscribe();
    };
  }, [router, t]);

  return (
    <main
      className="min-h-screen font-sans flex flex-col items-center justify-center px-6 text-center"
      style={{ background: S.bg, color: S.text }}
    >
      <NavLogo size={56} />
      {error ? (
        <>
          <h1 className="mt-6 font-display text-xl font-bold tracking-tight">
            {t("growth.claim.failedHeading")}
          </h1>
          <p className="mt-2 text-sm max-w-sm" style={{ color: S.muted }}>
            {error}
          </p>
          <Link
            href="/upload"
            className="btn-glow mt-6 rounded-full px-6 py-3 text-sm font-semibold"
            style={{ background: S.primary, color: S.primaryDark }}
          >
            {t("growth.claim.buildInstead")}
          </Link>
        </>
      ) : (
        <>
          <h1 className="mt-6 font-display text-xl font-bold tracking-tight">
            {t("growth.claim.saving")}
          </h1>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            {t("growth.claim.savingSub")}
          </p>
        </>
      )}
    </main>
  );
}
