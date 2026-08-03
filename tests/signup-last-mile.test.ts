/**
 * The last mile of the signup funnel: /claim and /auth.
 *
 * A stranger who liked the public demo signs up, and /claim is the screen that
 * turns the pack they watched being built into the first thing in their new
 * account. It had three ways to stop dead, and the worst of them fired on a
 * timing every cold first visit is a candidate for:
 *
 *   `t` was an effect dependency. LanguageProvider resolves the locale in its
 *   own effect *after* mount — it awaits a dictionary chunk over the network,
 *   then calls setLocaleState — which gives `t` a new identity, which re-ran
 *   /claim's effect and set its `cancelled` flag. If that landed while the
 *   insert was in flight, the pack was written and the navigation was thrown
 *   away: a brand-new account sat on "Saving your pack…" forever, with its
 *   pack already in the database.
 *
 * The other two: nothing caught a throw from the insert, and the failure path
 * reset `claiming` for a retry that was never wired up.
 *
 * /auth had no signed-in redirect, so every /auth link in the app — the share
 * gate, the demo, the search-intent pages, the expired-reset panel, and
 * /claim's own four-second timeout — dead-ended a reader who already had an
 * account on "Welcome back" and an empty password field.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const CLAIM = "app/claim/page.tsx";
const AUTH = "app/auth/page.tsx";
const INVITE = "app/invite/[token]/page.tsx";

const claim = read(CLAIM);
const auth = read(AUTH);

/** Every hook dependency array in a file, as lists of identifiers. */
function depArrays(source: string): string[][] {
  // The trailing comma is optional: useCallback's array is an argument and is
  // usually written with one, useEffect's is the last argument and isn't.
  return [...withoutComments(source).matchAll(/\},\s*\[([^\]]*)\]\s*,?\s*\)/g)].map((m) =>
    m[1].split(",").map((s) => s.trim()).filter(Boolean),
  );
}

/** The body of /claim's `claim` callback. */
function claimBody(): string {
  const start = claim.indexOf("const claim = useCallback(");
  const end = claim.indexOf("useEffect(() => {");
  assert.ok(start > 0 && end > start, "the claim callback moved");
  return claim.slice(start, end);
}

// ── The bug that stranded a new account on its own first screen ────────────

test("nothing on /claim re-runs because the language settled", () => {
  // The locale is resolved after mount, so anything derived from it changes
  // identity mid-claim. `t` in particular: it is a useCallback keyed on
  // `locale`, so depending on it here means depending on the dictionary
  // fetch finishing.
  const arrays = depArrays(claim);
  assert.ok(arrays.length >= 2, "the hooks moved");
  for (const deps of arrays) {
    assert.ok(!deps.includes("t"), `a hook depends on t again: [${deps.join(", ")}]`);
  }
});

