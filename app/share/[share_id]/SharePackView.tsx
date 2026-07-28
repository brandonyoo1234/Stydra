"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { copyText, type CopyState } from "@/lib/clipboard";
import { readApi } from "@/lib/api-response";

import { coerceCards, type Flashcard } from "@/lib/pack-shape";
type Pack = { id: number; title: string; flashcards: Flashcard[] };
type Gate = { title: string; cardCount: number };

function FlashcardItem({ question, answer }: Flashcard) {
  const { t } = useI18n();
  const [flipped, setFlipped] = useState(false);
  return (
    // Both faces stay mounted for the 3D flip, so without aria-hidden a screen
    // reader reads the answer straight after the question and the card stops
    // being a flashcard at all.
    <button type="button" onClick={() => setFlipped((prev) => !prev)} aria-expanded={flipped}
      className="h-48 w-full [perspective:1000px] text-left">
      <div className={`relative h-full w-full rounded-2xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        style={{ border: `1px solid ${S.border}` }}>
        <div aria-hidden={flipped} className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden]"
          style={{ background: S.surface }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("pack.question")}</span>
          <p className="text-base font-medium leading-relaxed" style={{ color: S.text }}>{question}</p>
          <span className="text-xs" style={{ color: S.muted }}>{t("pack.clickToReveal")}</span>
        </div>
        <div aria-hidden={!flipped} className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("pack.answer")}</span>
          <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
          <span className="text-xs" style={{ color: S.muted }}>{t("share.clickToSeeQuestion")}</span>
        </div>
      </div>
    </button>
  );
}

export default function SharePackView({ share_id }: { share_id: string }) {
  const { t } = useI18n();
  const [pack, setPack] = useState<Pack | null>(null);
  // Set when the pack exists but the visitor isn't signed in
  const [gate, setGate] = useState<Gate | null>(null);
  const [loading, setLoading] = useState(true);
  // Distinct from "no pack": the link may be perfectly good and the server
  // merely unreachable. Shared links are how people meet this app, and telling
  // a first-time visitor their friend's pack doesn't exist because of a 504 is
  // a worse first impression than admitting the load failed.
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");

  useEffect(() => {
    async function load() {
      setLoadError(false);
      try {
        // Packs are owner-only under RLS, so shared reads go through the API,
        // which returns the full pack to any signed-in user.
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/share/${share_id}`, { headers });
        const r = await readApi<{ pack?: Pack; requiresAuth?: boolean; title?: string; cardCount?: number }>(res);
        if (r.ok && r.data.pack) {
          const p = r.data.pack;
          setPack({ ...p, flashcards: coerceCards(p.flashcards) });
        }
        else if (!r.ok && r.status === 401) {
          // The 401 is a gate, not a fault: the route deliberately answers with
          // enough of the pack to make signing in worth it.
          const g = (r.body ?? {}) as { requiresAuth?: unknown; title?: unknown; cardCount?: unknown };
          if (g.requiresAuth) {
            setGate({
              title: typeof g.title === "string" ? g.title : "",
              cardCount: typeof g.cardCount === "number" ? g.cardCount : 0,
            });
          } else setLoadError(true);
        }
        // 404 is the only failure that really means "no such pack". Everything
        // else — 5xx, an HTML gateway error, an unparseable 200 — is us.
        else if (!r.ok && r.status !== 404) setLoadError(true);
      } catch {
        setLoadError(true);
      }
      setLoading(false);
    }
    load();
  }, [share_id]);

  // The URL is in the address bar either way, so a failure here costs the
  // student a keystroke. Telling them it worked when it didn't costs them the
  // share — they paste something else into the chat and never find out.
  async function copyLink() {
    setCopied((await copyText(window.location.href)) ? "ok" : "failed");
    setTimeout(() => setCopied("idle"), 2000);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/auth" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
          {t("share.signUpFree")}
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>{t("share.loadingPack")}</p>}

        {!loading && !pack && !gate && loadError && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>{t("share.loadError")}</p>
            <button onClick={() => window.location.reload()}
              className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("common.retry")}
            </button>
          </div>
        )}

        {!loading && !pack && !gate && !loadError && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>{t("share.notFound")}</p>
            <Link href="/" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("share.goToStydra")}
            </Link>
          </div>
        )}

        {/* Signed-out gate: the pack exists — sign in (free) to view it */}
        {!loading && gate && (
          <div className="mt-12 rounded-3xl px-6 py-12 sm:px-12 text-center relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="pointer-events-none absolute inset-0" aria-hidden
              style={{ background: "radial-gradient(420px 240px at 50% 0%, color-mix(in srgb, var(--primary) 11%, transparent), transparent 70%)" }} />
            <div className="relative">
              <div className="mx-auto h-12 w-12 rounded-2xl flex items-center justify-center text-xl mb-5"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)", border: `1px solid ${S.border}` }} aria-hidden>
                🔒
              </div>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>{t("share.sharedPack")}</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-balance" style={{ color: S.text }}>
                {gate.title}
              </h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                {gate.cardCount === 1 ? t("share.gateMetaOne") : t("share.gateMeta", { count: gate.cardCount })}
              </p>
              <p className="mx-auto mt-5 max-w-sm text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("share.gateBlurb")}
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link href={`/auth?redirect=${encodeURIComponent(`/share/${share_id}`)}`}
                  className="btn-glow rounded-full px-7 py-3 text-sm"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {t("share.createFreeAccount")}
                </Link>
                <Link href={`/auth?redirect=${encodeURIComponent(`/share/${share_id}`)}`}
                  className="btn-ghost rounded-full px-7 py-3 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  {t("share.logIn")}
                </Link>
              </div>
            </div>
          </div>
        )}

        {!loading && pack && (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium mb-1" style={{ color: S.primary }}>{t("share.sharedPack")}</p>
                <h1 className="text-3xl font-semibold tracking-tight">{pack.title}</h1>
                <p className="mt-2 text-sm" style={{ color: S.muted }}>{t("share.flashcardCount", { count: pack.flashcards.length })}</p>
              </div>
              <button onClick={() => void copyLink()} className="rounded-full px-4 py-2 text-sm font-medium transition shrink-0"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.copyLink")}
              </button>
            </div>

            <div className="mt-4 rounded-2xl p-4 flex items-center justify-between"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              <p className="text-sm" style={{ color: S.accent }}>
                {t("share.saveOwnPrompt")}
              </p>
              <Link href="/auth" className="rounded-full px-4 py-2 text-sm font-medium shrink-0 ml-4"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                {t("share.signUpFree")}
              </Link>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {pack.flashcards.map((card, index) => (
                <FlashcardItem key={index} question={card.question} answer={card.answer} />
              ))}
            </div>

            {/* Closing conversion CTA — the reader just got value from someone
                else's notes; offer them the same for their own material. */}
            <div className="mt-10 rounded-2xl p-6 text-center"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              <p className="text-lg font-semibold" style={{ color: S.text }}>
                {t("share.ctaTitle")}
              </p>
              <p className="mt-1 text-sm" style={{ color: S.muted }}>
                {t("share.ctaBody")}
              </p>
              <Link href="/auth" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-semibold"
                style={{ background: S.primary, color: S.primaryDark }}>
                {t("share.ctaButton")}
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}