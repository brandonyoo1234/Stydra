"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { getDaysUntilExam, getReadinessScore } from "@/lib/spaced-repetition";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";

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

type ExamDate = {
  pack_id: number;
  exam_date: string;
};

type CardProgress = {
  pack_id: number;
  ease: string;
  card_index: number;
  next_review?: string;
};

export default function Dashboard() {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [filtered, setFiltered] = useState<Pack[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [examDates, setExamDates] = useState<ExamDate[]>([]);
  const [cardProgress, setCardProgress] = useState<CardProgress[]>([]);
  const [settingExam, setSettingExam] = useState<number | null>(null);
  const [examInput, setExamInput] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [hoveredExam, setHoveredExam] = useState<number | null>(null);
  const [sharedPacks, setSharedPacks] = useState<Pack[]>([]);

  useEffect(() => {
    async function loadAll() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);

      const [packsRes, examRes, progressRes, membersRes] = await Promise.all([
        supabase.from("packs").select("*").eq("user_id", userData.user.id).order("created_at", { ascending: false }),
        supabase.from("exam_dates").select("*").eq("user_id", userData.user.id),
        supabase.from("card_progress").select("*").eq("user_id", userData.user.id),
        supabase.from("pack_members").select("pack_id").eq("user_id", userData.user.id),
      ]);

      setPacks(packsRes.data ?? []);
      setFiltered(packsRes.data ?? []);
      setExamDates(examRes.data ?? []);
      setCardProgress(progressRes.data ?? []);

      // Load packs shared with this user
      const sharedIds = (membersRes.data ?? []).map((m: { pack_id: number }) => m.pack_id);
      if (sharedIds.length > 0) {
        const { data: sharedData } = await supabase
          .from("packs")
          .select("*")
          .in("id", sharedIds)
          .order("created_at", { ascending: false });
        setSharedPacks(sharedData ?? []);
      }

      setLoading(false);
    }
    loadAll();
  }, []);

  useEffect(() => {
    if (!search.trim()) {
      setFiltered(packs);
    } else {
      setFiltered(packs.filter((p) => p.title.toLowerCase().includes(search.toLowerCase())));
    }
  }, [search, packs]);

  async function saveExamDate(packId: number) {
    if (!examInput || !userId) return;
    const existing = examDates.find((e) => e.pack_id === packId);
    if (existing) {
      await supabase.from("exam_dates").update({ exam_date: examInput }).eq("pack_id", packId).eq("user_id", userId);
    } else {
      await supabase.from("exam_dates").insert({ user_id: userId, pack_id: packId, exam_date: examInput });
    }
    setExamDates((prev) => {
      const f = prev.filter((e) => e.pack_id !== packId);
      return [...f, { pack_id: packId, exam_date: examInput }];
    });
    setSettingExam(null);
    setExamInput("");
  }

  function getExamForPack(packId: number) {
    return examDates.find((e) => e.pack_id === packId);
  }

  function getReadiness(pack: Pack) {
    const progress = cardProgress.filter((c) => c.pack_id === pack.id);
    const easy = progress.filter((c) => c.ease === "easy").length;
    const medium = progress.filter((c) => c.ease === "medium").length;
    return getReadinessScore(pack.flashcards.length, easy, medium);
  }

  const today = new Date().toISOString().split("T")[0];

  function getDueCount(packId: number) {
    return cardProgress.filter(
      (c) => c.pack_id === packId && c.next_review && c.next_review <= today
    ).length;
  }

  const totalDue = packs.reduce((sum, p) => sum + getDueCount(p.id), 0);

  const sortedFiltered = [...filtered].sort((a, b) => {
    const examA = getExamForPack(a.id);
    const examB = getExamForPack(b.id);
    if (examA && !examB) return -1;
    if (!examA && examB) return 1;
    if (examA && examB) return new Date(examA.exam_date).getTime() - new Date(examB.exam_date).getTime();
    return 0;
  });

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={36} />
          <span className="text-lg sm:text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/upload" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
          + New pack
        </Link>
      </nav>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        <div className="flex items-center justify-between gap-3 mb-5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">My packs</h1>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
            {totalDue > 0 && (
              <div className="flex items-center gap-1.5 rounded-full px-2.5 sm:px-3 py-1 text-xs font-medium"
                style={{ background: "#0F1F2E", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping" style={{ background: "#38BDF8" }} />
                  <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: "#38BDF8" }} />
                </span>
                <span className="hidden sm:inline">{totalDue} cards due today</span>
                <span className="sm:hidden">{totalDue} due</span>
              </div>
            )}
            <span className="text-xs sm:text-sm" style={{ color: S.muted }}>{packs.length} total</span>
          </div>
        </div>

        <div className="relative mb-8">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg">🔍</span>
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search your packs..."
            className="w-full rounded-2xl pl-11 pr-4 py-3 text-sm outline-none transition"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
          {search && (
            <button onClick={() => setSearch("")}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-sm"
              style={{ color: S.muted }}>✕</button>
          )}
        </div>

        {loading && <p className="text-sm" style={{ color: S.muted }}>Loading your packs...</p>}

        {!loading && packs.length === 0 && (
          <div className="mt-16 text-center">
            <p style={{ color: S.muted }}>No packs yet.</p>
            <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              Create your first pack
            </Link>
          </div>
        )}

        {!loading && packs.length > 0 && sortedFiltered.length === 0 && (
          <div className="mt-16 text-center">
            <p style={{ color: S.muted }}>No packs match "<span style={{ color: S.text }}>{search}</span>"</p>
            <button onClick={() => setSearch("")} className="mt-3 text-sm" style={{ color: S.primary }}>
              Clear search
            </button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedFiltered.map((pack) => {
            const exam = getExamForPack(pack.id);
            const daysLeft = exam ? getDaysUntilExam(exam.exam_date) : null;
            const readiness = getReadiness(pack);
            const isUrgent = daysLeft !== null && daysLeft <= 3 && daysLeft >= 0;
            const isPast = daysLeft !== null && daysLeft < 0;

            return (
              <div key={pack.id}
                className="rounded-2xl p-5 flex flex-col gap-3"
                style={{
                  background: S.surface,
                  border: `1px solid ${isUrgent ? "#F59E0B" : S.border}`,
                }}>

                {exam && !isPast && (
                  <div className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
                    style={{
                      background: isUrgent ? "#1A1000" : "#0F2318",
                      border: `1px solid ${isUrgent ? "#F59E0B" : S.primary}`,
                      color: isUrgent ? "#F59E0B" : S.primary,
                    }}>
                    {isUrgent ? "⚠️" : "📅"} Exam in {daysLeft} day{daysLeft !== 1 ? "s" : ""}
                  </div>
                )}

                {isPast && (
                  <div className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
                    style={{ background: "#1A0A0A", border: "1px solid #F87171", color: "#F87171" }}>
                    ✓ Exam passed
                  </div>
                )}

                <Link href={`/pack/${pack.id}`} className="block group">
                  <h2 className="font-semibold truncate group-hover:text-emerald-400 transition"
                    style={{ color: S.text }}>
                    {pack.title}
                  </h2>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <p className="text-sm" style={{ color: S.muted }}>{pack.flashcards.length} flashcards</p>
                    {getDueCount(pack.id) > 0 && (
                      <span className="rounded-full px-2 py-0.5 text-xs font-medium"
                        style={{ background: "#0F1F2E", border: "1px solid #38BDF8", color: "#38BDF8" }}>
                        {getDueCount(pack.id)} due
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs" style={{ color: S.muted }}>
                    {new Date(pack.created_at).toLocaleDateString()}
                  </p>
                </Link>

                {exam && (
                  <div>
                    <div className="flex justify-between text-xs mb-1.5" style={{ color: S.muted }}>
                      <span>Readiness</span>
                      <span style={{ color: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171" }}>
                        {readiness}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full" style={{ background: S.border }}>
                      <div className="h-1.5 rounded-full transition-all"
                        style={{
                          width: `${readiness}%`,
                          background: readiness >= 70 ? S.primary : readiness >= 40 ? "#F59E0B" : "#F87171",
                        }} />
                    </div>
                  </div>
                )}

                <div className="pt-2" style={{ borderTop: `1px solid ${S.border}` }}>
                  {settingExam === pack.id ? (
                    <div className="flex gap-2">
                      <input type="date" value={examInput}
                        onChange={(e) => setExamInput(e.target.value)}
                        className="flex-1 rounded-xl px-3 py-1.5 text-xs outline-none"
                        style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                      <button onClick={() => saveExamDate(pack.id)}
                        className="rounded-xl px-3 py-1.5 text-xs font-medium"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        Save
                      </button>
                      <button onClick={() => setSettingExam(null)}
                        className="rounded-xl px-3 py-1.5 text-xs"
                        style={{ border: `1px solid ${S.border}`, color: S.muted }}>
                        ✕
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => { setSettingExam(pack.id); setExamInput(exam?.exam_date ?? ""); }}
                      onMouseEnter={() => setHoveredExam(pack.id)}
                      onMouseLeave={() => setHoveredExam(null)}
                      className="w-full rounded-xl px-3 py-2 text-xs font-medium text-left transition-all"
                      style={{
                        background: hoveredExam === pack.id ? "#0F2318" : "transparent",
                        color: hoveredExam === pack.id ? S.accent : S.muted,
                        border: `1px solid ${hoveredExam === pack.id ? S.primary : "transparent"}`,
                      }}>
                      {exam ? "✏️ Change exam date" : "📅 Set exam date"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Shared with me */}
        {sharedPacks.length > 0 && (
          <div className="mt-12">
            <div className="flex items-center gap-2 mb-5">
              <h2 className="text-xl font-semibold tracking-tight">Shared with me</h2>
              <span className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                {sharedPacks.length}
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sharedPacks.map((pack) => (
                <Link key={pack.id} href={`/pack/${pack.id}`}
                  className="rounded-2xl p-5 flex flex-col gap-2 transition group"
                  style={{ background: S.surface, border: `1px solid ${S.border}` }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                  <div className="flex items-center gap-2">
                    <span className="text-lg">👥</span>
                    <span className="text-xs font-medium rounded-full px-2 py-0.5"
                      style={{ background: "#0F2318", color: S.primary, border: `1px solid ${S.primary}` }}>
                      Shared
                    </span>
                  </div>
                  <h3 className="font-semibold truncate group-hover:text-emerald-400 transition"
                    style={{ color: S.text }}>{pack.title}</h3>
                  <p className="text-sm" style={{ color: S.muted }}>{pack.flashcards.length} flashcards</p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}