import Link from "next/link";

export default function Home() {
  return (
    <div className="min-h-full bg-white font-sans text-zinc-900">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <span className="text-xl font-semibold tracking-tight">Memora</span>
        <Link
          href="/auth"
          className="rounded-full border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50"
        >
          Get started
        </Link>
      </nav>

      <main className="mx-auto max-w-6xl px-6 pb-24 pt-16">
        <section className="mx-auto max-w-3xl text-center">
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl sm:leading-tight">
            Study smarter. Remember everything.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-zinc-500">
            Paste your notes and Memora turns them into flashcards, quizzes
            and study packs instantly.
          </p>
          <Link
            href="/upload"
            className="mt-10 inline-flex items-center justify-center rounded-full bg-violet-600 px-8 py-3.5 text-base font-medium text-white shadow-sm transition-colors hover:bg-violet-700"
          >
            Start for free
          </Link>
        </section>

        <section className="mt-24 grid gap-6 sm:grid-cols-3">
          <div className="rounded-2xl border border-zinc-100 bg-zinc-50/50 p-8">
            <h2 className="text-lg font-semibold text-zinc-900">
              AI Flashcards
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-500">
              Turn any notes into smart flashcards that adapt to what you need
              to remember.
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-100 bg-zinc-50/50 p-8">
            <h2 className="text-lg font-semibold text-zinc-900">
              Level up as you learn
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-500">
              Track progress, earn streaks, and stay motivated as your
              knowledge grows.
            </p>
          </div>
          <div className="rounded-2xl border border-zinc-100 bg-zinc-50/50 p-8">
            <h2 className="text-lg font-semibold text-zinc-900">
              Deep dive into any topic
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-zinc-500">
              Explore concepts in depth with quizzes and study packs tailored
              to your material.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
