"use client";

import { supabase } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { coerceStoredPacks } from "@/lib/pack-shape";



const LEVELS = [
  { name: "Curious", min: 0 },
  { name: "Beginner", min: 100 },
  { name: "Student", min: 300 },
  { name: "Scholar", min: 600 },
  { name: "Expert", min: 1000 },
  { name: "Master", min: 1500 },
];

function getLevel(xp: number) {
  let level = LEVELS[0];
  for (const l of LEVELS) { if (xp >= l.min) level = l; }
  const index = LEVELS.indexOf(level);
  const next = LEVELS[index + 1];
  const progress = next ? ((xp - level.min) / (next.min - level.min)) * 100 : 100;
  return { ...level, next, progress, index };
}

type Pack = {
  id: number;
  title: string;
  created_at: string;
  flashcards: { question: string; answer: string }[];
};

/**
 * A subject card gets one of these by position, so a shelf of packs reads as a
 * shelf rather than as six of the same card. The first one is the house
 * colour and follows the theme; the other five are fixed, which is the point —
 * they are a rotation, not a palette, and they have to stay distinguishable
 * from each other and from the theme. All six clear 4.5:1 for --text and
 * --muted in all five themes.
 */
const ACCENT_COLORS = [
  { border: "var(--primary)", text: "var(--primary)", bar: "var(--primary)", bg: "color-mix(in srgb, var(--primary) 12%, var(--bg))" },
  { border: "#3B82F6", text: "#60A5FA", bar: "#3B82F6", bg: "#0F1829" },
  { border: "#8B5CF6", text: "#A78BFA", bar: "#8B5CF6", bg: "#17102A" },
  { border: "#F59E0B", text: "#FCD34D", bar: "#F59E0B", bg: "#1A1508" },
  { border: "#EC4899", text: "#F9A8D4", bar: "#EC4899", bg: "#1A0A12" },
  { border: "#14B8A6", text: "#5EEAD4", bar: "#14B8A6", bg: "#0A1A18" },
];

const LEVEL_KEYS = ["lvlCurious", "lvlBeginner", "lvlStudent", "lvlScholar", "lvlExpert", "lvlMaster"];

export default function KnowledgePage() {
  const { t } = useI18n();
  const lvlName = (i: number) => t(`profile.${LEVEL_KEYS[i] ?? "lvlCurious"}`);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCards, setTotalCards] = useState(0);
  const [xp, setXp] = useState(0);
  // The one read below is this entire screen. Failing it silently reports that
  // the student knows nothing — no subjects, no cards, no level.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data, error } = await supabase
        // Only what this page reads — study_guide and key_concepts are the
        // biggest fields on the row and neither is rendered here.
        .from("packs").select("id, title, created_at, flashcards")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });
      // supabase-js reports failure in `error` rather than by throwing, so an
      // unchecked read is indistinguishable from an empty library.
      if (error) {
        console.error("[knowledge] couldn't load the packs:", error);
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      const packList = coerceStoredPacks(data);
      setPacks(packList);
      const cards = packList.reduce((acc: number, p: Pack) => acc + p.flashcards.length, 0);
      setTotalCards(cards);
      setXp(cards * 10);
      setLoading(false);
    }
    load();
  }, [reloadKey]);

  const level = getLevel(xp);

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            {t("knowledge.myPacks")}
          </Link>
          <Link href="/profile" className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            {t("knowledge.profile")}
          </Link>
        </div>
      </nav>

      <main className="mx-auto max-w-6xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">{t("knowledge.title")}</h1>
        <p className="mt-2" style={{ color: S.muted }}>{t("knowledge.subtitle")}</p>

        {loading ? (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("knowledge.loading")}</p>
        ) : loadFailed ? (
          <LoadFailed onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey((k) => k + 1); }} />
        ) : (
          <>
            <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                { value: totalCards, label: t("knowledge.conceptsMastered") },
                { value: packs.length, label: t("knowledge.subjectsStudied") },
                { value: xp, label: t("knowledge.totalXpEarned") },
                { value: level.index + 1, label: t("knowledge.levelStat", { name: lvlName(level.index) }), highlight: true },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl p-6 text-center"
                  style={{
                    background: stat.highlight ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.surface,
                    border: `1px solid ${stat.highlight ? S.primary : S.border}`,
                  }}>
                  <p className="text-4xl font-semibold" style={{ color: stat.highlight ? S.primary : S.text }}>
                    {stat.value}
                  </p>
                  <p className="mt-1 text-sm" style={{ color: stat.highlight ? S.accent : S.muted }}>
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-6 rounded-2xl p-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-medium" style={{ color: S.text }}>
                  {t("knowledge.progressTo", { name: level.next ? lvlName(level.index + 1) : t("knowledge.maxLevel") })}
                </span>
                <span className="text-sm" style={{ color: S.muted }}>
                  {xp} / {level.next?.min ?? xp} XP
                </span>
              </div>
              <div className="h-3 w-full rounded-full" style={{ background: S.border }}>
                <div className="h-3 rounded-full transition-all" style={{ width: `${level.progress}%`, background: S.primary }} />
              </div>
            </div>

            {packs.length === 0 ? (
              <div className="mt-16 text-center">
                <p style={{ color: S.muted }}>{t("knowledge.noSubjects")}</p>
                <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {t("knowledge.createFirstPack")}
                </Link>
              </div>
            ) : (
              <>
                <h2 className="mt-10 text-xl font-semibold">{t("knowledge.yourSubjects")}</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {packs.map((pack, i) => {
                    const packXp = pack.flashcards.length * 10;
                    const packLevel = getLevel(packXp);
                    const accent = ACCENT_COLORS[i % ACCENT_COLORS.length];
                    return (
                      <Link key={pack.id} href={`/pack/${pack.id}`}
                        className="rounded-2xl p-6 hover:opacity-80 transition"
                        style={{ background: accent.bg, border: `1px solid ${accent.border}` }}>
                        <div className="flex items-start justify-between">
                          <h3 className="font-semibold truncate pr-2" style={{ color: S.text }}>{pack.title}</h3>
                          <span className="text-xs font-medium shrink-0" style={{ color: accent.text }}>{lvlName(packLevel.index)}</span>
                        </div>
                        <p className="mt-1 text-sm" style={{ color: S.muted }}>{t("knowledge.conceptsCount", { count: pack.flashcards.length })}</p>
                        <div className="mt-4 h-1.5 w-full rounded-full" style={{ background: S.border }}>
                          <div className="h-1.5 rounded-full" style={{ width: `${packLevel.progress}%`, background: accent.bar }} />
                        </div>
                        <p className="mt-2 text-xs" style={{ color: S.muted }}>
                          {new Date(pack.created_at).toLocaleDateString()}
                        </p>
                      </Link>
                    );
                  })}
                  <Link href="/upload"
                    className="rounded-2xl p-6 flex flex-col items-center justify-center text-center transition min-h-[140px]"
                    style={{ border: `1px dashed ${S.border}` }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                    <span className="text-2xl mb-2" style={{ color: S.muted }}>+</span>
                    <p className="text-sm font-medium" style={{ color: S.muted }}>{t("knowledge.addNewSubject")}</p>
                  </Link>
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}