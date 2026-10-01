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
 * The step before /claim had the mirror of that problem. /try asked nobody
 * anything, and four public pages link to it, so a student who already had an
 * account reached it from search, watched six cards being built, and pressed a
 * button promising the account would keep them. It could not: the stash has no
 * name on it, so lib/pending-pack refuses a pack to an account that existed
 * before the pack did, and /claim answers that refusal by replacing to
 * /upload. An empty upload form, no message, pack gone. The tests below hold
 * the demo to the same question /claim asks — and hold it to the *same value*,
 * read out of the session, rather than to a name that could drift.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";
import { blockEnd, closeParen, pastString } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const CLAIM = "app/claim/page.tsx";
const AUTH = "app/auth/page.tsx";
const INVITE = "app/invite/[token]/InviteView.tsx";
const TRY = "app/try/page.tsx";

const claim = read(CLAIM);
const auth = withoutComments(read(AUTH));
const demo = withoutComments(read(TRY));

/** Every hook dependency array in a file, as lists of identifiers. */
function depArrays(source: string): string[][] {
  // The trailing comma is optional: useCallback's array is an argument and is
  // usually written with one, useEffect's is the last argument and isn't.
  return [...withoutComments(source).matchAll(/\},\s*\[([^\]]*)\]\s*,?\s*\)/g)].map((m) =>
    m[1].split(",").map((s) => s.trim()).filter(Boolean),
  );
}

/**
 * What a destination in this file's source looks like when it is /auth.
 *
 * These exits used to be hand-written query strings, so searching for the
 * literal `/auth` was searching for all of them. They are built now —
 * `signupPath()` for the links that make an account, `signInHref()` for the
 * ones that put a reader back where they were — and a page may hold one in a
 * constant of its own. A guard that still knows only the old spelling finds
 * nothing and passes, which is the one failure these tests cannot afford: every
 * one of them is about an exit carrying the visitor's pack with it, and an exit
 * it cannot see is an exit it cannot hold to that.
 *
 * The constants are read out of the file rather than named here, so a second
 * one doesn't quietly become invisible the day it is added.
 */
