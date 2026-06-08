"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { getAuthHeaders } from "@/lib/supabase";
import UpgradeWall from "@/components/UpgradeWall";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

const S = {
  bg: "#0A1510", surface: "#111D16", border: "#1E3028",
  primary: "#10B981", primaryDark: "#0A1510",
  text: "#F0FDF4", muted: "#4B7A5E", accent: "#86EFAC",
};

type Pack = {
  id: number;
  title: string;
  flashcards: { question: string; answer: string }[];
};

type Article = {
  id?: number;
  title: string;
  content: string;
  packTitle: string;
  pack_id: number;
};

export default function DeepDivePage() {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [savedDives, setSavedDives] = useState<Article[]>([]);
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [tab, setTab] = useState<"explore" | "saved">("explore");
  const [plan, setPlan] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);

      const { data: profile } = await supabase.from("profiles").select("plan").eq("user_id", userData.user.id).single();
      setPlan(profile?.plan ?? "free");

      const { data: packsData } = await supabase.from("packs").select("*")
        .eq("user_id", userData.user.id).order("created_at", { ascending: false });
      setPacks(packsData ?? []);
      const { data: divesData } = await supabase.from("deepdives").select("*")
        .eq("user_id", userData.user.id).order("created_at", { ascending: false });
      const dives = (divesData ?? []).map((d) => ({
        id: d.id, title: d.title, content: d.content,
        packTitle: packsData?.find((p: Pack) => p.id === d.pack_id)?.title ?? "",
        pack_id: d.pack_id,
      }));
      setSavedDives(dives);
      setLoadingPacks(false);
    }
    load();
  }, []);

  async function generateDeepDive(pack: Pack) {
    const existing = savedDives.find((d) => d.pack_id === pack.id);
    if (existing) { setArticle(existing); setSelectedPack(pack); return; }
    setSelectedPack(pack); setArticle(null); setLoading(true);
    const topics = pack.flashcards.map((f) => f.question).slice(0, 8).join(", ");
    const response = await fetch("/api/deepdive", {
      method: "POST", headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
      body: JSON.stringify({ title: pack.title, topics }),
    });
    const data = await response.json();
    const newArticle: Article = { title: data.title, content: data.content, packTitle: pack.title, pack_id: pack.id };
    if (userId) {
      const { data: saved } = await supabase.from("deepdives")
        .insert({ user_id: userId, pack_id: pack.id, title: data.title, content: data.content })
        .select().single();
      if (saved) { newArticle.id = saved.id; setSavedDives((prev) => [newArticle, ...prev]); }
    }
    setArticle(newArticle); setLoading(false);
  }

  async function regenerate() {
    if (!selectedPack) return;
    if (article?.id) {
      await supabase.from("deepdives").delete().eq("id", article.id);
      setSavedDives((prev) => prev.filter((d) => d.id !== article.id));
    }
    setArticle(null); setLoading(true);
    const topics = selectedPack.flashcards.map((f) => f.question).slice(0, 8).join(", ");
    const response = await fetch("/api/deepdive", {
      method: "POST", headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
      body: JSON.stringify({ title: selectedPack.title, topics }),
    });
    const data = await response.json();
    const newArticle: Article = { title: data.title, content: data.content, packTitle: selectedPack.title, pack_id: selectedPack.id };
    if (userId) {
      const { data: saved } = await supabase.from("deepdives")
        .insert({ user_id: userId, pack_id: selectedPack.id, title: data.title, content: data.content })
        .select().single();
      if (saved) { newArticle.id = saved.id; setSavedDives((prev) => [newArticle, ...prev]); }
    }
    setArticle(newArticle); setLoading(false);
  }

  if (plan === null) return (
    <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
      <p className="text-sm" style={{ color: S.muted }}>Loading...</p>
    </div>
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <Image src="/logo.png" alt="Stydra" width={40} height={40} className="rounded-md" />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          My packs
        </Link>
      </nav>

      {plan === "free" ? (
        <UpgradeWall
          feature="Deep Dives"
          requiredPlan="pro"
          description="Get expert-level AI articles on any topic you've studied. Available on Pro and Max plans."
        />
      ) : (
        <main className="mx-auto max-w-4xl px-6 pb-24 pt-8">
          <h1 className="text-3xl font-semibold tracking-tight">Deep dive</h1>
          <p className="mt-2" style={{ color: S.muted }}>
            Go beyond the basics. Pick a subject and get a simple, expert-level explanation.
          </p>

          {loadingPacks ? (
            <p className="mt-8 text-sm" style={{ color: S.muted }}>Loading...</p>
          ) : packs.length === 0 ? (
            <div className="mt-16 text-center">
              <p style={{ color: S.muted }}>No subjects yet — create a pack first.</p>
              <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                Create first pack
              </Link>
            </div>
          ) : (
            <>
              {!article && !loading && (
                <>
                  <div className="mt-8 flex gap-2">
                    {(["explore", "saved"] as const).map((t) => (
                      <button key={t} onClick={() => setTab(t)}
                        className="rounded-full px-4 py-2 text-sm font-medium transition"
                        style={tab === t
                          ? { background: S.primary, color: S.primaryDark, fontWeight: 600 }
                          : { border: `1px solid ${S.border}`, color: S.accent }}>
                        {t === "explore" ? "Explore subjects" : `Saved dives (${savedDives.length})`}
                      </button>
                    ))}
                  </div>

                  {tab === "explore" && (
                    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {packs.map((pack) => {
                        const alreadySaved = savedDives.find((d) => d.pack_id === pack.id);
                        return (
                          <button key={pack.id} onClick={() => generateDeepDive(pack)}
                            className="rounded-2xl p-6 text-left transition"
                            style={{ background: S.surface, border: `1px solid ${S.border}` }}
                            onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                            onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                            <h3 className="font-semibold truncate" style={{ color: S.text }}>{pack.title}</h3>
                            <p className="mt-1 text-sm" style={{ color: S.muted }}>{pack.flashcards.length} concepts</p>
                            <p className="mt-3 text-xs font-medium" style={{ color: S.primary }}>
                              {alreadySaved ? "Read saved dive →" : "Deep dive →"}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {tab === "saved" && (
                    <div className="mt-6 space-y-4">
                      {savedDives.length === 0 ? (
                        <p className="text-sm" style={{ color: S.muted }}>No saved dives yet.</p>
                      ) : savedDives.map((dive) => (
                        <button key={dive.id}
                          onClick={() => { setArticle(dive); setSelectedPack(packs.find((p) => p.id === dive.pack_id) ?? null); }}
                          className="w-full rounded-2xl p-6 text-left transition"
                          style={{ background: S.surface, border: `1px solid ${S.border}` }}
                          onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                          onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                          <p className="text-xs font-medium mb-1" style={{ color: S.primary }}>{dive.packTitle}</p>
                          <h3 className="font-semibold" style={{ color: S.text }}>{dive.title}</h3>
                          <p className="mt-2 text-sm line-clamp-2" style={{ color: S.muted }}>{dive.content.split("\n\n")[0]}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {loading && (
                <div className="mt-16 text-center">
                  <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"
                    style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                  <p className="text-sm" style={{ color: S.muted }}>
                    Writing your deep dive on <span className="font-medium" style={{ color: S.text }}>{selectedPack?.title}</span>...
                  </p>
                </div>
              )}

              {article && !loading && (
                <div className="mt-10">
                  <button onClick={() => { setArticle(null); setSelectedPack(null); }}
                    className="mb-6 text-sm transition" style={{ color: S.muted }}>
                    ← Back to subjects
                  </button>
                  <div className="rounded-2xl p-8" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                    <div className="mb-4 inline-block rounded-full px-3 py-1 text-xs font-medium"
                      style={{ background: "#0F2318", border: `1px solid ${S.primary}`, color: S.primary }}>
                      {article.packTitle}
                    </div>
                    <h2 className="text-2xl font-semibold" style={{ color: S.text }}>{article.title}</h2>
                    <div className="mt-6 space-y-4">
                      {article.content.split("\n\n").map((para, i) => (
                        <p key={i} className="text-base leading-relaxed" style={{ color: S.accent }}>{para}</p>
                      ))}
                    </div>
                    <div className="mt-8 flex gap-3">
                      <button onClick={regenerate}
                        className="rounded-full px-4 py-2 text-sm font-medium transition"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                        Regenerate
                      </button>
                      <Link href={`/pack/${selectedPack?.id}`}
                        className="rounded-full px-4 py-2 text-sm font-medium transition"
                        style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                        Study flashcards →
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}