"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type Flashcard = {
  question: string;
  answer: string;
};

export default function Upload() {
  const [notes, setNotes] = useState("");
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(false);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  const [saved, setSaved] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
    });
  }, []);

  const generate = async () => {
    if (!notes.trim()) return;
    setLoading(true);
    setFlashcards([]);
    setSaved(false);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      const data = await res.json();
      setFlashcards(data.flashcards);

      if (userId) {
        const title = notes.slice(0, 50);
        await supabase.from("packs").insert({
          user_id: userId,
          title,
          flashcards: data.flashcards,
        });
        setSaved(true);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const toggleFlip = (i: number) => {
    setFlipped((prev) => ({ ...prev, [i]: !prev[i] }));
  };

  return (
    <div className="min-h-screen bg-white font-sans text-zinc-900">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="text-xl font-semibold tracking-tight">
          Memora
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">
          Paste your notes
        </h1>

        <textarea
          className="mt-6 w-full rounded-2xl border border-zinc-200 p-5 text-sm leading-relaxed text-zinc-700 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
          rows={10}
          placeholder="Paste your notes here..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <button
          onClick={generate}
          disabled={loading}
          className="mt-4 rounded-full bg-violet-600 px-8 py-3 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
        >
          {loading ? "Generating..." : "Generate flashcards"}
        </button>

        {saved && (
          <p className="mt-3 text-sm text-green-600 font-medium">
            ✓ Pack saved to your library!
          </p>
        )}

        {flashcards.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-semibold mb-6">Your flashcards</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {flashcards.map((card, i) => (
                <div
                  key={i}
                  onClick={() => toggleFlip(i)}
                  className="cursor-pointer rounded-2xl border border-zinc-100 bg-zinc-50 p-6 transition hover:border-violet-200 hover:bg-violet-50"
                >
                  <p className="text-xs font-semibold uppercase tracking-widest text-violet-500 mb-3">
                    {flipped[i] ? "Answer" : "Question"}
                  </p>
                  <p className="text-sm font-medium leading-relaxed text-zinc-800">
                    {flipped[i] ? card.answer : card.question}
                  </p>
                  <p className="mt-4 text-xs text-zinc-400">
                    Click to {flipped[i] ? "see question" : "reveal answer"}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}