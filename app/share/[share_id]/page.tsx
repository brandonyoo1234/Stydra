"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect, use } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

type Flashcard = { question: string; answer: string };
type Pack = { id: number; title: string; flashcards: Flashcard[] };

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
          style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>Answer</span>
          <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
          <span className="text-xs" style={{ color: S.muted }}>Click to see question</span>
        </div>
      </div>
    </button>
  );
}

export default function SharePage({ params }: { params: Promise<{ share_id: string }> }) {
  const { share_id } = use(params);
  const [pack, setPack] = useState<Pack | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function load() {
      const { data } = await supabase.from("packs").select("*").eq("share_id", share_id).single();
      setPack(data);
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
          <Image src="/logo.png" alt="Memora" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Memora</span>
        </Link>
        <Link href="/auth" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
          Sign up free
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>Loading pack...</p>}

        {!loading && !pack && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>This pack doesn't exist or has been removed.</p>
            <Link href="/" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Go to Memora
            </Link>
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
              style={{ background: "#0F2318", border: `1px solid ${S.primary}` }}>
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
          </>
        )}
      </main>
    </div>
  );
}