test("the failure is a flag, translated where it is drawn", () => {
  // The mechanism behind the test above: holding a translated *string* in
  // state is what forced `t` into the dependency array in the first place,
  // and it also froze the message in whichever language was loaded first.
  assert.match(claim, /const \[failed, setFailed\] = useState\(false\)/);
  assert.doesNotMatch(withoutComments(claim), /setError\(/, "the message is state again");
  assert.match(claim, /\{t\("growth\.claim\.failed"\)\}/, "the message is not looked up at render");
});

test("a pack that is already saved is never navigated away from", () => {
  // The `cancelled` flag existed to avoid setting state after unmount. What it
  // actually did was drop the router.replace that was the entire point of the
  // screen, on any re-render of the provider above it.
  assert.doesNotMatch(withoutComments(claim), /cancelled/, "a cancel flag can strand the claim again");
});

// ── Nothing here may end in a dead stop ────────────────────────────────────

test("a dropped connection during the insert is caught", () => {
  const body = claimBody();
  assert.match(body, /\}\s*catch\s*\(e\)\s*\{[\s\S]*?setFailed\(true\)/, "a throw leaves the page on Saving…");
  // The latch has to come off with it, or the retry below is dead on arrival.
  assert.match(body, /setFailed\(true\);\s*claiming\.current = false;/);
});

test("the retry saves the pack rather than throwing it away", () => {
  // `claiming.current = false` on the failure path was in the original and
  // nothing ever called it — the only way off the error screen was "build a
  // new pack", which abandons the one they came here with.
  assert.match(claim, /claimedBy\.current/, "the retry has no user to save into");
  assert.match(claim, /\{t\("common\.retry"\)\}/);
  // The handler rather than its exact spelling: what has to hold is that the
  // button re-runs the claim from what the ref kept, not from a fresh session
  // read the error screen has no reason to expect will go better. Its handler
  // sits above its label, so take the block between them.
  const label = claim.indexOf('{t("common.retry")}');
  const retry = claim.slice(claim.lastIndexOf("onClick={", label), label);
  assert.match(retry, /claimedBy\.current/, "the retry button ignores the user it kept");
  assert.match(retry, /void claim\(/, "the retry button does not re-run the claim");
});

test("a failed username lookup does not strand a saved pack", () => {
  const body = claimBody();
  const afterInsert = body.slice(body.indexOf("clearPendingPack();"));
  assert.notEqual(afterInsert.length, 0, "the post-insert half moved");
  assert.match(afterInsert, /try \{[\s\S]*?readProfile[\s\S]*?\} catch/, "readProfile can throw past the navigation");
  // The navigation is outside that try, so it happens either way.
  const nav = afterInsert.indexOf("router.replace(");
  const catchEnd = afterInsert.indexOf("}\n\n");
  assert.ok(nav > catchEnd && catchEnd > 0, "the navigation depends on the profile read succeeding");
});

test("the claim still cannot run twice", () => {
  // Auth events fire more than once during the OAuth exchange, and this
  // inserts a row.
  const body = claimBody();
  assert.match(body, /if \(claiming\.current\) return;\s*claiming\.current = true;/);
});

// ── What the screen says while it works ────────────────────────────────────

test("both states of the first screen of a new account are announced", () => {
  assert.match(claim, /<div role="alert">/, "the failure is silent to a screen reader");
  assert.match(claim, /<div role="status">/, "the wait is silent to a screen reader");
});

test("PostgREST's own words never reach the new account", () => {
  const body = withoutComments(claimBody());
  assert.doesNotMatch(body, /insertError\.message/);
  assert.doesNotMatch(body, /setFailed\(\s*insertError/);
});

test("the claim asks for the id and not the pack it just uploaded", () => {
  assert.match(claimBody(), /\.select\("id"\)/, "the whole row comes back, flashcards included");
});

// ── Nobody is shown a sign-in form for an account they are already in ──────

test("a signed-in visitor is sent on rather than asked to sign in again", () => {
  assert.match(auth, /supabase\.auth\s*\.getUser\(\)/, "/auth never asks who is reading");
  assert.match(
    auth,
    /if \(!cancelled && data\.user\) router\.replace\(redirect \?\? "\/dashboard"\)/,
    "a signed-in reader still lands on the sign-in form",
  );
});

test("/auth asks the same question the route guards ask", () => {
  // getSession reads localStorage; the guards ask the server. A token that is
  // present locally and rejected by the server would make /dashboard bounce
  // to /auth and /auth bounce straight back — forever, with no way left to
  // sign in. This is the one place the two must not disagree.
  const effect = auth.slice(auth.indexOf("useEffect(() => {"), auth.indexOf("}, [router, redirect]);"));
  assert.notEqual(effect.length, 0, "the session effect moved");
  assert.doesNotMatch(effect, /getSession/, "the redirect trusts localStorage over the server");
});

test("the signed-in redirect honours ?redirect= and cannot be pointed off-site", () => {
  // `redirect` is safeInternalPath(searchParams.get("redirect")), vetted once
  // at the top. Reading the raw param here would reopen the hole closed in
  // "Close the open redirect on /auth": an absolute URL would make our own
  // sign-in page hand a signed-in student to somebody else's site.
  const effect = auth.slice(auth.indexOf("useEffect(() => {"), auth.indexOf("}, [router, redirect]);"));
  assert.notEqual(effect.length, 0, "the session effect moved");
  assert.doesNotMatch(effect, /searchParams/, "the effect reads the unvetted parameter");
  assert.match(auth, /const redirect = safeInternalPath\(searchParams\.get\("redirect"\)\)/);
});

test("the sign-in form is not gated behind the session read", () => {
  // Almost everyone who reaches /auth is signed out. Holding the app's most
  // important form back until a session read settles would cost more than the
  // redirect saves, so the check runs alongside the form rather than in front
  // of it — there is no third render state to be stuck in.
  assert.doesNotMatch(auth, /if \(checkingSession\)/);
  assert.doesNotMatch(auth, /useState<"checking"/);
});

test("signing in from an invite comes back to the invite", () => {
  // The two automatic pushes on that page carry ?redirect=; the nav link
  // didn't, so a signed-out visitor who used it signed in and landed on the
  // homepage with the invite they were reading nowhere in sight.
  const invite = read(INVITE);
  const hrefs = invite.match(/href=\{?["`]\/auth[^\n]*/g) ?? [];
  assert.notEqual(hrefs.length, 0, "the sign-in link moved");
  for (const href of hrefs) {
    assert.match(href, /redirect=/, "a sign-in link from the invite page drops the invite");
  }
});
