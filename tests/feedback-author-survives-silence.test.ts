/**
 * A bug report may not lose its author because the auth read went unanswered.
 *
 * /feedback is the one channel a student has when something else in the app is
 * broken, and every row it writes carries `user_id` and `email` — the only way
 * anyone can reply, or tie the report to the account it happened on. Both come
 * from one question asked at mount: `supabase.auth.getUser()`.
 *
 * That question has an answer shape that means two different things. `{ user:
 * null }` is what comes back when the session has genuinely ended, and it is
 * equally what comes back when nothing reached the auth server at all — a
 * connection that never opened, a 502 from the platform, a rate limit, a
 * captive portal answering with HTML. Neither rejects. The screen read the user
 * slot and threw `error` away, so silence was written down as "signed out": a
 * signed-in student's report was filed with `user_id: null` and `email: null`,
 * from nobody, with nothing to reply to.
 *
 * And the two line up. This is the page people reach *because* something is
 * flaky, which is exactly when that read comes back empty — so the reports that
 * most need an author were the ones that lost one.
 *
 * The rule: the reporter is filed as anonymous only on an answer — the auth
 * server looking at the token and refusing it, or a clean read with nobody in
 * it. Silence is not an answer, and the session is still sitting in this
 * browser's own storage, so silence is resolved from there.
 *
 * The premise is measured, not asserted. Every case below is a real
 * `@supabase/supabase-js` client with a real session in its storage and a
 * transport that fails in a real way, and the page's own resolution function is
 * lifted out of its source and run against those clients.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

import { authCheckResult } from "../lib/auth-screen";
import { sharedGetUser } from "../lib/shared-user";
import { src, block } from "./source-scan";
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
 * agreeing with the implementation of it.
 */
const VERDICT = [400, 401, 403];

/** Outcomes that say nothing about the token, only that nobody could ask. */
const SILENT = [408, 429, 500, 502, 503, 504];

