"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const TYPES = [
  { key: "idea", labelKey: "feedback.typeIdea" },
  { key: "bug", labelKey: "feedback.typeBug" },
  { key: "love", labelKey: "feedback.typeLove" },
  { key: "other", labelKey: "feedback.typeOther" },
] as const;

export default function FeedbackPage() {
  const { t } = useI18n();
  const [type, setType] = useState<string>("idea");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setUserId(data.user.id);
        setEmail(data.user.email ?? "");
      }
    });
  }, []);

  async function submit() {
    if (!message.trim()) { setError(t("feedback.writeFirst")); return; }
    setSending(true);
    setError(null);
    const { error: insertError } = await supabase.from("feedback").insert({
      user_id: userId,
      email: email.trim() || null,
      type,
      message: message.trim(),
    });
    if (insertError) {
      console.error("[feedback] insert failed:", insertError);
      const msg = /relation .*feedback.* does not exist|could not find the table/i.test(insertError.message)
        ? t("feedback.notSetUp")
        : t("feedback.couldntSend", { msg: insertError.message });
      setError(msg);
      setSending(false);
      return;
    }
    setSent(true);
    setSending(false);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-2xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={32} />
          <span className="text-lg font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          {t("feedback.back")}
        </Link>
      </nav>

      <main className="mx-auto max-w-2xl px-6 pb-24 pt-6">
        {sent ? (
          <div className="mt-12 text-center rounded-3xl p-10 relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.primary}` }}>
            <div className="absolute inset-0 pointer-events-none"
              style={{ background: "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--primary) 18%, transparent), transparent 60%)" }} />
            <div className="relative">
              <div className="text-5xl mb-4">🙌</div>
              <h1 className="text-2xl font-semibold tracking-tight">{t("feedback.thankYou")}</h1>
              <p className="mt-2 text-sm max-w-sm mx-auto" style={{ color: S.muted }}>
                {t("feedback.thankYouSub")}
              </p>
              <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
                <Link href="/dashboard" className="rounded-full px-6 py-3 text-sm font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}>{t("feedback.backToStudying")}</Link>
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

            <div className="mt-8 flex flex-wrap gap-2">
              {TYPES.map((typeItem) => (
                <button key={typeItem.key} onClick={() => setType(typeItem.key)}
                  className="rounded-full px-4 py-2 text-sm font-medium transition"
                  style={type === typeItem.key
                    ? { background: "color-mix(in srgb, var(--primary) 12%, transparent)", border: `1px solid var(--primary)`, color: S.primary }
                    : { background: S.surface, border: `1px solid ${S.border}`, color: S.accent }}>
                  {t(typeItem.labelKey)}
                </button>
              ))}
            </div>

            <textarea value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={t("feedback.placeholder")}
              rows={6}
              className="mt-4 w-full rounded-2xl px-4 py-3 text-sm outline-none resize-none transition"
              style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />

            {!userId && (
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder={t("feedback.emailPlaceholder")}
                className="mt-3 w-full rounded-2xl px-4 py-3 text-sm outline-none transition"
                style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
            )}

            {error && (
              <p className="mt-3 rounded-xl px-4 py-3 text-sm"
                style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>{error}</p>
            )}

            <button onClick={submit} disabled={sending || !message.trim()}
              className="btn-glow mt-5 w-full rounded-full py-3.5 text-sm font-semibold transition disabled:opacity-50"
              style={{ background: S.primary, color: S.primaryDark }}>
              {sending ? t("feedback.sending") : t("feedback.send")}
            </button>
          </>
        )}
      </main>
    </div>
  );
}
