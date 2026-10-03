/**
 * Being sent back to the sign-in form is a claim about the reader's session.
 *
 * `supabase.auth.getUser()` is a network round-trip, and it reports "no user"
 * for two facts that are nothing alike: the session is genuinely over, and the
 * question never reached the auth server. Both arrive as `{ user: null }` with
 * something in `error` — a dropped connection (status 0), a 502 from the
 * platform, a rate limit, a reply that wasn't even JSON.
 *
 * /settings destructured the error away and read the first fact from evidence
 * that only ever showed the second was possible, then acted on it in the way
 * that costs the most: `router.replace(signInHref(hereNow()))`. A student with
 * a perfectly valid session, one flaky request into a page they were editing,
 * had the page taken off them — email box, username box and all — and was shown
 * a sign-in screen instead. The screen already had the right answer wired up
 * two lines below, for the profile read: `loadFailed`, a `<LoadFailed>` banner,
 * and a Retry that runs the load again.
 *
 * The rule is about knowledge, not about which errors are common: a reader may
 * be moved to the sign-in form only on an answer. The auth server answers by
 * refusing the token — the statuses GoTrue refuses with — or by there being no
 * error at all. Every other outcome is silence, and silence must leave the
 * reader where they are with a way to ask again.
 *
 * The guard each screen decides this with is not matched as text here; it is
 * pulled out of the screen's own source and *run* against a generated corpus of
 * Supabase auth failures. A screen that stops telling the two apart fails, in
 * whichever way it stopped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { authCheckResult } from "../lib/auth-screen";
import { isSessionOutage, NO_SESSION } from "../lib/supabase-errors";
import { sources, src, block, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------------------ corpus */

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The statuses that are the auth server looking at a token and saying no.
 *
 * Written out here rather than imported, so this file states the rule instead
 * of agreeing with the implementation of it. 401 and 403 are GoTrue refusing
 * the JWT; 400 is what supabase-js gives a session that genuinely ended.
 */
const VERDICT = [400, 401, 403];

/**
 * Outcomes that say nothing about the token: a connection that never opened
 * (0), the platform answering for a service that didn't (502/503/504), a
 * gateway timeout of its own (408/522), GoTrue asking us to slow down (429),
 * and its own unspecified failure (500).
 */
const SILENT = [0, 408, 429, 500, 502, 503, 504, 522];

type AuthFailure = { name?: string; status?: number } | null;
type Case = { error: AuthFailure; answered: boolean; label: string };

function corpus(): Case[] {
  const rand = rng(20260818);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: Case[] = [
    // A read that came back clean and simply has nobody in it.
    { error: null, answered: true, label: "no error at all" },
    { error: new AuthSessionMissingError(), answered: true, label: "AuthSessionMissingError" },
    // An error carrying no status at all is the least-informed outcome there
    // is, and the one a status-blind reading gets most wrong.
    { error: new AuthUnknownError("not JSON", new Error("<html>")), answered: false, label: "AuthUnknownError" },
  ];
  for (let i = 0; i < 96; i++) {
    const answered = rand() < 0.5;
    const status = pick(answered ? VERDICT : SILENT);
    const shape = rand();
    const error: AuthFailure =
      shape < 0.34 ? new AuthApiError(`api ${status}`, status, undefined)
        : shape < 0.67 ? new AuthRetryableFetchError(`fetch ${status}`, status)
          : Object.assign(new AuthApiError(`plain ${status}`, status, undefined), { name: "AuthError" });
    out.push({ error, answered, label: `${error.name} ${status}` });
  }
  return out;
}

const CASES = corpus();
const SILENCE = CASES.filter((c) => !c.answered);
const ANSWERS = CASES.filter((c) => c.answered);

test("the corpus exercises both halves of the ambiguity", () => {
  assert.ok(SILENCE.length >= 30, `only ${SILENCE.length} unanswered cases`);
  assert.ok(ANSWERS.length >= 30, `only ${ANSWERS.length} answered cases`);
  const names = (cs: Case[]) => new Set(cs.map((c) => c.error?.name ?? "none"));
  assert.ok(names(SILENCE).size >= 3, "silence is all one error class");
  assert.ok(names(ANSWERS).size >= 3, "the answers are all one error class");
  assert.ok(SILENCE.some((c) => c.error?.status === undefined), "no status-less failure in the corpus");
  assert.ok(ANSWERS.some((c) => c.error === null), "no clean signed-out read in the corpus");
  // Every silent status the rule names is actually generated, so a screen
  // cannot pass by recognising some of them.
  for (const s of SILENT) {
    assert.ok(SILENCE.some((c) => c.error?.status === s), `status ${s} never generated`);
  }
});

