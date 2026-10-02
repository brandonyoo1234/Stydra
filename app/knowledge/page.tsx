"use client";

import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { formatDate, formatNumber } from "@/lib/i18n";
import { cardCount, readCounted, type CountedPack } from "@/lib/pack-counts";
import { fetchAllRows } from "@/lib/paged";
import { isSessionOutage } from "@/lib/supabase-errors";
import { levelStanding, levelName, xpFromCards } from "@/lib/gamification";
import { Icon } from "@/components/Icon";

/**
 * A subject, as this screen draws it: a name, a date and a size. The cards are
 * what is missing on purpose — nothing here opens one, so nothing here asks
 * for them. See lib/pack-counts.ts for how the size arrives.
 */
type Pack = { id: number; title: string; created_at: string } & CountedPack;

/**
 * A subject card gets one of these by position, so a shelf of packs reads as a
 * shelf rather than as six of the same card. The first is the house colour;
 * the other five are fixed hues, which is the point — they are a rotation, not
 * a palette, and they have to stay distinguishable from each other and from
 * the theme.
 *
 * The hue is fixed. The fill is not: it is that hue at 12% over whatever page
 * the card lands on, the same wash the rest of the app uses. It used to be a
 * frozen near-black per row — #0F1829, #17102A, #1A1508, #1A0A12, #0A1A18 —
 * five blue-and-purple-tinted blacks mixed by hand against a page that only
 * looks like that in two of the five themes. On ember, whose page is warm
 * brown, five of the six cards on the shelf were cold tiles beside one that
 * tinted correctly.
 *
 * All six clear 4.5:1 for --text, --muted and their own `text` in all five
 * themes; tests/theme-contrast.test.ts computes that rather than trusting it.
 */
const ACCENT_COLORS = [
  { border: "var(--primary)", text: "var(--primary)", bar: "var(--primary)", bg: "color-mix(in srgb, var(--primary) 12%, var(--bg))" },
  { border: "#3B82F6", text: "#60A5FA", bar: "#3B82F6", bg: "color-mix(in srgb, #3B82F6 12%, var(--bg))" },
  { border: "#8B5CF6", text: "#A78BFA", bar: "#8B5CF6", bg: "color-mix(in srgb, #8B5CF6 12%, var(--bg))" },
  { border: "#F59E0B", text: "#FCD34D", bar: "#F59E0B", bg: "color-mix(in srgb, #F59E0B 12%, var(--bg))" },
  { border: "#EC4899", text: "#F9A8D4", bar: "#EC4899", bg: "color-mix(in srgb, #EC4899 12%, var(--bg))" },
  { border: "#14B8A6", text: "#5EEAD4", bar: "#14B8A6", bg: "color-mix(in srgb, #14B8A6 12%, var(--bg))" },
];

const LINE = `1px solid ${S.border}`;

