"use client";

import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import Link from "next/link";
import { useState, useEffect } from "react";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { oneRowPerUser, readProfiles, searchProfiles } from "@/lib/profile";
import { wroteNothing } from "@/lib/wrote";
import { containsPattern, rankByMatch } from "@/lib/like-pattern";
import { useKeyedSingleFlight, useSingleFlight } from "@/lib/single-flight";
import { eitherSide, readFriendships, sendFriendRequest } from "@/lib/friendship";
import { isSessionOutage } from "@/lib/supabase-errors";
import { planFriendRequest, planSearchRow } from "@/lib/friend-request";
import { onePerPair } from "@/lib/friend-pairs";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { answerFor, type SearchAnswer } from "@/lib/search-answer";
import { planUserSearch } from "@/lib/user-search";
import { Icon } from "@/components/Icon";
import { InviteClassmate } from "@/components/InviteClassmate";

const LINE = `1px solid ${S.border}`;

/** One profile the username search found. */
type Found = {
  user_id: string;
  username: string;
  avatar_url: string;
};

type Friend = {
  id: string;
  username: string;
  avatar_url: string;
  status: string;
  direction: "sent" | "received";
  friend_row_id: number;
};

export default function FriendsPage() {
  const { t } = useI18n();
  const [userId, setUserId] = useState<string | null>(null);
  // `null` until a read of the friends table has actually succeeded — not
  // the same thing as an empty list, and the difference is the whole of the
  // comment on `loadFailed` below. Set only on success, so a failed refresh
  // leaves the last list that was true on screen and a failed first load
  // leaves the page with nothing to claim.
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  /**
   * The last answer this panel raised, carrying the query it was raised for.
   *
   * Three separate pieces of state before — the rows, a "we have searched" flag
   * and a "it failed" flag — none of which remembered what had been searched.
   * All three therefore went on describing a box the student had since typed
   * over: "No one found with that username." under a username nothing had been
   * asked about, a red failure line under a name that was never sent anywhere,
   * and a column of Add friend buttons about people who are not who the box now
   * names. Null until something has been asked. See lib/search-answer.ts.
   */
  const [searchAnswer, setSearchAnswer] = useState<SearchAnswer<Found> | null>(null);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  /**
   * Which of the two things went wrong, not the sentence about it. A flag, not
   * a message: the string is looked up at render rather than at the failure, so
   * switching language redraws it instead of leaving the old sentence in place.
   *
   * The locale settles in two stages — app/language-provider.tsx draws with
   * whatever the browser had, then reads `profiles.language` and flips the whole
   * app if they differ. So a student whose phone boots this page in English and
   * whose profile says Sinhala could press Accept, have it fail, and watch every
   * string on the screen redraw in Sinhala except the one red line telling them
   * something went wrong: the one sentence they most needed to read, frozen in
   * the language they were done with. `searchFailed` and `loadFailed` either
   * side of this were already flags; this was the only one of the three that
   * held a finished sentence.
   */
  const [actionError, setActionError] = useState<"request" | "action" | null>(null);
  // A failed read of the friends table is indistinguishable from having no
  // friends and no pending requests — so it reads as everyone having removed
  // you, and it hides invitations you're expected to answer.
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<"friends" | "requests" | "search">("friends");
  // Bumped by Retry to re-run the loader. Deliberately a dependency rather than
  // a hoisted useCallback: the compiler's set-state-in-effect rule trips on the
  // latter, same as on the other screens with a Retry.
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
      // Signed out is the gate's job; a failed read is this screen's. Returning
      // here with `loading` still true left the screen spinning for good.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[friends] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      setUserId(userData.user.id);

      await loadFriends(userData.user.id, () => alive);
      if (!alive) return;
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[friends] couldn't load your friends:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * Retry re-runs the whole loader, session read included. It used to be
   * `if (userId) void loadFriends(userId)`, which did nothing at all in the one
   * state that puts this button on screen after a failed session read: `userId`
   * is null then, so the guard swallowed the click and the screen stayed as it
   * was, looking like a button that does not work.
   */
  function retry() {
    setLoadFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  }

  /**
   * `alive` is how the loader above disowns a run Retry replaced — the setters
   * are in here, so a guard confined to the effect body would not have stopped
   * the abandoned attempt writing its failure over the new one's success. The
   * four action handlers below call this with no predicate: their runs are
   * started by a click and there is no later run to be stale against.
   */
  async function loadFriends(uid: string, alive: () => boolean = () => true) {
    // Only the four columns this page reads, like every other list read here.
    // The filter and the paging are both readFriendships' — this read used to
    // interpolate `uid` into an `or()` expression and take whatever came back,
    // which past a thousand rows is a list with people missing from it and
    // requests in it that nobody is ever shown. See lib/friendship.ts.
    const { rows, complete, error } = await readFriendships<{
      id: number; user_id: string; friend_id: string; status: string;
    }>(() => supabase.from("friends").select("id, user_id, friend_id, status"), uid);
    if (!alive()) return;
    // supabase-js reports failure in `error` rather than by throwing. Keep the
    // list that's on screen rather than blanking it — a stale list is closer to
    // the truth than an empty one. An incomplete read is the same situation:
    // some of the rows are missing and there is no way to tell which, so the
    // banner says so rather than the screen quietly losing a friend.
    if (error || !complete) {
      console.error("[friends] couldn't load the friend list:", error ?? "incomplete");
      setLoadFailed(true);
      return;
    }

    // One read for everyone, not one read per friend awaited in turn. The loop
    // this replaces made the list take as many sequential round trips as you
    // had friends — so the person with the most friends waited longest, which
    // is exactly backwards for a social screen.
    const otherIds = rows.map((row) => (row.user_id === uid ? row.friend_id : row.user_id));
    const { rows: profiles, error: profilesError } = await readProfiles<{
      user_id: string; username?: string; avatar_url?: string;
    }>(supabase, otherIds, "user_id, username, avatar_url");
    if (!alive()) return;

    // The names are half of this list and all of the requests tab: the fallback
    // for a name it hasn't got is "No username set", so a dropped read used to
    // leave a column of identical anonymous rows with Accept and Remove buttons
    // on them — and the banner had already been switched off two lines above,
    // before the read that failed. Kept on screen rather than blanked, for the
    // same reason as the friend rows themselves.
    if (profilesError) {
      console.error("[friends] couldn't load your friends' names:", profilesError);
      setLoadFailed(true);
      return;
    }
    setLoadFailed(false);

    setFriends(rows.map((row) => {
      const isSender = row.user_id === uid;
      const otherId = isSender ? row.friend_id : row.user_id;
      const profile = profiles.get(otherId);
      return {
        id: otherId,
        // Empty rather than a translated placeholder — see the render, where
        // it's filled in. A sentence stored here survives a language change.
        username: profile?.username || "",
        avatar_url: profile?.avatar_url || "",
        status: row.status,
        direction: isSender ? "sent" : "received",
        friend_row_id: row.id,
      };
    }));
  }

  async function runSearchUsers() {
    // Who the student is decides whether there is a search to run at all: the
    // filter below is "everyone but me", and this page's `userId` is null until
    // the session read lands and null for good if it fails. A null goes onto
    // the URL as the text `null`, which excludes every row rather than one, so
    // the read comes back empty and the panel reports a name nobody has —
    // underneath this page's own banner saying it couldn't load. See
    // lib/user-search.ts.
    const plan = planUserSearch(userId, searchQuery);
    if (plan.kind === "nothing") return;
    // Trimmed by the plan, which is also what the answer is checked against.
    const query = plan.term;
    if (plan.kind === "unknown") {
      console.error("[friends] can't search for people without a signed-in user id");
      // Failed, not empty. Nothing was asked, so nothing was found out, and
      // the banner above this tab is already offering the Retry that re-reads
      // the session this needs.
      setSearchAnswer({ query, failed: true, rows: [] });
      return;
    }
    setSearching(true);

    try {
      // `containsPattern`, not `%${query}%`: an underscore is a wildcard to
      // Postgres and an ordinary character to whoever typed it, and usernames
      // are full of underscores. See lib/like-pattern.ts.
      //
      // Through `searchProfiles`, which reads the view of other students rather
      // than `profiles` — the table that also holds everyone's plan and billing
      // link — and reads more rows than the ten shown, for the ranking below.
      const { data, error } = await searchProfiles<Found>(supabase, containsPattern(query), plan.excludeUserId);

      // The error used to be dropped, so a failed read rendered as an empty
      // list — which on this screen reads as "nobody by that name", i.e. as an
      // answer about the person rather than about us.
      if (error) {
        console.error("[friends] username search failed:", error);
        setSearchAnswer({ query, failed: true, rows: [] });
      } else {
        // `oneRowPerUser` before the ranking: a duplicate profile row drew the
        // same person twice, two identical cards with an Add button each, of
        // which the second appears to do nothing. It also spends two of the ten
        // result slots on one person.
        //
        // It collapses them to the row the friends list below and the
        // leaderboard already draw that person from, not to whichever one came
        // back first — this read has no ORDER BY, and the row that survives is
        // both the name and avatar on the card and the name this next line
        // ranks by, so arrival order decided who the student was looking at and
        // whether the person they typed the name of made the top ten at all.
        const found = oneRowPerUser(data ?? []);
        setSearchAnswer({ query, failed: false, rows: rankByMatch(found, query, (row) => row.username ?? "").slice(0, 10) });
      }
    } catch (e) {
      // Same answer for a failure that throws rather than coming back as a
      // value. Without this the search button stayed disabled and the student
      // could not so much as try the name again.
      console.error("[friends] username search failed:", e);
      setSearchAnswer({ query, failed: true, rows: [] });
    } finally {
      setSearching(false);
    }
  }
  const searchUsers = useSingleFlight(runSearchUsers);

  // Each of these reloads from the server afterwards, so the list can't show a
  // change that didn't happen — but without surfacing the error the button just
  // appears to do nothing at all, which is indistinguishable from a dead UI.
  async function runSendRequest(toUserId: string) {
    if (!userId) return;
    setActionError(null);

    // Ask the server what already exists between these two before writing a
    // row that assumes nothing does. `friends` state hides the Add button once
    // this page knows about a row, but it only knows what was true at load —
    // see lib/friend-request.ts for what pressing Add on a waiting request
    // used to leave behind.
    //
    // Two `in`s rather than an interpolated `or`: this is the same pair filter
    // either way, and a value handed to the client is a value, where a value
    // pasted into a filter string is syntax. It also matches self-rows, which
    // is why planFriendRequest filters the pair itself instead of counting.
    const { data: existing, error: readError } = await supabase
      .from("friends")
      .select("id, user_id, friend_id, status")
      .in("user_id", [userId, toUserId])
      .in("friend_id", [userId, toUserId]);

    // A read that failed says nothing about whether a row exists, so it falls
    // through to the insert rather than refusing to send. A duplicate row is
    // rare and both people can clear it; a button that quietly stops adding
    // friends is neither rare nor clearable.
    const plan = readError
      ? ({ kind: "send" } as const)
      : planFriendRequest(userId, toUserId, existing ?? []);

    if (plan.kind === "accept") {
      await runAcceptRequest(plan.rowId);
      return;
    }
    if (plan.kind === "nothing") {
      // Silent on purpose: there is nothing wrong here, only something already
      // done. The reload is what says so, by replacing the button with the
      // state that made it unnecessary.
      await loadFriends(userId);
      return;
    }

    // The row is built in lib/friendship.ts, which names the two sides rather
    // than taking them as two strings of the same type, and refuses outright
    // when the sender is not a usable id or is the recipient. Until
    // db/friends-owner.sql the database would take a `friends` row from anyone
    // who was on it, either side — so the payload that says which of these two
    // is doing the asking is the one this screen must not be able to get wrong.
    const { error } = await sendFriendRequest(supabase, { sender: userId, recipient: toUserId });
    if (error) setActionError("request");
    await loadFriends(userId);
  }

  async function runAcceptRequest(friendRowId: number) {
    if (!userId) return;
    setActionError(null);
    // The row was listed by a read that the accepting user is the recipient of,
    // but between the two the request can be withdrawn — and an UPDATE that
    // matches nothing succeeds, so the button appeared to work and the pair
    // stayed strangers.
    //
    // `friend_id` is the recipient's column, and it is the half of "accept"
    // that the id alone never said: a request is only the addressee's to
    // answer, and the sender accepting their own would have made this app's
    // one two-party action a one-party one.
    const result = await supabase.from("friends")
      .update({ status: "accepted" }).eq("id", friendRowId).eq("friend_id", userId).select("id");
    if (wroteNothing(result)) setActionError("action");
    await loadFriends(userId);
  }

  async function runRemoveFriend(friendRowId: number) {
    if (!userId) return;
    // Interpolated into a filter string rather than passed as a value, so the
    // shape is checked before it goes anywhere near one — lib/friendship.ts owns
    // that check now, and returns null rather than a filter when it fails.
    const mine = eitherSide(userId);
    // It used to `return` here, silently: the dead button the comment below is
    // about, in the one state where the id itself is the problem.
    if (!mine) {
      console.error("[friends] can't remove a friend without a usable user id");
      setActionError("action");
      return;
    }
    setActionError(null);
    // A DELETE that removes nothing is a success too, and the row is one both
    // people can see but only one policy may delete. Without this the button
    // does nothing, says nothing, and the list reloads with the friend still
    // in it — the dead UI the comment above is about.
    //
    // Either side may end a friendship, so this says "and I am one of the two",
    // not "and I sent it". PostgREST ANDs top-level query params and `or()`
    // adds one, so the filter reads: this row, and I am on it.
    const result = await supabase.from("friends").delete()
      .eq("id", friendRowId)
      .or(mine)
      .select("id");
    if (wroteNothing(result)) setActionError("action");
    await loadFriends(userId);
  }

  /**
   * One at a time per person — see lib/single-flight.ts. `HoverButton` has no
   * disabled state and these all await a round trip, so a second click landed
   * while the first was still out. On Add that inserted a second identical row:
   * the other person got the same request twice, accepting one left the other
   * pending forever, and their own list showed a stranger they had already
   * accepted.
   *
   * Per person, because every one of these buttons is drawn once per row and
   * the click says which row. One flag for the whole screen made Accept on
   * Alice swallow Accept on Bob — silently, with the list still on screen and
   * still pressable, and with the reload afterwards showing Alice accepted and
   * Bob exactly as he was. The same click again would have worked; nothing on
   * screen said so. The key is therefore the subject of the write, so two
   * people are two calls and the same person twice is still one.
   */
  const sendRequest = useKeyedSingleFlight((toUserId: string) => toUserId, runSendRequest);
  const acceptRequest = useKeyedSingleFlight((rowId: number) => String(rowId), runAcceptRequest);
  const removeFriend = useKeyedSingleFlight((rowId: number) => String(rowId), runRemoveFriend);

  // A profile with no username yet. Resolved here rather than at load, so
  // switching language redraws it instead of leaving the old sentence in place.
  const displayName = (name: string) => name || t("friends.noUsername");

  // Everything below counts over what was read, and `friends === null` is the
  // one state where none of these three numbers is a fact about the student.
  // What the panel under the search box may say about the text that is in it
  // *now* — not about whatever was in it when Search was last pressed. An
  // answer raised for another query, or one still in flight when the student
  // typed over the box, has nothing to do with the question on screen, and a
  // panel with nothing to say draws nothing. See lib/search-answer.ts.
  const searchOutcome = answerFor(searchAnswer, searchQuery);
  const searchResults = searchOutcome.kind === "results" ? searchOutcome.rows : [];

  // One row per person before any of the three tabs filters it. A pair can own
  // more than one row and they rarely agree, so filtering the raw list three
  // ways drew the same person on two tabs at once — listed as a friend on one
  // and as a request still waiting on the other, with no way to tell which
  // saying was stale and nothing on the page ever clearing it. The tab labels
  // counted them twice too. See lib/friend-pairs.ts, which is also where the
  // search control one panel down gets its answer, so the four agree.
  const known = onePerPair(friends ?? []);
  const acceptedFriends = known.filter((f) => f.status === "accepted");
  const pendingReceived = known.filter((f) => f.status === "pending" && f.direction === "received");
  const pendingSent = known.filter((f) => f.status === "pending" && f.direction === "sent");

  // No name. Every one of the four places this renders puts the username in
  // the very next element, so the avatar is a second copy of it — and it read
  // as one: "Sam, graduation cap, Sam".
  const Avatar = ({ url }: { url: string }) => (
    <div className="h-10 w-10 rounded-full flex items-center justify-center overflow-hidden text-lg shrink-0" aria-hidden
      style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: LINE }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary user-set avatar host; see leaderboard for rationale. */}
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <Icon name="cap" size={18} />}
    </div>
  );

  const HoverButton = ({ onClick, children, variant = "outline" }: {
    onClick: () => void;
    children: React.ReactNode;
    variant?: "primary" | "outline" | "danger";
  }) => {
    const [hovered, setHovered] = useState(false);
    const styles = {
      primary: {},
      outline: {},
      danger: { color: hovered ? "#F87171" : S.muted },
    };
    return (
      <button onClick={onClick} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        className={`${variant === "primary" ? "btn-glow" : "btn-ghost"} shrink-0 px-3 py-1.5 text-xs`} style={styles[variant]}>
        {children}
      </button>
    );
  };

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
        {/* `relative` so these two paint over the logo's tap region: at 320
            the row is full, the logo's box meets "Leaderboard" with no gap,
            and the region's 8px to the right would take that button's first
            8px. Positioned and later in the tree, they keep their own taps. */}
        <div className="relative flex items-center gap-3">
          <Link href="/leaderboard" className="btn-ghost px-4 py-2 text-sm">
            {t("friends.leaderboard")}
          </Link>
          <Link href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
            {t("friends.myPacks")}
          </Link>
        </div>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("friends.title")}</h1>
        <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("friends.subtitle")}</p>

        {loadFailed && <LoadFailed onRetry={retry} />}

        {actionError && (
          <p role="alert" className="mt-4 rounded-lg px-4 py-3 text-sm" style={{
            background: "color-mix(in srgb, #F87171 10%, var(--bg))",
            border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
            color: "#F87171",
          }}>{t(actionError === "request" ? "friends.requestFailed" : "friends.actionFailed")}</p>
        )}

        <div className="mt-8 flex gap-6" style={{ borderBottom: LINE }}>
          {([
            // "Friends (0)" is a number, and a number is a claim. With nothing
            // read there is no number to print, so the tab is just its name —
            // the same shape the requests tab beside it has always had.
            { key: "friends", label: friends === null ? t("friends.title") : t("friends.tabFriends", { count: acceptedFriends.length }) },
            { key: "requests", label: pendingReceived.length > 0 ? t("friends.tabRequestsCount", { count: pendingReceived.length }) : t("friends.tabRequests") },
            { key: "search", label: t("friends.findFriends") },
          ] as const).map((tabItem) => (
            <button key={tabItem.key} onClick={() => setTab(tabItem.key)}
              className="relative tap -mb-px pb-3 text-sm font-medium transition-colors duration-fast ease-out"
              style={tab === tabItem.key
                ? { color: S.text, borderBottom: `2px solid ${S.primary}` }
                : { color: S.muted, borderBottom: "2px solid transparent" }}>
              {tabItem.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("friends.loading")}</p>
        ) : (
          <>
            {tab === "friends" && (
              <div className="mt-6">
                {/* Nothing where the empty state would go when the list was
                    never read. "No friends yet" plus a Find friends button is
                    an answer, and the banner above is already saying we don't
                    have one — a student with thirty friends should not have to
                    work out which of the two the screen means. */}
                {friends !== null && acceptedFriends.length === 0 ? (
                  <div className="mt-10">
                    <p className="max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("friends.noFriends")}</p>
                    {/* Find friends only reaches people who already have an
                        account, under a username their email made up. The
                        classmate who hasn't got one is the likelier case, and
                        the invite is the only way to them. */}
                    <div className="mt-4 flex flex-wrap gap-3">
                      <button onClick={() => setTab("search")} className="btn-glow inline-flex px-4 py-2 text-sm">
                        {t("friends.findFriends")}
                      </button>
                      <InviteClassmate />
                    </div>
                  </div>
                ) : (
                  <div className="rows" style={acceptedFriends.length > 0 ? { borderTop: LINE, borderBottom: LINE } : undefined}>
                    {acceptedFriends.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar url={f.avatar_url} />
                          <span className="min-w-0 wrap-anywhere font-medium" style={{ color: S.text }}>{displayName(f.username)}</span>
                        </div>
                        <HoverButton onClick={() => void removeFriend(f.friend_row_id)} variant="danger">{t("friends.remove")}</HoverButton>
                      </div>
                    ))}
                  </div>
                )}
                {pendingSent.length > 0 && (
                  <div className="mt-8">
                    <h2 className="label mb-2">{t("friends.pendingSent")}</h2>
                    <div className="rows" style={{ borderTop: LINE, borderBottom: LINE }}>
                      {pendingSent.map((f) => (
                        <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar url={f.avatar_url} />
                            <span className="min-w-0 wrap-anywhere font-medium" style={{ color: S.text }}>{displayName(f.username)}</span>
                          </div>
                          <span className="label shrink-0">{t("friends.pending")}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "requests" && (
              <div className="mt-6">
                {/* Same on this tab, where the claim is worse: "no pending
                    requests" over a failed read hides an invitation somebody
                    is waiting on an answer to. */}
                {friends !== null && pendingReceived.length === 0 ? (
                  <p className="max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("friends.noRequests")}</p>
                ) : (
                  <div className="rows" style={pendingReceived.length > 0 ? { borderTop: LINE, borderBottom: LINE } : undefined}>
                    {pendingReceived.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar url={f.avatar_url} />
                          <span className="min-w-0 wrap-anywhere font-medium" style={{ color: S.text }}>{displayName(f.username)}</span>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <HoverButton onClick={() => void acceptRequest(f.friend_row_id)} variant="primary">{t("friends.accept")}</HoverButton>
                          <HoverButton onClick={() => void removeFriend(f.friend_row_id)} variant="danger">{t("friends.decline")}</HoverButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "search" && (
              <div className="mt-6">
                <div className="flex gap-2">
                  <input type="text" value={searchQuery}
                    {...NOT_A_SENTENCE}
                    enterKeyHint="search"
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => { if (isSubmitEnter(e)) void searchUsers(); }}
                    aria-label={t("friends.searchPlaceholder")}
                    placeholder={t("friends.searchPlaceholder")}
                    className="flex-1 rounded-lg px-3 py-2 text-sm outline-none"
                    style={{ background: S.surface, border: LINE, color: S.text }} />
                  <button onClick={() => void searchUsers()} disabled={searching}
                    className="btn-glow px-4 py-2 text-sm disabled:opacity-50">
                    {searching ? t("friends.searching") : t("friends.search")}
                  </button>
                </div>
                {searchOutcome.kind === "failed" && (
                  <p role="alert" className="mt-4 text-sm" style={{ color: S.prose }}>
                    {t("friends.searchFailed")}
                  </p>
                )}
                {/* Not the end of the search. Nobody by that name usually
                    means nobody with an account yet, and that is somebody the
                    invite can still reach. */}
                {searchOutcome.kind === "none" && (
                  <>
                    <p className="mt-4 text-sm" style={{ color: S.prose }}>
                      {t("friends.noResults")}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-3">
                      <InviteClassmate />
                    </div>
                  </>
                )}
                <div className="rows mt-4" style={searchResults.length > 0 ? { borderTop: LINE, borderBottom: LINE } : undefined}>
                  {searchResults.map((user) => {
                    // `friends`, not `known`. Whether these two are already
                    // connected is a fact about the friends table, and `known`
                    // spells a read that never landed as an empty list — which
                    // is a complete answer about everyone in it. See
                    // lib/friend-request.ts for what that put on the screen.
                    const control = planSearchRow(friends, user.user_id);
                    return (
                      <div key={user.user_id} className="flex items-center justify-between gap-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar url={user.avatar_url} />
                          <span className="min-w-0 wrap-anywhere font-medium" style={{ color: S.text }}>{displayName(user.username)}</span>
                        </div>
                        {/* Nothing at all when the list was never read — the
                            same answer the two panels above give, for the same
                            reason. Add, Accept and the pill are three different
                            statements about this pair, and the failure banner
                            at the top of the page is already saying we haven't
                            got one. */}
                        {control.kind === "unknown" ? null : control.kind === "accept" ? (
                          // Their request, waiting. This said "Pending", which
                          // reads as "you asked, sit tight" — the one thing it
                          // isn't. The answer is one press away and this is
                          // where the student is looking for them.
                          <HoverButton onClick={() => void acceptRequest(control.rowId)} variant="primary">{t("friends.accept")}</HoverButton>
                        ) : control.kind === "status" ? (
                          <span className="label shrink-0">
                            {control.status === "accepted" ? t("friends.friendsStatus") : t("friends.pending")}
                          </span>
                        ) : (
                          <HoverButton onClick={() => void sendRequest(user.user_id)} variant="primary">{t("friends.addFriend")}</HoverButton>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}