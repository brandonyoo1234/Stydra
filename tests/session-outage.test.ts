/**
 * "No user" is two different answers, and one of them is our fault.
 *
 * Every signed-in screen opens the same way: `await supabase.auth.getUser()`,
 * then a guard on `!userData.user`. That guard has always been read as "signed
 * out" — but `getUser()` asks the auth server, so a phone that lost signal for
 * a moment answers "no user" too. The gate in app/loading-wrapper.tsx does not
 * catch it: the gate asks `getSession()`, which reads storage and is perfectly
 * happy, so the screen stays mounted.
 *
 * What the screen did next was `return` — with `loading` still true. No
 * spinner ever stopped, no message appeared, nothing was clickable. Six screens
 * did that; three more cleared the spinner and then reported the outage as an
 * empty account ("no weak spots", "nothing due", no packs); the tutor came up
 * with an empty pack list and answered anyway. Only app/dashboard/page.tsx told
 * the two apart, in a comment written on the day it was found.
 *
 * So the discrimination is one exported function, and the rule below reads the
 * source of every screen to check they all use it. Two things are checked, and
 * they are not the same thing: that the branch *knows* an outage is possible,
 * and that it puts the spinner away. A branch can do the first and still hang.
 *
 * A branch that navigates away — `router.replace("/auth")` — is exempt from
 * both. The screen is leaving; its spinner is the right last frame.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthSessionMissingError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { isSessionOutage, NO_SESSION } from "../lib/supabase-errors";
import { withoutComments } from "./strip-comments";
import { sources, block } from "./source-scan";

// ── the predicate ───────────────────────────────────────────────────────────

test("no error is not an outage", () => {
  assert.equal(isSessionOutage(null), false);
  assert.equal(isSessionOutage(undefined), false);
});

test("having no session is an answer, not an outage", () => {
  assert.equal(isSessionOutage({ name: NO_SESSION }), false);
  // The signed-out case, which the gate already handles by redirecting. Reading
  // it as an outage flashes "couldn't load" at every visitor on their way to
  // the sign-in page — a banner about a failure that did not happen.
  assert.equal(isSessionOutage(new AuthSessionMissingError()), false);
});

test("a dropped request is an outage", () => {
  assert.equal(isSessionOutage(new AuthRetryableFetchError("fetch failed", 0)), true);
  assert.equal(isSessionOutage({ name: "AuthApiError" }), true);
});

test("an error we can't name is still an error", () => {
  // The failure mode here is silence, so the unrecognised case has to fall on
  // the loud side: a screen that says "something went wrong, try again" about
  // an error we mis-classified is a smaller wrong than a screen that hangs.
  assert.equal(isSessionOutage({}), true);
  assert.equal(isSessionOutage({ name: "" }), true);
});

test("the name we key on is the one supabase-js still ships", () => {
  // A string comparison against someone else's class name, which is what the
  // SDK's own isAuthSessionMissingError does. If they rename it, every signed-
  // out visitor starts seeing an error banner and nothing here would say so —
  // the app still renders, just with the wrong sentence on it.
  assert.equal(new AuthSessionMissingError().name, NO_SESSION);
});

// ── every screen that asks the same question ────────────────────────────────

/** A `!user` guard inside a mount effect: where the screen decides what to do. */
type Guard = {
  rel: string;
  /** The `{…}` the guard runs, or the single statement it guards. */
  branch: string;
  /** The effect it sits in — where its siblings put the spinner away. */
  effect: string;
};

