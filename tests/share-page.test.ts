/**
 * A shared pack is readable at first paint, and Save finishes itself after
 * the reader makes an account.
 *
 * Before this, /share/[id] answered with a spinner. The server page had already
 * read the pack (for the 404 and the preview) and threw it away; the browser
 * then downloaded lib/supabase, asked /api/share for the same row, and only
 * then drew a card. Measured on Slow 4G that was about ten seconds of "Loading
 * pack…" on the page a classmate's link opens. And a signed-out reader who
 * pressed Save was sent through /auth and back to the same Save button, which
 * they then had to find and press a second time.
 *
 * What this file holds:
 *
 *  - The page hands the view the title and the cards, spelled field by field,
 *    and nothing else: that HTML is readable by anyone holding the link, so no
 *    pack id, owner, guide or concepts.
 *  - The view draws that pack from its first render — checked by rendering it.
 *  - SharePackView does not import lib/supabase statically.
 *  - The rule for finishing the save (`wantsAutoSave`), as a truth table, and
 *    the helpers that carry `?save=1` there and take it off again.
 *  - Only the Save panel's two doors carry the intent, and a session that
 *    lapsed before the press leaves by the second of them. The nav's sign-up
 *    stays plain.
 *  - The server's HTML is already the page a friend with no account uses: both
 *    doors, the nav's sign-up and the way to the demo, pressable, and hidden
 *    only under `html[data-auth=in]` (./first-paint.ts).
 *  - The page runs the save once: the guard is set before the call, and the
 *    intent comes off the address as soon as it is read.
 *  - The arrival and the save are counted, once per pack per tab, as
 *    `page_view` rows the live table keeps (`shareArrival`, `claimShareMark`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { withoutComments } from "./strip-comments";
import { signupPath } from "../lib/auth-intent";
import { signInHref } from "../lib/safe-path";
import {
  SAVE_INTENT_PARAM,
  claimAutoSave,
  hasSaveIntent,
  wantsAutoSave,
  withSaveIntent,
  withoutSaveIntent,
} from "../app/share/[share_id]/save-intent";
import { claimShareMark, shareArrival, shareSavedLabel } from "../app/share/[share_id]/share-arrival";
import { GUESS_HIDDEN, doorSlot, doorSlotClass } from "../app/share/[share_id]/first-paint";

const DIR = join(__dirname, "..", "app", "share", "[share_id]");
const pageSource = withoutComments(readFileSync(join(DIR, "page.tsx"), "utf8"));
const viewSource = withoutComments(readFileSync(join(DIR, "SharePackView.tsx"), "utf8"));

/** The text of the object literal assigned to `initialPack` in page.tsx. */
function initialPackLiteral(): string {
  const start = pageSource.indexOf("const initialPack");
  assert.ok(start >= 0, "page.tsx builds an initialPack for the view");
  const end = pageSource.indexOf(";", start);
  return pageSource.slice(start, end);
}

test("the page passes the view the pack it already read", () => {
  assert.match(pageSource, /<SharePackView\s+key=\{share_id\}\s+share_id=\{share_id\}\s+initialPack=\{initialPack\}\s*\/>/,
    "keyed on the share id as before, with the server's pack");
  assert.match(pageSource, /if \(share\.status === "missing"\) notFound\(\);/, "a dead link is still a 404");
  const literal = initialPackLiteral();
  assert.match(literal, /share\.status === "ok"/, "only a pack that was read");
  assert.match(literal, /:\s*null\s*$/, "and nothing otherwise, so the view loads as it always has");
});

