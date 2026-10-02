/**
 * A control that can fail is a promise that it will say so.
 *
 * /settings' "Forgot your password?" is a line of grey text with no pending
 * state, no disabled state and nothing beside it — the whole of its answer is
 * the sentence that appears under the form afterwards. It read the `error`
 * Supabase hands back and worded that properly, and it had nothing at all
 * under the other way the same failure arrives: `resetPasswordForEmail`
 * returns an error when the auth server refuses, and *throws* when the request
 * never left the browser. A dropped connection, a DNS failure, a captive
 * portal, an extension that blocks the request — all of those threw straight
 * past the function.
 *
 * Nothing changed on screen. Not a message, not the link, not a spinner. The
 * press was indistinguishable from not having pressed, so the person on the
 * other end of it — someone who cannot get into their own account — was left
 * waiting for an email that had never been asked for. Every other action on
 * this page already caught its own throw; the sibling of this one over on
 * /auth catches, reports and clears a loading flag. This was the last control
 * on the page whose failure was silent.
 *
 * The rule the tests below encode is not "wrap this call in a try": it is that
 * an action a student can start must end with something on the screen for
 * every way it can fail, and that the two channels Supabase reports failure
 * through are one event to the person who pressed the button. The handler is
 * not read as text for that — it is lifted out of the page's own source and
 * *run* against a generated corpus of both kinds of failure, and every run has
 * to end with a translatable sentence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthUnknownError,
} from "@supabase/supabase-js";
import { authErrorKey, AUTH_CODE_KEYS } from "../lib/auth-errors";
import { thrownMessageKey, RequestTimeoutError } from "../lib/fetch-deadline";
import en from "../lib/i18n/dictionaries/en";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { withReadersLanguage } from "../lib/i18n/account-language";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/** A dotted key, resolved against the dictionary the app ships. */
function phrase(key: string): string | undefined {
  let node: unknown = en;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/* ------------------------------------------------- the handler, as written */

type Msg = { type?: string; key?: string; vars?: Record<string, unknown> } | null;
type Run = { msgs: Msg[]; sent: string[] };

/**
 * The body of `runForgotPassword`, lifted out of the page and made callable.
 *
 * Compiled rather than matched, so what these tests exercise is the code that
 * ships. Its whole world is the nine names below; a handler that reaches for
 * an eighth fails here loudly rather than being quietly half-tested.
 */
function forgotPasswordRunner(): (email: string, answer: () => unknown) => Promise<Run> {
  const at = SETTINGS.indexOf("async function runForgotPassword()");
  assert.ok(at > 0, "runForgotPassword is gone from /settings");
  const body = block(SETTINGS, SETTINGS.indexOf("{", at));
  const inner = body.slice(1, -1);
  const compiled = new Function(
    "email", "supabase", "window", "console", "setPasswordMsg", "authErrorKey", "thrownMessageKey",
    "withReadersLanguage", "wanted",
    `return (async () => { ${inner} })();`,
  ) as (...a: unknown[]) => Promise<void>;

  return async (email, answer) => {
    const run: Run = { msgs: [], sent: [] };
    const supabase = {
      auth: {
        resetPasswordForEmail: async (address: string, opts: { redirectTo?: string }) => {
          run.sent.push(`${address} -> ${opts?.redirectTo ?? ""}`);
          const outcome = answer();
          // The two channels: a value that comes back, or one that is thrown.
          if (outcome instanceof ThrownBy) throw outcome.value;
          return { data: {}, error: outcome };
        },
      },
    };
    await compiled(
      email, supabase,
      { location: { origin: "https://stydra.test" } },
      { error: () => {} },
      (m: Msg) => { run.msgs.push(m); },
      authErrorKey, thrownMessageKey,
      // The reader of this run asked for Sinhala, so the link has to say so.
      withReadersLanguage, "si",
    );
    return run;
  };
}

/** Marks a corpus outcome as arriving by throw rather than by return. */
class ThrownBy {
  constructor(readonly value: unknown) {}
}

/* ------------------------------------------------------------------ corpus */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Failure = { outcome: unknown; thrown: boolean; label: string };

/**
 * Every way this one call can fail, generated rather than listed.
 *
 * Returned: the codes the app has words for, codes it hasn't, and an error
 * carrying no code at all. Thrown: what a browser raises when a request never
 * completes — a fetch that failed, an abort, a timeout of ours — plus the
 * values that are not errors at all, because a `catch` binds whatever was
 * thrown and a string has no `.code` to read.
 */
function corpus(): Failure[] {
  const rand = rng(20260818);
  const known = Object.keys(AUTH_CODE_KEYS);
  const unknown = ["teapot", "quota_exceeded", "mfa_challenge_expired", ""];
  const out: Failure[] = [];

  for (let i = 0; i < 40; i++) {
    const named = rand() < 0.6;
    const code = named
      ? known[Math.floor(rand() * known.length)]
      : unknown[Math.floor(rand() * unknown.length)];
    const status = [400, 401, 422, 429, 500, 503][Math.floor(rand() * 6)];
    const outcome = rand() < 0.5
      ? new AuthApiError(`refused ${code}`, status, code || undefined)
      : Object.assign(new Error(`refused ${code}`), { code: code || undefined, status });
    out.push({ outcome, thrown: false, label: `returned ${code || "no code"}` });
  }
  // A refusal with nothing on it at all: the shape a `?.code` read must survive.
  out.push({ outcome: { message: "refused" }, thrown: false, label: "returned bare object" });

  const throwables: [string, () => unknown][] = [
    ["TypeError fetch", () => new TypeError("Failed to fetch")],
    ["AuthRetryableFetchError", () => new AuthRetryableFetchError("offline", 0)],
    ["AuthUnknownError", () => new AuthUnknownError("not JSON", new Error("<html>"))],
    ["RequestTimeoutError", () => new RequestTimeoutError("took too long")],
    ["DOMException abort", () => new DOMException("aborted", "AbortError")],
    ["a string", () => "boom"],
    ["null", () => null],
    ["undefined", () => undefined],
    ["a plain object", () => ({ code: "over_email_send_rate_limit" })],
  ];
  for (const [label, make] of throwables) out.push({ outcome: new ThrownBy(make()), thrown: true, label });
  for (let i = 0; i < 24; i++) {
    const [label, make] = throwables[Math.floor(rand() * throwables.length)];
    out.push({ outcome: new ThrownBy(make()), thrown: true, label: `${label} #${i}` });
  }
  return out;
}

const FAILURES = corpus();
const THROWN = FAILURES.filter((f) => f.thrown);
const RETURNED = FAILURES.filter((f) => !f.thrown);

test("the corpus covers both channels a failure arrives through", () => {
  assert.ok(THROWN.length >= 15, `only ${THROWN.length} thrown failures`);
  assert.ok(RETURNED.length >= 15, `only ${RETURNED.length} returned failures`);
  assert.ok(
    new Set(THROWN.map((f) => f.label.split(" #")[0])).size >= 5,
    "the thrown half is all one kind of failure",
  );
  assert.ok(
    THROWN.some((f) => !((f.outcome as ThrownBy).value instanceof Error)),
    "nothing that isn't an Error is ever thrown at the handler",
  );
  assert.ok(
    RETURNED.some((f) => authErrorKey(f.outcome) !== "auth.genericError"),
    "no refusal the app has its own words for",
  );
  assert.ok(
    RETURNED.some((f) => authErrorKey(f.outcome) === "auth.genericError"),
    "no refusal the app has no words for",
  );
});

/* ------------------------------------------------------------------- rules */

const run = forgotPasswordRunner();

test("every way the reset request can fail leaves a sentence on the screen", async () => {
  for (const f of FAILURES) {
    const r = await run("student@example.com", () => f.outcome);
    const last = r.msgs[r.msgs.length - 1];
    assert.ok(last, `${f.label}: the press changed nothing on the screen`);
    assert.equal(last.type, "error", `${f.label}: reported as something other than a failure`);
    assert.ok(last.key, `${f.label}: a message with no sentence in it`);
    assert.ok(phrase(last.key!), `${f.label}: "${last.key}" is not in the dictionary`);
  }
});

test("a failure is never reported as an email that went out", async () => {
  for (const f of FAILURES) {
    const r = await run("student@example.com", () => f.outcome);
    assert.ok(
      !r.msgs.some((m) => m?.type === "success"),
      `${f.label}: the screen said the reset email was sent`,
    );
  }
});

test("the message clears before the attempt and is replaced by its verdict", async () => {
  for (const f of FAILURES) {
    const r = await run("student@example.com", () => f.outcome);
    assert.equal(r.msgs[0], null, `${f.label}: the previous attempt's sentence stayed up during this one`);
    assert.equal(r.msgs.length, 2, `${f.label}: ${r.msgs.length} messages for one press`);
  }
});

test("a request that succeeded says so, to the address it went to", async () => {
  const r = await run("student@example.com", () => null);
  const last = r.msgs[r.msgs.length - 1]!;
  assert.equal(last.type, "success");
  assert.equal(last.key, "settings.resetEmailSent");
  assert.equal(last.vars?.email, "student@example.com");
  assert.ok(phrase(last.key!), "the success sentence is not in the dictionary");
  assert.match(r.sent[0], /-> https:\/\/stydra\.test\/reset-password\?lang=si$/,
    "the link points back at the wall it exists to get around, or lost the language it was asked for in");
});

test("no address means no request and no claim that one was made", async () => {
  const r = await run("", () => null);
  assert.deepEqual(r.sent, [], "a reset was requested for nobody");
  assert.ok(!r.msgs.some((m) => m?.type === "success"), "the screen claimed an email it never asked for");
});

/* --------------------------------- the same rule, over every other control */

/**
 * The actions a student can start from this page: the ones wired to a control,
 * followed through the `useSingleFlight` wrappers the controls actually name.
 * `changePassword` is deliberately not among them — nothing on screen raises
 * it, and its caller is holding the catch.
 */
function startableHandlers(): [string, string][] {
  const alias = new Map<string, string>();
  for (const m of SETTINGS.matchAll(/const\s+(\w+)\s*=\s*useSingleFlight\((\w+)\)/g)) alias.set(m[1], m[2]);

  // Every identifier inside an `on…={…}`, whether it is called there
  // (`() => void updateEmail()`) or handed over whole (`onClick={deleteAccount}`).
  // The braces are matched rather than scanned to the first `}`: these handlers
  // hold arrow bodies, objects and template literals of their own.
  const named = new Set<string>();
  for (const m of SETTINGS.matchAll(/\bon[A-Z]\w*=\{/g)) {
    const expr = block(SETTINGS, m.index + m[0].length - 1);
    for (const id of expr.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) named.add(alias.get(id[1]) ?? id[1]);
  }

  const out: [string, string][] = [];
  for (const m of SETTINGS.matchAll(/\basync function (\w+)\s*\(/g)) {
    if (!named.has(m[1])) continue;
    out.push([m[1], block(SETTINGS, SETTINGS.indexOf("{", m.index + m[0].length))]);
  }
  return out;
}

const HANDLERS = startableHandlers();

test("the page's startable actions are all found", () => {
  const names = HANDLERS.map(([n]) => n);
  assert.ok(names.length >= 8, `only found ${names.length} startable actions: ${names.join(", ")}`);
  for (const expected of ["runForgotPassword", "runUpdateEmail", "toggleReminders", "uploadAvatar"]) {
    assert.ok(names.includes(expected), `${expected} is not reachable from any control`);
  }
  assert.ok(!names.includes("changePassword"), "changePassword is not raised by a control and should not be scanned");
});

/**
 * The arm that catches for the action as a whole.
 *
 * Some of these have a second, inner `catch` around a step that is allowed to
 * fail on its own — the leaving reason a deletion records best-effort. That one
 * is not the action's answer, and reading it as one would let a handler pass
 * this rule while its real failure still went unmentioned. The arm that closes
 * last is the one wrapped around the rest.
 */
function answeringArm(body: string): string | null {
  let last: string | null = null;
  let end = -1;
  for (const m of body.matchAll(/\bcatch\b/g)) {
    const open = body.indexOf("{", m.index);
    if (open < 0) continue;
    const arm = block(body, open);
    if (open + arm.length > end) { end = open + arm.length; last = arm; }
  }
  return last;
}

test("nothing a student can start fails without saying anything", () => {
  for (const [name, body] of HANDLERS) {
    const arm = answeringArm(body);
    assert.ok(arm, `${name}: a throw from this action leaves the screen exactly as it was`);
    assert.match(
      arm!,
      /set\w*(Msg|State)\(/,
      `${name}: the throw is caught and then nothing is said about it`,
    );
  }
});
