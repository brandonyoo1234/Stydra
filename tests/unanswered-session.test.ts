/**
 * A sign-in form is a claim about the reader, and silence is not evidence for it.
 *
 * `supabase.auth.getUser()` is a network round trip. It reports "nobody is
 * signed in" for two facts that have nothing in common: the session is
 * genuinely over, and the question never reached the auth server — a dropped
 * socket, a 502 from the platform in front of GoTrue, a rate limit, a reply
 * that wasn't JSON. Every one of those resolves rather than throwing, and every
 * one of them resolves with `user: null`. The error beside it is the only thing
 * that tells them apart, which is exactly what /voice-tutor destructured away:
 *
 *     supabase.auth.getUser().then(async ({ data }) => {
 *       if (!data.user) { router.replace(signInHref(hereNow())); return; }
 *
 * One flaky request and a student who is signed in was replaced with a sign-in
 * form for the account they were already in. On this screen that costs more
 * than a wasted page: /voice-tutor is arrived at from the pack screen's Lecture
 * link with `?pack=N&mode=lecture`, so the navigation happens while a lecture
 * is being set up, and it takes the microphone and the speech session with it.
 * There was nothing to press and nothing to retry — the screen was gone.
 *
 * The rule is about knowledge rather than about which failures are common: a
 * reader may be moved to a sign-in form only on an answer. The auth server
 * answers by refusing the token — the statuses GoTrue refuses with — or by
 * there being no error at all. Everything else is silence, and silence must
 * leave the reader where they are with a way to ask again.
 *
 * Two things make this file more than a restatement of that sentence.
 *
 * The corpus is not written down. A real `@supabase/supabase-js` client, with a
 * real unexpired session in its storage, is pointed at a local HTTP server
 * standing in for GoTrue, and that server is made to fail in generated ways.
 * The errors the screens are then judged against are the ones supabase-js
 * actually produces — including the two a hand-written corpus would never
 * think of, where a 200 arrives with a body that will not parse. The same runs
 * prove the premise the rule rests on: none of these reject, and `user` is null
 * in every single one.
 *
 * And the guard each screen decides with is pulled out of the screen's own
 * source and *run*, rather than matched as text. A screen that stops telling
 * the two apart fails here in whichever way it stopped.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { authCheckResult } from "../lib/auth-screen";
import { isSessionOutage, isTokenRejected } from "../lib/supabase-errors";
import { sources, block, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------- the stand-in GoTrue */

/**
 * How the stand-in answers the next `GET /auth/v1/user`.
 *
 * `status: 0` is not a status at all — it is the socket being destroyed
 * mid-request, which is what a connection that dies looks like from the
 * client's side and the one outcome that arrives with no status to read.
 */
type Behaviour = {
  status: number;
  /** What comes back in the body: GoTrue's own JSON, a proxy's HTML, nothing. */
  body: "gotrue" | "html" | "empty";
  /** The auth server looked at the token and refused it. */
  verdict: boolean;
  label: string;
};

const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated" };

let behaviour: Behaviour | null = null;
let server: Server;
let origin = "";

