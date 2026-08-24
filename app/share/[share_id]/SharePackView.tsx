"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { getAuthHeaders, supabase } from "@/lib/supabase";
import { useSingleFlight } from "@/lib/single-flight";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { readApi } from "@/lib/api-response";
import { fetchWithDeadline } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";

import { coerceStoredCards, type Flashcard } from "@/lib/pack-shape";
import { signupPath } from "@/lib/auth-intent";
import { signInHref } from "@/lib/safe-path";
import { packName } from "@/lib/pack-name";
import { Icon } from "@/components/Icon";
type Pack = { id: number; title: string; flashcards: Flashcard[] };
type Gate = { title: string; cardCount: number };

function FlashcardItem({ question, answer }: Flashcard) {
  const { t } = useI18n();
  const [flipped, setFlipped] = useState(false);
  return (
    // Both faces stay mounted for the 3D flip, so without aria-hidden a screen
    // reader reads the answer straight after the question and the card stops
    // being a flashcard at all.
    <button type="button" onClick={() => setFlipped((prev) => !prev)} aria-expanded={flipped}
      className="h-48 w-full [perspective:1000px] text-left">
      <div className={`relative h-full w-full rounded-2xl transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        style={{ border: `1px solid ${S.border}` }}>
        <div aria-hidden={flipped} className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden]"
          style={{ background: S.surface }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("pack.question")}</span>
          <p className="text-base font-medium leading-relaxed" style={{ color: S.text }}>{question}</p>
          <span className="text-xs" style={{ color: S.muted }}>{t("pack.clickToReveal")}</span>
        </div>
        <div aria-hidden={!flipped} className="absolute inset-0 flex flex-col justify-between rounded-2xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
          <span className="text-xs font-medium uppercase tracking-wide" style={{ color: S.primary }}>{t("pack.answer")}</span>
          <p className="text-base leading-relaxed" style={{ color: S.text }}>{answer}</p>
          <span className="text-xs" style={{ color: S.muted }}>{t("share.clickToSeeQuestion")}</span>
        </div>
      </div>
    </button>
  );
}

/**
 * A shared pack, seen by the classmate it was sent to.
 *
 * Read the API route next door before changing this: the pack only ever
 * reaches this page for a signed-in visitor, because packs are owner-only
 * under RLS and /api/share answers an anonymous request with a 401 and a
 * teaser. So the flashcards below are, without exception, being read by
 * someone who already has an account — which is why every call to action on
 * this page used to be wrong. All three said "Sign up free" and pointed at
 * /auth, a page that has no signed-in redirect and would have shown them a
 * sign-in form.
 *
 * The gate underneath promises "you can study this pack and build your own".
 * Until `savePack` existed, signing in bought a wall of read-only flip cards:
 * no quiz, no spaced repetition, nothing in the reader's account, and an
 * empty dashboard the moment they closed the tab. This is the end of the one
 * acquisition loop that costs nothing to run, and it terminated in a dead end.
 */
export default function SharePackView({ share_id }: { share_id: string }) {
  const leaveSignal = useLeaveSignal();
  const { t } = useI18n();
  const router = useRouter();
  const [pack, setPack] = useState<Pack | null>(null);
  // Set when the pack exists but the visitor isn't signed in
  const [gate, setGate] = useState<Gate | null>(null);
  const [loading, setLoading] = useState(true);
  // Distinct from "no pack": the link may be perfectly good and the server
  // merely unreachable. Shared links are how people meet this app, and telling
  // a first-time visitor their friend's pack doesn't exist because of a 504 is
  // a worse first impression than admitting the load failed.
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  // The countdown behind that report, so a second press cancels the first
  // press's rather than being cancelled by it. See lib/clipboard.ts.
  const copyTimer = useRef<number | null>(null);
  // null until the load settles. The nav's button says opposite things to a
  // signed-in and a signed-out reader, and showing the wrong one for a frame
  // on the page strangers meet this app through is worse than showing none.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  // Whether the reader wrote this pack. Answered by the route, which is the
  // only place that has both the owner column and a verified reader id; see
  // the panel at the bottom of this file for what it changes and why.
  const [ownPack, setOwnPack] = useState(false);
  const [savingPack, setSavingPack] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  /**
   * Every way off this page and into an account, carrying the pack with it.
   *
   * The nav's button didn't. It is the most prominent control on the screen —
   * top right, filled, "Sign up free" — sitting above a locked pack somebody
   * was sent here to read, and it pointed at a bare /auth. A bare /auth lands a
   * new account on /onboarding and then the dashboard (lib/safe-path.ts), so
   * the pack the visitor came for was simply gone, and getting back to it meant
   * finding the link again in whatever chat it arrived in.
   *
   * The two buttons on the gate underneath had carried the redirect all along,
   * which is exactly what made the nav's version look deliberate. Same
   * destination everywhere now, so there is nothing left to disagree with.
   *
   * Two strings, not one, because /auth is two jobs and `?mode=signup` says
   * which one the reader came for: it picks the heading, the filled button and
   * the job Enter runs. Most readers of a shared pack are strangers, so the
   * two controls that offer an account carry the mark. The control labelled
   * "Log in" does not — its own label says the reader already has an account,
   * and sending them to a page headed "Create your account" ends with their
   * own address rejected as taken. Neither does the push below, which no one
   * pressed: nothing there knows which job they want.
   */
  // Encoded, and so is the request below. `share_id` reaches this component
  // already decoded by the router, which makes it whatever was in the address
  // bar rather than the twelve characters of `[0-9a-z]` that lib/share-link.ts
  // mints — so a link that arrived mangled out of a chat app is the case that
  // matters, and there the raw spelling doesn't merely fail, it names something
  // else. `#` and `?` end a URL early, so `/share/a%23b` becomes `/share/a` on
  // the way back from signing in: the reader returns to a different pack, or to
  // nothing, having done what we asked. The request has the same shape and one
  // worse: the URL parser resolves `..` before anything leaves the browser, so
  // an address bar holding `%2E%2E%2Finvite%2Fx` would choose which endpoint
  // this reader's Authorization header goes to. Encoding is the whole of what
  // makes the request, and the way back, name the pack the address bar named.
  const backHere = `/share/${encodeURIComponent(share_id)}`;
  const signUpHref = signupPath(backHere);
  const logInHref = signInHref(backHere);

  useEffect(() => {
    // Belt to the `key={share_id}` on the page that renders this: with the key,
    // a second share link remounts and this effect never re-runs with a changed
    // id; without it, the first link's request can land after the second's and
    // put one pack's cards under the other's heading. The key is one line in
    // another file, and this is three here. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      setLoadError(false);
      try {
        // Packs are owner-only under RLS, so shared reads go through the API,
        // which returns the full pack to any signed-in user.
        const headers = await getAuthHeaders();
        if (!alive) return;
        // A first guess, from the same session read that decides what we
        // send. Both arms below correct it from what the route actually
        // answered — a token can be present and expired, and the route is the
        // only thing that knows.
        setSignedIn(Boolean(headers.Authorization));
        // Encoded — see `backHere` above for what the raw spelling asks for.
        const res = await fetchWithDeadline(`/api/share/${encodeURIComponent(share_id)}`, { headers, signal: leaveSignal() });
        const r = await readApi<{ pack?: Pack; owner?: unknown; requiresAuth?: boolean; title?: string; cardCount?: number }>(res);
        if (!alive) return;
        if (r.ok && r.data.pack) {
          const p = r.data.pack;
          // The route only hands the pack over to a verified user, so this is
          // the answer settling what the request only guessed.
          setSignedIn(true);
          // `=== true`, not truthiness: the panel this decides claims the
          // reader already owns the pack, and the only value allowed to make
          // that claim is the route saying so. A body without the field — an
          // older deployment answering a newly-loaded page — falls to false
          // and the reader gets the Save button, which is where this page has
          // always been. Wrong in the safe direction: an offer of a duplicate
          // the docblock above already accepts, rather than a screen telling a
          // stranger the pack in front of them is theirs.
          setOwnPack(r.data.owner === true);
          // `coerceStoredCards`, the same reader lib/shared-pack.ts counted the
          // deck with on the way out — not `coerceCards`, which is for a pack a
          // model has just written and drops anything it can't salvage. This is
          // somebody's saved pack coming back, and a card with a side cleared is
          // a shape it is allowed to be in: the editor writes it, the owner's own
          // /pack/[id] draws it, and `card_progress` addresses cards by index.
          // Dropping one here closed the gap and moved every card behind it up a
          // place, so the gate this reader had just been shown said one number,
          // the deck under it was shorter, the owner saying "card 12" meant a
          // different card, and the copy Save puts in their account was missing
          // it. A blank card is drawn rather than dropped for the same reason
          // the owner's screen draws it — the deck is the owner's, positions
          // included.
          setPack({ ...p, flashcards: coerceStoredCards(p.flashcards) });
        }
        else if (!r.ok && r.status === 401) {
          // The 401 is a gate, not a fault: the route deliberately answers with
          // enough of the pack to make signing in worth it.
          const g = (r.body ?? {}) as { requiresAuth?: unknown; title?: unknown; cardCount?: unknown };
          if (g.requiresAuth) {
            setSignedIn(false);
            setGate({
              title: typeof g.title === "string" ? g.title : "",
              cardCount: typeof g.cardCount === "number" ? g.cardCount : 0,
            });
          } else setLoadError(true);
        }
        // 404 is the only failure that really means "no such pack". Everything
        // else — 5xx, an HTML gateway error, an unparseable 200 — is us.
        else if (!r.ok && r.status !== 404) setLoadError(true);
      } catch {
        if (!alive) return;
        setLoadError(true);
      }
      setLoading(false);
    }
    // Belt to the try inside, which already covers the request. The rule it
    // satisfies has no exceptions on purpose — see tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[share] couldn't load the pack:", e);
      if (!alive) return;
      setLoadError(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [share_id, leaveSignal]);

  /**
   * Take a copy. This is the whole point of the page.
   *
   * The copy carries the title and the cards — exactly what this page shows.
   * The study guide and key concepts of the original stay with the original:
   * a share link renders its pack as flashcards, and quietly handing over
   * material the sharer's own link never displayed gives away more than they
   * chose to share. /claim does the same thing for the same reason, and
   * /pack/[id] renders an empty guide without complaint.
   *
   * Saving twice across two visits makes two packs. Telling them apart would
   * need a column recording where a pack came from, and a migration is not
   * worth it to save a student from a duplicate they can delete — but within
   * a visit the button turns into a link to the copy, so it takes going away
   * and coming back.
   */
  async function runSavePack() {
    if (!pack) return;
    setSaveError(null);
    setSavingPack(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) {
        // Read for long enough and the session can lapse underneath them.
        // Back here afterwards, not to the dashboard — they came for this pack.
        // Unmarked: they pressed Save, not a door, and a lapsed session is
        // evidence of an account, not of wanting a new one.
        router.push(logInHref);
        return;
      }

      const { data, error } = await supabase
        .from("packs")
        .insert({
          user_id: userId,
          // The name that is on the screen they pressed Save on. Copying the
          // raw column would put a pack with a blank row in the title into a
          // brand-new library — the same first impression /try guards against.
          title: packName(pack.title, t("upload.untitledPack")),
          study_guide: [],
          key_concepts: [],
          flashcards: pack.flashcards,
        })
        .select("id")
        .single();

      if (error || !data) {
        // Not error.message: PostgREST answers in English whoever is asking,
        // and names our columns and policies while it does it.
        console.error("[share] save failed:", error);
        setSaveError(t("share.saveFailed"));
        return;
      }

      setSavedId(data.id);
      // Into the real study screen — quiz, spaced repetition, tutor. Landing
      // back on the read-only copy would be the same dead end with one more
      // row in the database.
      router.push(`/pack/${data.id}`);
    } catch (e) {
      console.error("[share] save threw:", e);
      setSaveError(t("share.saveFailed"));
    } finally {
      setSavingPack(false);
    }
  }

  // One pack per click: `savingPack` is state and reads false for a frame
  // after the first, which is long enough for a double tap on a phone.
  const savePack = useSingleFlight(runSavePack);

  // The URL is in the address bar either way, so a failure here costs the
  // student a keystroke. Telling them it worked when it didn't costs them the
  // share — they paste something else into the chat and never find out.
  async function copyLink() {
    reportCopy(copyTimer, setCopied, (await copyText(window.location.href)) ? "ok" : "failed");
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        {signedIn !== null && (
          <Link href={signedIn ? "/dashboard" : signUpHref} className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
            {signedIn ? t("share.myDashboard") : t("share.signUpFree")}
          </Link>
        )}
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>{t("share.loadingPack")}</p>}

        {!loading && !pack && !gate && loadError && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>{t("share.loadError")}</p>
            <button onClick={() => window.location.reload()}
              className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("common.retry")}
            </button>
          </div>
        )}

        {!loading && !pack && !gate && !loadError && (
          <div className="text-center mt-16">
            <p style={{ color: S.muted }}>{t("share.notFound")}</p>
            <Link href="/" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-medium"
              style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
              {t("share.goToStydra")}
            </Link>
          </div>
        )}

        {/* Signed-out gate: the pack exists — sign in (free) to view it */}
        {!loading && gate && (
          <div className="mt-12 rounded-3xl px-6 py-12 sm:px-12 text-center relative overflow-hidden"
            style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <div className="pointer-events-none absolute inset-0" aria-hidden
              style={{ background: "radial-gradient(420px 240px at 50% 0%, color-mix(in srgb, var(--primary) 11%, transparent), transparent 70%)" }} />
            <div className="relative">
              <div className="mx-auto h-12 w-12 rounded-2xl flex items-center justify-center text-xl mb-5"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)", border: `1px solid ${S.border}` }} aria-hidden>
                <Icon name="lock" size={40} weight={1.3} className="mx-auto" />
              </div>
              <p className="text-xs font-medium uppercase tracking-[0.2em] mb-3" style={{ color: S.primary }}>{t("share.sharedPack")}</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-balance" style={{ color: S.text }}>
                {packName(gate.title, t("upload.untitledPack"))}
              </h1>
              <p className="mt-2 text-sm" style={{ color: S.muted }}>
                {t("share.gateMeta", { count: gate.cardCount })}
              </p>
              <p className="mx-auto mt-5 max-w-sm text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("share.gateBlurb")}
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link href={signUpHref}
                  className="btn-glow rounded-full px-7 py-3 text-sm"
                  style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                  {t("share.createFreeAccount")}
                </Link>
                <Link href={logInHref}
                  className="btn-ghost rounded-full px-7 py-3 text-sm font-medium"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                  {t("share.logIn")}
                </Link>
              </div>
            </div>
          </div>
        )}

        {!loading && pack && (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium mb-1" style={{ color: S.primary }}>{t("share.sharedPack")}</p>
                <h1 className="text-3xl font-semibold tracking-tight">{packName(pack.title, t("upload.untitledPack"))}</h1>
                <p className="mt-2 text-sm" style={{ color: S.muted }}>{t("share.flashcardCount", { count: pack.flashcards.length })}</p>
              </div>
              <button onClick={() => void copyLink()} className="rounded-full px-4 py-2 text-sm font-medium transition shrink-0"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>
                {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.copyLink")}
              </button>
            </div>

            {/* The one panel that is about the reader rather than the pack,
                so which of the two it is depends on who the reader is.

                "Save this pack to your account" is a sentence addressed to
                somebody who doesn't have it, and the button under it is a
                claim in the same direction. Said to the person who wrote the
                pack — who reaches this page constantly, because checking your
                own link is what you do after pasting it into the group chat —
                it offers them a copy of their own notes, and pressing it takes
                it: a second row in their library, and `runSavePack` lands them
                on the fork rather than the original. The fork is not the pack
                they have been studying. Its `card_progress` is empty, the
                study guide and key concepts are deliberately dropped on the
                way through, and nothing on either screen afterwards says which
                of the two identical titles in their library is the real one.
                Every later share, every review streak and every quiz they
                start from the wrong one is spent on an empty copy.

                The invite screen already answers this exact question — see
                `invite.standing === "owner"` in app/invite/[token]/page.tsx —
                and it is answered with the two strings reused below, so a
                classmate and an owner reading their own link get the same
                words on both of this app's sharing surfaces.

                A duplicate saved twice by a *reader* is still allowed, on
                purpose: telling those apart needs a column recording where a
                pack came from, and the docblock on `runSavePack` weighs that.
                Ownership needs no migration — the row is already there. */}
            {ownPack ? (
              <div className="mt-4 rounded-2xl p-4"
                style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-medium" style={{ color: S.primary }}>{t("invite.ownPack")}</p>
                  {/* The original, by its own id — the point of the panel is
                      that there is nothing here to create. */}
                  <Link href={`/pack/${pack.id}`} className="rounded-full px-4 py-2 text-sm shrink-0"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("invite.openPack")}
                  </Link>
                </div>
              </div>
            ) : (
            <div className="mt-4 rounded-2xl p-4"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm" style={{ color: S.accent }}>
                  {t("share.saveIntro")}
                </p>
                {savedId === null ? (
                  <button onClick={() => void savePack()} disabled={savingPack}
                    className="btn-glow rounded-full px-4 py-2 text-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-60"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {savingPack ? t("common.saving") : t("share.saveToMyPacks")}
                  </button>
                ) : (
                  <Link href={`/pack/${savedId}`} className="rounded-full px-4 py-2 text-sm shrink-0"
                    style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>
                    {t("share.openMyCopy")}
                  </Link>
                )}
              </div>
              {saveError && (
                // Nothing moves focus when this appears, and the button it
                // belongs to goes back to reading "Save to my packs" — without
                // role="alert" a failed save is completely silent.
                <p role="alert" className="mt-3 text-sm" style={{ color: "#F87171" }}>
                  {saveError}
                </p>
              )}
            </div>
            )}

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {pack.flashcards.map((card, index) => (
                <FlashcardItem key={index} question={card.question} answer={card.answer} />
              ))}
            </div>

            {/* Closing conversion CTA — the reader just got value from someone
                else's notes; offer them the same for their own material. */}
            <div className="mt-10 rounded-2xl p-6 text-center"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              <p className="text-lg font-semibold" style={{ color: S.text }}>
                {t("share.ctaTitle")}
              </p>
              <p className="mt-1 text-sm" style={{ color: S.muted }}>
                {t("share.ctaBody")}
              </p>
              {/* /upload, not /auth: whoever is reading this is signed in. */}
              <Link href="/upload" className="mt-4 inline-flex rounded-full px-6 py-2.5 text-sm font-semibold"
                style={{ background: S.primary, color: S.primaryDark }}>
                {t("share.ctaButton")}
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}