export default function KnowledgePage() {
  const { t, locale } = useI18n();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCards, setTotalCards] = useState(0);
  const [xp, setXp] = useState(0);
  // The one read below is this entire screen. Failing it silently reports that
  // the student knows nothing — no subjects, no cards, no level.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // Being signed out is handled once, globally, by the gate in
      // app/loading-wrapper.tsx. A session read that *failed* is not that, and
      // this used to return with `loading` still true — leaving the screen on
      // its spinner for good with nothing to press.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[knowledge] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      const userId = userData.user.id;
      // Paged inside the count fallback. The XP total below is a sum over
      // this list, so a truncated read is a level the student never lost.
      const { rows, complete, error } = await readCounted((column) =>
        fetchAllRows<Pack>(() =>
          supabase
            // Only what this page reads — study_guide and key_concepts are the
            // biggest fields on the row and neither is rendered here. Nor are
            // the cards: this screen shows a title, a date and a number, so
            // `readCounted` asks for the number as a column and only falls
            // back to counting the cards until db/pack-card-count.sql has run.
            .from("packs").select(`id, title, created_at, ${column}`)
            .eq("user_id", userId)
            .order("created_at", { ascending: false }), "id",
        )
      );
      if (!alive) return;
      // supabase-js reports failure in `error` rather than by throwing, so an
      // unchecked read is indistinguishable from an empty library.
      if (error || !complete) {
        console.error("[knowledge] couldn't load the packs:", error ?? "incomplete");
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      const packList: Pack[] = rows;
      setPacks(packList);
      const cards = packList.reduce((acc: number, p: Pack) => acc + cardCount(p), 0);
      setTotalCards(cards);
      setXp(xpFromCards(cards));
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[knowledge] couldn't load the packs:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  const level = levelStanding(xp);

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          {/* Gone below `sm`, the way app/signed-in-home.tsx's is and for the
              same reason: this nav carries two buttons on the right, and at
              320px in German they and the wordmark want more room than the
              row has. `truncate` alone stopped the word painting over them,
              but an ellipsised brand reads as a bug rather than as a choice
              — and on a phone the picture beside it already says Stydra. */}
          <span className="hidden truncate text-xl font-semibold sm:inline">Stydra</span>
        </Link>
        {/* `relative` so these two paint over the logo's tap region, as on
            /profile and /friends, whose rows fill at 320: where the logo's box
            meets the first button, its 8px to the right would take that
            button's first 8px. Positioned and later in the tree, they keep
            their own taps. */}
        <div className="relative flex items-center gap-3">
          <Link href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
            {t("knowledge.myPacks")}
          </Link>
          <Link href="/profile" className="btn-ghost px-4 py-2 text-sm">
            {t("knowledge.profile")}
          </Link>
        </div>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 pb-24 pt-8">
        <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("knowledge.title")}</h1>
        <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("knowledge.subtitle")}</p>

        {loading ? (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("knowledge.loading")}</p>
        ) : loadFailed ? (
          <LoadFailed onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey((k) => k + 1); }} />
        ) : (
          <>
            <div className="rows mt-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {/* The same three numbers /profile shows, so they are named with
                  the same three strings. This screen used to have its own set —
                  "Concepts mastered", "Subjects studied", "Total XP earned" —
                  over `totalCards`, `packs.length` and `xpFromCards(totalCards)`:
                  the size of the library, in all three cases, and not one of
                  them a measure of studying. A student who uploaded a 200-card
                  pack and reviewed none of it was told they had mastered 200
                  concepts. `card_progress` is where studying is recorded, and
                  none of these numbers reads it. */}
              {[
                { value: totalCards, label: t("profile.totalFlashcards") },
                { value: packs.length, label: t("profile.packsCreated") },
                { value: xp, label: t("profile.totalXp") },
                { value: level.index + 1, label: t("knowledge.levelStat", { name: levelName(t, level) }), highlight: true },
              ].map((stat) => (
                <div key={stat.label} className="flex items-baseline justify-between gap-4 py-2.5">
                  <p className="label">{stat.label}</p>
                  <p className="mono tnum text-sm" style={{ color: stat.highlight ? S.primary : S.text }}>
                    {formatNumber(locale, stat.value)}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between gap-3 mb-2">
                <span className="text-sm font-medium" style={{ color: S.text }}>
                  {t("knowledge.progressTo", { name: level.next ? levelName(t, level.next) : t("knowledge.maxLevel") })}
                </span>
                <span className="text-sm tnum" style={{ color: S.muted }}>
                  {/* The rung's own numbers, not the ladder's. This printed
                      `xp / next.min` — 650 / 1000, which reads as nearly
                      two-thirds — beside a bar drawn from `progress`, which is
                      how far into the *current* rung 650 XP is: 13%. One fact,
                      rendered twice on one line, disagreeing by a factor of
                      five. At the top there is no rung to be inside, so the
                      total stands alone rather than reading "0 / 0". */}
                  {level.next
                    ? `${formatNumber(locale, level.earned)} / ${formatNumber(locale, level.span)} XP`
                    : `${formatNumber(locale, xp)} XP`}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full" style={{ background: S.border }}>
                <div className="h-1.5 rounded-full" style={{ width: `${level.progress}%`, background: S.primary }} />
              </div>
            </div>

            {packs.length === 0 ? (
              <div className="mt-12">
                <p className="max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("knowledge.noSubjects")}</p>
                <Link href="/upload" className="btn-glow mt-4 inline-flex px-4 py-2 text-sm">
                  {t("knowledge.createFirstPack")}
                </Link>
              </div>
            ) : (
              <>
                <h2 className="mt-10 font-display text-2xl font-semibold sm:text-3xl">{t("knowledge.yourSubjects")}</h2>
                <div className="rows mt-4" style={{ borderTop: LINE, borderBottom: LINE }}>
                  {packs.map((pack, i) => {
                    const packXp = xpFromCards(cardCount(pack));
                    const packLevel = levelStanding(packXp);
                    const accent = ACCENT_COLORS[i % ACCENT_COLORS.length];
                    return (
                      <Link key={pack.id} href={`/pack/${pack.id}`} className="flex items-center gap-4 py-3">
                        <span className="h-2 w-2 shrink-0 rounded-full" aria-hidden style={{ background: accent.bar }} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <h3 className="truncate font-medium" style={{ color: S.text }}>{pack.title}</h3>
                            <span className="text-xs font-medium shrink-0" style={{ color: accent.text }}>{levelName(t, packLevel)}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs tnum" style={{ color: S.muted }}>
                            <span>{t("knowledge.conceptsCount", { count: cardCount(pack) })}</span>
                            <span>{formatDate(locale, pack.created_at)}</span>
                          </div>
                          <div className="mt-2 h-1 w-full rounded-full" style={{ background: S.border }}>
                            <div className="h-1 rounded-full" style={{ width: `${packLevel.progress}%`, background: accent.bar }} />
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                  <Link href="/upload"
                    className="flex items-center gap-4 py-3 text-sm font-medium transition-colors duration-fast ease-out"
                    style={{ color: S.primary }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                    <Icon name="plus" size={16} weight={2} aria-hidden />
                    <span>{t("knowledge.addNewSubject")}</span>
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