test("the HTML carries the title and the cards and nothing else", () => {
  const literal = initialPackLiteral();
  const objects = literal.match(/\{[^{}]*\}/g) ?? [];
  assert.equal(objects.length, 1, `one object literal, spelled out: ${literal}`);
  const keys = objects[0]
    .slice(1, -1)
    .split(",")
    .map((part) => part.split(":")[0].trim())
    .filter(Boolean);
  assert.deepEqual(keys, ["title", "flashcards"], "exactly the two fields");
  assert.doesNotMatch(literal, /\.\.\./, "no spread: a spread is every field the reader grows");
  for (const leak of ["id", "user_id", "userId", "ownerId", "owner", "studyGuide", "keyConcepts", "study_guide", "key_concepts"]) {
    assert.doesNotMatch(objects[0], new RegExp(`\\b${leak}\\b`), `${leak} is not in the first-paint pack`);
  }
  assert.match(literal, /coerceStoredCards\(share\.pack\.flashcards\)/, "cards in the two-field card shape");
});

test("the view types its first-paint pack as the same two fields", () => {
  assert.match(viewSource, /export type InitialPack = \{ title: string; flashcards: Flashcard\[\] \};/);
  assert.match(viewSource, /const \[pack, setPack\] = useState<.*>\(initialPack\);/, "the pack state starts at the server's pack");
});