/* ------------------------------------------- the screens, and their guards */

type Screen = {
  rel: string;
  /** The condition the screen decides "we never got an answer" with. */
  guard: (error: AuthFailure) => boolean;
  /** The statements it runs when that condition holds. */
  arm: string;
  /** The whole no-user branch. */
  branch: string;
};

/**
 * Screens whose `<LoadFailed>` is for a different read, and whose answer to a
 * silent session read is held by another file. Keyed on the file, and checked
 * below to still have the banner, so an entry cannot outlive its reason.
 */
const BANNER_FOR_ANOTHER_READ: Record<string, string> = {
  // The banner is the username lookup's (tests/profile-read-error.test.ts). A
  // session read that went unanswered leaves the name form standing, because
  // the save resolves the session from storage for itself — that rule, and
  // the sign-in redirect it guards, are tests/onboarding-session-answer.test.ts.
  "app/onboarding/page.tsx": "the username lookup's banner; session silence is onboarding-session-answer.test.ts",
};

test("each screen let off this rule still draws the banner it was let off for", () => {
  for (const rel of Object.keys(BANNER_FOR_ANOTHER_READ)) {
    assert.match(src(rel), /<LoadFailed/, `${rel} no longer has a banner; drop it from BANNER_FOR_ANOTHER_READ`);
  }
});

/**
 * Every screen that has somewhere to put a failed read — a `<LoadFailed>` —
 * and that asks the auth server who is signed in. A screen with a retry banner
 * and no reason to draw it is the shape this defect took.
 */
function screens(): Screen[] {
  const out: Screen[] = [];
  for (const [rel, raw] of sources()) {
    if (!raw.includes("<LoadFailed")) continue;
    if (rel in BANNER_FOR_ANOTHER_READ) continue;
    const code = withoutComments(raw);
    // Asked directly or through `sharedGetUser` (lib/shared-user.ts), which is
    // the same request shared with the language provider. Both count: a screen
    // that changes how it asks has not stopped asking.
    if (!/auth\.getUser\(\)|\bsharedGetUser\(\w+\)/.test(code)) continue;

    // Both destructuring shapes, because the difference is a spelling and the
    // contract is not. Thirteen screens say `data: userData, error: userError`
    // and read the error; one says `data, error` and reads it just as well. The
    // pattern used to insist on the renamed form, so the plain one tripped the
    // "not a shape this guard can follow" assertion — which is the right
    // tripwire firing with the wrong diagnosis, and the kind of failure that
    // gets fixed by renaming a variable until the scanner is happy instead of
    // by looking at whether the error is handled.
    const read = /const\s*\{([^}]*)\}\s*=\s*await\s+(?:[\w.]*auth\.getUser\(\)|sharedGetUser\(\w+\))/.exec(code);
    assert.ok(read, `${rel}: the session read is not in a shape this guard can follow`);
    /** The local name a key is bound to, shorthand or renamed; null if unbound. */
    const bound = (key: string): string | null => {
      const m = new RegExp(`(?:^|,)\\s*${key}\\s*(?::\\s*(\\w+))?\\s*(?=,|$)`).exec(read[1]);
      return m ? (m[1] ?? key) : null;
    };
    const dataName = bound("data");
    const errName = bound("error");
    assert.ok(dataName, `${rel}: the session read is not in a shape this guard can follow`);
    assert.ok(errName, `${rel}: half of Supabase's answer is thrown away — no user and no reason for it`);

    const at = code.indexOf(`!${dataName}.user`, read.index);
    assert.ok(at > 0, `${rel}: nothing branches on the session read having no user`);
    const head = code.lastIndexOf("if (", at);
    const condEnd = closeParen(code, head + 3);
    let cond = code.slice(head + 4, condEnd - 1);
    let body = block(code, code.indexOf("{", condEnd));
    const branch = body;

    // Two shapes in the tree: the discrimination is either folded into the
    // no-user condition, or it is the first `if` inside the branch.
    if (!cond.includes(errName!)) {
      const inner = body.indexOf("if (");
      assert.ok(inner > 0, `${rel}: no user is acted on without ever reading the error beside it`);
      const innerEnd = closeParen(body, inner + 3);
      cond = body.slice(inner + 4, innerEnd - 1);
      body = block(body, body.indexOf("{", innerEnd));
    }
    assert.ok(cond.includes(errName!), `${rel}: the branch decides without the error`);

    // `authHint` is pinned to "in" rather than left out of scope, and the
    // difference is the whole reason / is in this population at all.
    //
    // Every other screen here is signed-in-only: a stranger has no business on
    // it, so silence means the banner, unconditionally. `/` is two pages behind
    // one URL, and for a stranger the marketing page is the right answer and a
    // retry banner is the wrong one — so it narrows to silence *and* a token in
    // this browser saying somebody signed in here. That is not an escape from
    // this rule, it is the rule applied to the readers the rule is about, and
    // pinning the hint is how the scan asks about them. A returning student on
    // a dropped connection has to reach the banner from here exactly like
    // everywhere else, and if `isSessionOutage` ever leaves that condition this
    // still fails.
    const compiled = new Function(
      "authCheckResult", "isSessionOutage", "authHint", dataName, errName!,
      `return (${cond});`,
    ) as (a: typeof authCheckResult, b: typeof isSessionOutage, c: () => string, d: unknown, e: AuthFailure) => unknown;

    out.push({
      rel,
      guard: (error) => Boolean(compiled(authCheckResult, isSessionOutage, () => "in", { user: null }, error)),
      arm: body,
      branch,
    });
  }
  return out;
}

