"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

type Flashcard = { question: string; answer: string };
type Pack = { id: number; title: string; flashcards: Flashcard[] };
type Gate = { title: string; cardCount: number };

function FlashcardItem({ question, answer }: Flashcard) {
  const [flipped, setFlipped] = useState(false);
  return (
    <button type="button" onClick={() => setFlipped((prev) => !prev)}
      className="h-48 w-full [perspective:1000px] text-left">
      <div className={`relative h-full w-full rounded-2xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        style={{ border: `1px solid ${S.border}` }}>
        <div className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden]"
          style={{ background: S.surface }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Question</span>
          <p className="text-base font-medium leading-relaxed" style={{ color: S.text }}>{question}</p>
          <span className="text-xs" style={{ color: S.muted }}>Click to reveal answer</span>
        </div>
        <div className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Answer</span>
          <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
          <span className="text-xs" style={{ color: S.muted }}>Click to see question</span>
        </div>
      </div>
    </button>
  );
}

export default function SharePackView({ share_id }: { share_id: string }) {
  const [pack, setPack] = useState<Pack | null>(null);
  // Set when the pack exists but the visitor isn't signed in
  const [gate, setGate] = useState<Gate | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        // Packs are owner-only under RLS, so shared reads go through the API,
        // which returns the full pack to any signed-in user.
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/share/${share_id}`, { headers });
        const body = await res.json();
        if (res.ok && body.pack) setPack(body.pack);
        else if (res.status === 401 && body.requiresAuth) setGate({ title: body.title, cardCount: body.cardCount });
      } catch { /* network error → falls through to not-found copy */ }
      setLoading(false);
    }
    load();
  }, [share_id]);

  function copyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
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
          Sign up free
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>Loading pack...</p>}

        {!loading && !pack && !gate && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>This pack doesn&apos;t exist or has been removed.</p>
            <Link href="/" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Go to Stydra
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
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>Shared study pack</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-balance" style={{ color: S.text }}>
                {gate.title}
              </h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                {gate.cardCount} flashcard{gate.cardCount === 1 ? "" : "s"} · shared with you on Stydra
              </p>
              <p className="mx-auto mt-5 max-w-sm text-sm leading-relaxed" style={{ color: S.muted }}>
                Sign in to view this pack. A free account takes about 30 seconds — no card needed —
                and you can study this pack and build your own.
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link href={`/auth?redirect=/share/${share_id}`}
                  className="btn-glow rounded-full px-7 py-3 text-sm"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  Create free account
                </Link>
                <Link href={`/auth?redirect=/share/${share_id}`}
                  className="btn-ghost rounded-full px-7 py-3 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  Log in
                </Link>
              </div>
            </div>
          </div>
        )}

        {!loading && pack && (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium mb-1" style={{ color: S.primary }}>Shared study pack</p>
                <h1 className="text-3xl font-semibold tracking-tight">{pack.title}</h1>
                <p className="mt-2 text-sm" style={{ color: S.muted }}>{pack.flashcards.length} flashcards</p>
              </div>
              <button onClick={copyLink} className="rounded-full px-4 py-2 text-sm font-medium transition shrink-0"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {copied ? "Copied!" : "Copy link"}
              </button>
            </div>

            <div className="mt-4 rounded-2xl p-4 flex items-center justify-between"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              <p className="text-sm" style={{ color: S.accent }}>
                Want to save this pack and create your own?
              </p>
              <Link href="/auth" className="rounded-full px-4 py-2 text-sm font-medium shrink-0 ml-4"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                Sign up free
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
                Turn your own notes into a pack like this
              </p>
              <p className="mt-1 text-sm" style={{ color: S.muted }}>
                Paste notes, a PDF, or a YouTube lecture — get flashcards, a quiz and a study guide in seconds. Free, no card.
              </p>
              <Link href="/auth" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-semibold"
                style={{ background: S.primary, color: S.primaryDark }}>
                Make my own pack — free
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}