test("SharePackView has no static import of lib/supabase", () => {
  assert.doesNotMatch(viewSource, /^\s*import[^;]*from\s+["']@\/lib\/supabase["']/m,
    "a static import puts the Supabase client in the chunk the first card waits for");
  assert.match(viewSource, /import\(\s*["']@\/lib\/supabase["']\s*\)/, "loaded when it is needed");
});

test("the pack is drawn without waiting for the route, and the spinner only when there is none", () => {
  assert.match(viewSource, /\{pack && \(/);
  assert.doesNotMatch(viewSource, /\{!loading && pack && \(/, "the pack branch no longer waits on `loading`");
  assert.match(viewSource, /\{loading && !pack && /, "no spinner over cards that are already there");
});

test("the server's pack is on the page the first render draws", async () => {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/share/[share_id]/SharePackView")).default as ComponentType<{
    share_id: string;
    initialPack?: { title: string; flashcards: { question: string; answer: string }[] } | null;
  }>;
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  const render = (initialPack: { title: string; flashcards: { question: string; answer: string }[] } | null) =>
    renderToString(
      createElement(AppRouterContext.Provider, { value: router as never },
        createElement(View, { share_id: "abc123def456", initialPack })),
    );
  const html = render({
    title: "Cell biology basics",
    flashcards: [
      { question: "What does the mitochondrion make?", answer: "ATP" },
      { question: "Where is DNA kept?", answer: "The nucleus" },
    ],
  });
  assert.match(html, /Cell biology basics/);
  assert.match(html, /What does the mitochondrion make\?/, "the first card is in the HTML");
  assert.doesNotMatch(html, /share\.loadingPack/, "and no spinner under it");
  assert.doesNotMatch(html, /share\.saveToMyPacks/, "no Save on a reader nobody verified");

  const empty = render(null);
  assert.match(empty, /share\.loadingPack/, "without a server pack the view loads as before");
});

test("a friend with no account can use the server's HTML: both doors, the nav's sign-up and the way to the demo", async () => {
  // This HTML is on screen about two seconds into a slow phone's load, and the
  // script that used to un-hide its doors ran at about ten. So what is checked
  // is that nothing in it waits for a script: the doors are real links in a box
  // no class hides and no aria-hidden skips. The one reader they are wrong for
  // is hidden from them by CSS that reads the layout's own guess — the same
  // literal the invite page draws its doors with.
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/share/[share_id]/SharePackView")).default as ComponentType<{
    share_id: string;
    initialPack?: { title: string; flashcards: { question: string; answer: string }[] } | null;
  }>;
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  const html = renderToString(
    createElement(AppRouterContext.Provider, { value: router as never },
      createElement(View, { share_id: "abc123def456", initialPack: { title: "Cell biology basics", flashcards: [{ question: "Q", answer: "A" }] } })),
  );
  const guess = GUESS_HIDDEN.replace(/&/g, "&amp;");
  assert.equal(GUESS_HIDDEN, "[html[data-auth=in]_&]:invisible", "the class app/layout.tsx's guess drives");
  const classes = (tag: string) => (/ class="([^"]*)"/.exec(tag)?.[1] ?? "").split(" ");
  const href = (tag: string) => (/ href="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&amp;/g, "&");

  // The doors: exactly the pair, once, in a box that hides under the guess and
  // under nothing else.
  const box = /<div([^>]*)>(<a [^>]*save%3D1[^>]*>[^<]*<\/a><a [^>]*save%3D1[^>]*>[^<]*<\/a>)<\/div>/.exec(html);
  assert.ok(box, "the two doors are not side by side in one box in the server's HTML");
  assert.equal(html.match(/save%3D1/g)?.length, 2, "and nowhere else");
  assert.doesNotMatch(box[1], /aria-hidden/, "a screen reader is told to skip the doors");
  assert.ok(!classes(box[1]).includes("invisible"), "the doors are invisible to everyone until a script runs");
  assert.ok(!classes(box[1]).includes("hidden"));
  assert.ok(classes(box[1]).includes(guess), "a signed-in owner sees the doors flash before hydration");
  // Shown, the doors wrap, so on a phone "Log in" goes under "Create free
  // account" instead of off the screen. Hidden under the guess they stay on one
  // line, clipped: the room they hold then is as high as the Save button that
  // replaces it, and wrapped it was 78-94 px against Save's 35 in de, fr and es
  // on a phone, so every card jumped up when the route verified the reader.
  assert.ok(classes(box[1]).includes("flex-wrap"), "the doors run off a phone's screen instead of wrapping");
  for (const one of ["flex-nowrap", "overflow-hidden", "*:shrink-0"])
    assert.ok(classes(box[1]).includes(`[html[data-auth=in]_&amp;]:${one}`), `under the guess the hidden doors wrap onto two lines, and the cards jump when Save replaces them (${one})`);
  assert.deepEqual((box[2].match(/<a [^>]*>/g) ?? []).map(href), [
    "/auth?mode=signup&redirect=%2Fshare%2Fabc123def456%3Fsave%3D1&utm_source=share&utm_medium=pack_signup",
    "/auth?redirect=%2Fshare%2Fabc123def456%3Fsave%3D1",
  ]);
  assert.match(box[2], /share\.createFreeAccount/);
  assert.match(box[2], /share\.logIn/);

  // The nav: the tagged logo, and Sign up — the plain one, with no save asked
  // for — hidden the same way.
  const nav = /<nav[^>]*>(.*?)<\/nav>/.exec(html)?.[1] ?? "";
  const navLinks: string[] = [...(nav.match(/<a [^>]*>/g) ?? [])];
  assert.deepEqual(navLinks.map(href), [
    "/try?utm_source=share&utm_medium=pack",
    "/auth?mode=signup&redirect=%2Fshare%2Fabc123def456&utm_source=share&utm_medium=pack_signup",
  ]);
  assert.match(nav, /share\.signUpFree/);
  assert.doesNotMatch(nav, /share\.myDashboard/);
  assert.ok(classes(navLinks[1]).includes(guess), "a signed-in owner sees Sign up flash before hydration");
  assert.ok(!classes(navLinks[1]).includes("invisible"));
  assert.ok(!classes(navLinks[0]).includes(guess), "the logo is for everyone");

  // The closing button: the demo, which asks for nothing. /upload here sent a
  // friend who pressed it early to a sign-in form.
  assert.doesNotMatch(html, /href="\/upload"/);
  const cta = (html.match(/<a [^>]*>share\.ctaButton<\/a>/g) ?? []).map(href);
  assert.deepEqual(cta, ["/try?utm_source=share&utm_medium=pack"]);
  // Nothing the server cannot know is claimed: no Save, no owner's panel, no
  // failure.
  assert.doesNotMatch(html, /share\.saveToMyPacks|invite\.ownPack|share\.loadError|common\.retry/);
});

test("doorSlot: what stands where Save goes, for every reader", () => {
  // Nobody has asked: the server's HTML, whatever else is true.
  for (const signedIn of [null, false, true]) for (const answered of [false, true])
    assert.equal(doorSlot({ hinted: null, signedIn, answered }), "guess");
  // A signed-out reader has the doors before the route answers and after.
  for (const hinted of [false, true]) for (const answered of [false, true])
    assert.equal(doorSlot({ hinted, signedIn: false, answered }), "open", JSON.stringify({ hinted, answered }));
  // A reader who may be signed in waits on the route — a stored token can be
  // expired, and Save before the answer copies a pack without its guide.
  assert.equal(doorSlot({ hinted: true, signedIn: null, answered: false }), "held");
  assert.equal(doorSlot({ hinted: true, signedIn: true, answered: false }), "held");
  assert.equal(doorSlot({ hinted: true, signedIn: true, answered: true }), "save");
  // A pack on screen and nobody named: the answer to a reader who has since
  // signed in on another tab. It is the anonymous pack — no guide, no concepts
  // — and Save over it copies exactly that.
  assert.equal(doorSlot({ hinted: true, signedIn: null, answered: true }), "held");
  assert.equal(doorSlotClass("guess"), GUESS_HIDDEN);
  assert.equal(doorSlotClass("open"), "");
  assert.equal(doorSlotClass("held"), "invisible");
  assert.equal(doorSlotClass("save"), "");
});

test("the screen reads who is here from storage, and loads the auth SDK only for a session", () => {
  assert.match(viewSource, /const hinted = useSyncExternalStore\(subscribeAuthHint, readerHere, readerBeforeAsking\);/,
    "the server's HTML and the hydration that has to match it say nobody has asked");
  assert.match(viewSource, /function readerHere\(\): boolean \| null \{\s*return authHint\(\) === "in" \|\| addressCarriesSignIn\(\);\s*\}/,
    "a sign-in arriving in the address is read as nobody");
  const load = viewSource.slice(viewSource.indexOf("async function load()"), viewSource.indexOf("load().catch("));
  assert.ok(load.length > 0 && load.length < 6000, "the load moved");
  assert.match(load, /let headers: Record<string, string> = \{\};\s*if \(hinted\) \{\s*const \{ getAuthHeaders \} = await loadSupabase\(\);/,
    "a reader with no session downloads the auth SDK to be told so");
  assert.equal(load.match(/loadSupabase\(\)/g)?.length, 1);
  assert.match(viewSource, /if \(hinted === null\) return;\s*let alive = true;/, "the route is asked before storage has answered");
});

test("wantsAutoSave: only a signed-in reader who asked, on someone else's pack, once", () => {
  const base = { intent: true, answered: true, signedIn: true as boolean | null, ownPack: false, ran: false };
  assert.equal(wantsAutoSave(base), true);
  // Every other combination of the five inputs is a no.
  for (const intent of [true, false])
    for (const answered of [true, false])
      for (const signedIn of [true, false, null] as const)
        for (const ownPack of [true, false])
          for (const ran of [true, false]) {
            const s = { intent, answered, signedIn, ownPack, ran };
            const expected = intent && answered && signedIn === true && !ownPack && !ran;
            assert.equal(wantsAutoSave(s), expected, JSON.stringify(s));
          }
  assert.equal(wantsAutoSave({ ...base, ownPack: true }), false, "never your own pack");
  assert.equal(wantsAutoSave({ ...base, signedIn: false }), false, "never signed out");
  assert.equal(wantsAutoSave({ ...base, signedIn: null }), false, "never on a reader nobody verified");
  assert.equal(wantsAutoSave({ ...base, ran: true }), false, "never twice");
  assert.equal(wantsAutoSave({ ...base, answered: false }), false, "never before the route answers");
  assert.equal(wantsAutoSave({ ...base, intent: false }), false, "never without being asked");
});

test("the save intent goes on the way back and comes off the address", () => {
  assert.equal(SAVE_INTENT_PARAM, "save");
  assert.equal(withSaveIntent("/share/abc"), "/share/abc?save=1");
  assert.equal(withSaveIntent("/share/abc?utm_source=x"), "/share/abc?utm_source=x&save=1");
  assert.equal(hasSaveIntent("?save=1"), true);
  assert.equal(hasSaveIntent("?utm_source=x&save=1"), true);
  assert.equal(hasSaveIntent(""), false);
  assert.equal(hasSaveIntent("?save=0"), false);
  assert.equal(hasSaveIntent("?saved=1"), false);
  assert.equal(withoutSaveIntent("?save=1"), "");
  assert.equal(withoutSaveIntent("?utm_source=x&save=1"), "?utm_source=x");
  assert.equal(withoutSaveIntent("?save=1&utm_source=x"), "?utm_source=x");
  assert.equal(withoutSaveIntent(""), "");

  // Through /auth and back: the redirect the auth page follows keeps it.
  const back = withSaveIntent("/share/abc123def456");
  for (const href of [signupPath(back), signInHref(back)]) {
    const redirect = new URL(href, "https://stydra.xyz").searchParams.get("redirect");
    assert.equal(redirect, "/share/abc123def456?save=1", href);
  }
});

test("only the save panel's two doors carry the intent", () => {
  assert.match(viewSource, /const saveSignUpHref = `\$\{signupPath\(withSaveIntent\(backHere\)\)\}&\$\{SHARE_SIGNUP_TAG\}`;/);
  assert.match(viewSource, /const saveLogInHref = signInHref\(withSaveIntent\(backHere\)\);/);
  assert.match(viewSource, /const signUpHref = `\$\{signupPath\(backHere\)\}&\$\{SHARE_SIGNUP_TAG\}`;/, "the nav's is plain");
  assert.equal(viewSource.match(/withSaveIntent\(/g)?.length, 2, "two uses, both in the panel's pair");
  assert.match(viewSource, /href=\{signedIn \? "\/dashboard" : signUpHref\}/, "the nav's sign-up asks for nothing");
  // A session that lapsed between the route's answer and the press leaves by
  // the panel's log-in door, so the save is finished on the way back. It was a
  // bare `logInHref`, which came back to a Save button to press again.
  assert.match(viewSource, /router\.push\(saveLogInHref\)/, "a lapsed session is sent to sign in without the save it pressed");
  assert.doesNotMatch(viewSource, /\blogInHref\b/, "a way to /auth that forgets the save is back");
  assert.equal(viewSource.match(/href=\{saveSignUpHref\}/g)?.length, 1);
  assert.equal(viewSource.match(/href=\{saveLogInHref\}/g)?.length, 1);
});

test("the page runs the save once, and takes the intent off the address when it reads it", () => {
  const effect = viewSource.slice(viewSource.indexOf("wantsAutoSave({"));
  const guard = effect.indexOf("autoSaveRan.current = true");
  const call = effect.indexOf("savePack()");
  assert.ok(guard > 0 && call > guard, "the guard is set before the save starts");
  assert.match(effect, /intent: saveIntent\.current === true/);
  assert.match(effect, /ran: autoSaveRan\.current/);
  assert.ok(
    viewSource.indexOf("const savePack = useSingleFlight(runSavePack)") < viewSource.indexOf("wantsAutoSave({"),
    "the effect calls the single-flight save, declared above it",
  );
  // …and once per tab, not once per mount: Back from the copy lands on /auth's
  // history entry, which still names `?save=1` as the way back, and /auth
  // forwards a signed-in reader there. The claim is taken after the rule says
  // yes (a signed-out arrival must not spend it) and before the save.
  const claim = effect.indexOf("if (!claimAutoSave(() => window.sessionStorage, share_id)) return;");
  assert.ok(claim > guard && call > claim, "the tab's claim sits between the guard and the save");
  // …and when the page learns whether this account already has its copy of the
  // link, which the save waits for (tests/shared-pack-save.test.ts).
  assert.match(effect, /\}, \[answered, signedIn, ownPack, savePack, share_id, copyKnown, savedId\]\);/, "the effect runs again when the route answers");
  assert.match(viewSource, /saveIntent\.current = hasSaveIntent\(search\);/);
  assert.match(viewSource, /window\.history\.replaceState\(null, "", `\$\{pathname\}\$\{withoutSaveIntent\(search\)\}\$\{hash\}`\)/,
    "stripped at once, so a reload or a forwarded link does not save again");
});

test("claimAutoSave: one save per pack per tab, and none where the tab cannot remember", () => {
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
  assert.equal(claimAutoSave(() => store, "abc123def456"), true, "the first arrival");
  assert.equal(claimAutoSave(() => store, "abc123def456"), false, "Back, Back: the same pack in the same tab");
  assert.equal(claimAutoSave(() => store, "zzz999zzz999"), true, "another pack is another claim");
  assert.equal(claimAutoSave(() => store, "zzz999zzz999"), false);
  assert.equal([...map.keys()].every((k) => k.startsWith("stydra:")), true, "under the app's own prefix");

  // Fails closed. A page that cannot record the save cannot know it is the
  // first, and the Save button is still there to press.
  assert.equal(claimAutoSave(() => { throw new Error("SecurityError"); }, "abc"), false, "storage blocked");
  assert.equal(claimAutoSave(() => ({ getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } }), "abc"), false, "storage full");
  assert.equal(claimAutoSave(() => ({ getItem: () => null, setItem: () => {} }), "abc"), false, "storage that forgets");
});

// ── The arrival and the save, counted (./share-arrival.ts) ─────────────────

test("shareArrival: a label only once the route has said who is reading, and never the owner", () => {
  const base = { loading: false, loadError: false, answered: true, signedIn: false as boolean | null, ownPack: false };
  assert.equal(shareArrival(base), "share_anon", "a stranger with the link");
  assert.equal(shareArrival({ ...base, signedIn: true }), "share_reader", "a student with an account, on someone else's pack");
  assert.equal(shareArrival({ ...base, signedIn: true, ownPack: true }), null, "the owner checking their own link is not an arrival");
  assert.equal(shareArrival({ ...base, answered: false }), "share_gone", "the route said 404: unshared or deleted");

  // The first guess at `signedIn` is a stored token, which can be expired.
  // Nothing is said until the route has answered.
  for (const signedIn of [true, false, null]) {
    assert.equal(shareArrival({ ...base, loading: true, answered: false, signedIn }), null, `still loading, signedIn ${signedIn}`);
    assert.equal(shareArrival({ ...base, loading: true, answered: true, signedIn }), null, `still loading, answered, signedIn ${signedIn}`);
    // A failure of ours is not a verdict about the link, and a reload may answer.
    assert.equal(shareArrival({ ...base, answered: false, loadError: true, signedIn }), null, `our 503 filed as a dead link, signedIn ${signedIn}`);
  }
  assert.equal(shareArrival({ ...base, signedIn: null }), null, "answered without a reader is no label, not a guess");

  // Every label there is, over every state there is: three words and null.
  const seen = new Set<string | null>();
  for (const loading of [true, false]) for (const loadError of [true, false]) for (const answered of [true, false])
    for (const signedIn of [true, false, null]) for (const ownPack of [true, false])
      seen.add(shareArrival({ loading, loadError, answered, signedIn, ownPack }));
  assert.deepEqual([...seen].map(String).sort(), ["null", "share_anon", "share_gone", "share_reader"]);

  assert.equal(shareSavedLabel(false), "share_saved", "the reader's own press");
  assert.equal(shareSavedLabel(true), "share_saved_after_signup", "the save the page finished after /auth");
});

test("claimShareMark: one arrival and one save per pack per tab, and still counted where the tab cannot remember", () => {
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
  assert.equal(claimShareMark(() => store, "arrival", "abc123def456"), true, "the first open");
  assert.equal(claimShareMark(() => store, "arrival", "abc123def456"), false, "a reload, or Back from the copy");
  assert.equal(claimShareMark(() => store, "saved", "abc123def456"), true, "the save is its own claim, not the arrival's");
  assert.equal(claimShareMark(() => store, "saved", "abc123def456"), false, "Back and a second press is a second copy, not a second reader");
  assert.equal(claimShareMark(() => store, "arrival", "zzz999zzz999"), true, "another pack is another arrival");
  assert.equal([...map.keys()].every((k) => k.startsWith("stydra:share-")), true, "under the app's own prefix");

  // Neither spends the automatic save's claim: a counted arrival must not
  // stop the save the reader asked for.
  assert.equal(claimAutoSave(() => store, "abc123def456"), true, "the save still runs after the arrival was counted");
  assert.equal(claimAutoSave(() => store, "new000new000"), true);
  assert.equal(claimShareMark(() => store, "arrival", "new000new000"), true, "and a save does not hide the arrival");

  // Fails open, unlike claimAutoSave: a webview with storage refused is still
  // a reader, and the page's own ref holds it to one row per mount.
  assert.equal(claimShareMark(() => { throw new Error("SecurityError"); }, "arrival", "abc"), true, "storage blocked");
  assert.equal(claimShareMark(() => ({ getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } }), "saved", "abc"), true, "storage full");
});

test("the page counts the arrival once per tab, after consent, and the save once it is a row", () => {
  assert.match(viewSource, /const arrival = shareArrival\(\{ loading, loadError, answered, signedIn, ownPack \}\);/,
    "the label is read off the same five facts the screen is drawn from");
  const start = viewSource.indexOf("if (arrival === null || arrivalSent.current) return;");
  assert.ok(start > 0, "nothing is sent before there is a label, or after this mount has sent one");
  const end = viewSource.indexOf("}, [arrival, consentAnswers, locale, share_id]);", start);
  assert.ok(end > start && end - start < 600, "the effect re-runs when the label lands and when consent is answered");
  const effect = viewSource.slice(start, end);
  const consent = effect.indexOf('if (readConsent() !== "granted") return;');
  const latch = effect.indexOf("arrivalSent.current = true;");
  const claim = effect.indexOf('if (!claimShareMark(() => window.sessionStorage, "arrival", share_id)) return;');
  const sent = effect.indexOf('track("page_view", { locale, refusalCode: arrival });');
  assert.ok(consent > 0, "an unanswered visitor's arrival is spent on a call that writes nothing");
  assert.ok(latch > consent, "the mount's latch is set before the send can happen");
  assert.ok(claim > latch, "no claim on the tab: a reload or Back is a second arrival");
  assert.ok(sent > claim, "the row goes out before the tab's claim is taken");
  assert.match(viewSource, /useEffect\(\(\) => onConsentChange\(\(\) => setConsentAnswers\(\(n\) => n \+ 1\)\), \[\]\);/,
    "a visitor who says yes after the pack loaded is never counted");

  // The save marker: after the row exists, under its own claim, and labelled
  // by whether the page ran the save itself.
  const save = viewSource.slice(viewSource.indexOf("async function runSavePack()"), viewSource.indexOf("const savePack = useSingleFlight(runSavePack)"));
  const row = save.indexOf("setSavedId(data.id);");
  const mark = save.indexOf('if (readConsent() === "granted" && claimShareMark(() => window.sessionStorage, "saved", share_id)) {');
  const markSent = save.indexOf('track("page_view", { locale, userId, refusalCode: shareSavedLabel(finishingIntent.current) });');
  const leave = save.indexOf("router.push(`/pack/${data.id}`);");
  assert.ok(row > 0 && mark > row, "a press that failed is counted as a save, or the marker has no claim on the tab");
  assert.ok(markSent > mark, "the marker is sent outside its once-per-tab claim");
  assert.ok(leave > markSent, "sent after the address has stopped being the share page's");
  assert.ok(save.indexOf('track("share_saved", { userId });') > row, "the named event is still fired, for the day the table admits it");

  const auto = viewSource.slice(viewSource.indexOf("wantsAutoSave({"));
  const claimed = auto.indexOf("if (!claimAutoSave(() => window.sessionStorage, share_id)) return;");
  const flagged = auto.indexOf("finishingIntent.current = true;");
  assert.ok(flagged > claimed && auto.indexOf("savePack()") > flagged, "only the save the page starts is filed as after-signup");
  assert.equal(viewSource.match(/finishingIntent\.current = /g)?.length, 1, "something else files a press as after-signup");
});
