"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import UpgradeWall from "@/components/UpgradeWall";
import PlanUnknown from "@/components/PlanUnknown";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage } from "@/lib/user-error";
import { readProfile } from "@/lib/profile";
import { isSessionOutage } from "@/lib/supabase-errors";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { cardCount, readCounted, type CountedPack } from "@/lib/pack-counts";
import { readPackCards } from "@/lib/pack-content";
import { topicsFrom, PROMPT_TOPICS } from "@/lib/card-context";
import { fetchAllRows } from "@/lib/paged";
import { readOwnedAndShared } from "@/lib/study-packs";
import { useSingleFlight } from "@/lib/single-flight";
import { useFocusOnArrival } from "@/lib/focus-on-arrival";
import { articleBlocks, articleOpening } from "@/lib/article-blocks";

const LINE = `1px solid ${S.border}`;
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";



/**
 * A pack as the picker draws it: a name and a size. Not the cards — a dive is
 * written from eight of one pack's questions, and this screen was downloading
 * every card of every pack the account owns to reach them. They arrive for the
 * pack that gets picked; see lib/pack-content.ts.
 */
type Pack = { id: number; title: string; created_at: string } & CountedPack;

type Article = {
  id?: number;
  title: string;
  content: string;
  packTitle: string;
  pack_id: number;
};