/** The statement or block that `if (…)` at `after` runs. */
function branchAt(source: string, after: number): string {
  const rest = source.slice(after);
  const brace = /^\s*\{/.exec(rest);
  if (brace) return block(source, after + brace[0].length - 1);
  const semi = rest.indexOf(";");
  return semi === -1 ? rest : rest.slice(0, semi + 1);
}

/**
 * Every `if (!x.user)` written inside a screen's load.
 *
 * Scoped to loads on purpose. The same guard in a click handler is a different
 * and milder thing — app/notes/page.tsx bails out of a save that way, and the
 * student still has a screen in front of them. It is a screen's *load* that has
 * nowhere else to go.
 *
 * A load is usually a `useEffect`, and for a long time the scan looked at
 * nothing else. That is a hole, and app/landing-page.tsx fell through it: the
 * read was lifted into a `useCallback` so a Retry button could run it again,
 * and the guard inside it stopped being scanned by the very change that gave it
 * something to say. A callback an effect calls on mount is that effect's body
 * with a name, so it is read as one — and only when an effect actually calls
 * it, which is what keeps a click handler out.
 */
function loadBodies(bare: string): string[] {
  const bodies: string[] = [];
  const effects: string[] = [];
  for (const eff of bare.matchAll(/useEffect\(\s*\(\s*\)\s*=>\s*\{/g)) {
    effects.push(block(bare, eff.index + eff[0].length - 1));
  }
  bodies.push(...effects);

  for (const cb of bare.matchAll(/const (\w+) = useCallback\(\s*(?:async\s*)?\(\s*\)\s*=>\s*\{/g)) {
    const called = effects.some((e) => new RegExp(`\\b${cb[1]}\\(`).test(e));
    if (called) bodies.push(block(bare, cb.index + cb[0].length - 1));
  }
  return bodies;
}

function sessionGuards(files: [string, string][]): Guard[] {
  const out: Guard[] = [];
  for (const [rel, code] of files) {
    const bare = withoutComments(code);
    for (const effect of loadBodies(bare)) {
      for (const guard of effect.matchAll(/if\s*\(\s*!\s*\w+\.user\s*\)/g)) {
        out.push({ rel, effect, branch: branchAt(effect, guard.index + guard[0].length) });
      }
    }
  }
  return out;
}

/** A branch that sends the visitor somewhere else has nothing left to say. */
const navigatesAway = (branch: string) => /router\.(replace|push)\(/.test(branch);

/**
 * Guards where "we couldn't tell" needs no separate answer, and why.
 *
 * Neither of these is a screen's load. Both already end at something complete
 * and correct, so a banner would be an apology for a page that came out right.
 */
const NOT_A_LOAD: Record<string, string> = {
  "app/language-provider.tsx":
    "a cross-device language refinement, not a load: when it can't run, the " +
    "preference localStorage already applied stands, which is what the reader picked",
  "app/upload/page.tsx":
    "a cache for the usage meter, not a load: runGenerate re-resolves the " +
    "session from getSession() before it writes anything, and an unread " +
    "allowance draws no meter rather than a wrong one",
};

/**
 * Files exempt from the call rule but not the guard rule.
 *
 * app/upload/page.tsx has no `!user` guard in an effect at all — its mount
 * read is a `.then` that returns early — so listing it above would make the
 * "exemptions are still exemptions" check below fail. It is a real exemption
 * from the call rule and nothing to exempt from the other one.
 */
const NOT_A_LOAD_GUARD_EXEMPT = new Set(["app/upload/page.tsx"]);

/** Guards that treat "couldn't ask" and "signed out" as the same answer. */
function unhandled(files: [string, string][]): string[] {
  return sessionGuards(files)
    .filter((g) => !navigatesAway(g.branch) && !NOT_A_LOAD[g.rel])
    .filter((g) => !g.branch.includes("isSessionOutage("))
    .map((g) => g.rel);
}

/** Guards that leave a spinner running that the rest of their effect stops. */
function stillSpinning(files: [string, string][]): string[] {
  const out: string[] = [];
  for (const g of sessionGuards(files)) {
    if (navigatesAway(g.branch)) continue;
    const stopper = /\bset(\w*[Ll]oading\w*)\(false\)/.exec(g.effect);
    if (stopper && !g.branch.includes(stopper[0])) out.push(`${g.rel} — ${stopper[0]}`);
  }
  return out;
}

const APP = sources().filter(([rel]) => rel.startsWith("app/"));
const GUARDS = sessionGuards(APP);

test("the scan can tell the three shapes apart", () => {
  const hang = `useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setLoading(false);
    }
  }, []);`;
  const leave = `useEffect(() => {
    async function load() {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { router.replace("/auth"); return; }
      setLoading(false);
    }
  }, []);`;
  const handled = `useEffect(() => {
    async function load() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!userData.user) {
        if (isSessionOutage(userError)) setLoadFailed(true);
        setLoading(false);
        return;
      }
    }
  }, []);`;
  assert.equal(sessionGuards([["a.tsx", hang]]).length, 1, "the guard is found at all");
  assert.deepEqual(unhandled([["a.tsx", hang]]), ["a.tsx"]);
  assert.deepEqual(stillSpinning([["a.tsx", hang]]), ["a.tsx — setLoading(false)"]);
  assert.deepEqual(unhandled([["b.tsx", leave]]), [], "a screen on its way out is exempt");
  assert.deepEqual(stillSpinning([["b.tsx", leave]]), []);
  assert.deepEqual(unhandled([["c.tsx", handled]]), []);
  assert.deepEqual(stillSpinning([["c.tsx", handled]]), []);
  // Knowing an outage is possible and putting the spinner away are two rules,
  // and a branch can pass one while failing the other.
  const half = `useEffect(() => {
    async function load() {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (!userData.user) {
        if (isSessionOutage(userError)) setLoadFailed(true);
        return;
      }
      setLoading(false);
    }
  }, []);`;
  assert.deepEqual(unhandled([["d.tsx", half]]), []);
  assert.deepEqual(stillSpinning([["d.tsx", half]]), ["d.tsx — setLoading(false)"]);
  // A guard in a click handler is out of scope: it isn't a screen's load.
  const save = `async function savePack() {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return false;
  }`;
  assert.deepEqual(sessionGuards([["e.tsx", save]]), []);
});

test("no screen reads a failed session read as being signed out", () => {
  assert.deepEqual(unhandled(APP), [],
    "this branch can't tell a dropped connection from a signed-out visitor");
});

test("no screen leaves its spinner running on the way out of that branch", () => {
  assert.deepEqual(stillSpinning(APP), [],
    "the failure banner renders under a spinner that never stopped");
});

/**
 * Every mount effect that asks the auth server who this is.
 *
 * The rule above starts from `if (!x.user)`, which is the spelling nine screens
 * happened to use — and is exactly why it never saw the tenth. The pack screen
 * wrote the guard the other way up, `if (userData.user) { …everything… }`, and
 * a sweep keyed on the negative form read that as a file with no session guard
 * in it rather than as one ignoring the outage. It went unseen long enough to
 * ship: with the ratings, the exam date and the id `rateCard` writes with all
 * inside that branch, a phone that lost signal for a moment still rendered the
 * whole pack, still offered Study, still filled the progress bar and still said
 * "Session complete — you reviewed all 40 cards", having written nothing.
 *
 * So this rule starts from the call instead, which no screen can spell around.
 */
function sessionReads(files: [string, string][]): { rel: string; effect: string }[] {
  const out: { rel: string; effect: string }[] = [];
  for (const [rel, code] of files) {
    const bare = withoutComments(code);
    for (const eff of bare.matchAll(/useEffect\(\s*\(\s*\)\s*=>\s*\{/g)) {
      const effect = block(bare, eff.index + eff[0].length - 1);
      // Either spelling of the question. The dashboard and /review ask through
      // `sharedGetUser` (lib/shared-user.ts) so a hard load sends one GET
      // /auth/v1/user instead of two; it is the same round trip with the same
      // two answers, and a scan keyed on the client's own method alone let
      // both screens walk out of this rule the day they changed the spelling.
      if (/\bauth\.getUser\(\s*\)|\bsharedGetUser\(\s*\w+\s*\)/.test(effect)) out.push({ rel, effect });
    }
  }
  return out;
}

const READS = sessionReads(APP);

/**
 * One effect excused from the call rule, where the table above excuses files.
 *
 * The shell has two session reads and only one of them is a load. Its library
 * read handles the outage and stays under every rule here. The other fills the
 * tutor's reply meter before the sheet is opened, and a meter that could not be
 * read draws nothing, which is what a paid plan looks like: the same case as
 * /upload's usage meter, in a file that cannot be excused whole. It is named by
 * the function it runs, so nothing else in that file inherits the excuse.
 */
const NOT_A_LOAD_EFFECT: Record<string, string> = {
  "app/ai-tutor-chrome.tsx": "loadAllowance",
};

/** Reads whose load has somewhere else to go, and reads we've excused. */
const onLoad = (r: { rel: string; effect: string }) =>
  !NOT_A_LOAD[r.rel] && !navigatesAway(r.effect) &&
  !(NOT_A_LOAD_EFFECT[r.rel] && r.effect.includes(`function ${NOT_A_LOAD_EFFECT[r.rel]}(`));

/** Effects that treat "we couldn't ask" as an answer about who this is. */
function deafReads(files: [string, string][]): string[] {
  return sessionReads(files).filter(onLoad)
    .filter(({ effect }) => !effect.includes("isSessionOutage("))
    .map(({ rel }) => rel);
}

/**
 * Effects that spot the outage and then carry on loading anyway.
 *
 * Knowing is not stopping. The quiz reported the outage, set its banner and
 * then ran the rest of the load — which set `pack`, and the banner only renders
 * when `pack` is null, so the flag was raised behind the quiz it was about. The
 * check: once the outage is named, a `return` has to be reached before the
 * block holding that guard closes. Not a check on which setter runs — the nine
 * screens spell the flag nine ways (`setLoadError("loadFailed")`,
 * `setPlanFailed`, `setLoadingPacks(false)`) and a rule keyed on names would be
 * a rule about naming. What they have in common is that the load ends there.
 */
function carriesOn(files: [string, string][]): string[] {
  const out: string[] = [];
  for (const { rel, effect } of sessionReads(files).filter(onLoad)) {
    const at = effect.indexOf("isSessionOutage(");
    if (at === -1) continue;
    let depth = 0;
    let stops = false;
    for (let i = at; i < effect.length && depth >= 0; i++) {
      if (effect[i] === "{") depth++;
      else if (effect[i] === "}") depth--;
      else if (effect.startsWith("return", i) && !/\w/.test(effect[i - 1] ?? "")) { stops = true; break; }
    }
    if (!stops) out.push(rel);
  }
  return out;
}

test("the scan finds a read whose guard is written the other way up", () => {
  const inverted = `useEffect(() => {
    async function load() {
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        setUserId(userData.user.id);
      }
      setLoading(false);
    }
  }, []);`;
  assert.deepEqual(sessionGuards([["a.tsx", inverted]]), [], "the old rule cannot see this shape");
  assert.equal(sessionReads([["a.tsx", inverted]]).length, 1, "and this one has to");
  // And the rules built on it have to actually refuse it, which is the half a
  // scan can pass while asking nothing.
  assert.deepEqual(deafReads([["a.tsx", inverted]]), ["a.tsx"]);
  const heard = inverted.replace("if (userData.user) {",
    "if (!userData.user && isSessionOutage(userError)) { setLoadFailed(true); setLoading(false); return; }\n      if (userData.user) {");
  assert.deepEqual(deafReads([["b.tsx", heard]]), []);
  assert.deepEqual(carriesOn([["b.tsx", heard]]), []);
  // Spotting it and loading on regardless is its own failure.
  assert.deepEqual(carriesOn([["c.tsx", heard.replace(" return; }", " }")]]), ["c.tsx"]);
});

test("no screen asks who this is and then ignores being unable to find out", () => {
  assert.deepEqual(deafReads(APP), [],
    "this effect reads a dropped connection as an answer about who the visitor is");
});

test("no screen spots the outage and finishes the load anyway", () => {
  assert.deepEqual(carriesOn(APP), [],
    "the banner is raised behind the screen it is about");
});

test("the reads are still there to be checked", () => {
  assert.ok(READS.length >= GUARDS.length,
    `${READS.length} reads against ${GUARDS.length} guards — the call scan stopped matching`);
});

test("the one excused effect is still there to excuse", () => {
  for (const [rel, fn] of Object.entries(NOT_A_LOAD_EFFECT)) {
    const mine = READS.filter((r) => r.rel === rel);
    assert.equal(mine.filter((r) => r.effect.includes(`function ${fn}(`)).length, 1,
      `${rel}: no effect runs ${fn} and reads the session — take it off the list`);
    assert.ok(mine.some((r) => !r.effect.includes(`function ${fn}(`)),
      `${rel}: the excuse now covers every session read in the file`);
  }
});

test("the guards are still there to be checked", () => {
  // Not a target to hit: the count when the rule was written, so a guard
  // deleted rather than fixed is noticed. Ten screens handle the outage
  // (dashboard, deepdive, friends, knowledge, leaderboard, podcast, profile,
  // quiz, review, weak-spots) plus the tutor's pack list in the shell; three
  // more navigate away (onboarding, settings, voice-tutor).
  assert.ok(GUARDS.length >= 14, `only ${GUARDS.length} guards found — did the scan stop matching?`);
  const handling = new Set(GUARDS.filter((g) => !navigatesAway(g.branch)).map((g) => g.rel));
  assert.ok(handling.size >= 11, `${handling.size} screens handle it — a whole file stopped being scanned`);
});

test("the exemptions are still exemptions from something", () => {
  const files = new Set(GUARDS.map((g) => g.rel));
  const expired = Object.keys(NOT_A_LOAD)
    .filter((rel) => !NOT_A_LOAD_GUARD_EXEMPT.has(rel))
    .filter((rel) => !files.has(rel));
  assert.deepEqual(expired, [], "no session guard left in these — take them off the list");
  // And the ones exempt from the guard rule have to still be reading a session
  // at all, or they are exempt from nothing.
  const read = new Set(READS.map((r) => r.rel));
  assert.deepEqual([...NOT_A_LOAD_GUARD_EXEMPT].filter((rel) => !read.has(rel)), [],
    "no session read left in these — take them off the list");
});

test("a screen that couldn't read the session says so in the log", () => {
  // The banner tells the student something failed. Only this says what.
  const silent = GUARDS
    .filter((g) => g.branch.includes("isSessionOutage(") && !/console\.error\(/.test(g.branch))
    .map((g) => g.rel);
  assert.deepEqual(silent, [], "a caught outage with no log is a bug report with no evidence");
});

// ── the retry that could not fire ───────────────────────────────────────────

test("Retry re-runs the read that failed, not the one after it", () => {
  const code = withoutComments(sources().find(([rel]) => rel === "app/friends/page.tsx")![1]);
  // `onRetry={() => { if (userId) void loadFriends(userId); }}` did nothing in
  // the one state that puts the button on screen after a failed session read:
  // `userId` is still null, so the guard swallowed the click.
  assert.doesNotMatch(code, /onRetry=\{\(\) => \{ if \(userId\)/,
    "a Retry gated on state the failure prevented is a button that does nothing");
  assert.match(code, /function retry\(\)[\s\S]{0,200}?setReloadKey/,
    "Retry has to go back through the loader, session read included");
  assert.match(code, /\}, \[reloadKey\]\);/, "…which only re-runs if the effect depends on it");
});