async function startServer(): Promise<void> {
  server = createServer((req, res) => {
    const b = behaviour;
    // No behaviour set means the happy path: a live session, a real user.
    if (!b) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify(USER));
    }
    if (b.status === 0) return void req.socket.destroy();
    const payload =
      b.body === "gotrue" ? JSON.stringify({ code: b.status, msg: "no" })
        : b.body === "html" ? "<html><body>error</body></html>"
          : "";
    // Declared as JSON whatever is in it, on purpose: a proxy that answers for
    // a service it could not reach keeps the content type of the route it is
    // standing in front of, and a client that trusts the header is the client
    // this app ships.
    res.writeHead(b.status, { "Content-Type": "application/json" });
    res.end(payload);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

after(() => server.close());

/**
 * A browser client holding a session that has not expired.
 *
 * Seeded straight into storage rather than through `setSession`, which would
 * itself have to reach the server this file spends its time breaking. `exp` is
 * far enough out that nothing tries to refresh, so every `getUser()` below is
 * one request to `/auth/v1/user` and nothing else.
 */
const SESSION = {
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMTExIiwiZXhwIjo0MTAyNDQ0ODAwfQ.x",
  refresh_token: "refresh-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 4102444800,
  user: { ...USER, app_metadata: {}, user_metadata: {}, created_at: "2020-01-01T00:00:00.000Z" },
};

const KEY = "unanswered-session-test";

function signedInClient(): SupabaseClient {
  const store = new Map<string, string>([[KEY, JSON.stringify(SESSION)]]);
  return createClient(origin, "anon-key", {
    auth: {
      storageKey: KEY,
      storage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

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
 * The statuses that are the auth server's verdict on a token, written out here
 * rather than imported so this file states the rule instead of agreeing with
 * the implementation of it. 401 and 403 are GoTrue refusing the JWT; 400 is the
 * status supabase-js gives a session that genuinely ended.
 */
const VERDICT = [400, 401, 403];

/**
 * Outcomes that say nothing whatever about the token: a socket that died (0), a
 * gateway timeout (408/504/522), GoTrue asking us to slow down (429), its own
 * unspecified failure (500), and a platform answering for a service that did
 * not (502/503).
 */
const SILENT = [0, 408, 429, 500, 502, 503, 504, 522];

function behaviours(): Behaviour[] {
  const rand = rng(20260820);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: Behaviour[] = [];
  // Every silent status at least once, so no screen can pass by recognising
  // some of them, and every verdict status at least once for the same reason.
  for (const status of SILENT) out.push({ status, body: "gotrue", verdict: false, label: `silent ${status}` });
  for (const status of VERDICT) out.push({ status, body: "gotrue", verdict: true, label: `verdict ${status}` });
  // The two nobody writes down: a 200 whose body is a proxy's error page, and a
  // 200 with no body at all. Both are a reply the client cannot read, and both
  // come back with no status on them.
  out.push({ status: 200, body: "html", verdict: false, label: "200 that will not parse" });
  out.push({ status: 200, body: "empty", verdict: false, label: "200 with an empty body" });
  for (let i = 0; i < 48; i++) {
    const verdict = rand() < 0.4;
    // Not the dropped socket: one of those is enough to prove the case, and
    // supabase-js dumps the whole undici error to stderr for each one.
    const status = pick(verdict ? VERDICT : SILENT.filter((x) => x !== 0));
    // Bodies only vary on the silent half: a verdict is GoTrue speaking, and
    // what makes it a verdict is the status it speaks with.
    const body = verdict ? "gotrue" : pick(["gotrue", "html", "empty"] as const);
    out.push({ status, body, verdict, label: `${verdict ? "verdict" : "silent"} ${status} ${body}` });
  }
  return out;
}

type AuthFailure = { name?: string; status?: number } | null;
type Case = { error: AuthFailure; answered: boolean; label: string; user: unknown };

const CASES: Case[] = [];
/** The one read that comes back with somebody in it — the contrast case. */
let SIGNED_IN: Case | null = null;
/** True if any `getUser()` in the run below rejected instead of resolving. */
let rejected: string | null = null;

before(async () => {
  await startServer();
  const supabase = signedInClient();

  behaviour = null;
  const ok = await supabase.auth.getUser();
  SIGNED_IN = { error: ok.error, answered: true, label: "a live session", user: ok.data.user };

  for (const b of behaviours()) {
    behaviour = b;
    try {
      const { data, error } = await supabase.auth.getUser();
      CASES.push({ error, answered: b.verdict, label: b.label, user: data.user });
    } catch (e) {
      rejected = `${b.label}: ${String(e)}`;
    }
  }

  // A browser with nothing in storage: the genuine signed-out read, and the one
  // outcome that never leaves the machine. supabase-js answers it with
  // AuthSessionMissingError, which carries 400 — a verdict.
  behaviour = { status: 500, body: "gotrue", verdict: false, label: "unused" };
  const empty = createClient(origin, "anon-key", {
    auth: {
      storageKey: KEY,
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
    },
  });
  const none = await empty.auth.getUser();
  CASES.push({ error: none.error, answered: true, label: "no session in this browser", user: none.data.user });
  // And a read that came back clean with nobody in it. Not something GoTrue
  // does, which is why it is the one case here that isn't live: it is the arm
  // of the rule that says an absent error is an answer, and a guard that got it
  // backwards would report a signed-out student as an outage forever.
  CASES.push({ error: null, answered: true, label: "no error at all", user: null });

  behaviour = null;
});

const SILENCE = () => CASES.filter((c) => !c.answered);
const ANSWERS = () => CASES.filter((c) => c.answered);

test("asking and not being answered is not an exception — it is a null user", () => {
  assert.equal(rejected, null, `getUser() rejected: ${rejected}`);
  assert.ok(CASES.length >= 60, `only ${CASES.length} reads in the corpus`);
  for (const c of CASES) {
    assert.equal(c.user, null, `${c.label}: this read came back with a user in it`);
  }
  // The premise, stated as a test: nothing but the error slot separates these.
  assert.equal(new Set(CASES.map((c) => c.user)).size, 1, "the user slot varied across the corpus");
  // And the harness can still see a signed-in reader, so the run above is not
  // passing by having broken every request.
  assert.ok(SIGNED_IN?.user, "the contrast read found nobody either — the harness is broken");
  assert.equal(SIGNED_IN?.error ?? null, null, "the live session came back with an error");
});

test("the corpus exercises both halves of the ambiguity", () => {
  const silence = SILENCE();
  const answers = ANSWERS();
  assert.ok(silence.length >= 25, `only ${silence.length} unanswered reads`);
  assert.ok(answers.length >= 15, `only ${answers.length} answered reads`);
  const names = (cs: Case[]) => new Set(cs.map((c) => c.error?.name ?? "none"));
  assert.ok(names(silence).size >= 2, "silence is all one error class");
  assert.ok(names(answers).size >= 2, "the answers are all one error class");
  // The failure a status-blind reading gets most wrong: an error with no status
  // on it at all. The unparseable 200s are where it comes from.
  assert.ok(silence.some((c) => !c.error?.status), "no status-less failure reached the corpus");
  assert.ok(answers.some((c) => c.error === null), "no clean signed-out read in the corpus");
  // Every silent status the rule names actually arrived as one.
  for (const s of SILENT.filter((s) => s !== 0)) {
    assert.ok(silence.some((c) => c.error?.status === s), `status ${s} never reached the client`);
  }
  for (const s of VERDICT) {
    assert.ok(answers.some((c) => c.error?.status === s), `verdict ${s} never reached the client`);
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
 * The two spellings of the read: the client's own, and `sharedGetUser(client)`
 * (lib/shared-user.ts), which answers in the same shape. A scan that knew only
 * the first would read every screen that moved to the second as not asking.
 */
const READ = /auth\.getUser\(\)|sharedGetUser\(\w+\)/g;

/** Where the next read starts at or after `from`, and how long it is. */
function nextRead(code: string, from: number): { at: number; length: number } | null {
  READ.lastIndex = from;
  const m = READ.exec(code);
  return m ? { at: m.index, length: m[0].length } : null;
}

/** The names bound to Supabase's two answers, whichever shape the read is in. */
function bindings(code: string, at: number, length: number): { data: string | null; error: string | null } {
  const after = at + length;
  // Two shapes in the tree, and the defect lived in the second one: a `const {
  // … } = await …getUser()`, and a `…getUser().then(({ … }) => {`. A scan that
  // only knows the first reads a screen doing the second as not asking at all.
  const open = /^\s*\.then\s*\(/.test(code.slice(after, after + 40))
    ? code.indexOf("{", code.indexOf("(", after))
    : code.indexOf("{", code.lastIndexOf("const", at));
  if (open < 0) return { data: null, error: null };
  const pattern = block(code, open);
  const name = (field: string) => {
    const renamed = new RegExp(`\\b${field}\\s*:\\s*(\\w+)`).exec(pattern);
    if (renamed) return renamed[1];
    return new RegExp(`\\b${field}\\b`).test(pattern) ? field : null;
  };
  return { data: name("data"), error: name("error") };
}

/**
 * Every place in the app that asks the auth server who is reading and answers a
 * user-less result by sending them to a sign-in form.
 *
 * The population is the navigation, not the file: `app/loading-wrapper.tsx`
 * also links to /auth, and its own `getUser()` branch does no such thing, so it
 * is not what this rule is about. What is in scope is any branch that both saw
 * no user and replaced the screen because of it.
 */
/**
 * Screens that still send a reader away on a user-less read without ever
 * looking at the error. Empty, and it stays empty: the list is an upper bound
 * and nothing else — a screen that leaves it can never come back, and a screen
 * that is not on it may not join it. The test below is what does the
 * ratcheting, and with nothing on the list it reads as "no screen in the tree
 * does this".
 */
const KNOWN_UNGUARDED: string[] = [];

/** Screens found doing it, filled in by the scan below. */
const UNGUARDED: string[] = [];

function screens(): Screen[] {
  const out: Screen[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (let from = 0; ;) {
      const read = nextRead(code, from);
      if (!read) break;
      const { at } = read;
      from = at + 1;

      const { data, error: errName } = bindings(code, at, read.length);
      if (!data) continue;
      const at2 = code.indexOf(`!${data}.user`, at);
      if (at2 < 0) continue;

      const head = code.lastIndexOf("if (", at2);
      const condEnd = closeParen(code, head + 3);
      let cond = code.slice(head + 4, condEnd - 1);
      let body = block(code, code.indexOf("{", condEnd));
      const branch = body;
      // Only the branches that move the reader. Everything else in the tree
      // already keeps them where they are, which is the outcome this rule wants.
      if (!/router\.(push|replace)\(\s*signInHref\(/.test(branch)) continue;

      // Half of Supabase's answer thrown away: no user, no reason for it, and a
      // sign-in form drawn on the strength of it. Recorded rather than thrown,
      // so the test that owns this outcome can name the screen and say why.
      if (!errName) { UNGUARDED.push(rel); continue; }
      if (!cond.includes(errName)) {
        const inner = body.indexOf("if (");
        if (inner < 0) { UNGUARDED.push(rel); continue; }
        const innerEnd = closeParen(body, inner + 3);
        cond = body.slice(inner + 4, innerEnd - 1);
        body = block(body, body.indexOf("{", innerEnd));
      }
      if (!cond.includes(errName)) { UNGUARDED.push(rel); continue; }

      const compiled = new Function(
        "authCheckResult", "isSessionOutage", "isTokenRejected", data, errName,
        `return (${cond});`,
      ) as (a: unknown, b: unknown, c: unknown, d: unknown, e: AuthFailure) => unknown;

      out.push({
        rel,
        guard: (e) => Boolean(compiled(authCheckResult, isSessionOutage, isTokenRejected, { user: null }, e)),
        arm: body,
        branch,
      });
    }
  }
  return out;
}

const SCREENS = screens();

test("no screen sends a reader away on a question that was never answered", () => {
  for (const rel of UNGUARDED) {
    assert.ok(
      KNOWN_UNGUARDED.includes(rel),
      `${rel}: a user-less read sends the reader to a sign-in form without the error beside it ever being read`,
    );
  }
  // The list only shrinks. Anything on it that has since been fixed has to come
  // off, or the next screen to break this rule can hide behind a stale entry.
  for (const rel of KNOWN_UNGUARDED) {
    assert.ok(
      UNGUARDED.includes(rel),
      `${rel} no longer discards the error — take it off KNOWN_UNGUARDED so the list keeps meaning something`,
    );
  }
});

test("the population is every screen that answers a user-less read by leaving", () => {
  // Two on main before the sharedGetUser sweep, and the sweep changed how they
  // ask, not whether they leave: the count is pinned, not floored.
  assert.equal(SCREENS.length, 2, `${SCREENS.length} screens send a reader to sign in`);
  assert.ok(SCREENS.some((s) => s.rel === "app/voice-tutor/page.tsx"), "/voice-tutor fell out of the scan");
  assert.ok(SCREENS.some((s) => s.rel === "app/settings/page.tsx"), "/settings fell out of the scan");
});

test("a guard that always says the same thing is not a guard", () => {
  for (const s of SCREENS) {
    const seen = new Set(CASES.map((c) => s.guard(c.error)));
    assert.equal(seen.size, 2, `${s.rel}: the condition answers ${[...seen]} for every read in the corpus`);
  }
});

test("silence is never read as an answer about the session", () => {
  for (const s of SCREENS) {
    for (const c of SILENCE()) {
      assert.equal(s.guard(c.error), true, `${s.rel}: ${c.label} was taken for an answer`);
    }
  }
});

test("a reader is only moved to the sign-in form on the auth server's verdict", () => {
  for (const s of SCREENS) {
    for (const c of ANSWERS()) {
      assert.equal(s.guard(c.error), false, `${s.rel}: ${c.label} is an answer and was not acted on`);
    }
  }
});

test("recognising silence raises something the reader can act on", () => {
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
    assert.match(
      s.arm.trimEnd(),
      /\breturn;\s*\}$/,
      `${s.rel}: the failed-read branch falls through into the navigation under it`,
    );
  }
});

test("the reader's place still travels with a genuine sign-out", () => {
  for (const s of SCREENS) {
    assert.match(
      s.branch,
      /router\.(push|replace)\(signInHref\(hereNow\(\)\)\)/,
      `${s.rel}: a real sign-out no longer comes back to where the reader was`,
    );
    assert.match(s.branch.trimEnd(), /\breturn;\s*\}$/, `${s.rel}: the load runs on without a session`);
  }
});

test("the walker read a branch rather than the rest of the file", () => {
  for (const s of SCREENS) {
    assert.ok(s.branch.length < 3000, `${s.rel}: the no-user branch scanned is ${s.branch.length} chars — the walk overran`);
    assert.ok(s.arm.length <= s.branch.length, `${s.rel}: the silence arm is bigger than the branch holding it`);
    assert.equal(blockEnd(s.branch, 0), s.branch.length, `${s.rel}: the branch is not a balanced block`);
  }
});