export default function DeepDivePage() {
  const leaveSignal = useLeaveSignal();
  const { locale, t } = useI18n();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [savedDives, setSavedDives] = useState<Article[]>([]);
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * The route's refusal of the last dive: its code and the sentence written
   * from it. An outage code asks the health route, and the note is drawn only
   * while the red box still holds that sentence, so "couldn't save" or
   * "couldn't load" taking the box over takes the note with it. Null on
   * arrival: arriving asks nothing.
   */
  const [failure, setFailure] = useState<{ code: string | null; message: string } | null>(null);
  const aiDown = useAiDown(isAiOutageCode(failure?.code) && error !== null && error === failure?.message);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  // Read alongside the id and handed to the wall for the same two reasons the
  // id is: it prefills the Lemon Squeezy checkout so the buyer does not retype
  // an address we already have, and hashed it is the key Meta matches an
  // account by. `userId` arrived here on its own, which quietly cost both.
  const [email, setEmail] = useState<string | null>(null);
  const [tab, setTab] = useState<"explore" | "saved">("explore");
  // The article replaces the subject grid the student pressed a button in, so
  // without this focus is on <body> when a dive that took a minute to write
  // finally lands. See lib/focus-on-arrival.ts.
  const articleRef = useFocusOnArrival<HTMLElement>(article !== null && !loading);
  // And the way back. "Back to subjects" is inside the block it unmounts, so
  // without this the student who pressed it is standing on <body>, at the top
  // of a page whose middle just changed, with nothing said about it.
  const subjectsRef = useFocusOnArrival<HTMLDivElement>(article === null && !loading);
  const [plan, setPlan] = useState<string | null>(null);
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, setPlan);
  // Distinct from "you own nothing", which is what a failed read used to look
  // like. Either query below can fail on its own, and both make this screen
  // lie: an empty `packs` puts a subscriber on the "create your first pack"
  // state AND hides the tabs, and an empty `savedDives` makes the explore grid
  // offer "Deep dive →" for articles they already have — spending a Pro
  // generation to rewrite one. Neither is worth showing, so neither is.
  const [loadFailed, setLoadFailed] = useState(false);
  // Separate from `loadFailed`, and read before it: the two reads above only
  // run once this one has said the viewer is allowed to see them.
  const [planFailed, setPlanFailed] = useState(false);

  // Bumped by Retry. Keeping the loader inside the effect is what lets it stay
  // a plain dependency-free mount effect; a useCallback hoisted out of it trips
  // the compiler's set-state-in-effect rule.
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
      // Signed out is handled once, globally, by the gate in app/loading-wrapper
      // .tsx — this route is in PROTECTED_ROUTES and gets sent to /auth. A
      // session read that *failed* is not that, and it left `plan` null, which
      // is the PlanUnknown branch below: its loading text ran forever. Same
      // flag as a failed plan read, because it is the same sentence — we
      // couldn't find out, here is a retry.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[deepdive] couldn't read the session:", userError);
          setPlanFailed(true);
        }
        setLoadingPacks(false);
        return;
      }
      setUserId(userData.user.id);
      setEmail(userData.user.email ?? null);

      // Null is "the read failed", not "this account is free" — and this
      // screen's entire body is behind a Pro wall, so writing the failure in
      // as free shows a subscriber the wall for what they already bought,
      // with a live checkout button on it. Stay unknown and offer a retry.
      //
      // Both columns in one read, the same way /podcast does it: the wall needs
      // the portal URL to send a subscriber to billing instead of a second
      // checkout, and asking for it separately would be a second round trip for
      // a column the first one could have carried. `plan` stays in the list
      // because readProfile breaks a duplicate-row tie by plan rank.
      const { row: profile, error: profileError } = await readProfile<{ plan?: string; customer_portal_url?: string }>(
        supabase, userData.user.id, "plan, customer_portal_url");
      if (!alive) return;
      setPlanFailed(profileError !== null);
      if (profileError) return;
      setPlan(profile?.plan ?? "free");
      setPortalUrl(profile?.customer_portal_url ?? null);

      setLoadFailed(false);
      // Not select("*"), and not the cards either: the pack picker needs a
      // title and a card count, and `readCounted` asks for the count as a
      // column. See lib/pack-counts.ts.
      const userId = userData.user.id;
      // Owned and shared: a pack a study group shared is a pack this screen
      // offers to write an article about — see lib/study-packs.ts. Paged inside
      // the count fallback, the way the leaderboard composes the same two
      // helpers: a picker missing its newest packs is a picker the student
      // can't find their subject in. `created_at` isn't drawn; it is the order.
      const { rows: packsData, complete: packsComplete, error: packsError } = await readCounted((column) =>
        readOwnedAndShared<Pack>(supabase, userId, (scope) => {
          const q = supabase.from("packs").select(`id, title, created_at, ${column}`);
          return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
        })
      );
      // The four fields the mapping below reads. The list this builds is held
      // in memory for the whole visit, so `*` kept every column the table has
      // or later grows there too.
      // Paged like the library above it: a student's dives are a list that
      // only grows, and PostgREST stops at 1000 rows without saying so — which
      // here reads as a shelf that quietly stops listing the older articles.
      const { rows: divesData, complete: divesComplete, error: divesError } =
        await fetchAllRows<{ id: number; title: string; content: string; pack_id: number }>(() =>
          supabase.from("deepdives").select("id, title, content, pack_id")
            .eq("user_id", userData.user.id).order("created_at", { ascending: false }), "id",
        );
      if (!alive) return;

      // supabase-js reports failure in `error` rather than by throwing, so both
      // of these read as an empty result when they had in fact failed.
      if (packsError || !packsComplete || divesError || !divesComplete) {
        console.error("[deepdive] couldn't load the library:", packsError ?? divesError ?? "incomplete");
        setLoadFailed(true);
        setLoadingPacks(false);
        return;
      }

      setPacks(packsData);
      // Dives whose pack no longer exists are dropped rather than listed. One
      // used to render as an untitled card that opened onto a "pack not found"
      // — the title comes from the pack, so a missing pack means a blank
      // heading and a dead link. Deleting a pack now takes its dives with it
      // (lib/pack-delete.ts), but that cleanup is best-effort by design, and a
      // pack removed straight from the database never had one at all. Safe to
      // filter here and nowhere else: both reads above abort together on
      // error, so reaching this line means `packsData` is the real list of
      // packs and not the empty array a failed query would have handed over.
      const livePackIds = new Set(packsData.map((p: Pack) => p.id));
      setSavedDives(divesData
        .filter((d) => livePackIds.has(d.pack_id))
        .map((d) => ({
          id: d.id, title: d.title, content: d.content,
          packTitle: packsData.find((p: Pack) => p.id === d.pack_id)?.title ?? "",
          pack_id: d.pack_id,
        })));
      setLoadingPacks(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[deepdive] couldn't load the library:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoadingPacks(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * Writes a dive for `pack` and saves it. Shared by the first generation and
   * by Regenerate, which had drifted into two near-identical copies of this.
   *
   * The title/content check before the insert is the important part: on an
   * error response (a 429 from the fair-use limiter, say) `data.title` and
   * `data.content` are both undefined, and the old code inserted that empty row
   * into `deepdives` anyway — so the failure became a permanent blank article
   * in the user's saved list, which Regenerate is then the only way out of.
   *
   * Returns whether a replacement article is safely in the database, which is
   * the only condition under which Regenerate may delete the previous one.
   */
  async function runDeepDive(pack: Pack): Promise<boolean> {
    setError(null); setArticle(null); setLoading(true);
    setFailure(null);
    try {
      // The eight questions this dive is built around, read for the pack that
      // was picked — see lib/pack-content.ts. Inside the try, because it is a
      // request: outside it, a throw here left "Writing your deep dive…" on
      // screen with nothing to press, which is what the finally below exists
      // to prevent. A pack deleted in another tab comes back null with no
      // error, and says the same thing to the student as a read that failed.
      const { content: cards, error: cardsError } = await readPackCards(supabase, pack.id);
      if (cardsError || !cards) {
        console.error("[deepdive] couldn't load the pack to write about:", cardsError);
        setError(t("common.loadFailed"));
        return false;
      }
      // A pack whose cards are all unreadable loads without error and counts
      // as full — `coerceStoredCards` keeps every card it could not parse in
      // its slot as two empty strings so the ratings in `card_progress` still
      // line up by index. Reading the first eight slots as the first eight
      // topics asked the model, and charged a Pro generation, to write an
      // article "covering these topics: , , , , , , , ". See `topicsFrom`.
      const topics = topicsFrom(cards, PROMPT_TOPICS);
      if (topics.length === 0) {
        setError(t("deepdive.noTopics"));
        return false;
      }
      const response = await fetchWithDeadline("/api/deepdive", {
        method: "POST", headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        signal: leaveSignal(),
        body: JSON.stringify({ title: pack.title, topics: topics.join(", "), language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ title?: string; content?: string }>(response);
      if (!r.ok) {
        const message = apiErrorMessage(r, t, "deepdive.failed");
        setError(message);
        setFailure({ code: r.code ?? null, message });
        return false;
      }
      const data = r.data;
      // A 200 missing either half is a truncated generation. Nothing useful to
      // report beyond "that didn't work" — and crucially, nothing gets saved.
      if (!data.title || !data.content) {
        setError(t("deepdive.failed"));
        return false;
      }
      const newArticle: Article = { title: data.title, content: data.content, packTitle: pack.title, pack_id: pack.id };
      setArticle(newArticle);
      if (!userId) return false;

      const { data: saved, error } = await supabase.from("deepdives")
        .insert({ user_id: userId, pack_id: pack.id, title: data.title, content: data.content })
        // `saved.id` is all Regenerate needs, and `content` is a whole article
        // — the longest single value this app writes. A bare select fetched it
        // back out to sit beside the copy already on screen.
        .select("id").single();
      // The article stays on screen and stays readable — it just isn't in the
      // library, and saying so is the difference between "read it now" and
      // finding it gone after a reload with a Pro generation spent on it.
      if (error || !saved) {
        setError(t("deepdive.notSaved"));
        return false;
      }
      // A new object, not a mutation: newArticle is already in state by now,
      // and article.id is what Regenerate needs to find the row to replace.
      const stored: Article = { ...newArticle, id: saved.id };
      setArticle(stored);
      setSavedDives((prev) => [stored, ...prev]);
      return true;
    } catch (err) {
      // Was a bare `catch`: "Couldn't write your deep dive" is the right thing
      // to say about a model that refused and the wrong thing to say about a
      // request that never left the building.
      console.error("[deepdive] the request never got an answer:", err);
      setError(userMessage(err, t("deepdive.failed")));
      return false;
    } finally {
      // Without this, a network failure left "Writing your deep dive…" on
      // screen forever with no way back except a reload.
      setLoading(false);
    }
  }

  /**
   * One at a time — see lib/single-flight.ts. A deep dive is the longest
   * generation this app runs and the headline Pro feature, and the pack
   * buttons that start it aren't disabled at all while one is in flight.
   */
  const generateDeepDive = useSingleFlight(runGenerateDeepDive);

  async function runGenerateDeepDive(pack: Pack) {
    const existing = savedDives.find((d) => d.pack_id === pack.id);
    if (existing) { setArticle(existing); setSelectedPack(pack); return; }
    setSelectedPack(pack);
    await runDeepDive(pack);
  }

  // Guarded too, and here it also protects the delete below: two overlapping
  // regenerations both read the same `previous` article, so the second one
  // deletes a row the first has already replaced.
  const regenerate = useSingleFlight(runRegenerate);

  async function runRegenerate() {
    if (!selectedPack) return;

    // Write the replacement BEFORE removing what's there. This used to delete
    // first, so a regeneration that then failed — a 429 from the fair-use
    // limiter is enough — took the article the student was reading with it,
    // permanently, in exchange for one button press.
    const previous = article;
    const replaced = await runDeepDive(selectedPack);
    // No owner to scope the delete to means leaving the old article in place.
    // The replacement is already written, so the cost is a duplicate in the
    // library — against a delete that isn't sure whose row it is matching.
    if (!replaced || !previous?.id || !userId) return;

    // Scoped to the owner as well as the row. `previous.id` came from this
    // student's own list, so the two always agree — which is the argument for
    // writing it down, not against: a delete filtered by a bare id is one
    // mistaken id away from removing an article that isn't theirs.
    const { error } = await supabase.from("deepdives").delete()
      .eq("id", previous.id).eq("user_id", userId);
    // A delete that failed leaves the old dive in the database, so dropping it
    // from the list here would only hide it until the next reload.
    if (!error) setSavedDives((prev) => prev.filter((d) => d.id !== previous.id));
  }

  /**
   * A second read, from the top — and the screen goes back to not knowing.
   *
   * The Retry under the load-failed message already put `loadingPacks` back;
   * the PlanUnknown retry did not, and that is the one a failed session read
   * leads to — a path that lowers the flag on its way out. Pressing it there
   * landed the library behind a screen that had already committed to "no
   * subjects yet", with a button to go and make a first pack. One handler for
   * both, since the one nobody thinks about is the one that forgets; it cannot
   * live in the effect, where it belongs, because
   * react-hooks/set-state-in-effect forbids that.
   */
  const retry = () => {
    setLoadingPacks(true);
    setReloadKey((k) => k + 1);
  };

  if (plan === null) return (
    <PlanUnknown failed={planFailed} onRetry={retry} loadingText={t("deepdive.loading")} />
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost inline-flex items-center px-4 py-2 text-sm">
          {t("deepdive.myPacks")}
        </Link>
      </nav>

      {plan === "free" ? (
        <UpgradeWall
          feature={t("deepdive.wallFeature")}
          requiredPlan="pro"
          userId={userId}
          email={email}
          // Both, so the wall's don't-buy-twice branch can fire at all. This
          // call sits under `plan === "free"`, so it reads "free" today — but
          // that predicate and the wall's own are two different reads of the
          // same fact, and the wall defaulted to "free" when it was told
          // nothing, which is the value that quietly disables the guard.
          currentPlan={plan}
          portalUrl={portalUrl}
          description={t("deepdive.wallDesc")}
        />
      ) : (
        <main id="main" tabIndex={-1} className="mx-auto max-w-4xl px-6 pb-24 pt-8">
          <h1 id="deepdive-title" className="font-display text-3xl sm:text-4xl font-bold">{t("deepdive.title")}</h1>
          <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
            {t("deepdive.subtitle")}
          </p>

          {loadingPacks ? (
            <p className="mt-8 text-sm" style={{ color: S.muted }}>{t("deepdive.loading")}</p>
          ) : loadFailed ? (
            <div className="panel mt-12 p-8 text-center sm:p-10">
              <p className="mx-auto max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("deepdive.loadFailed")}</p>
              <button onClick={retry}
                className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm">
                {t("common.retry")}
              </button>
            </div>
          ) : packs.length === 0 && savedDives.length === 0 ? (
            <div className="panel mt-12 p-8 text-center sm:p-10">
              <p className="mx-auto max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("deepdive.noSubjects")}</p>
              <Link href="/upload" className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm">
                {t("deepdive.createFirstPack")}
              </Link>
            </div>
          ) : (
            <>
              {error && (
                <div role="alert" className="mt-8 rounded-lg px-4 py-3 text-sm" style={{
                  background: "color-mix(in srgb, #F87171 10%, var(--bg))",
                  border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
                  color: "#F87171",
                }}>
                  {error}
                </div>
              )}
              {/* Whose side an outage is on, once the health route has said
                  there is one. Outside the red box: it is not a failure. */}
              {aiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}
              {!article && !loading && (
                <div ref={subjectsRef} tabIndex={-1} aria-labelledby="deepdive-title">
                  <div className="mt-8 flex gap-2">
                    {(["explore", "saved"] as const).map((tabKey) => (
                      <button key={tabKey} onClick={() => setTab(tabKey)}
                        className="rounded-lg px-4 py-2 text-sm font-medium transition"
                        style={tab === tabKey
                          ? { background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }
                          : { border: LINE, color: S.muted }}>
                        {tabKey === "explore" ? t("deepdive.exploreSubjects") : t("deepdive.savedDives", { count: savedDives.length })}
                      </button>
                    ))}
                  </div>

                  {tab === "explore" && packs.length === 0 && (
                    <p className="mt-6 text-sm" style={{ color: S.muted }}>{t("deepdive.noSubjects")}</p>
                  )}

                  {tab === "explore" && packs.length > 0 && (
                    <div className="rows mt-6" style={{ borderTop: LINE, borderBottom: LINE }}>
                      {packs.map((pack) => {
                        const alreadySaved = savedDives.find((d) => d.pack_id === pack.id);
                        return (
                          <button key={pack.id} onClick={() => generateDeepDive(pack)}
                            className="w-full py-4 text-left transition"
                            onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                            onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                            <h3 className="font-medium truncate" style={{ color: S.text }}>{pack.title}</h3>
                            <p className="mt-1 text-sm tnum" style={{ color: S.muted }}>{t("deepdive.conceptsCount", { count: cardCount(pack) })}</p>
                            <p className="mt-1 text-xs font-medium" style={{ color: S.primary }}>
                              {alreadySaved ? t("deepdive.readSaved") : t("deepdive.deepDiveArrow")}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {tab === "saved" && (
                    <div className="rows mt-6">
                      {savedDives.length === 0 ? (
                        <p className="text-sm" style={{ color: S.muted }}>{t("deepdive.noSaved")}</p>
                      ) : savedDives.map((dive) => (
                        <button key={dive.id}
                          onClick={() => { setArticle(dive); setSelectedPack(packs.find((p) => p.id === dive.pack_id) ?? null); }}
                          className="w-full py-4 text-left transition"
                          onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
                          onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                          {dive.packTitle && <p className="label mb-1">{dive.packTitle}</p>}
                          <h3 className="font-medium" style={{ color: S.text }}>{dive.title}</h3>
                          <p className="mt-1 text-sm line-clamp-2 leading-relaxed" style={{ color: S.prose }}>{articleOpening(dive.content)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {loading && (
                <div className="mt-16 text-center">
                  <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-t-transparent"
                    style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                  <p className="text-sm" style={{ color: S.muted }}>
                    {t("deepdive.writing", { name: "@@N@@" }).split("@@N@@").map((part, i) => (i === 0 ? <span key={i}>{part}</span> : <span key={i}><span className="font-medium" style={{ color: S.text }}>{selectedPack?.title}</span>{part}</span>))}
                  </p>
                </div>
              )}

              {article && !loading && (
                <div className="mt-10">
                  <button onClick={() => { setArticle(null); setSelectedPack(null); }}
                    className="relative tap mb-6 text-sm underline underline-offset-4 transition" style={{ color: S.accent }}>
                    {t("deepdive.backToSubjects")}
                  </button>
                  <section ref={articleRef} tabIndex={-1} aria-labelledby="deepdive-article-title"
                    className="panel p-8">
                    {/* The pack's title is the student's own text. An inline-block
                        is as wide as its longest unbroken run, so a pasted
                        filename or a title without spaces set the width of
                        the whole screen: 90 such characters put this pill's
                        right edge at 665px on a 320px phone and the article
                        slid sideways under the thumb. `max-w-full` holds it
                        to the panel and `wrap-anywhere` lets the run break;
                        `rounded-2xl` draws one line as the same pill and
                        three lines as a box, where `rounded-full` would cut
                        the corners of the first and last. /solve's subject
                        chip is the same three classes. */}
                    {article.packTitle && (
                      <div className="mb-4 inline-block max-w-full wrap-anywhere rounded-2xl px-3 py-1 text-xs font-medium"
                        style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                        {article.packTitle}
                      </div>
                    )}
                    <h2 id="deepdive-article-title" className="font-display text-2xl sm:text-3xl font-bold" style={{ color: S.text }}>{article.title}</h2>
                    {/* Read as blocks rather than split on blank lines: a
                        single newline is a line the model meant to be a line,
                        and HTML collapses it to a space — so a list came out
                        as one running sentence and a heading was glued to the
                        paragraph under it. See lib/article-blocks.ts. */}
                    <div className="mt-6 space-y-4">
                      {articleBlocks(article.content).map((block, i) => {
                        if (block.kind === "heading") {
                          return (
                            <h3 key={i} className="font-display text-lg font-semibold pt-2" style={{ color: S.text }}>{block.text}</h3>
                          );
                        }
                        if (block.kind === "list") {
                          const Items = block.ordered ? "ol" : "ul";
                          return (
                            <Items key={i} className="max-w-[var(--measure)] space-y-1.5 pl-1">
                              {block.items.map((item, j) => (
                                <li key={j} className="text-base leading-relaxed" style={{ color: S.prose }}>
                                  {/* The model's own numbering stays in the
                                      item's text, so an ordered list must not
                                      grow a second set of numbers beside it. */}
                                  {block.ordered ? item : `\u2022 ${item}`}
                                </li>
                              ))}
                            </Items>
                          );
                        }
                        return (
                          <p key={i} className="max-w-[var(--measure)] text-base leading-relaxed whitespace-pre-wrap" style={{ color: S.prose }}>{block.text}</p>
                        );
                      })}
                    </div>
                    {/* `flex-wrap`: without it the two shared one line however
                        narrow, and a flex item gives up its words before it
                        gives up the line. On a 320px phone with text at 120%
                        "Neu generieren" stood four lines tall and "Karteikarten
                        lernen" ran 26px out of its green button; at 390px
                        "Regenerate" was already cut in two. Wrapped, each
                        label keeps its one line and the link goes underneath
                        when the pair does not fit. */}
                    <div className="mt-8 flex flex-wrap gap-3">
                      {/* regenerate() needs the pack's cards to build the
                          prompt and returns early without them, so when the
                          pack isn't in the list this button did nothing at all
                          — no article, no error, no clue. */}
                      <button onClick={regenerate} disabled={!selectedPack}
                        className="btn-ghost px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40">
                        {t("deepdive.regenerate")}
                      </button>
                      {/* The dive knows its own pack; `selectedPack` only
                          knows what the packs query returned. Reading the id
                          off the article means this link works even when that
                          query came back short — it used to interpolate
                          `undefined` and land on "Pack not found". */}
                      <Link href={`/pack/${article.pack_id}`}
                        className="btn-glow inline-flex items-center px-4 py-2 text-sm">
                        {t("deepdive.studyFlashcards")}
                      </Link>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}