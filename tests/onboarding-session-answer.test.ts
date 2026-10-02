/**
 * The first screen of a new account may not be taken away over a lost request.
 *
 * /onboarding asked `supabase.auth.getUser()` who was signed in and read
 * `{ user: null }` as "signed out", then acted on it in the most expensive way
 * available: `router.push(signInHref(hereNow()))`. But that answer carries two
 * facts in one slot. It is what comes back when the session has genuinely
 * ended, and it is equally what comes back when the question never reached the
 * auth server — a connection that never opened, a 502 from the platform, a rate
 * limit, a captive portal answering with HTML. The screen destructured `error`
 * away, so the one place the two are told apart was thrown out before the
 * branch that needed it.
 *
 * What that cost: a student with a perfectly good session, one flaky request
 * into signing up, had the username box pulled out from under them — autofocus,
 * whatever they had typed, and the `?next=` pack /claim had just saved behind
 * it — and was shown a sign-in form for an account they were already in.
 *
 * The premise is not asserted here, it is measured. Every case below is a real
 * `@supabase/supabase-js` client with a real session in its storage and a
 * transport that fails in a real way, and the file establishes from the client
 * itself that none of it arrives as a rejection: a dead network resolves, like
 * a revoked token resolves, `{ user: null }` either way, and the reason exists
 * only in `error`. That is why the `.catch` the screen already had never
 * covered this, and why reading the value is the only fix there is.
 *
 * The rule: a reader is moved to the sign-in form only on the auth server's
 * verdict about the token — the statuses GoTrue refuses with, or a clean read
 * with nobody in it. Every other outcome is silence, and this screen answers
 * silence by leaving the form standing, because the save behind it resolves the
 * session for itself from local storage.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

import { authCheckResult } from "../lib/auth-screen";
import { src, block, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------------------ corpus */

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/**
 * The statuses that are the auth server looking at a token and saying no.
 * Written out rather than imported, so this file states the rule instead of
 * agreeing with the implementation of it: 401 and 403 are GoTrue refusing the
 * JWT, and 400 is what supabase-js gives a session that genuinely ended.
 */
const VERDICT = [400, 401, 403];

/** Outcomes that say nothing about the token, only that nobody could ask. */
const SILENT = [408, 429, 500, 502, 503, 504];

const USER = {
  id: "0d1f2e3a-4b5c-6d7e-8f90-a1b2c3d4e5f6",
  aud: "authenticated",
  role: "authenticated",
  email: "student@example.com",
  app_metadata: {},
  user_metadata: {},
  created_at: "2024-09-01T00:00:00Z",
};

function storedSession() {
  return JSON.stringify({
    access_token: "header.payload.signature",
    refresh_token: "refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: USER,
  });
}

