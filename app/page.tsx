"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import Image from "next/image";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export default function Home() {
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setLoggedIn(!!data.user);
    });
  }, []);

  if (loggedIn === null) return null;

  if (loggedIn) {
    return (
      <div className="min-h-screen font-sans" style={{ background: "#0A1510", color: "#F0FDF4" }}>
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
          <div className="flex items-center gap-3">
            <Image src="/logo.png" alt="Memora" width={40} height={40} className="rounded-md" />
            <span className="text-xl font-semibold tracking-tight">Memora</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/profile"
              className="rounded-full px-4 py-2 text-sm font-medium transition"
              style={{ border: "1px solid #1E3028", color: "#86EFAC" }}
            >
              Profile
            </Link>
            <button
              onClick={async () => {
                await supabase.auth.signOut();
                setLoggedIn(false);
              }}
              className="rounded-full px-4 py-2 text-sm font-medium transition"
              style={{ border: "1px solid #1E3028", color: "#86EFAC" }}
            >
              Sign out
            </button>
          </div>
        </nav>

        <main className="mx-auto max-w-6xl px-6 pb-24 pt-12">
          <h1 className="text-3xl font-semibold tracking-tight">
            Welcome back 👋
          </h1>
          <p className="mt-2" style={{ color: "#4B7A5E" }}>What do you want to do today?</p>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { href: "/upload", icon: "📝", title: "New study pack", desc: "Paste your notes and generate flashcards instantly with AI." },
              { href: "/dashboard", icon: "📚", title: "My packs", desc: "Review your saved flashcard packs and keep studying." },
              { href: "/knowledge", icon: "🗺️", title: "Knowledge map", desc: "See everything you've ever learned across all your subjects." },
              { href: "/deepdive", icon: "🔬", title: "Deep dive", desc: "Go beyond the basics with expert-level explanations on any topic." },
              { href: "/friends", icon: "👥", title: "Friends", desc: "Study together and see what your friends are learning." },
              { href: "/profile", icon: "🎓", title: "My profile", desc: "See your XP, level, streak and everything you've learned." },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-2xl p-8 transition-colors"
                style={{ background: "#111D16", border: "1px solid #1E3028" }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#10B981")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#1E3028")}
              >
                <div className="text-2xl mb-3">{item.icon}</div>
                <h2 className="text-lg font-semibold" style={{ color: "#F0FDF4" }}>{item.title}</h2>
                <p className="mt-2 text-sm" style={{ color: "#4B7A5E" }}>{item.desc}</p>
              </Link>
            ))}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: "#0A1510", color: "#F0FDF4" }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3">
          <Image src="/logo.png" alt="Memora" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">memora</span>
        </div>
        <Link
          href="/auth"
          className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: "1px solid #1E3028", color: "#86EFAC" }}
        >
          Get started
        </Link>
      </nav>

      <main className="mx-auto max-w-6xl px-6 pb-24 pt-16">
        <section className="mx-auto max-w-3xl text-center">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl" style={{ background: "#111D16", border: "1px solid #1E3028" }}>
            <Image src="/logo.png" alt="Memora" width={64} height={64} className="rounded-md" />
          </div>
          <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl" style={{ color: "#F0FDF4" }}>
            Study smarter.<br />
            <span style={{ color: "#10B981" }}>Remember everything.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed" style={{ color: "#4B7A5E" }}>
            Paste your notes and Memora turns them into flashcards, quizzes and study packs instantly.
          </p>
          <Link
            href="/auth"
            className="mt-10 inline-flex items-center justify-center rounded-full px-8 py-3.5 text-base font-medium transition"
            style={{ background: "#10B981", color: "#0A1510", fontWeight: 600 }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#059669")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "#10B981")}
          >
            Start for free
          </Link>
        </section>

        <section className="mt-24 grid gap-6 sm:grid-cols-3">
          {[
            { title: "AI Study Packs", desc: "Turn any notes into step by step guides, key concepts and smart flashcards instantly." },
            { title: "Level up as you learn", desc: "Track progress, earn XP, and stay motivated as your knowledge grows." },
            { title: "Deep dive into any topic", desc: "Go beyond the basics with expert-level explanations tailored to your material." },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl p-8" style={{ background: "#111D16", border: "1px solid #1E3028" }}>
              <h2 className="text-lg font-semibold" style={{ color: "#F0FDF4" }}>{card.title}</h2>
              <p className="mt-3 text-sm leading-relaxed" style={{ color: "#4B7A5E" }}>{card.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}