"use client";

import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { formatNumber } from "@/lib/i18n/format";
import { useSingleFlight } from "@/lib/single-flight";
import { backToAppHref } from "@/lib/protected-routes";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { authCheckResult } from "@/lib/auth-screen";
import { Icon } from "@/components/Icon";


const TYPES = [
  { key: "idea", labelKey: "feedback.typeIdea" },
  { key: "bug", labelKey: "feedback.typeBug" },
  { key: "love", labelKey: "feedback.typeLove" },
  { key: "other", labelKey: "feedback.typeOther" },
] as const;

/**
 * Long enough for a detailed bug report with a stack trace pasted in, short
 * enough that an accidental paste of a whole document doesn't get sent as
 * feedback and fail on the column instead.
 */
const MAX_MESSAGE = 5_000;

/** PostgREST and Postgres for "that table isn't there". */
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

/**
 * Which sentence a failed send has earned.
 *
 * `status` is the only thing on this page that can tell a dead connection from
 * a server that answered, and it is 0 in exactly one case: nothing came back at
 * all. supabase-js does not throw when the fetch never resolves — it returns an
 * error with no status and no code — so the catch below is not that case, and
 * for a long time nothing here was.
 *
 * Everything else is an answer: a 403 from a row policy, a 400 from a column,
 * a 500 out of PostgREST, a captive portal's 200 of HTML. Every one of those is
 * proof the request reached something and came back, which makes "check your
 * connection" a claim about the reader's own network that the round trip has
 * just disproved. They are on the app's one support channel, usually because
 * something else is already broken; sending them off to restart a router that
 * is demonstrably working is the worst answer available, and it is the one they
 * got for every failure this form has.
 *
 * `code` is optional against its type on purpose. PostgrestError declares it a
 * string, but a body that isn't PostgREST's JSON — the HTML error page, the
 * empty 503 — arrives as a bare message with no code on it at all.
 */
function failureKey(status: number, code?: string): string {
  if (MISSING_TABLE.has(code ?? "")) return "feedback.notSetUp";
  if (status === 0) return "feedback.couldntSend";
  return "errors.failed";
}

/**
 * Who is using this browser — with an unanswered question left unanswered
 * rather than written down as "nobody".
 *
 * `getUser()` hands back `{ user: null }` for two different facts. One is a
 * session that has genuinely ended. The other is that the question never
 * reached the auth server at all: a connection that never opened, a 502 out of
 * the platform, a rate limit, a captive portal answering with HTML. Neither
 * one throws — supabase-js resolves both, with the same empty `user`, and the
 * difference kept only in `error`. Reading the user slot alone is therefore a
 * decision made on evidence that was discarded.
 *
 * On this page that decision decides who a bug report is from. Written down as
 * signed out, a signed-in student's report is filed with `user_id: null` and
 * `email: null` — no account to look up, no address to reply to, and no way to
 * ask them anything. The row keeps the message and loses the person. And the
 * failure lines up exactly with the reason people write in: this is the app's
 * one support channel, so the reports that most need an author are the ones
 * sent while something is already flaky, which is when this read comes back
 * empty.
 *
 * So silence goes to `getSession()`, which reads the session out of this
 * browser's own storage and needs no network to answer — the same fallback
 * app/onboarding and app/upload use for their writes. A token the auth server
 * looked at and refused is *not* silence: `authCheckResult` calls that signed
 * out, and it is filed anonymously like any other signed-out report.
 */
async function whoIsSignedIn() {
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return data.user;
  if (authCheckResult(false, error) !== "failed") return null;
  console.error("[feedback] session lookup never got an answer:", error);
  const { data: local } = await supabase.auth.getSession();
  return local.session?.user ?? null;
}

