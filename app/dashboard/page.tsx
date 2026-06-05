"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

type Pack = {
  id: number;
  title: string;
  created_at: string;
  flashcards: { question: string; answer: string }[];
};

export default function Dashboard() {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadPacks() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data } = await supabase
        .from("packs")
        .select("*")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });
      setPacks(data ?? []);
      setLoading(false);
    }
    loadPacks();
  }, []);

  return (
    <div className="min-h-screen font-sans" style={{ background: "#0A1510", color: "#F0FDF4" }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link
          href="/upload"
          className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ background: "#10B981", color: "#0A1510", fontWeight: 600 }}
        >
          + New pack
        </Link>
      </nav>

      <main className="mx-auto max-w-6xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">My packs</h1>

        {loading && (
          <p className="mt-8 text-sm" style={{ color: "#4B7A5E" }}>Loading your packs...</p>
        )}

        {!loading && packs.length === 0 && (
          <div className="mt-16 text-center">
            <p style={{ color: "#4B7A5E" }}>No packs yet.</p>
            <Link
              href="/upload"
              className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium transition"
              style={{ background: "#10B981", color: "#0A1510", fontWeight: 600 }}
            >
              Create your first pack
            </Link>
          </div>
        )}

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {packs.map((pack) => (
            <Link
              key={pack.id}
              href={`/pack/${pack.id}`}
              className="rounded-2xl p-6 transition-colors"
              style={{ background: "#111D16", border: "1px solid #1E3028" }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#10B981")}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#1E3028")}
            >
              <h2 className="font-semibold truncate" style={{ color: "#F0FDF4" }}>{pack.title}</h2>
              <p className="mt-1 text-sm" style={{ color: "#4B7A5E" }}>
                {pack.flashcards.length} flashcards
              </p>
              <p className="mt-1 text-xs" style={{ color: "#1E3028" }}>
                {new Date(pack.created_at).toLocaleDateString()}
              </p>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}