const SCREENS = screens();
const NAVIGATING = SCREENS.filter((s) => /router\.(push|replace)\(/.test(s.branch));

test("the population is the whole set of screens with a retry banner", () => {
  assert.ok(SCREENS.length >= 11, `only ${SCREENS.length} screens scanned`);
  assert.ok(SCREENS.some((s) => s.rel === "app/settings/page.tsx"), "/settings fell out of the scan");
  assert.ok(NAVIGATING.length >= 1, "no screen sends the reader anywhere — this rule has nothing to hold");
});

test("silence is never read as an answer about the session", () => {
  for (const s of SCREENS) {
    for (const c of SILENCE) {
      assert.equal(s.guard(c.error), true, `${s.rel}: ${c.label} was taken for an answer`);
    }
  }
});

test("a read that came back clean is not treated as a failure", () => {
  for (const s of SCREENS) {
    assert.equal(s.guard(null), false, `${s.rel}: a clean signed-out read was reported as a failure`);
  }
});

/**
 * The clean answers, asked of every screen rather than only the ones that
 * redirect.
 *
 * "No session" has a name — `AuthSessionMissingError` — and a read that comes
 * back with it, or with no error at all, has answered the question. Treating
 * either as silence puts a "something went wrong, try again" banner in front
 * of somebody who is simply signed out, on a screen where Retry cannot help
 * because nothing is broken.
 *
 * The rule stops there, and the stopping point is the interesting part. The
 * corpus also carries answers that arrive as a 400/401/403 — a token the
 * server has rejected — and twelve of the thirteen screens here *do* read
 * those as silence, because `isSessionOutage` looks at the name and not the
 * status. That is not an oversight to be tightened away later: `authCheckResult`
 * is the stricter reading and the two screens that redirect are the two that
 * use it. A screen that sends the reader to the sign-in form has to be sure,
 * because being wrong costs them their place; a screen that only draws a
 * banner would rather draw one it did not need. Asserting the strict reading
 * everywhere would fail twelve screens and describe a codebase that does not
 * exist.
 *
 * What this catches is the guard written as a bare `if (error)`, which passes
 * every other rule in this file and hands the banner to a signed-out visitor.
 */
// Keyed on the name, because `AuthSessionMissingError` carries status 400 like
// any other rejected token — which is why the two helpers agree about it and
// disagree about everything else with that status.
const CLEAN_ANSWERS = ANSWERS.filter((c) => c.error === null || c.error?.name === NO_SESSION);

test("the clean answers are in the corpus to be asked about", () => {
  assert.equal(CLEAN_ANSWERS.length, 2, "the corpus stopped carrying both no-session shapes");
  assert.ok(CLEAN_ANSWERS.some((c) => c.error === null), "no clean read among them");
  assert.ok(CLEAN_ANSWERS.some((c) => c.error?.name === "AuthSessionMissingError"), "the named no-session answer is gone");
});

test("a named no-session answer is never mistaken for silence", () => {
  for (const s of SCREENS) {
    for (const c of CLEAN_ANSWERS) {
      assert.equal(s.guard(c.error), false, `${s.rel}: ${c.label} is an answer and was drawn as a failure`);
    }
  }
});

test("a reader is only moved to the sign-in form on the auth server's verdict", () => {
  for (const s of NAVIGATING) {
    for (const c of ANSWERS) {
      assert.equal(s.guard(c.error), false, `${s.rel}: ${c.label} is an answer and was not acted on`);
    }
    for (const c of SILENCE) {
      // The same corpus from the other side: on silence the screen must reach
      // its own failure state, and the navigation must be out of reach.
      assert.equal(s.guard(c.error), true, `${s.rel}: ${c.label} could still reach the sign-in redirect`);
    }
  }
});

test("recognising silence raises the failure the banner draws", () => {
  for (const s of SCREENS) {
    assert.match(
      s.arm,
      // `setOutage` is the landing page's name for the same promise. It is not
      // "the load failed" there — nothing was loading, the page just cannot
      // tell which of its two faces to show — but it raises the same banner.
      /set\w*(Failed|Error|Outage)\(\s*(true|"|')/,
      `${s.rel}: a session read that failed leaves nothing on screen saying so`,
    );
    assert.doesNotMatch(
      s.arm,
      /router\.(push|replace)\(/,
      `${s.rel}: a session read that failed moves the reader anyway`,
    );
  }
});

test("a screen that navigates returns before it can", () => {
  for (const s of NAVIGATING) {
    assert.match(
      s.arm.trimEnd(),
      /\breturn;\s*\}$/,
      `${s.rel}: the failed-read branch falls through into the navigation under it`,
    );
  }
});

test("the branch stops the load instead of leaving a spinner up", () => {
  for (const s of SCREENS) {
    assert.match(
      s.branch,
      // `setPlanFailed` is /upgrade's version of the same promise. That page
      // stopped having a spinner to clear when it started drawing the prices
      // before it knows who is reading — what it has instead is a skeleton
      // that stops announcing itself as busy and a retry banner above the
      // cards, and this flag is what raises both.
      // `setOutage` again: / has no spinner to turn off because it renders a
      // different screen entirely rather than an empty version of this one.
      /setLoading\w*\(false\)|setLoadError|setHistoryFailed|setPlanFailed|setOutage/,
      `${s.rel}: the loader returns with the screen still spinning`,
    );
    assert.match(s.branch.trimEnd(), /\breturn;\s*\}$/, `${s.rel}: the load runs on without a session`);
  }
});

test("/settings keeps carrying the reader's place into the sign-in link", () => {
  const settings = SCREENS.find((s) => s.rel === "app/settings/page.tsx")!;
  assert.match(
    settings.branch,
    /router\.replace\(signInHref\(hereNow\(\)\)\)/,
    "a real sign-out from /settings no longer comes back to /settings",
  );
  // And the spinner does not outlive the failed read: the banner replaces it.
  assert.match(settings.arm, /setLoading\(false\)/, "/settings shows its retry banner behind a spinner");
});

test("the walker read a branch rather than the rest of the file", () => {
  for (const s of SCREENS) {
    assert.ok(s.branch.length < 3000, `${s.rel}: the no-user branch scanned is ${s.branch.length} chars — the walk overran`);
    assert.ok(s.arm.length <= s.branch.length, `${s.rel}: the silence arm is bigger than the branch holding it`);
    assert.equal(blockEnd(s.branch, 0), s.branch.length, `${s.rel}: the branch is not a balanced block`);
  }
});
