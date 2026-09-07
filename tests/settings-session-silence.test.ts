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
import { isSessionOutage } from "../lib/supabase-errors";
import { sources, block, blockEnd, closeParen } from "./source-scan";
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
 * Every screen that has somewhere to put a failed read — a `<LoadFailed>` —
 * and that asks the auth server who is signed in. A screen with a retry banner
 * and no reason to draw it is the shape this defect took.
 */
function screens(): Screen[] {
  const out: Screen[] = [];
  for (const [rel, raw] of sources()) {
    if (!raw.includes("<LoadFailed")) continue;
    const code = withoutComments(raw);
    if (!code.includes("auth.getUser()")) continue;

    const read = /const\s*\{\s*data:\s*(\w+)\s*(?:,\s*error:\s*(\w+)\s*)?\}\s*=\s*await\s+[\w.]*auth\.getUser\(\)/.exec(code);
    assert.ok(read, `${rel}: the session read is not in a shape this guard can follow`);
    const [dataName, errName] = [read[1], read[2]];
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

    const compiled = new Function(
      "authCheckResult", "isSessionOutage", dataName, errName!,
      `return (${cond});`,
    ) as (a: typeof authCheckResult, b: typeof isSessionOutage, d: unknown, e: AuthFailure) => unknown;

    out.push({
      rel,
      guard: (error) => Boolean(compiled(authCheckResult, isSessionOutage, { user: null }, error)),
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
      /set\w*(Failed|Error)\(\s*(true|"|')/,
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
      /setLoading\w*\(false\)|setLoadError|setHistoryFailed|setPlanFailed/,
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