export default function FeedbackPage() {
  const { t, locale } = useI18n();
  const [type, setType] = useState<string>("idea");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  // Whether the auth lookup has come back at all. Without this, feedback sent
  // in the first second after the page loads was written with no user id and
  // no email — arriving from nobody, with no way to reply.
  const [authChecked, setAuthChecked] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thanksRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    whoIsSignedIn()
      .then((user) => {
        if (cancelled) return;
        if (user) {
          setUserId(user.id);
          setEmail((current) => current || user.email || "");
        }
        setAuthChecked(true);
      })
      .catch((e) => {
        // Not where a lost round-trip lands — that resolves, and is read above.
        // This is storage the browser refuses to open, which is also the one
        // place the fallback has nothing left to read. Not knowing who they are
        // is no reason to refuse the message — it just goes in anonymously.
        console.error("[feedback] auth lookup failed:", e);
        if (!cancelled) setAuthChecked(true);
      });
    return () => { cancelled = true; };
  }, []);

  // The form disappears when it succeeds, so focus would land on the body and
  // a screen reader would hear nothing at all about it having worked.
  useEffect(() => {
    if (sent) thanksRef.current?.focus();
  }, [sent]);

  async function runSubmit() {
    const body = message.trim();
    if (!body) { setError(t("feedback.writeFirst")); return; }

    setSending(true);
    setError(null);
    try {
      // If the auth lookup hasn't landed yet, wait for it here rather than
      // filing the message as anonymous.
      let uid = userId;
      let contact = email.trim();
      if (!authChecked) {
        const user = await whoIsSignedIn();
        uid = user?.id ?? null;
        contact = contact || user?.email || "";
        setUserId(uid);
        setAuthChecked(true);
      }

      const { error: insertError, status } = await supabase.from("feedback").insert({
        user_id: uid,
        email: contact || null,
        type,
        message: body,
      });

      if (insertError) {
        console.error("[feedback] insert failed:", status, insertError);
        // On the code and the status, not on the English text of the message:
        // PostgREST's wording is not a stable interface, and the old regex went
        // looking for the word "feedback" in it. Nothing else here shows the raw
        // error — it names our columns and policies, and it is English on a
        // page that ships in nine languages.
        setError(t(failureKey(status, insertError.code)));
        return;
      }
      setSent(true);
    } catch (e) {
      // Not the dropped-connection case, whatever this used to say: a fetch
      // that never resolves comes back through `error` with status 0, which is
      // why failureKey reads the status rather than the reach of this block.
      // What lands here is a throw from somewhere unnamed, and a throw is no
      // evidence about the reader's network, so it gets the sentence that
      // claims nothing. The block stays because without it the button stayed on
      // "Sending…" for good and the only way out was to reload — losing what
      // they had written.
      console.error("[feedback] insert threw:", e);
      setError(t("errors.failed"));
    } finally {
      setSending(false);
    }
  }

  // One send per click. `sending` is state, so it reads false for a frame
  // after the first click — long enough for a phone's double tap to file the
  // same note twice.
  const submit = useSingleFlight(runSubmit);

  const nearLimit = message.length > MAX_MESSAGE - 250;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-2xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={32} />
          <span className="text-lg font-semibold tracking-tight">Stydra</span>
        </Link>
        {/* This page is linked twice from the landing page footer, so plenty of
            the people reading it have never had an account. "← Back" pointed
            straight at /dashboard, and the gate bounces that to /auth — so the
            back button out of the app's one support channel was a sign-in form.
            See lib/protected-routes.ts. */}
        <Link href={backToAppHref(Boolean(userId))} className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          {t("feedback.back")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-2xl px-6 pb-24 pt-6">
        {sent ? (
          <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.primary}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent 60%)" }} />
            <div className="relative">
              <Icon name="burst" size={48} weight={1.3} className="mb-4 mx-auto" style={{ color: S.primary }} />
              <h1 ref={thanksRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight">
                {t("feedback.thankYou")}
              </h1>
              <p className="mt-2 text-sm max-w-sm mx-auto" style={{ color: S.muted }}>
                {t("feedback.thankYouSub")}
              </p>
              <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
                {/* The label moves with the destination. "Back to studying" is
                    a promise to somebody who has material to go back to; for a
                    stranger who wrote in from the footer it named a place they
                    have never been and delivered a sign-in wall instead. */}
                <Link href={backToAppHref(Boolean(userId))} className="rounded-full px-6 py-3 text-sm font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>
                  {userId ? t("feedback.backToStudying") : t("common.backHome")}
                </Link>
                <button onClick={() => { setSent(false); setMessage(""); }}
                  className="rounded-full px-6 py-3 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>{t("feedback.sendAnother")}</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <h1 className="text-3xl font-semibold tracking-tight font-display">{t("feedback.title")}</h1>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {t("feedback.subtitle")}
            </p>

            {/* A real form: Enter sends from the email field, and the browser
                checks the address in the reader's own language. */}
            <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              {/* Native radios rather than styled buttons. Four buttons with no
                  pressed state announce nothing about which one is chosen, and
                  a group of radios comes with arrow-key navigation for free. */}
              <fieldset className="mt-8 flex flex-wrap gap-2 border-0 p-0">
                <legend className="sr-only">{t("feedback.typeLabel")}</legend>
                {TYPES.map((typeItem) => (
                  <label key={typeItem.key}
                    className="cursor-pointer rounded-full px-4 py-2 text-sm font-medium transition focus-within:[outline:2px_solid_var(--primary)] focus-within:[outline-offset:2px]"
                    style={type === typeItem.key
                      ? { background: "color-mix(in srgb, var(--primary) 12%, transparent)", border: `1px solid var(--primary)`, color: S.primary }
                      : { background: S.surface, border: `1px solid ${S.border}`, color: S.accent }}>
                    <input type="radio" name="feedback-type" className="sr-only"
                      value={typeItem.key}
                      checked={type === typeItem.key}
                      onChange={() => setType(typeItem.key)} />
                    {t(typeItem.labelKey)}
                  </label>
                ))}
              </fieldset>

              <textarea value={message}
                onChange={(e) => setMessage(e.target.value)}
                aria-label={t("feedback.messageLabel")}
                maxLength={MAX_MESSAGE}
                placeholder={t("feedback.placeholder")}
                rows={6}
                className="mt-4 w-full rounded-2xl px-4 py-3 text-sm outline-none resize-none transition"
                style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />

              {/* Only near the cap. A counter on an empty box is noise; a box
                  that silently stops accepting letters is a broken page. */}
              {nearLimit && (
                <p className="mt-1 text-right text-xs" style={{ color: S.muted }}>
                  {formatNumber(locale, message.length)} / {formatNumber(locale, MAX_MESSAGE)}
                </p>
              )}

              {!userId && (
                <input type="email" value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label={t("feedback.emailLabel")}
                  autoComplete="email"
                  {...NOT_A_SENTENCE}
                  enterKeyHint="send"
                  placeholder={t("feedback.emailPlaceholder")}
                  className="mt-3 w-full rounded-2xl px-4 py-3 text-sm outline-none transition"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
              )}

              {error && (
                // role="alert" — the message appears without focus moving, so
                // otherwise a failed send is silent to a screen reader.
                <p role="alert" className="mt-3 rounded-xl px-4 py-3 text-sm"
                  style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>{error}</p>
              )}

              <button type="submit" disabled={sending || !message.trim()}
                className="btn-glow mt-5 w-full rounded-full py-3.5 text-sm font-semibold transition disabled:opacity-50"
                style={{ background: S.primary, color: S.primaryDark }}>
                {sending ? t("feedback.sending") : t("feedback.send")}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
