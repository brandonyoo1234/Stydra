"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { useSingleFlight } from "@/lib/single-flight";
import { authErrorMessage } from "@/lib/auth-errors";
import { MIN_PASSWORD } from "@/lib/password";

/**
 * Where an emailed password-reset link lands.
 *
 * Until this page existed there was no way back into an account whose password
 * had been forgotten. The one `resetPasswordForEmail` call in the app was in
 * /settings — behind the sign-in wall — and the link it sent pointed back at
 * /settings, whose change-password form stays disabled until you type your
 * current password and then verifies it with `signInWithPassword`. So the only
 * exit from a forgotten password required the password. Every student who hit
 * that was gone, and they were paying customers as often as not.
 *
 * The recovery link carries a session. Supabase's client reads it out of the
 * URL on load and then strips it, so this page doesn't parse anything itself —
 * it asks whether it ended up with a session, and shows the form if it did.
 */
type Phase = "checking" | "ready" | "expired" | "done";

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;

    // `getSession` awaits the client's own initialisation, which is what reads
    // the tokens out of the URL — so by the time this resolves the link has
    // already been consumed and there is no race to lose. The listener is for
    // the other order: a client that was already initialised when this page
    // mounted emits PASSWORD_RECOVERY rather than answering a fresh read.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") setPhase("ready");
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        // No session means the link was expired, already used, or never valid.
        // All three are common: recovery links are single-use, and corporate
        // and webmail scanners open them before the student does.
        setPhase(data.session ? "ready" : "expired");
      })
      .catch((e) => {
        console.error("[reset] session lookup failed:", e);
        if (!cancelled) setPhase("expired");
      });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Land on the field they came here to fill in, and on the confirmation when
  // it replaces the form — otherwise focus sits on the body and a screen
  // reader is told nothing about either.
  useEffect(() => {
    if (phase === "ready") passwordRef.current?.focus();
    if (phase === "done") doneRef.current?.focus();
  }, [phase]);

  async function runSave() {
    // The browser has already enforced `required` and `minLength` by the time
    // a submit reaches here. It cannot express "these two must match", so that
    // one is ours.
    if (password.length < MIN_PASSWORD) { setError(t("settings.passwordMin")); return; }
    if (password !== confirm) { setError(t("settings.passwordsNoMatch")); return; }

    setSaving(true);
    setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        console.error("[reset] password update failed:", updateError);
        setError(authErrorMessage(updateError, t));
        return;
      }
      setPhase("done");
    } catch (e) {
      // A dropped connection throws rather than returning an error, and
      // without this the button would stay on "Saving…" until a reload.
      console.error("[reset] password update threw:", e);
      setError(t("auth.genericError"));
    } finally {
      setSaving(false);
    }
  }

  // One send per click: `saving` is state and reads false for a frame after
  // the first submit, which is long enough for a double tap on a phone.
  const save = useSingleFlight(runSave);

  const field = {
    background: S.surface,
    border: `1px solid ${S.border}`,
    color: S.text,
  };

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-md items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <LanguageSelector />
      </nav>

      <main className="mx-auto max-w-md px-6 pb-24">
        {phase === "checking" && (
          <p className="mt-12 text-sm" style={{ color: S.muted }} role="status">
            {t("reset.checking")}
          </p>
        )}

        {phase === "expired" && (
          <div className="mt-12 rounded-3xl p-8" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <h1 className="font-display text-2xl font-bold tracking-tight">{t("reset.title")}</h1>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: S.muted }}>
              {t("reset.expired")}
            </p>
            {/* /auth is where the "forgot password" control lives, so this is
                one tap from a fresh link rather than a dead end. */}
            <Link
              href="/auth"
              className="mt-6 inline-block rounded-full px-6 py-3 text-sm font-semibold"
              style={{ background: S.primary, color: S.primaryDark }}
            >
              {t("reset.askAgain")}
            </Link>
          </div>
        )}

        {phase === "done" && (
          <div className="mt-12 rounded-3xl p-8 text-center" style={{ background: S.surface, border: `1px solid ${S.primary}` }}>
            <div className="mb-3 text-4xl" aria-hidden>🔓</div>
            <h1 ref={doneRef} tabIndex={-1} className="font-display text-2xl font-bold tracking-tight outline-none">
              {t("reset.done")}
            </h1>
            <Link
              href="/dashboard"
              className="mt-6 inline-block rounded-full px-6 py-3 text-sm font-semibold"
              style={{ background: S.primary, color: S.primaryDark }}
            >
              {t("reset.toDashboard")}
            </Link>
          </div>
        )}

        {phase === "ready" && (
          <>
            <h1 className="font-display text-3xl font-bold tracking-tight">{t("reset.title")}</h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>{t("reset.subtitle")}</p>

            <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <div>
                <label htmlFor="new-password" className="mb-2 block text-sm font-medium" style={{ color: S.accent }}>
                  {t("settings.newPassword")}
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    ref={passwordRef}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(null); }}
                    required
                    minLength={MIN_PASSWORD}
                    autoComplete="new-password"
                    placeholder={t("settings.newPasswordPlaceholder")}
                    className="w-full rounded-2xl py-3 pl-4 pr-20 text-base outline-none transition-colors"
                    style={field}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-sm transition"
                    style={{ color: S.muted }}
                  >
                    {showPassword ? t("auth.hide") : t("auth.show")}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium" style={{ color: S.accent }}>
                  {t("settings.confirmPassword")}
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setError(null); }}
                  required
                  minLength={MIN_PASSWORD}
                  autoComplete="new-password"
                  placeholder={t("settings.confirmPasswordPlaceholder")}
                  className="w-full rounded-2xl px-4 py-3 text-base outline-none transition-colors"
                  style={field}
                />
              </div>

              {error && (
                // role="alert" — nothing moves focus when this appears, so
                // without it a failed save is silent to a screen reader.
                <p
                  role="alert"
                  className="rounded-2xl px-4 py-3 text-sm"
                  style={{
                    background: "color-mix(in srgb, #F87171 10%, var(--bg))",
                    border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
                    color: "#F87171",
                  }}
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="btn-glow w-full rounded-full px-6 py-3.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
                style={{ background: S.primary, color: S.primaryDark }}
              >
                {saving ? t("settings.saving") : t("reset.save")}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