const USER = {
  id: "7c6b5a49-3821-4d0e-9f6a-11b2c3d4e5f7",
  aud: "authenticated",
  role: "authenticated",
  email: "reporter@example.com",
  app_metadata: {},
  user_metadata: {},
  created_at: "2024-11-02T00:00:00Z",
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

/** A real client whose only unusual part is where its bytes come from. */
function clientWith(signedIn: boolean, reply: () => Promise<Response>) {
  return createClient("https://feedback.supabase.co", "anon-key", {
    auth: {
      storage: memoryStorage(signedIn ? { "feedback-key": storedSession() } : {}),
      storageKey: "feedback-key",
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: reply as unknown as typeof fetch },
  });
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/* ------------------------------------------- the screen's own resolution */

const CODE = withoutComments(src("app/feedback/page.tsx"));

/** The body of the page's own `whoIsSignedIn`, compiled and runnable. */
function lift() {
  const at = CODE.indexOf("async function whoIsSignedIn");
  assert.ok(at > 0, "/feedback no longer has one place that decides who is reporting");
  const body = block(CODE, CODE.indexOf("{", at));
  assert.ok(body.length < 700, `the function scanned is ${body.length} chars — the walk overran`);
  // The page asks through `sharedGetUser` (lib/shared-user.ts), so the real
  // one is handed in: it reads the token out of the same client's storage and
  // passes the read through, and every case below is a fresh client.
  const run = new Function(
    "supabase", "authCheckResult", "console", "sharedGetUser",
    `return (async () => ${body})();`,
  ) as (
    s: ReturnType<typeof clientWith>,
    a: typeof authCheckResult,
    c: Pick<Console, "error">,
    g: typeof sharedGetUser,
  ) => Promise<{ id?: string; email?: string } | null>;
  const compiled = (s: ReturnType<typeof clientWith>, a: typeof authCheckResult, c: Pick<Console, "error">) =>
    run(s, a, c, sharedGetUser);
  return { body, compiled };
}

const SCREEN = lift();

/** Swallow the page's own logging so a run of this file is readable. */
const QUIET = { error: () => {} } as unknown as Pick<Console, "error">;

type Case = {
  label: string;
  /** Whether the auth server actually answered about this token. */
  answered: boolean;
  /** Whether a session is sitting in this browser's storage. */
  held: boolean;
  /** What the page's own resolution made of it. */
  author: { id?: string; email?: string } | null;
  rejected: boolean;
};

async function corpus(): Promise<Case[]> {
  const r = rng(20260819);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const out: Case[] = [];

  const add = async (label: string, answered: boolean, held: boolean, reply: () => Promise<Response>) => {
    let rejected = false;
    const author = await SCREEN.compiled(clientWith(held, reply), authCheckResult, QUIET)
      .catch(() => { rejected = true; return null; });
    out.push({ label, answered, held, author, rejected });
  };

  // The two ends of the rule, exactly as a reader meets them.
  await add("a session that genuinely ended", true, false, async () => json(200, {}));
  await add("a healthy read with a user in it", true, true, async () => json(200, USER));
  // A captive portal or a CDN error page: a 200 that is not the auth server.
  await add("HTML where the answer should be", false, true,
    async () => new Response("<html>sign in to the wifi</html>", { status: 200, headers: { "Content-Type": "text/html" } }));
  // Silence with genuinely nobody behind it: storage has nothing to fall back
  // on, so the report is anonymous because it is, not because we guessed.
  await add("silence, and no session in this browser", false, false,
    async () => { throw new TypeError("fetch failed"); });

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
  return {
    CASES: all,
    ANSWERS: all.filter((c) => c.answered),
    SILENCE: all.filter((c) => !c.answered),
  };
}

/* ------------------------------------------------------------------- tests */

test("the corpus is real client answers, on both sides of the ambiguity", async () => {
  const { CASES, ANSWERS, SILENCE } = await cases();
  assert.ok(CASES.length >= 28, `only ${CASES.length} cases`);
  assert.ok(ANSWERS.length >= 8, `only ${ANSWERS.length} answered cases`);
  assert.ok(SILENCE.length >= 8, `only ${SILENCE.length} unanswered cases`);

  // The interesting shapes, each of which the rule decides differently.
  assert.ok(ANSWERS.some((c) => c.held), "no refused-token case in the corpus");
  assert.ok(ANSWERS.some((c) => !c.held), "no genuine sign-out in the corpus");
  assert.ok(SILENCE.filter((c) => c.held).length >= 8,
    "the corpus never loses an answer while a session is sitting in storage");
  assert.ok(SILENCE.some((c) => !c.held),
    "the corpus never asks what silence means with nothing to fall back on");
  // A dead connection and a status are different code paths through the client
  // — one throws inside `fetch`, the other resolves — so both have to be here.
  assert.ok(SILENCE.filter((c) => c.label === "the connection never opened").length >= 4,
    "no dead-connection case in the corpus");
  for (const s of SILENT) {
    assert.ok(SILENCE.some((c) => c.label.endsWith(`: ${s}`)), `status ${s} never reached the client`);
  }
  for (const s of VERDICT) {
    assert.ok(ANSWERS.some((c) => c.label.endsWith(`: ${s}`)), `status ${s} never reached the client`);
  }
});

test("resolving who is reporting never fails by rejecting", async () => {
  const { CASES } = await cases();
  // The premise the whole rule rests on, taken from the library rather than
  // assumed about it: there is no failure here a `.catch` on the read would
  // see. Every one of them resolves, which is why the difference has to be
  // read out of a value.
  for (const c of CASES) {
    assert.equal(c.rejected, false, `${c.label}: arrived as a rejection`);
  }
});

test("a report keeps its author through every unanswered read", async () => {
  const { SILENCE } = await cases();
  for (const c of SILENCE.filter((x) => x.held)) {
    assert.equal(
      c.author?.id, USER.id,
      `${c.label}: a signed-in student's report was filed as anonymous`,
    );
    // The address is the other half of being able to reply, and it comes off
    // the same resolved user.
    assert.equal(c.author?.email, USER.email, `${c.label}: the report has no address to reply to`);
  }
  for (const c of SILENCE.filter((x) => !x.held)) {
    assert.equal(c.author, null, `${c.label}: a reporter was invented out of a failed read`);
  }
});

test("an answer is still acted on, in both directions", async () => {
  const { ANSWERS } = await cases();
  for (const c of ANSWERS) {
    if (c.label === "a healthy read with a user in it") {
      assert.equal(c.author?.id, USER.id, "a signed-in reader was not recognised");
      continue;
    }
    // A token the auth server looked at and refused is a signed-out reader,
    // stored session or not — falling back to storage there would file the
    // report under an account the server has just disowned.
    assert.equal(
      c.author, null,
      `${c.label}: an answered sign-out still produced an author`,
    );
  }
});

test("the fallback is storage, and it is reached only through silence", async () => {
  // The two halves of the rule, in the page's own text: the network read is
  // what decides, and `getSession` — which reads this browser's storage and
  // needs nothing from the network — is what answers when it couldn't.
  assert.match(SCREEN.body, /sharedGetUser\(supabase\)/, "the resolution asks nobody who is signed in");
  assert.match(SCREEN.body, /auth\.getSession\(\)/, "silence has nothing to fall back on");
  const fallback = SCREEN.body.indexOf("auth.getSession()");
  const verdict = SCREEN.body.indexOf("authCheckResult(");
  assert.ok(verdict > 0 && verdict < fallback,
    "the fallback is taken without first asking whether the read was answered");
  // One question, one place. A second `getUser()` elsewhere in the file is a
  // second copy of this decision, and the copy is where it goes wrong.
  assert.equal(
    CODE.split("sharedGetUser(").length - 1 + CODE.split("auth.getUser(").length - 1, 1,
    "who is reporting is decided in more than one place",
  );
});

test("both call sites file the report through that one resolution", async () => {
  // The effect that fills the form, and the send that runs before it lands.
  // Either one reading `getUser()` for itself puts the discarded-error bug
  // back, in the half of the page that still has it.
  const effect = CODE.slice(CODE.indexOf("useEffect(() => {"), CODE.indexOf("async function runSubmit"));
  assert.match(effect, /whoIsSignedIn\(\)/, "the mount lookup no longer goes through the resolution");
  assert.match(effect, /setEmail\(\(current\) => current \|\| user\.email \|\| ""\)/,
    "the address the resolution recovered is not the one the form carries");
  const submit = CODE.slice(CODE.indexOf("async function runSubmit"), CODE.indexOf("const submit ="));
  assert.match(submit, /if \(!authChecked\) \{[\s\S]*?whoIsSignedIn\(\)/,
    "a send before the lookup lands no longer goes through the resolution");
  // And what it resolves is what gets written down.
  assert.match(submit, /uid = user\?\.id \?\? null/, "the id written to the row is not the resolved one");
  assert.match(submit, /contact = contact \|\| user\?\.email \|\| ""/,
    "the address written to the row is not the resolved one");
  assert.match(submit, /user_id: uid/, "the row's author is not the id this page resolved");
  assert.match(submit, /email: contact \|\| null/, "the row's address is not the one this page resolved");
});