function authDestination(source: string): RegExp {
  const held = [...source.matchAll(/const (\w+) = (?:signupPath|signInHref)\(/g)].map((m) => m[1]);
  const forms = ['"/auth', "signupPath\\(", "signInHref\\(", ...held.map((n) => `\\b${n}\\b`)];
  return new RegExp(forms.join("|"));
}

/**
 * Every `href` on a page that lands on /auth, with where in the file it sits.
 *
 * The whole attribute, brace-matched rather than read to the end of the line,
 * so a caller can ask what the link carries as well as where it goes — and so
 * a `${…}` inside a template destination doesn't end the attribute early.
 */
function authHrefs(source: string): { text: string; index: number }[] {
  const isAuth = authDestination(source);
  const out: { text: string; index: number }[] = [];
  for (const m of source.matchAll(/href=(?:"|\{)/g)) {
    const open = m.index + "href=".length;
    const text = source.slice(
      m.index,
      source[open] === '"' ? pastString(source, open) : blockEnd(source, open),
    );
    if (isAuth.test(text)) out.push({ text, index: m.index });
  }
  return out;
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

/** The `failed ? (…)` branch: what a student sees when the insert didn't land. */
function failureCard(): string {
  const code = withoutComments(claim);
  const at = code.indexOf("{failed ? (");
  assert.ok(at > 0, "the failure card moved");
  // To the next branch, whichever it is: the card for a session read that
  // couldn't tell (w22) sits between this one and the wait.
  const end = code.indexOf(") : ", at);
  assert.ok(end > at, "the failure card is no longer a branch");
  return code.slice(at, end);
}

test("the other way off the failure card asks for a username too", () => {
  // An account reaches this screen through the demo's `signupPath("/claim")`,
  // whose `?redirect=` is /claim — and `signupDestination` waves that one
  // destination past onboarding — on the
  // stated promise that /claim asks about the username itself. "Build a new
  // pack" was a plain <Link href="/upload">, so the student whose insert had
  // just failed was the one walked out of the flow that asks: no username, and
  // nothing anywhere asks again, which is the friends list, the leaderboard
  // and shared packs silently never working.
  const card = failureCard();
  const label = card.indexOf('{t("growth.claim.buildInstead")}');
  assert.ok(label > 0, "the 'build a new pack' control is gone");
  const control = card.slice(card.lastIndexOf("onClick={", label), label);
  assert.ok(control.includes("onClick={"), "the control names a destination instead of running one");
  assert.match(control, /\bland\(/, "it leaves without asking whether the account has a name");
  // Still /upload: the label says build a new pack, and that is where one is
  // built. The username step is on the way there, not instead of it.
  assert.match(control, /land\([^)]*"\/upload"\)/, "it no longer offers to build a pack");
});

test("no control on the failure card names where it goes", () => {
  // Counted, because the point is not that today's two are right: it is that a
  // third added later cannot inherit the answer. Every control here is a
  // handler, and the test below says where handlers may go.
  const card = failureCard();
  assert.equal(card.match(/onClick=\{/g)?.length, 2, "the failure card grew a control nobody asked about");
  assert.doesNotMatch(card, /href=/, "a control on the failure card names its own destination again");
});

test("nothing leaves /claim for the app without asking the username question", () => {
  // The general form of the bug above, so the next exit added to this screen
  // is held to it as well. Two kinds of navigation are allowed off /claim:
  // one that goes through `landingFor` — which routes via onboarding when the
  // account has no name yet — and the four-second fallback for a visitor who
  // never turned up, which sends them to sign in and comes back here.
  //
  // That second one used to be a query string written out here, `/auth?redirect=
  // /claim`. It goes through `signInHref` now, which builds the same URL and
  // vets the destination on the way out; what this still has to check is the
  // destination, because a fallback that sends the visitor to sign in and then
  // drops them on the dashboard leaves the pack sitting in this browser with
  // nothing left to claim it.
  const code = withoutComments(claim);
  const exits = [...code.matchAll(/router\.replace\(([^\n]*)/g)].map((m) => m[1].trim());
  assert.ok(exits.length >= 3, `only ${exits.length} navigations found — the scan stopped resolving`);
  for (const e of exits) {
    assert.ok(
      /landingFor\(/.test(e) || /signInHref\(\s*"\/claim"\s*\)/.test(e),
      `this leaves /claim naming its own destination: ${e}`,
    );
  }
});

test("a failed username lookup does not strand a saved pack", () => {
  // The username step is a callback of its own now, because the claim's other
  // exit — the visitor who arrived with nothing to claim — used to skip it
  // entirely. Found by the navigation rather than by name: what has to hold is
  // that whatever this page leaves through reads the profile inside a try and
  // navigates outside it.
  const code = withoutComments(claim);
  const nav = /\breplace\(landingFor\(/.exec(code);
  assert.ok(nav, "/claim navigates without asking whether the account has a username");
  const decl = [...code.slice(0, nav.index).matchAll(/const (\w+) = useCallback\(/g)].pop();
  assert.ok(decl, "the navigation sits in nothing the claim's other exit can reuse");

  const body = code.slice(code.indexOf(`const ${decl[1]} = useCallback(`), nav.index);
  assert.match(body, /try \{[\s\S]*?readProfile[\s\S]*?\} catch/, "readProfile can throw past the navigation");
  // Everything above the line the navigation is on: the catch has to have
  // closed by then, or a lookup that throws takes the navigation with it and
  // the screen never changes again.
  const above = body.slice(0, body.lastIndexOf("\n"));
  assert.match(above, /\} catch \(e\) \{[\s\S]*?\}\s*$/, "the navigation depends on the profile read succeeding");
});

test("the claim still cannot run twice", () => {
  // Auth events fire more than once during the OAuth exchange, and this
  // inserts a row.
  const body = claimBody();
  assert.match(body, /if \(claiming\.current\) return;\s*claiming\.current = true;/);
});

// ── The fallback that must not take the retry away ─────────────────────────

/**
 * The ref the four-second fallback asks before it sends anyone to sign in.
 *
 * PREMISE CHANGED (w22): the fallback no longer holds the `if` itself. It asks
 * lib/claim-gate.ts, which reads the ref it was built with at the moment it
 * decides (tests/claim-gate.test.ts walks that decision through time), so the
 * ref is found where the gate is built, and the fallback has to be asking the
 * gate rather than navigating on its own.
 */
function fallbackGuard(): string {
  const code = withoutComments(claim);
  const at = code.indexOf("setTimeout(");
  assert.ok(at > 0, "the fallback for a visitor with no session is gone");
  const body = code.slice(at, closeParen(code, code.indexOf("(", at)));
  assert.match(body, /gate\.graceOver\(\)/, `the fallback decides without the gate:\n${body.slice(0, 200)}`);
  assert.doesNotMatch(body, /router\./, "the fallback navigates on its own again");
  const guard = /claimGate\(\s*\(\)\s*=>\s*([A-Za-z_$][\w$]*)\.current\s*\)/.exec(code);
  assert.ok(
    guard,
    "the gate sends the visitor to sign in without asking whether one turned up",
  );
  return guard[1];
}

test("a claim that failed is not sent off to sign in four seconds later", () => {
  // The fallback exists for a visitor with no session, and it has to keep
  // meaning that. Guarded on `claiming` it meant something else: that ref comes
  // back down on a failed insert, deliberately, so the retry button can run —
  // so a failure inside four seconds read as "nobody is here" and replaced the
  // retry with /auth, which sees the session it was told didn't exist and
  // replaces straight back. Four seconds a lap, on the first screen of a new
  // account, for as long as the insert kept failing.
  const code = withoutComments(claim);
  const latch = fallbackGuard();
  assert.doesNotMatch(
    code, new RegExp(`\\b${latch}\\.current\\s*=\\s*false`),
    `the fallback reads ${latch}, which something lowers again — so a visitor ` +
    `who did turn up can still be sent away as one who didn't`,
  );
  assert.match(
    code, new RegExp(`\\b${latch}\\.current\\s*=\\s*true`),
    `nothing ever raises ${latch}, so every visitor is sent to sign in`,
  );
});

test("every way of putting the error screen up leaves the retry able to run", () => {
  // The other side of the rule above, and what stops it being satisfied by a
  // screen with no retry left to protect. Derived from the failures rather than
  // counted: an exit added later is covered by being an exit. There are two —
  // PostgREST answering with an error, and the connection dropping mid-insert —
  // and the second was once the only one that couldn't be retried.
  const body = withoutComments(claimBody());
  const exits = [...body.matchAll(/setFailed\(true\);/g)];
  assert.ok(exits.length >= 2, `expected the failure exits, found ${exits.length}`);
  for (const exit of exits) {
    const until = body.indexOf("return", exit.index);
    assert.ok(until > 0, "a failure exit that doesn't return carries on to the navigation");
    assert.match(
      body.slice(exit.index, until),
      /claiming\.current = false;/,
      "this failure puts the error screen up with the claim still latched shut, so " +
      "its retry button does nothing and the only way on abandons the pack",
    );
  }
});

test("turning up is recorded before anything can decide nobody did", () => {
  const body = withoutComments(claimBody());
  const latch = fallbackGuard();
  const raised = body.indexOf(`${latch}.current = true`);
  assert.ok(raised > 0, `nothing raises ${latch} where the session actually arrives`);
  // Ahead of the early return, because a second auth event during the OAuth
  // exchange turns back there and it is still someone turning up.
  assert.ok(
    raised < body.indexOf("return"),
    `${latch} is raised after a path that can return first, so an OAuth exchange ` +
    `that fires twice can still be read as nobody arriving`,
  );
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
    /if \(result === "signedIn"\) \{[\s\S]{0,400}?router\.replace\(redirect \?\? "\/dashboard"\)/,
    "a signed-in reader still lands on the sign-in form",
  );
});

test("/auth asks the same question the route guards ask", () => {
  // getSession reads localStorage; the guards ask the server. A token that is
  // present locally and rejected by the server would make /dashboard bounce
  // to /auth and /auth bounce straight back — forever, with no way left to
  // sign in. This is the one place the two must not disagree.
  // `asks` joined the dependencies when the check started waiting on the
  // storage hint; the end marker follows it, or the slice runs to the end of
  // the file and the assertions below stop being about the effect.
  const end = auth.indexOf("}, [asks, router, redirect, sessionAttempt]);");
  assert.notEqual(end, -1, "the session effect moved");
  // The last effect opened before that deps line: slicing from the file's
  // first one (now the first-paint settle) would take in the whole form.
  const effect = auth.slice(auth.lastIndexOf("useEffect(() => {", end), end);
  assert.notEqual(effect.length, 0, "the session effect moved");
  assert.doesNotMatch(effect, /getSession/, "the redirect trusts localStorage over the server");
});

test("the signed-in redirect honours ?redirect= and cannot be pointed off-site", () => {
  // `redirect` is safeInternalPath(searchParams.get("redirect")), vetted once
  // at the top. Reading the raw param here would reopen the hole closed in
  // "Close the open redirect on /auth": an absolute URL would make our own
  // sign-in page hand a signed-in student to somebody else's site.
  const end = auth.indexOf("}, [asks, router, redirect, sessionAttempt]);");
  assert.notEqual(end, -1, "the session effect moved");
  // The last effect opened before that deps line: slicing from the file's
  // first one (now the first-paint settle) would take in the whole form.
  const effect = auth.slice(auth.lastIndexOf("useEffect(() => {", end), end);
  assert.notEqual(effect.length, 0, "the session effect moved");
  assert.doesNotMatch(effect, /searchParams/, "the effect reads the unvetted parameter");
  assert.match(auth, /const redirect = safeInternalPath\(searchParams\.get\("redirect"\)\)/);
});

test("the sign-in form waits until the session read proves signed out", () => {
  // The form itself claims this browser is signed out. While getUser is still
  // in flight, drawing that form tells a signed-in student the opposite of what
  // the redirect is about to establish.
  assert.match(auth, /useState<AuthScreenState>\("checking"\)/);
  // Three-way since the form moved into the static HTML: the prerendered copy
  // is hidden unless storage said no token (tests/auth-prepaint.test.ts).
  assert.match(auth, /formPresence\(sessionState\) !== "absent"\s*\?[\s\S]{0,400}?<h1/);
});

// ── The demo has to know who is looking at it ──────────────────────────────

/**
 * The identifier /try binds its session read to.
 *
 * Read out of the file rather than written down here, so every test below is
 * about *that value* reaching the decisions rather than about a variable
 * spelled `accountId`. A rename keeps passing; a page that reads the session
 * and then decides on something else does not.
 */
/**
 * The page's own component, as against the small helpers written beside it.
 *
 * Found rather than named so that renaming the page does not silently turn
 * every helper check below into a check of nothing.
 */
function pageComponent(source: string): string {
  const m = /export default function (\w+)\(/.exec(source);
  assert.ok(m, "the demo page stopped having a default export");
  return m[1];
}

function whoIsLooking(): string {
  // Two shapes, one question. The page either writes the session id straight
  // into state, or hands it to a one-argument helper that does — it grew one
  // when the auth hint gave the page a second source for the same answer, and
  // both sources have to end up in the same variable or the tests below are
  // watching a value nothing decides on.
  const direct = /set([A-Z]\w*)\(data\.session\?\.user\.id \?\? null\)/.exec(demo);
  const viaHelper = (() => {
    const call = /(\w+)\(data\.session\?\.user\.id \?\? null\)/.exec(demo);
    if (!call) return null;
    const body = new RegExp(`const ${call[1]} = \\((\\w+)[^)]*\\) => \\{[\\s\\S]{0,400}?\\}`).exec(demo);
    if (!body) return null;
    return new RegExp(`set([A-Z]\\w*)\\(${body[1]}\\)`).exec(body[0]);
  })();
  const setter = direct ?? viaHelper;
  assert.ok(setter, "/try never asks who is looking at it");
  const held = new RegExp(`const \\[(\\w+), set${setter[1]}\\] = useState`).exec(demo);
  assert.ok(held, `set${setter[1]} writes somewhere this page never reads`);
  return held[1];
}

test("the pack is only stashed for somebody who has no account", () => {
  // The stash is the handoff across signup and nothing else. Written for a
  // student who is already signed in it stores a pack its own author can never
  // claim — lib/pending-pack refuses it — and leaves it in this browser for a
  // week, where the next person to make an account here is offered it as
  // theirs. `accountCreated` exists to stop exactly that, and it does, right up
  // until the pack predates nobody.
  const at = demo.indexOf("savePendingPack(");
  assert.ok(at > 0, "the demo no longer keeps the pack for /claim");
  const effect = demo.slice(demo.lastIndexOf("useEffect(", at), at);
  const who = whoIsLooking();
  assert.match(
    effect, new RegExp(`\\b${who}\\b`),
    "the demo stashes the pack without asking whether the person watching already has an account",
  );
  // Negated, and checked as such: asking the question and then stashing for
  // exactly the people who can't claim it is the bug with a guard bolted on.
  assert.match(
    effect, new RegExp(`![\\s(]*${who}\\b`),
    `the stash is guarded on ${who} being present, so it is written for the one ` +
    "person lib/pending-pack will refuse and withheld from the stranger it exists for",
  );
});

test("a student who already has an account is not sent to sign up for one", () => {
  // The one route that ends at /claim. Spelled `signupPath("/claim")` now
  // rather than written out as a query string, but it is the same handoff: the
  // button that promises this pack will be waiting inside the new account.
  // Searched from the page's own component: MoreCta, above it, holds the same
  // handoff for the spent demo, and the last test below holds that one to its
  // usage instead.
  const at = demo.indexOf('signupPath("/claim")', demo.indexOf("export default function "));
  assert.ok(at > 0, "the signup handoff moved");
  const panel = demo.lastIndexOf("{hasPack && (", at);
  assert.ok(panel > 0 && panel < at, "the save panel moved");
  // The branch the link is actually in, not merely a mention of the answer
  // somewhere above it: the heading and the body of this panel both read the
  // session too, so "the word appears in the panel" is satisfied by a page that
  // asks three times and then hands everyone the same button anyway.
  const opens = [...demo.slice(panel, at).matchAll(/\{([^{}?]+?) \? \(/g)];
  assert.ok(opens.length > 0, "the signup route is not behind a question at all");
  const nearest = opens[opens.length - 1][1].trim();
  assert.equal(
    nearest, whoIsLooking(),
    `the signup route sits behind \`${nearest} ? …\` rather than behind who is reading — ` +
    "and it is the one route that provably cannot save this person's pack",
  );
});

test("no exit from the demo names the sign-in form outright", () => {
  // Both bare ones went: the nav said "Log in" to somebody logged in, and the
  // error panel under a daily cap said "create a free account" to somebody who
  // has one. Neither is a dead end on its own; both are the page talking past
  // the person in front of it.
  //
  // This was written as "the string `href="/auth"` appears nowhere", which held
  // only for as long as the one remaining /auth link carried ?redirect=/claim
  // and so never matched the literal. It was a spelling rule standing in for a
  // question, and the panel now has a second exit — for the browser that
  // refused to stash the pack, where /claim is exactly where the visitor must
  // not be sent — that goes somewhere else for a good reason. So ask the
  // question instead: every /auth link on this page is on the side of a branch
  // that only somebody without an account ever reaches.
  //
  // `authHrefs` is what asks it, because none of these links spell /auth out
  // any more — two are `signupPath(…)` and one is a constant built from it. A
  // scan for the literal now finds no links at all and says so by passing,
  // which is how this page would get back to telling a signed-in student to go
  // and make an account.
  const who = whoIsLooking();
  const isAuth = authDestination(demo);
  const links = authHrefs(demo);
  assert.ok(links.length > 0, "the demo stopped offering an account at all");

  // The links that are not written in the page's own JSX. This page has three
  // components of its own holding one — the sentence naming where a photo or a
  // PDF goes, rendered twice, above the box and under the finished pack; the
  // way on from a pack that is on screen; and SpentCta, the way on for the
  // browser whose one demo was spent on a visit that is over — and a component
  // asks the question where it is USED, not where its href is written. Collected here and answered below rather than skipped:
  // the check that follows is stricter than this loop, because an inline link
  // has exactly one site by construction and a component has as many as it has
  // usages, every one of which has to be on the signed-out side.
  const helpers = new Set<string>();

  for (const link of links) {
    const holder = /\n(?:export default )?function (\w+)\(/g;
    let owner = "";
    for (const m of demo.slice(0, link.index).matchAll(holder)) owner = m[1];
    if (owner && owner !== pageComponent(demo)) {
      helpers.add(owner);
      continue;
    }
    // Two shapes on this page, and both have to answer the same question. An
    // href that answers it inside itself — `href={accountId ? "/dashboard" :
    // "/auth"}` — is read in place, and the /auth half has to be the one past
    // the colon: the same direction the branch check below is about.
    if (new RegExp(`^href=\\{\\s*${who}\\s*\\?`).test(link.text)) {
      const colon = link.text.indexOf(" : ");
      assert.ok(colon > 0, `\`${link.text}\` asks who is reading and offers one answer to both`);
      assert.ok(
        !isAuth.test(link.text.slice(0, colon)),
        `\`${link.text}\` sends the reader who HAS an account to the sign-in form`,
      );
      assert.ok(
        isAuth.test(link.text.slice(colon)),
        `\`${link.text}\` offers the sign-in form to neither half of its own question`,
      );
      continue;
    }
    const before = demo.slice(0, link.index);
    const opens = [...before.matchAll(/\{([^{}?]+?) \? \(/g)];
    assert.ok(opens.length > 0, `\`${link.text}\` sits behind no question at all`);
    const opener = opens[opens.length - 1];
    assert.equal(
      opener[1].trim(), who,
      `\`${link.text}\` is guarded on \`${opener[1].trim()}\` rather than on who is reading`,
    );
    // Past the colon, not before it — the direction is the whole point. A link
    // to the sign-in form in the branch taken *because* there is an account is
    // the dead end this test is named after, and it would satisfy every line
    // above. (A source scan, so a `) : ` written inside the true branch would
    // fool it; there is no such thing on this page, and the assertion below is
    // what fails if one appears without the link moving with it.)
    assert.match(
      before.slice(opener.index),
      /\) : /,
      `\`${link.text}\` is in the branch taken when there IS an account, which is ` +
      "the one person the sign-in form has nothing to offer",
    );
  }

  // Named, not merely counted: a helper that quietly stops being scanned would
  // otherwise take its link out of this test by disappearing from it.
  assert.deepEqual(
    [...helpers].sort(),
    ["MoreCta", "SpentCta", "UploadNudge"],
    "a component of this page holds an /auth link and this test does not know about it",
  );
  for (const name of helpers) {
    const uses = [...demo.matchAll(new RegExp(`<${name}[\\s/>]`, "g"))];
    assert.ok(uses.length > 0, `${name} holds an /auth link and is rendered nowhere`);
    for (const use of uses) {
      const before = demo.slice(0, use.index);
      const opener = before.lastIndexOf("{");
      assert.ok(opener > 0, `<${name} …/> sits outside any expression at all`);
      assert.match(
        before.slice(opener),
        new RegExp(`![\\s(]*${who}\\b`),
        `<${name} …/> offers an account without asking who is reading — it is rendered ` +
        "for a signed-in student too, which is the dead end this test is named after",
      );
    }
  }
});

test("the signed-in student's pack is saved to the account the page read", () => {
  const who = whoIsLooking();
  assert.match(demo, /\.from\("packs"\)\s*\.insert\(\{/, "the demo has no way to save a pack");
  assert.match(
    demo, new RegExp(`user_id: ${who},`),
    "the demo saves the pack to something other than the account it read from the session",
  );
  // Same shape /claim inserts, so a claimed pack and a saved one are one thing.
  for (const field of ["study_guide: \\[\\]", "key_concepts: \\[\\]", "flashcards: cards"]) {
    assert.match(demo, new RegExp(field), `the saved pack is missing ${field}`);
  }
  assert.match(demo, /\.select\("id"\)/, "the whole row comes back, flashcards included");
});

test("saving is one pack per press, and says so in the student's own language", () => {
  const start = demo.indexOf("async function runSave()");
  assert.ok(start > 0, "the save moved");
  const body = demo.slice(start, demo.indexOf("async function runGenerate()"));
  assert.notEqual(body.length, 0, "the save no longer sits above the generate");
  // An insert, so a double-tap on a phone would put the same six cards in the
  // library twice — the same reason generating is guarded.
  assert.match(demo, /const save = useSingleFlight\(runSave\)/, "the save button is not single-flighted");
  assert.match(body, /\} catch \(e\) \{[\s\S]*?setSaveFailed\(true\)/, "a dropped connection leaves the button dead");
  assert.match(body, /\} finally \{[\s\S]*?setSaving\(false\)/, "a throw can wedge the button shut for good");
  // Not insertError.message: PostgREST answers in English whatever the
  // student's language, and names our columns and policies while it does it.
  assert.doesNotMatch(body, /insertError\.message/);
  assert.match(demo, /\{t\("growth\.try\.signedInFailed"\)\}/, "the failure is not looked up at render");
});

test("signing in from an invite comes back to the invite", () => {
  // The two automatic pushes on that page carry the invite back; the nav link
  // didn't, so a signed-out visitor who used it signed in and landed on the
  // homepage with the invite they were reading nowhere in sight.
  //
  // They write it through a builder now instead of spelling the query string
  // out, so what has to hold is what the builder is handed: a bare
  // `signInHref()` — or a `?redirect=` pointing anywhere but here — is the same
  // dropped invite by a shorter route.
  //
  // `signupPath` counts as one of them. The signed-out reader's own control is
  // an offer of an account rather than a sign-in, and it is the press this
  // whole screen exists to earn — landing that reader on the homepage instead
  // of back on the pack they were invited to is exactly the defect above,
  // wearing the other half of /auth.
  const invite = withoutComments(read(INVITE));
  const links = authHrefs(invite);
  assert.notEqual(links.length, 0, "the sign-in link moved");
  for (const link of links) {
    assert.match(
      link.text, /(?:signInHref\(|signupPath\(|redirect=)[^\n]*\/invite\//,
      `a link to /auth from the invite page drops the invite: ${link.text}`,
    );
  }
});
