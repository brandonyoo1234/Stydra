"use client";

import Link from "next/link";
import { useState } from "react";

type Flashcard = {
  question: string;
  answer: string;
};

function FlashcardItem({ question, answer }: Flashcard) {
  const [flipped, setFlipped] = useState(false);

  return (
    <button
      type="button"
      onClick={() => setFlipped((prev) => !prev)}
      className="group h-48 w-full [perspective:1000px] text-left"
    >
      <div
        className={`relative h-full w-full rounded-2xl border border-zinc-200 bg-white shadow-sm transition-transform duration-500 [transform-style:preserve-3d] ${
          flipped ? "[transform:rotateY(180deg)]" : ""
        }`}
      >
        <div className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden]">
          <span className="text-xs font-medium uppercase tracking-wide text-violet-600">
            Question
          </span>
          <p className="text-base font-medium leading-relaxed text-zinc-900">
            {question}
          </p>
          <span className="text-xs text-zinc-400">Click to reveal answer</span>
        </div>
        <div className="absolute inset-0 flex flex-col justify-between rounded-2xl bg-violet-50 p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]">
          <span className="text-xs font-medium uppercase tracking-wide text-violet-600">
            Answer
          </span>
          <p className="text-base leading-relaxed text-zinc-900">{answer}</p>
          <span className="text-xs text-zinc-400">Click to see question</span>
        </div>
      </div>
    </button>
  );
}

export default function UploadPage() {
  const [notes, setNotes] = useState("");
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerate() {
    if (!notes.trim()) {
      setError("Please paste your notes first.");
      return;
    }

    setLoading(true);
    setError(null);
    setFlashcards([]);

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to generate flashcards");
      }

      setFlashcards(data.flashcards ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-full bg-white font-sans text-zinc-900">
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link
          href="/"
          className="text-xl font-semibold tracking-tight transition-colors hover:text-violet-600"
        >
          Memora
        </Link>
      </nav>

      <main className="mx-auto max-w-3xl px-6 pb-24">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900">
          Paste your notes
        </h1>

        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Paste your lecture notes, textbook excerpts, or study material here..."
          className="mt-6 min-h-64 w-full resize-y rounded-2xl border border-zinc-200 bg-zinc-50/50 p-4 text-base leading-relaxed text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-violet-300 focus:bg-white focus:ring-2 focus:ring-violet-100"
        />

        <button
          type="button"
          onClick={handleGenerate}
          disabled={loading}
          className="mt-6 rounded-full bg-violet-600 px-8 py-3.5 text-base font-medium text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Generate flashcards
        </button>

        {loading && (
          <p className="mt-8 text-center text-sm text-zinc-500">
            Generating your flashcards...
          </p>
        )}

        {error && (
          <p className="mt-8 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
            {error}
          </p>
        )}

        {!loading && flashcards.length > 0 && (
          <section className="mt-12">
            <h2 className="text-lg font-semibold text-zinc-900">
              Your flashcards
            </h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {flashcards.map((card, index) => (
                <FlashcardItem
                  key={`${card.question}-${index}`}
                  question={card.question}
                  answer={card.answer}
                />
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
