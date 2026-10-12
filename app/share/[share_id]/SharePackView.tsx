"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { useSingleFlight } from "@/lib/single-flight";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { ModelProse } from "@/components/ModelProse";
import { useI18n } from "@/app/language-provider";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { readApi } from "@/lib/api-response";
import { fetchWithDeadline } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";

import {
  coerceConcepts,
  coerceSteps,
  coerceStoredCards,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";
import { cardsLeft } from "@/lib/pack-edit";
import { copiedCards, drawnCards } from "@/lib/shared-deck";
import { signupPath } from "@/lib/auth-intent";
import { signInHref } from "@/lib/safe-path";
import { packName } from "@/lib/pack-name";
import { track } from "@/lib/pixel-boot";
import { onConsentChange, readConsent } from "@/lib/funnel";
import {
  claimAutoSave, copyAnswer, forgetCopy, hasSaveIntent, recallCopy, rememberCopy, wantsAutoSave, withSaveIntent, withoutSaveIntent,
} from "./save-intent";
import { claimShareMark, shareArrival, shareSavedLabel } from "./share-arrival";
import { addressCarriesSignIn, authHint, readerBeforeAsking, subscribeAuthHint } from "@/lib/auth-hint";
import { GUESS_HIDDEN, doorSlot, doorSlotClass, shareReader, type DoorSlot } from "./first-paint";
import { fpText, settleFirstPaint } from "@/lib/i18n/first-paint";
import { displayText } from "@/lib/model-json";

/**
 * Takes the nav's guessed sign-up button out of the row while the head script
 * guessed a signed-in reader, so the words written into a button nobody sees
 * cannot make the nav taller. A literal for the same reason as GUESS_HIDDEN.
 */
const GUESS_OUT_OF_ROW = "[html[data-auth=in]_&]:absolute";

/**
 * The Save doors' row where they are not shown: on one line at their full
 * size, clipped to the slot, so the room they hold is as high as the Save
 * button that most likely replaces it. `HELD_ONE_LINE` for the held box,
 * `GUESS_ONE_LINE` for the server's HTML where the head script guessed a
 * signed-in reader. Shown, the row wraps instead. Literals, as above.
 */
const HELD_ONE_LINE = "flex-nowrap overflow-hidden *:shrink-0";
const GUESS_ONE_LINE = "[html[data-auth=in]_&]:flex-nowrap [html[data-auth=in]_&]:overflow-hidden [html[data-auth=in]_&]:*:shrink-0";
const doorRowClass = (slot: DoorSlot) =>
  slot === "held" ? HELD_ONE_LINE : slot === "guess" ? `flex-wrap ${GUESS_ONE_LINE}` : "flex-wrap";

/**
 * lib/supabase, when it is needed and not before.
 *
 * Nothing on this page needs it to draw the cards: they arrive in the HTML
 * (see `InitialPack`). A static import put the Supabase client in the chunk
 * that has to download and run before the page is interactive, on the screen
 * most first visits arrive at — a link in a group chat, opened in Instagram's
 * or WhatsApp's browser on a slow phone.
 *
 * And for the reader with no session it is never needed at all: see
 * `readerHere`. Only a reader storage calls signed in pays for it, and Save.
 */
const loadSupabase = () => import("@/lib/supabase");
const LINE = `1px solid ${S.border}`;
const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * Where a signed-out reader's "make my own" goes: the demo, which builds a pack
 * from their notes before it asks for anything. Tagged so the funnel log can
 * tell a visitor a classmate's link brought from one an ad did.
 */
const SIGNED_OUT_CTA = "/try?utm_source=share&utm_medium=pack";

/**
 * The same mark, for the reader who skips the demo and goes straight for an
 * account — the two buttons labelled "Create free account".
 *
 * Without it the share loop reads as dead. `firstTouch` stores nothing for an
 * untagged landing (lib/attribution.ts, "Nothing tagged, nothing recorded"),
 * and `/share/<id>` carries no mark of its own, so a reader who arrived from a
 * classmate's link, was convinced by the cards, and pressed the top button
 * signed up indistinguishable from organic traffic. The one exit that was
 * tagged is `SIGNED_OUT_CTA` — the bottom of the page — so the *less*
 * convinced reader was the only one the funnel could see.
 *
 * ON THE /auth HOP, NOT ON THE WAY BACK. The obvious place to put this is the
 * `redirect=` destination, and it would be the wrong one: `signup_utm_source`
 * is written at app/auth/page.tsx from `firstTouch()` at the moment the
 * account is created, which is before the reader is sent anywhere. A mark on
 * the destination arrives one navigation too late to reach the profile row —
 * it would tag a page view by an account that already exists. On /auth it is
 * read by the sign-up itself, which is the thing being attributed.
 *
 * `landing_path` then records `/auth` rather than `/share/<id>`, which is a
 * worse answer to "which page converts" and the same trade lib/attribution.ts
 * already makes for the webview case: it only ever replaces recording nothing
 * at all, and `firstTouch` returns a stored touch before it looks at a URL, so
 * a reader an advert brought earlier keeps the advert.
 *
 * Not on the log-in link. That control's own label says the reader already has
 * an account, so there is no sign-up here to attribute, and a first touch
 * written on a returning student's fresh browser would name the classmate's
 * link as the reason for an account that predates it. The same line the
 * docblock on `backHere` draws for `?mode=signup`, drawn again for the same
 * reason.
 */
const SHARE_SIGNUP_TAG = "utm_source=share&utm_medium=pack_signup";

/**
 * Whether this browser holds a session, or an address about to make one.
 *
 * The same two questions app/invite/[token]/InviteView.tsx asks, for the same
 * reason: "no token in storage" is false for exactly one visitor, the one
 * whose address is carrying a sign-in the client has not read yet.
 */
function readerHere(): boolean | null {
  return authHint() === "in" || addressCarriesSignIn();
}

/**
 * The guide and concepts arrive only for a reader the route verified — they
 * exist here to be copied by Save, which needs an account anyway. So does the
 * pack's id, which only the owner's panel reads: a reader the route could not
 * identify is not sent it.
 */
type Pack = {
  id?: number;
  title: string;
  flashcards: Flashcard[];
  studyGuide?: StudyStep[];
  keyConcepts?: KeyConcept[];
};

/**
 * What the server page read, drawn before anything else runs.
 *
 * The title and the cards and nothing more: this is in the HTML of a link
 * anybody can open, so it carries what /api/share hands a reader it could not
 * identify, minus the pack id, which only the owner's panel uses. No owner, no
 * guide, no concepts. See app/share/[share_id]/page.tsx.
 */
export type InitialPack = { title: string; flashcards: Flashcard[] };

function FlashcardItem({ question, answer }: Flashcard) {
  const { t } = useI18n();
  const [flipped, setFlipped] = useState(false);
  return (
    // Both faces stay mounted for the 3D flip, so without aria-hidden a screen
    // reader reads the answer straight after the question and the card stops
    // being a flashcard at all.
    <button type="button" onClick={() => setFlipped((prev) => !prev)} aria-expanded={flipped}
      className="w-full [perspective:1000px] text-left">
      <div className={`relative grid min-h-48 w-full rounded-xl transition-transform duration-base ease-out [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}
        style={{ border: LINE }}>
        <div aria-hidden={flipped} className="col-start-1 row-start-1 flex flex-col justify-between gap-2 rounded-xl p-6 [backface-visibility:hidden]"
          style={{ background: S.surface }}>
          <span className="label" {...fpText("pack.question")}>{t("pack.question")}</span>
          <p className="text-base font-medium leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={question} /></p>
          <span className="label" {...fpText("pack.clickToReveal")}>{t("pack.clickToReveal")}</span>
        </div>
        <div aria-hidden={!flipped} className="col-start-1 row-start-1 flex flex-col justify-between gap-2 rounded-xl p-6 [backface-visibility:hidden] [transform:rotateY(180deg)]"
          style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
          <span className="label" style={{ color: S.primary }} {...fpText("pack.answer")}>{t("pack.answer")}</span>
          <p className="text-base leading-relaxed wrap-anywhere" style={{ color: S.text }}><ModelProse text={answer} /></p>
          <span className="label" {...fpText("share.clickToSeeQuestion")}>{t("share.clickToSeeQuestion")}</span>
        </div>
      </div>
    </button>
  );
}

/** How long Save waits to hear whether this account already has its copy. */
const COPY_CHECK_MS = 2000;

/**
 * A shared pack, seen by whoever the link was sent to.
 *
 * Read the API route next door before changing this. Packs are owner-only
 * under RLS, so the cards reach this page through /api/share, and that route
 * hands them to anyone holding the link, account or not. It used to answer a
 * signed-out reader with a 401 and a teaser, and this page drew a sign-in wall
 * over a pack somebody had been sent to read: the one acquisition loop that
 * costs nothing to run asked a stranger for an account before showing them
 * the thing their classmate wanted them to see.
 *
 * Reading is free. Keeping is what takes an account, because a copy is a row
 * in somebody's library and the quiz, the schedule and the tutor all hang off
 * that row. So the panel above the cards is the one place the page splits on
 * who is reading: a signed-in reader gets Save, which lands them on the study
 * screen with the copy; a signed-out reader gets the two ways into an account,
 * both of which bring them back here and finish the save for them (see
 * ./save-intent.ts). Until `savePack` existed,
 * signing in bought a wall of read-only flip cards and an empty dashboard the
 * moment the tab closed, so Save is the end of the loop, not an extra.
 */
export default function SharePackView({
  share_id,
  initialPack = null,
}: {
  share_id: string;
  initialPack?: InitialPack | null;
}) {
  const leaveSignal = useLeaveSignal();
  const { t, locale, ready } = useI18n();
  const router = useRouter();
  // The server's read, until the route's answer replaces it. `id` is absent
  // until then, and so is everything that depends on who is reading.
  const [pack, setPack] = useState<Pack | null>(initialPack);
  const [loading, setLoading] = useState(true);
  // Whether the pack on screen is the route's. Until it is, the guide and
  // concepts Save copies have not arrived, so the panel draws no Save — and for
  // a reader who may be signed in, no door either. See ./first-paint.ts.
  const [answered, setAnswered] = useState(false);
  // Distinct from "no pack": the link may be perfectly good and the server
  // merely unreachable. Shared links are how people meet this app, and telling
  // a first-time visitor their friend's pack doesn't exist because of a 504 is
  // a worse first impression than admitting the load failed.
  const [loadError, setLoadError] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  // The countdown behind that report, so a second press cancels the first
  // press's rather than being cancelled by it. See lib/clipboard.ts.
  const copyTimer = useRef<number | null>(null);
  // Storage's answer: null on the server and through hydration, then whether
  // there is a session to send. False is the friend with no account, and they
  // are told so at once — nothing below waits on the route for them.
  const hinted = useSyncExternalStore(subscribeAuthHint, readerHere, readerBeforeAsking);
  // null until the load settles, for a reader who may be signed in. The nav's
  // button says opposite things to a signed-in and a signed-out reader, and
  // showing the wrong one for a frame on the page strangers meet this app
  // through is worse than showing none.
  const [said, setSignedIn] = useState<boolean | null>(null);
  const signedIn = shareReader(hinted, said);
  const [savedId, setSavedId] = useState<number | null>(null);
  // Whether the question "has this account already saved this link?" has been
  // answered, or given up on. Save is not offered, and the save a door asked
  // for is not run, until it has. See the effect under `savePack`.
  const [copyKnown, setCopyKnown] = useState(false);
  // Whether the reader wrote this pack. Answered by the route, which is the
  // only place that has both the owner column and a verified reader id; see
  // the panel at the bottom of this file for what it changes and why.
  const [ownPack, setOwnPack] = useState(false);
  // Everything the route said, it said about the reader storage named when it
  // was asked. Sign in on another tab and storage names a different one: the
  // pack on screen is still the two fields sent to nobody in particular, and
  // "the route's pack is on screen" went on being true of it — so the session
  // read's first guess drew Save over it, and a `?save=1` waiting on the
  // address copied it, with no guide and no concepts, before the second
  // answer landed. A change of reader is a change of question: the answer is
  // forgotten in the same render, before the effect below asks again. The
  // cards stay; they are the same cards either way. `loadError` is not here
  // because the effect clears it before anything is painted.
  const [askedAs, setAskedAs] = useState(hinted);
  if (askedAs !== hinted) {
    setAskedAs(hinted);
    setAnswered(false);
    setSignedIn(null);
    setLoading(true);
    setOwnPack(false);
    setSavedId(null);
    setCopyKnown(false);
  }
  /**
   * How many times somebody else opened this link, when the route says.
   *
   * Null is "we were not told", and that is what every deployment says today:
   * the column it comes from has not been created, the route answers without
   * the field, and this stays null and draws nothing. See lib/shared-pack.ts
   * — the feature is inert until one statement is run, and inert here means
   * this page is byte-for-byte the page it was.
   *
   * Only ever set from the owner's own answer, so there is nothing here for a
   * stranger's screen to leak: the route sends the field to the owner alone.
   */
  const [opens, setOpens] = useState<number | null>(null);
  const [savingPack, setSavingPack] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  /**
   * Every way off this page and into an account, carrying the pack with it.
   *
   * The nav's button didn't. It is the most prominent control on the screen —
   * top right, filled, "Sign up free" — sitting above a pack somebody was sent
   * here to read, and it pointed at a bare /auth. A bare /auth lands a new
   * account on /onboarding and then the dashboard (lib/safe-path.ts), so the
   * pack the visitor came for was simply gone, and getting back to it meant
   * finding the link again in whatever chat it arrived in.
   *
   * The two buttons in the panel above the cards had carried the redirect all
   * along, which is exactly what made the nav's version look deliberate. Same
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
  // Appended rather than folded into `backHere` — see SHARE_SIGNUP_TAG for why
  // the mark has to be on /auth's own URL. `&`, not `?`, because `signupPath`
  // always opens its query with `mode=signup`; and after it, not before, so the
  // already-encoded `redirect=` cannot swallow these two.
  const signUpHref = `${signupPath(backHere)}&${SHARE_SIGNUP_TAG}`;
  // The Save panel's two doors, and only those: they are the ones pressed by a
  // reader who asked for this pack. See ./save-intent.ts.
  const saveSignUpHref = `${signupPath(withSaveIntent(backHere))}&${SHARE_SIGNUP_TAG}`;
  const saveLogInHref = signInHref(withSaveIntent(backHere));
  // Written once and drawn in one place under three classes: pressable for a
  // signed-out reader, pressable unless the layout guessed otherwise in the
  // server's HTML, and — unseen — holding their room. See the Save panel.
  const saveDoors = (
    <>
      <Link href={saveSignUpHref} className="btn-glow inline-flex items-center px-4 py-2 text-sm" {...fpText("share.createFreeAccount")}>
        {t("share.createFreeAccount")}
      </Link>
      <Link href={saveLogInHref} className="btn-ghost inline-flex items-center px-4 py-2 text-sm" {...fpText("share.logIn")}>
        {t("share.logIn")}
      </Link>
    </>
  );

  /**
   * `?save=1`, read once from the address this page was opened at and then
   * taken off it. Taken off at once, not after the save — see
   * `withoutSaveIntent` for the forwarded link and the reload it would
   * otherwise save from. The native `replaceState` rather than
   * `router.replace`: the router would fetch this page's server render again
   * to change nothing but the query, and Next keeps its own state in step with
   * the native call (01-app/01-getting-started/04-linking-and-navigating.md).
   */
  const saveIntent = useRef<boolean | null>(null);
  const autoSaveRan = useRef(false);
  // Whether the save now running is the one this page started by itself, for a
  // reader who pressed a door and came back with an account. Read by the save
  // marker and by nothing that decides anything. See ./share-arrival.ts.
  const finishingIntent = useRef(false);
  useEffect(() => {
    if (saveIntent.current !== null) return;
    const { pathname, search, hash } = window.location;
    saveIntent.current = hasSaveIntent(search);
    if (saveIntent.current) window.history.replaceState(null, "", `${pathname}${withoutSaveIntent(search)}${hash}`);
  }, []);

  useEffect(() => {
    // Belt to the `key={share_id}` on the page that renders this: with the key,
    // a second share link remounts and this effect never re-runs with a changed
    // id; without it, the first link's request can land after the second's and
    // put one pack's cards under the other's heading. The key is one line in
    // another file, and this is three here. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    //
    // Nothing is asked before storage has answered: the server render and the
    // hydration that has to match it. The next render knows.
    if (hinted === null) return;
    let alive = true;
    async function load() {
      setLoadError(false);
      try {
        // Packs are owner-only under RLS, so shared reads go through the API,
        // which returns the cards to anyone holding the link. The session
        // still goes along when there is one: it is how the route knows who is
        // reading. When storage holds none there is nothing to send, and the
        // auth SDK — the largest script this page can load — is not fetched to
        // find that out a second time.
        let headers: Record<string, string> = {};
        if (hinted) {
          const { getAuthHeaders } = await loadSupabase();
          headers = await getAuthHeaders();
          if (!alive) return;
          // A first guess, from the same session read that decides what we
          // send. The answer below corrects it from what the route actually
          // decided — a token can be present and expired, and the route is the
          // only thing that knows.
          setSignedIn(Boolean(headers.Authorization));
        }
        // Encoded — see `backHere` above for what the raw spelling asks for.
        const res = await fetchWithDeadline(`/api/share/${encodeURIComponent(share_id)}`, { headers, signal: leaveSignal() });
        const r = await readApi<{ pack?: Pack; owner?: unknown; signedIn?: unknown; opens?: unknown }>(res);
        if (!alive) return;
        if (r.ok && r.data.pack) {
          const p = r.data.pack;
          // `!== false`, not `=== true`: the route says `false` for a reader it
          // could not verify, and a body without the field is an older
          // deployment, which only ever sent the pack to a verified reader.
          // A reader wrongly shown Save lands on the sign-in push in
          // `runSavePack`; one wrongly shown the sign-up buttons is offered
          // an account they already have.
          setSignedIn(r.data.signedIn !== false);
          // `=== true`, not truthiness: the panel this decides claims the
          // reader already owns the pack, and the only value allowed to make
          // that claim is the route saying so. A body without the field — an
          // older deployment answering a newly-loaded page — falls to false
          // and the reader gets the Save button, which is where this page has
          // always been. Wrong in the safe direction: an offer of a duplicate
          // the docblock above already accepts, rather than a screen telling a
          // stranger the pack in front of them is theirs.
          setOwnPack(r.data.owner === true);
          // A number or nothing. `typeof` rather than a truthiness check
          // because the route may answer null — "the column isn't there" — and
          // because a string that happens to be a numeral is not a count.
          setOpens(typeof r.data.opens === "number" ? r.data.opens : null);
          // `coerceStoredCards`, the same reader lib/shared-pack.ts counted the
          // deck with on the way out — not `coerceCards`, which is for a pack a
          // model has just written and drops anything it can't salvage. This is
          // somebody's saved pack coming back, and a card with a side cleared is
          // a shape it is allowed to be in: the editor writes it, the owner's own
          // /pack/[id] draws it, and `card_progress` addresses cards by index.
          // Dropping one here closed the gap and moved every card behind it up a
          // place, so the count in the link's own preview said one number, the
          // deck under it was shorter, the owner saying "card 12" meant a
          // different card, and the copy Save puts in their account was missing
          // it. So every slot is kept here, a removed card's included (a slot
          // the owner emptied in place, `isRemoved` in lib/pack-edit.ts). What
          // is done with the deck afterwards is lib/shared-deck.ts: a removed
          // card is not drawn, not counted and not copied, which is what the
          // owner's own screen does with it, and a card with one side cleared
          // is still all three.
          setPack({ ...p, flashcards: coerceStoredCards(p.flashcards) });
          setAnswered(true);
        }
        // 404 is the only failure that really means "no such pack". Everything
        // else — 5xx, an HTML gateway error, an unparseable 200 — is us. That
        // includes a 401: nothing this route sends any more is one, so a 401
        // is something between here and it, not an answer about the pack.
        else if (!r.ok && r.status !== 404) setLoadError(true);
        // The narrower case the server page could not see: unshared between
        // its read and this one. The cards it drew go, and the page says so.
        else setPack(null);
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
  }, [share_id, leaveSignal, hinted]);

  /**
   * The arrival, counted: one `page_view` per pack per tab, labelled with who
   * the route said was reading. This is the denominator of the share loop, and
   * until it existed the page wrote no row the table would keep.
   *
   * Not `useFunnelOnce`, which /invite uses for the same job: its latch is a
   * ref, so a reload is a second arrival, and so is Back from the saved copy.
   * `claimShareMark` is the latch here; the ref in front of it only holds a
   * browser with no storage to one row per mount. The rest is that hook's
   * rule, kept: nothing is claimed while consent is unanswered, because
   * `track` writes nothing then and a claim spent on a call that did nothing
   * loses the visitor who goes on to say yes — hence the subscription, which
   * is what re-runs the effect when they do.
   *
   * `locale` and the label, and nothing else. No share id, no pack id, no
   * owner: `path` is filled in as `/share/*` by lib/funnel.ts, and the label is
   * one of three words.
   */
  const arrival = shareArrival({ loading, loadError, answered, signedIn, ownPack });
  const arrivalSent = useRef(false);
  const [consentAnswers, setConsentAnswers] = useState(0);
  useEffect(() => onConsentChange(() => setConsentAnswers((n) => n + 1)), []);
  useEffect(() => {
    if (arrival === null || arrivalSent.current) return;
    if (readConsent() !== "granted") return;
    arrivalSent.current = true;
    if (!claimShareMark(() => window.sessionStorage, "arrival", share_id)) return;
    track("page_view", { locale, refusalCode: arrival });
  }, [arrival, consentAnswers, locale, share_id]);

  /**
   * Take a copy. This is the whole point of the page.
   *
   * The copy carries the whole pack: title, cards, study guide and key
   * concepts. It used to carry only the cards, on the grounds that the link
   * shows nothing else. But the sharer shared a pack, not a deck, and the copy
   * is headed straight for /pack/[id], where an empty guide is a pack that
   * looks half-generated next to the one the classmate is studying from. The
   * route sends the guide and concepts only to a reader it verified, because
   * this is the only thing that reads them and it needs an account anyway.
   * `coerceSteps`/`coerceConcepts` again on the way into the insert: a body
   * from an older deployment has neither field, and that copy is still a
   * pack, with the empty guide the page always gave it.
   *
   * One copy per link per account, as far as this browser can tell. The save
   * leaves for the copy at once, so "the button turns into a link" was never
   * seen: Back, or the link opened again from the chat, was a new mount with
   * Save on it and a second pack behind it. So the copy's id is written down
   * where the insert lands (`rememberCopy`) and read back on the way in (the
   * effect under `savePack`). No column says where a pack came from, so
   * another browser, or this one with its storage cleared or refused, still
   * offers Save and a second press there still makes a second pack.
   */
  async function runSavePack() {
    if (!pack) return;
    setSaveError(null);
    setSavingPack(true);
    try {
      const { supabase } = await loadSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) {
        // Read for long enough and the session can lapse underneath them.
        // Back here afterwards, not to the dashboard — they came for this pack,
        // and with the save they pressed still asked for: the same log-in door
        // the panel offers a signed-out reader, so signing back in finishes it
        // (`wantsAutoSave`, once — `claimAutoSave`). The bare address brought
        // them back to a Save button to press a second time.
        // No `mode=signup`: they pressed Save, not a door, and a lapsed session
        // is evidence of an account, not of wanting a new one.
        router.push(saveLogInHref);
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
          study_guide: coerceSteps(pack.studyGuide),
          key_concepts: coerceConcepts(pack.keyConcepts),
          // Less the removed cards: a new pack has no ratings to keep in
          // place, and an empty box is not something to hand a stranger.
          flashcards: copiedCards(pack.flashcards),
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
      // Written down before anything can leave the page: Back from the copy,
      // and the link reopened from the chat, find it. The pressed save and the
      // one a door asked for both come through here.
      rememberCopy(() => window.localStorage, share_id, userId, data.id);
      // After the row exists, never before: a copy is the loop closing, and a
      // press that failed is not one. The sharer's side is `share_created`.
      track("share_saved", { userId });
      // The same fact under a name the live table admits: `share_saved` is
      // not in its check constraint, so the line above is a row the route
      // drops until that is widened, and this is the one that is kept. Once
      // per pack per tab, like the arrival it is divided by — Back to this
      // page and a second press makes a second copy, not a second reader.
      // The reader's own account id and no other: not the copy's, not the
      // pack's, not the link's.
      if (readConsent() === "granted" && claimShareMark(() => window.sessionStorage, "saved", share_id)) {
        track("page_view", { locale, userId, refusalCode: shareSavedLabel(finishingIntent.current) });
      }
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

  // The save the reader asked for before they had an account, run once the
  // route has said who they are. See `wantsAutoSave` for every condition, and
  // `claimAutoSave` for the one that outlives this mount: the intent is still
  // in the tab's history on /auth's entry, and Back replays it.
  useEffect(() => {
    // Not before the copy question is answered, and not over a copy: a reader
    // who logged in through a door to save a pack they saved last week is
    // shown the copy they have.
    if (!copyKnown || savedId !== null) return;
    if (!wantsAutoSave({ intent: saveIntent.current === true, answered, signedIn, ownPack, ran: autoSaveRan.current })) return;
    autoSaveRan.current = true;
    if (!claimAutoSave(() => window.sessionStorage, share_id)) return;
    finishingIntent.current = true;
    void savePack();
  }, [answered, signedIn, ownPack, savePack, share_id, copyKnown, savedId]);

  /**
   * Whether this account already has its copy of this link.
   *
   * Asked beside the route's read rather than after it, so the answer is
   * usually in hand before the panel has anything to draw: who is reading is
   * the stored session, and what is asked for is that account's own row. The
   * route's answer still decides who sees the result — the panel draws it only
   * for a verified reader who is not the owner.
   *
   * Storage is a hint, so `packs` is asked whether the row is still there: one
   * row, by id and owner. "No row" is the student having deleted the copy, and
   * only that forgets it; a failed read forgets nothing and offers Save, as
   * does an answer that has not come in `COPY_CHECK_MS`. A late yes still
   * turns Save into the link.
   */
  useEffect(() => {
    if (hinted !== true) return;
    let alive = true;
    const settle = () => { if (alive) setCopyKnown(true); };
    const giveUp = window.setTimeout(settle, COPY_CHECK_MS);
    async function recall() {
      const { supabase } = await loadSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      const remembered = recallCopy(() => window.localStorage, share_id, userId);
      if (!userId || remembered === null) return;
      const { data, error } = await supabase
        .from("packs")
        .select("id")
        .eq("id", remembered)
        .eq("user_id", userId)
        .maybeSingle();
      if (!alive) return;
      if (error) console.error("[share] couldn't check for a saved copy:", error);
      const said = copyAnswer({ failed: Boolean(error), found: Boolean(data) });
      if (said === "mine") setSavedId((mine) => mine ?? remembered);
      // Only the note that was asked about: a slow "gone" can land after Save
      // was pressed, and by then the note names the copy that press made.
      else if (said === "gone" && recallCopy(() => window.localStorage, share_id, userId) === remembered) {
        forgetCopy(() => window.localStorage, share_id, userId);
      }
    }
    recall()
      .catch((e) => console.error("[share] couldn't check for a saved copy:", e))
      .finally(() => {
        window.clearTimeout(giveUp);
        settle();
      });
    return () => {
      alive = false;
      window.clearTimeout(giveUp);
    };
  }, [hinted, share_id]);

  /**
   * Forward this pack, in whatever way the device in this reader's hand has.
   *
   * This is the one screen a new person actually lands on, and it was the one
   * screen with no way to pass on what it shows: a Copy button, which is the
   * desktop gesture. Three quarters of this app's traffic is a phone, and most
   * of that is inside Instagram's webview, where a copied URL has to be pasted
   * into an app the reader then has to go and find. The sheet is one tap to the
   * group chat. `sharePack` in app/pack/[id]/page.tsx has had it for rounds;
   * the capability was in the codebase and simply never reached here.
   *
   * The sheet where there is one, the clipboard where there isn't — which is
   * desktop, and also some of the in-app browsers. A cancelled sheet counts as
   * handled: they saw the list of apps and chose none, and answering that by
   * shoving the link into their clipboard and claiming "Copied!" would be the
   * app talking over them. Every other throw falls through to the copy, which
   * is what the press was for.
   *
   * `window.location.href` and not a rebuilt path, unchanged from before: this
   * page's URL is the share link, and the reader is forwarding the thing they
   * are looking at. Nothing is appended to it — a mark on a link a classmate
   * passes on by hand would credit this page for an arrival it did not cause,
   * and the reader's own chat app is not a campaign.
   *
   * `copied` is untouched on the sheet path, so the label stays "Share" and a
   * dismissed sheet leaves the button exactly as it was.
   *
   * The URL is in the address bar either way, so a failed copy costs the
   * student a keystroke. Telling them it worked when it didn't costs them the
   * share — they paste something else into the chat and never find out.
   */
  // One name for the pack, read by the heading and by the sheet. The button
  // below is not drawn while `pack` is null, so the fallback is only ever what
  // the heading would have shown.
  const packTitle = packName(pack?.title, t("upload.untitledPack"));
  // The heading's first-paint mark, only when the heading is ours: a pack's
  // own name is its owner's, and not the script's to rewrite.
  const headingMark = displayText(pack?.title) === null ? fpText("upload.untitledPack") : {};

  async function shareLink() {
    const url = window.location.href;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: packTitle, url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    reportCopy(copyTimer, setCopied, (await copyText(url)) ? "ok" : "failed");
  }

  // The server's HTML is English, and ./layout.tsx's script has written the
  // reader's language into every element marked `fpText` before this code
  // arrived. Once the page's language is known, that goes back to English if
  // English is what the page turned out to be in — a reader whose dictionary
  // never arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);

  const doors = doorSlot({ hinted, signedIn, answered });
  // Where "make my own" and the logo go. The signed-out destination in the
  // server's HTML too: it is the right one for nearly everyone who opens a
  // share link, and the label is the same either way, so the one reader it is
  // wrong for sees nothing change when hydration corrects it. /upload in that
  // HTML sent a friend who pressed it early to a sign-in form.
  const outExits = hinted === null || signedIn === false;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      {/* 16 px at the sides on a phone, and 12 px inside the button below
          360: at 320 "Kostenlos registrieren" was 16 px wider than the room
          beside the mark, so it broke in two, the bar grew 8 px and the
          wordmark left it. */}
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6 sm:px-6">
        {/* The demo for a reader with no account, like the closing panel:
            the homepage in front of them is a pitch, /try is the product.
            Tagged like the closing panel too — the same destination reached by
            the same reader for the same reason, and an untagged copy of it
            would quietly split the one number this loop is judged on in two. */}
        <Link href={outExits ? SIGNED_OUT_CTA : "/"} className="relative tap flex min-w-[40px] shrink-[99] items-center">
          <span className="flex h-[40px] min-w-0 flex-wrap items-center gap-x-2 overflow-hidden">
            <NavLogo size={40} />
            <span className="whitespace-nowrap text-xl font-semibold tracking-tight">Stydra</span>
          </span>
        </Link>
        {/* In the server's HTML as the signed-out button, hidden only where
            the layout's script guessed a signed-in reader — so a friend can
            press it at first paint and an owner never sees it. After that it
            is drawn once somebody is known to be reading. Hidden, it is also
            out of the row: the script writes the reader's language into it,
            and at 320 px Sinhala in the fallback font is two lines, which made
            the nav 12 px taller for a signed-in reader until hydration took
            the button away and the page jumped up. */}
        {(hinted === null || signedIn !== null) && (
          <Link href={signedIn ? "/dashboard" : signUpHref} className={`btn-glow inline-flex items-center px-4 py-2 text-sm max-[359px]:px-3 ${hinted === null ? GUESS_HIDDEN : ""} ${hinted === null ? GUESS_OUT_OF_ROW : ""}`}
            {...(signedIn ? {} : fpText("share.signUpFree"))}>
            {signedIn ? t("share.myDashboard") : t("share.signUpFree")}
          </Link>
        )}
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading && !pack && <p className="text-sm" style={{ color: S.muted }} {...fpText("share.loadingPack")}>{t("share.loadingPack")}</p>}

        {!loading && !pack && loadError && (
          <div className="text-center mt-16">
            <p className="mx-auto max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("share.loadError")}</p>
            <button onClick={() => window.location.reload()}
              className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm">
              {t("common.retry")}
            </button>
          </div>
        )}

        {/* The server page answers an id nobody minted with a real 404, so
            this is the narrower case: a pack deleted between that read and
            this one. */}
        {!loading && !pack && !loadError && (
          <div className="text-center mt-16">
            <p className="mx-auto max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("share.notFound")}</p>
            <Link href="/" className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm">
              {t("share.goToStydra")}
            </Link>
          </div>
        )}

        {/* From the first paint when the server read the pack, replaced when
            the route answers. */}
        {pack && (
          <>
            {/* On a phone the title has the row to itself and Share sits under
                the count. Side by side, Share and its gap took 85 of a 320 px
                screen's 272 and left the title a 187 px column, which 30 px
                bold type cannot give a 13-letter word: "rearrangement" was cut
                in two and a 92-character course title ran to nine lines, the
                whole first screen. Stacked at 24 px it is six lines with every
                word whole. From `sm` up there is room for both, and the row is
                what it was.

                `wrap-anywhere` stays on the title, and the stacked column needs
                it more than the row did: a column's item is never narrower
                than its longest word unless that word may break anywhere, and
                `min-w-0` does not reach across the axis. With `break-word` in
                its place a 90-letter title with no space in it laid the page
                out 1,192 px wide in a 320 px window. It still only breaks a
                word that does not fit on a line of its own. */}
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                <p className="label mb-1" {...fpText("share.sharedPack")}>{t("share.sharedPack")}</p>
                <h1 className="font-display text-2xl sm:text-4xl font-bold wrap-anywhere" {...headingMark}>{packTitle}</h1>
                <p className="mt-2 text-sm tnum" style={{ color: S.muted }} {...fpText("share.flashcardCount")}>{t("share.flashcardCount", { count: cardsLeft(pack.flashcards) })}</p>
              </div>
              {/* "Share", not "Copy link", and the same word the pack screen's
                  own share button carries. The press is the sheet wherever
                  there is one; where there isn't it copies, and the label
                  changes to "Copied!" to say so — which is the right order to
                  learn it in. A label naming the clipboard on a phone would
                  describe the one thing the press no longer does there. */}
              <button onClick={() => void shareLink()} className="btn-ghost px-4 py-2 text-sm shrink-0"
                {...(copied === "idle" ? fpText("pack.share") : {})}>
                {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("pack.share")}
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
                they have been studying. Its `card_progress` is empty, and
                nothing on either screen afterwards says which of the two
                identical titles in their library is the real one.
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
              <div className="mt-6 rounded-xl p-4"
                style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium" style={{ color: S.text }}>{t("invite.ownPack")}</p>
                    {/* The only thing this page has ever told the person who
                        sent the link. A pack pasted into a group chat pays its
                        sender nothing back — Save makes the reader a fork, so
                        the original never moves — and a loop whose only signal
                        is silence is not a loop.

                        Drawn from one onwards, not from zero. The owner
                        reaches this panel by opening their own link, which is
                        what you do the second after you paste it, and a zero
                        read then means "nobody has had the chance yet" rather
                        than "nobody came". Null means we were not told at all;
                        both draw nothing, which is this page as it stands. */}
                    {opens !== null && opens > 0 && (
                      <p className="mt-1 text-xs" style={{ color: S.prose }}>
                        {t("share.linkOpens", { count: opens })}
                      </p>
                    )}
                  </div>
                  {/* The original, by its own id — the point of the panel is
                      that there is nothing here to create. */}
                  <Link href={`/pack/${pack.id}`} className="btn-glow inline-flex items-center px-4 py-2 text-sm shrink-0">
                    {t("invite.openPack")}
                  </Link>
                </div>
              </div>
            ) : (
            <div className="mt-6 rounded-xl p-4"
              style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm leading-relaxed" style={{ color: S.prose }} {...fpText("share.saveIntro")}>
                  {t("share.saveIntro")}
                </p>
                {/* A copy is a row in somebody's library, so a reader with no
                    account is offered the account first. Both doors come back
                    here with the save asked for, and the page runs it
                    (`wantsAutoSave`).

                    One box for the doors in every state they are drawn in, so
                    hydration and the route's answer change a class and never
                    the tree — the links a reader may already be pressing are
                    the same two elements throughout. See ./first-paint.ts for
                    the states.

                    The room is the reason the box exists before anyone can
                    press it. The doors are the widest thing this slot ever
                    holds, and on a phone they wrap onto a line of their own
                    under the sentence: leaving the slot empty until the route
                    answered meant they arrived eight seconds into a page the
                    reader was already using and pushed every card down under
                    their thumb. `invisible` keeps the box and drops them from
                    the tab order and the accessibility tree; the guess class
                    does the same, and only where the layout's script said
                    "signed in". A failed load for a reader who may be signed
                    in puts its retry in the same cell, on top. A signed-out
                    reader is shown no failure: the cards in front of them are
                    the server's and the doors need nothing the route sends.

                    `shrink-0` holds that room; `max-w-full` caps it at the
                    row. Without the cap the slot is as wide as both doors side
                    by side whatever the screen, so the doors' own flex-wrap
                    never wraps: "Anmelden" ended at 418 px on a 320, 360 or 390 px
                    phone, "Se connecter" at 411 on a 390 px iPhone, and the
                    page scrolled sideways under a half-cut "Log in".

                    The unseen room is one line, though, wrapped or not: the
                    reader it is held for is most likely signed in, and what
                    replaces it is Save, one line high. Wrapped, the held room
                    was two (78-94 px against Save's 35), and every card jumped
                    up 43-59 px when the route verified a reader in de, fr or
                    es on a phone. So wherever the doors are not shown they
                    stay side by side at their full size and the room clips
                    them (`HELD_ONE_LINE`); shown, they wrap. A stored token the
                    route turns down grows the room by the second line, the
                    rarer reader paying for the common one. */}
                {doors !== "save" ? (
                  <div className="grid max-w-full shrink-0">
                    <div aria-hidden={doors === "held" ? "true" : undefined}
                      className={`col-start-1 row-start-1 flex gap-2 ${doorRowClass(doors)} ${doorSlotClass(doors)}`}>
                      {saveDoors}
                    </div>
                    {doors === "held" && loadError ? (
                      <button onClick={() => window.location.reload()}
                        className="btn-ghost col-start-1 row-start-1 place-self-start px-4 py-2 text-sm">
                        {t("common.retry")}
                      </button>
                    ) : null}
                  </div>
                ) : savedId === null ? (
                  // Unseen, and holding Save's room, until the page knows this
                  // account has no copy of the link already (`copyKnown`).
                  <button onClick={() => void savePack()} disabled={savingPack || !copyKnown}
                    className={`btn-glow px-4 py-2 text-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-60 ${copyKnown ? "" : "invisible"}`}>
                    {savingPack ? t("common.saving") : t("share.saveToMyPacks")}
                  </button>
                ) : (
                  <Link href={`/pack/${savedId}`} className="btn-glow inline-flex items-center px-4 py-2 text-sm shrink-0">
                    {t("share.openMyCopy")}
                  </Link>
                )}
              </div>
              {doors === "held" && loadError && (
                <p role="alert" className="mt-3 text-sm" style={{ color: S.prose }}>
                  {t("share.loadError")}
                </p>
              )}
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
              {/* The key is the index the card is stored at, so a removed
                  card in front of it does not change which card this is. */}
              {drawnCards(pack.flashcards).map(({ card, index }) => (
                <FlashcardItem key={index} question={card.question} answer={card.answer} />
              ))}
            </div>

            {/* Closing conversion CTA — the reader just got value from someone
                else's notes; offer them the same for their own material. */}
            <div className="panel mt-10 p-6 text-center sm:p-8">
              <p className="font-display text-lg font-bold" style={{ color: S.text }} {...fpText("share.ctaTitle")}>
                {t("share.ctaTitle")}
              </p>
              <p className="mx-auto mt-2 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }} {...fpText("share.ctaBody")}>
                {t("share.ctaBody")}
              </p>
              {/* Two destinations for one promise. A reader with an account
                  goes to /upload, their own. One without goes to the demo,
                  which makes the pack before it asks for anything: /upload
                  would bounce them to a sign-in form, and "free" followed by
                  a form is the promise broken on the first screen. */}
              {outExits ? (
                <Link href={SIGNED_OUT_CTA} className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm" {...fpText("share.ctaButton")}>
                  {t("share.ctaButton")}
                </Link>
              ) : (
                <Link href="/upload" className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm" {...fpText("share.ctaButton")}>
                  {t("share.ctaButton")}
                </Link>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}