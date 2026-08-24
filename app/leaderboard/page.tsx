"use client";

import { supabase, getAuthHeaders } from "@/lib/supabase";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { formatNumber } from "@/lib/i18n";
import { readApi } from "@/lib/api-response";
import { fetchWithDeadline } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { readProfiles } from "@/lib/profile";
import { isSessionOutage } from "@/lib/supabase-errors";
import { levelStanding, levelName, xpFromCards } from "@/lib/gamification";
import { rankByScore, type Standing } from "@/lib/leaderboard";
import { Icon } from "@/components/Icon";

type LeaderboardEntry = {
  user_id: string;
  username: string;
  avatar_url: string;
  xp: number;
  packs: number;
  isYou: boolean;
};

/** A line of the board once it knows what place it is in. */
type RankedEntry = LeaderboardEntry & { rank: number };

export default function LeaderboardPage() {
  const leaveSignal = useLeaveSignal();
  const { t, locale } = useI18n();
  // The ladder used to be redeclared here, one entry short of the shared
  // list's emoji and free to drift from the dashboard's and the profile's.
  const lvlName = (xp: number) => levelName(t, levelStanding(xp));
  const [entries, setEntries] = useState<RankedEntry[]>([]);
  const [loading, setLoading] = useState(true);
  // Both reads below fail to an empty result, and the board is built from them:
  // no friend rows puts you alone at the top, and no packs puts everyone —
  // including you — on 0 XP. Standings nobody earned aren't worth showing.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function loadBoard() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!alive) return;
      // Signed out is the gate's job; a failed read is this screen's. Returning
      // here with `loading` still true left the board spinning for good.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[leaderboard] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      const myId = userData.user.id;

      // The scores come from the server. They can't come from here: a pack is
      // readable by its owner and its members, so the browser reading `packs`
      // for a friend gets nothing back and scores them zero — see
      // app/api/leaderboard/route.ts. Names and avatars still come from here,
      // because `profiles` is readable and the route has no business handing
      // out more of them than the board shows.
      const board = await readApi<{ standings?: Standing[] }>(
        await fetchWithDeadline("/api/leaderboard", { headers: await getAuthHeaders(), signal: leaveSignal() })
      );
      if (!alive) return;

      if (!board.ok || !board.data.standings) {
        console.error("[leaderboard] couldn't load the standings:", board.ok ? "no standings" : board.error);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      const standings = board.data.standings;

      // Shared with the friends list, so duplicate profile rows resolve the
      // same way on both screens. `.find()` took whichever row PostgREST
      // returned first, which is a different person's display name on a
      // different day.
      const { rows: profiles, error: profilesError } = await readProfiles<{ user_id: string; username?: string; avatar_url?: string }>(
        supabase, standings.map((s) => s.userId), "user_id, username, avatar_url"
      );
      if (!alive) return;

      // Checked for the same reason the standings above are. This board is a
      // list of people, and the fallback for a name it hasn't got is "No
      // username set" — so a dropped read didn't fail, it rendered: medals,
      // ranks, XP and pack counts, over a column of identical anonymous rows,
      // one of them wearing the "You" badge. A profile row that genuinely has
      // no username still reads that way, and is still a real answer.
      if (profilesError) {
        console.error("[leaderboard] couldn't load the names:", profilesError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      const leaderboard: LeaderboardEntry[] = standings.map((standing) => {
        const profile = profiles.get(standing.userId);

        return {
          user_id: standing.userId,
          // Empty, not a translated placeholder: this runs once on load, and a
          // sentence baked in here would still be in the old language after the
          // student switched. Filled in at render instead.
          username: profile?.username || "",
          avatar_url: profile?.avatar_url || "",
          xp: xpFromCards(standing.cards),
          packs: standing.packs,
          isYou: standing.userId === myId,
        };
      });

      // Ranked rather than numbered. Sorting and then counting the rows off
      // gives everyone a different place, including people who scored the
      // same — and the list arrives with me at the top of it, so every tie
      // used to resolve in favour of whoever was looking. Equal scores are
      // equal places; the name decides only which of them is printed first.
      setEntries(
        rankByScore(
          leaderboard,
          (e) => e.xp,
          // Unique per row, so no pair of entries can fall back to the order
          // they arrived in. The nameless sort below the named rather than
          // above them, which is what "" alone would have done.
          (e) => `${e.username || "￿"}\n${e.user_id}`,
        ),
      );
      setLoading(false);
    }
    // Nothing caught this before. A rejected fetch — a dropped connection, or
    // now the deadline — went nowhere, and the board stayed on "Loading…" for
    // as long as the student was willing to wait. See tests/loader-crash.test.ts.
    loadBoard().catch((err) => {
      console.error("[leaderboard] couldn't load the standings:", err);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey, leaveSignal]);

  // Gold, silver and bronze are the only three colours in the app that are not
  // the theme's hue. That is the point: a podium the same green as every border
  // around it is not a podium, and three emoji medals were the previous answer
  // to the same problem — a different font on every machine, at a size no
  // stylesheet here controls.
  const MEDAL = ["#E3B341", "#C0C6CE", "#C08457"] as const;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/friends" className="rounded-full px-4 py-2 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          {t("leaderboard.friends")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <h1 className="text-3xl font-semibold tracking-tight">{t("leaderboard.title")}</h1>
        <p className="mt-2" style={{ color: S.muted }}>
          {t("leaderboard.subtitle")}
        </p>

        {loadFailed && !loading && (
          <LoadFailed onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey((k) => k + 1); }} />
        )}

        {loading && (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("leaderboard.loading")}</p>
        )}

        {!loading && entries.length === 1 && (
          <div className="mt-16 text-center">
            <Icon name="users" size={42} weight={1.35} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <p className="font-medium" style={{ color: S.text }}>{t("leaderboard.noFriends")}</p>
            <p className="mt-2 text-sm" style={{ color: S.muted }}>
              {t("leaderboard.noFriendsSub")}
            </p>
            <Link href="/friends"
              className="mt-6 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("leaderboard.findFriends")}
            </Link>
          </div>
        )}

        {!loading && entries.length > 1 && (
          <div className="mt-8 space-y-3">
            {entries.map((entry) => {
              const rank = entry.rank;
              const isTop3 = rank <= 3;

              return (
                <div key={entry.user_id}
                  className="rounded-2xl p-5 flex items-center gap-4 transition"
                  style={{
                    background: entry.isYou ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.surface,
                    border: `1px solid ${entry.isYou ? S.primary : isTop3 ? S.border : S.border}`,
                  }}>

                  {/* Rank. The medal replaces the number rather than joining
                      it, so for the top three the position was announced as
                      "1st place medal" — an English Unicode name on a screen
                      that is otherwise translated — and for everyone else as
                      "number 4". One spoken form for all of them, and the
                      medal is decoration on top of it. */}
                  <div className="text-2xl w-10 text-center shrink-0">
                    {rank <= 3
                      ? <Icon name="medal" size={26} weight={1.6} className="mx-auto" style={{ color: MEDAL[rank - 1] }} />
                      : <span style={{ fontVariantNumeric: "tabular-nums" }}>{`#${rank}`}</span>}
                    <span className="sr-only">
                      {t("leaderboard.rank", { rank })}
                    </span>
                  </div>

                  {/* Avatar */}
                  {/* Hidden for the same reason as the friends list's: the
                      username is the very next element. */}
                  <div className="h-12 w-12 rounded-full flex items-center justify-center overflow-hidden shrink-0 text-xl" aria-hidden
                    style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${entry.isYou ? S.primary : S.border}` }}>
                    {entry.avatar_url
                      // eslint-disable-next-line @next/next/no-img-element -- arbitrary user-set avatar host; next/image would need remotePatterns and would hard-fail (400) on any unlisted host, breaking the avatar entirely.
                      ? <img src={entry.avatar_url} alt="" className="h-full w-full object-cover" />
                      : <Icon name="cap" size={22} style={{ color: S.primary }} />}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold truncate" style={{ color: entry.isYou ? S.primary : S.text }}>
                        {entry.username || t("friends.noUsername")}
                      </p>
                      {entry.isYou && (
                        <span className="text-xs px-2 py-0.5 rounded-full shrink-0"
                          style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                          {t("leaderboard.you")}
                        </span>
                      )}
                    </div>
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>
                      {t("leaderboard.levelPacks", { level: lvlName(entry.xp), count: entry.packs })}
                    </p>
                  </div>

                  {/* XP */}
                  <div className="text-right shrink-0">
                    <p className="font-semibold" style={{ color: entry.isYou ? S.primary : S.text }}>
                      {formatNumber(locale, entry.xp)}
                    </p>
                    <p className="text-xs" style={{ color: S.muted }}>XP</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* How the score works. It used to say XP came from "total flashcards
            studied", in all nine languages, on a board whose XP is
            `xpFromCards(standing.cards)` — the size of a person's library, which
            nothing here has read a single review of. The rate comes from the
            function rather than a "10" written into nine dictionaries, so the
            sentence can't outlive the arithmetic. */}
        {!loading && entries.length > 1 && (
          <p className="mt-8 text-center text-xs" style={{ color: S.muted }}>
            {t("leaderboard.footer", { xp: xpFromCards(1) })}
          </p>
        )}
      </main>
    </div>
  );
}