function memoryStorage(seed: Record<string, string>) {
  const held = new Map(Object.entries(seed));
  return {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}

/** What the real client answers when its transport behaves like `reply`. */
async function askWho(signedIn: boolean, reply: () => Promise<Response>) {
  const client = createClient("https://onboarding.supabase.co", "anon-key", {
    auth: {
      storage: memoryStorage(signedIn ? { "onboarding-key": storedSession() } : {}),
      storageKey: "onboarding-key",
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: reply as unknown as typeof fetch },
  });
  let rejected = false;
  const answer = await client.auth
    .getUser()
    .catch((e: unknown) => { rejected = true; return { data: { user: null }, error: e as { status?: number } }; });
  return { ...answer, rejected };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Case = {
  label: string;
  /** Whether the auth server actually answered about this token. */
  answered: boolean;
  data: { user: unknown };
  error: { status?: number; name?: string } | null;
  rejected: boolean;
};

async function corpus(): Promise<Case[]> {
  const r = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const out: Case[] = [];

  const add = async (label: string, answered: boolean, signedIn: boolean, reply: () => Promise<Response>) => {
    const got = await askWho(signedIn, reply);
    out.push({ label, answered, data: got.data, error: (got.error ?? null) as Case["error"], rejected: got.rejected });
  };

  // The two ends of the rule, exactly as a student meets them.
  await add("a session that genuinely ended", true, false, async () => json(200, {}));
  await add("a healthy read with a user in it", true, true, async () => json(200, USER));
  // A captive portal or a CDN error page: a 200 that is not the auth server.
  await add("HTML where the answer should be", false, true,
    async () => new Response("<html>sign in to the wifi</html>", { status: 200, headers: { "Content-Type": "text/html" } }));

  // Every status the rule names, so a screen cannot pass by recognising some of
  // them, plus a random tail so it cannot pass by recognising exactly these.
  type Plan = { answered: boolean; status: number | null };
  const plan: Plan[] = [
    ...VERDICT.map((status) => ({ answered: true, status })),
    ...SILENT.map((status) => ({ answered: false, status })),
    // A connection that never opened — the commonest of all of these, and the
    // one that looks least like a failure from inside the callback.
    ...Array.from({ length: 4 }, () => ({ answered: false, status: null })),
  ];
  for (let i = 0; i < 12; i++) {
    const answered = r() < 0.5;
    plan.push({ answered, status: pick(answered ? VERDICT : SILENT) });
  }
  for (let i = plan.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [plan[i], plan[j]] = [plan[j], plan[i]];
  }

  for (const { answered, status } of plan) {
    if (status === null) {
      await add("the connection never opened", false, true, async () => { throw new TypeError("fetch failed"); });
      continue;
    }
    const body = r() < 0.5
      ? { message: answered ? "invalid claim: missing sub claim" : "upstream failure", code: status }
      : { error: "server_error", error_description: `status ${status}` };
    await add(`${answered ? "a verdict" : "silence"}: ${status}`, answered, true, async () => json(status, body));
  }
  return out;
}

/** Built once, on the first test that asks: every case is a real client call. */
let pending: Promise<Case[]> | null = null;
async function cases() {
  pending ??= corpus();
  const all = await pending;
  return { CASES: all, ANSWERS: all.filter((c) => c.answered), SILENCE: all.filter((c) => !c.answered) };
}

test("the corpus is real client answers, on both sides of the ambiguity", async () => {
  const { CASES, ANSWERS, SILENCE } = await cases();
  assert.ok(CASES.length >= 27, `only ${CASES.length} cases`);
  assert.ok(ANSWERS.length >= 8, `only ${ANSWERS.length} answered cases`);
  assert.ok(SILENCE.length >= 8, `only ${SILENCE.length} unanswered cases`);

  const names = (cs: Case[]) => new Set(cs.map((c) => c.error?.name ?? "none"));
  assert.ok(names(SILENCE).size >= 2, `silence is all one error class: ${[...names(SILENCE)]}`);
  assert.ok(names(ANSWERS).size >= 2, `the answers are all one error class: ${[...names(ANSWERS)]}`);
  assert.ok(ANSWERS.some((c) => c.error === null && c.data.user), "no healthy read in the corpus");
  assert.ok(ANSWERS.some((c) => c.error !== null), "no refused token in the corpus");
  assert.ok(SILENCE.some((c) => c.error?.status === 0), "no dead-connection case in the corpus");
  for (const s of SILENT) {
    assert.ok(SILENCE.some((c) => c.error?.status === s), `status ${s} never reached the client`);
  }
  for (const s of VERDICT) {
    assert.ok(ANSWERS.some((c) => c.error?.status === s), `status ${s} never reached the client`);
  }
});

test("asking who is signed in never fails by rejecting", async () => {
  const { CASES } = await cases();
  // The premise the whole rule rests on, taken from the library rather than
  // assumed about it: there is no failure here that a `.catch` would see. Every
  // one of them resolves, with the same empty `user` a real sign-out has, and
  // the difference kept in a slot the caller has to choose to read.
  for (const c of CASES) {
    assert.equal(c.rejected, false, `${c.label}: arrived as a rejection`);
  }
  for (const c of CASES.filter((x) => x.error)) {
    assert.equal(c.data.user, null, `${c.label}: a failed read still produced a user`);
  }
  assert.equal(
    new Set(CASES.filter((c) => c.error).map((c) => Boolean(c.data.user))).size,
    1,
    "the user slot tells the two facts apart, so nothing here needs the error",
  );
});

/* ------------------------------------------------ the screen's own decision */

const code = withoutComments(src("app/onboarding/page.tsx"));

/** The statements the session callback runs before it decides anything. */
function callback() {
  const at = code.indexOf("sharedGetUser(supabase).then(");
  assert.ok(at > 0, "/onboarding no longer asks the auth server who is signed in");
  const open = code.indexOf("=> {", at);
  assert.ok(open > at, "the session read's callback is not in a shape this can follow");
  const body = block(code, code.indexOf("{", open));

  const push = body.indexOf("router.");
  assert.ok(push > 0, "nothing in the callback moves the reader; this rule has nothing to hold");
  const head = body.lastIndexOf("if (", push);
  assert.ok(head >= 0, "the reader is moved with no condition in front of it at all");
  const condEnd = closeParen(body, head + 3);
  return {
    body,
    prelude: body.slice(1, head),
    cond: body.slice(head + 4, condEnd - 1),
    arm: block(body, body.indexOf("{", condEnd)),
    after: blockEnd(body, body.indexOf("{", condEnd)),
  };
}

const SCREEN = callback();

/** Run one of the screen's own conditions against a real client answer. */
function decide(cond: string, c: Case): boolean {
  const compiled = new Function(
    "authCheckResult", "data", "userError",
    `${SCREEN.prelude} return Boolean(${cond});`,
  ) as (a: typeof authCheckResult, d: unknown, e: unknown) => boolean;
  return Boolean(compiled(authCheckResult, c.data, c.error));
}

test("the reader is sent to the sign-in form on an answer and on nothing else", async () => {
  const { ANSWERS, SILENCE } = await cases();
  for (const c of ANSWERS) {
    const moved = decide(SCREEN.cond, c);
    assert.equal(moved, !c.data.user, `${c.label}: ${moved ? "moved a signed-in reader" : "an answer was not acted on"}`);
  }
  for (const c of SILENCE) {
    assert.equal(decide(SCREEN.cond, c), false, `${c.label}: silence was taken for an answer`);
  }
  // And it is the sign-in form they reach, still carrying where they were —
  // this screen's query string is the pack /claim just saved.
  assert.match(
    SCREEN.arm,
    /router\.push\(signInHref\(hereNow\(\)\)\)/,
    "a real sign-out from /onboarding no longer comes back to /onboarding",
  );
});

test("an unanswered read stops the effect where it stands", async () => {
  const { ANSWERS, SILENCE } = await cases();
  const rest = SCREEN.body.slice(SCREEN.after);
  const next = rest.indexOf("if (");
  assert.ok(next >= 0, "nothing checks whether the read produced a user before the account work below");
  const condEnd = closeParen(rest, next + 3);
  const cond = rest.slice(next + 4, condEnd - 1);
  const arm = block(rest, rest.indexOf("{", condEnd));

  assert.doesNotMatch(
    rest.slice(0, next),
    /router\.|setUserId|readProfile/,
    "the callback acts on the account between the sign-in check and the check that there is one",
  );
  for (const c of SILENCE) {
    assert.equal(decide(cond, c), true, `${c.label}: the effect carried on without a session`);
  }
  for (const c of ANSWERS.filter((x) => x.data.user)) {
    assert.equal(decide(cond, c), false, `${c.label}: a good session was stopped as if it were silence`);
  }
  assert.match(arm.trimEnd(), /\breturn;\s*\}$/, "the unanswered branch falls through into the work under it");
  assert.doesNotMatch(arm, /router\./, "an unanswered read moves the reader anyway");
  // Nothing is put on screen about it either: the form is what this screen has
  // to offer, the save behind it re-resolves the session, and a banner over a
  // working form would be the second contradictory claim.
  assert.doesNotMatch(arm, /set(Error|Step|Saving)\(/, "silence writes a sentence into a form that still works");
});

test("the rejection handler is not where a failed round-trip is read", () => {
  const at = code.indexOf(".catch(", SCREEN.after);
  assert.ok(at > 0, "the session read has no handler for a client that throws");
  const arm = block(code, code.indexOf("{", code.indexOf("=>", at)));
  assert.doesNotMatch(arm, /router\./, "a throw moves the reader off a form that still works");
  assert.ok(arm.length < 900, "the catch arm scanned overran into the rest of the file");
});

test("the walk read a callback rather than the rest of the file", () => {
  assert.ok(SCREEN.body.length < 4000, `the callback scanned is ${SCREEN.body.length} chars — the walk overran`);
  assert.equal(blockEnd(SCREEN.body, 0), SCREEN.body.length, "the callback is not a balanced block");
  assert.ok(SCREEN.prelude.length < 400, "the statements before the decision are more than a read and a verdict");
  assert.match(SCREEN.prelude, /authCheckResult\(/, "the decision is made without the three-way it needs");
});
