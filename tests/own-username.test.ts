/**
 * "That username is taken" — about the student's own name, on the first screen
 * of their own account.
 *
 * /onboarding is not a screen only brand-new accounts see. Google sign-in
 * cannot tell a new account from a returning one so it sends everyone here,
 * and /auth routes new accounts through it on the way to wherever they were
 * going. The guard that forwards someone who already has a name is
 * best-effort by design — the profile read's error is deliberately dropped,
 * and tests/read-profile.test.ts licenses exactly that — so a read that fails,
 * or a save whose row landed while its response was lost, leaves a student
 * sitting on the form with their name already in `profiles`.
 *
 * They type it again. The availability check finds their own row and the
 * screen tells them the name is taken, with the field marked wrong. It is
 * theirs. Trying again never changes the answer. The two ways out are picking
 * a different name — which the save will happily write over the handle friend
 * search and the leaderboard look them up by — and leaving the signup they
 * just started.
 *
 * /settings and /profile had passed the signed-in user's id to
 * `isUsernameTaken` since the parameter was added; /onboarding was never
 * updated, and it is the screen the mistake hurts most. So the rule below is
 * not "onboarding passes an id" but the invariant that would have caught it:
 * every screen that asks whether a username is free on behalf of somebody
 * signed in excludes that person's own row. A fourth screen is covered by
 * being scanned, not by being remembered.
 *
 * `profiles.username` has no unique index anywhere in db/ —
 * db/profiles-unique.sql indexes `user_id`. `isUsernameTaken` is the whole of
 * what keeps two students off one name, which is why every screen has to call
 * it and why calling it with the wrong arguments is not a cosmetic slip.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";

import { isUsernameTaken } from "../lib/profile";
import { closeParen, skipString, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── every screen that asks, asks about everyone but you ───────────────

/**
 * Where `isUsernameTaken` is defined rather than called. Its own signature
 * contains the call shape this scan looks for, and a declaration is not a
 * screen asking a question.
 */
const DECLARED_IN = "lib/profile.ts";

/** The arguments of the call whose name starts at `at`, split at top-level commas. */
function argsOf(source: string, at: number): string[] {
  const open = source.indexOf("(", at);
  const inner = source.slice(open + 1, closeParen(source, open) - 1);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(inner, i); continue; }
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) { parts.push(inner.slice(start, i).trim()); start = i + 1; }
  }
  const last = inner.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

/** Every `isUsernameTaken(…)` call in the app, as [file, arguments]. */
function callSites(): [string, string[]][] {
  const out: [string, string[]][] = [];
  for (const [rel, raw] of sources()) {
    if (rel === DECLARED_IN) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\bisUsernameTaken\s*\(/g)) {
      out.push([rel, argsOf(code, m.index)]);
    }
  }
  return out;
}

test("the scan finds the screens it is meant to be watching", () => {
  // A source scan that matches nothing passes. This is the assertion that says
  // it is still looking at something — and at the three screens that rename,
  // by name, so a rewrite that moves the check somewhere else is noticed here
  // rather than by the guard below quietly having nothing left to guard.
  const files = new Set(callSites().map(([rel]) => rel));
  for (const screen of ["app/onboarding/page.tsx", "app/settings/page.tsx", "app/profile/page.tsx"]) {
    assert.ok(files.has(screen), `${screen} no longer checks whether the name is free`);
  }
});

test("every screen asking whether a name is free excludes the asker's own row", () => {
  // The third argument is `exceptUserId`. Leaving it off asks "does anybody
  // hold this name", which for somebody who already holds it answers yes — and
  // the screen turns that into "that username is taken" about the student
  // reading it, with no wording that can be retried into working.
  //
  // A caller with nobody signed in would be the one honest exception: with no
  // account there is no own row to exclude, and a public "is this handle free"
  // check on a signed-out page would rightly pass two arguments. No such
  // caller exists today — all three screens resolve a user id before they ask —
  // so any call without the id is the defect, and a signed-out one arriving
  // later has to be argued for here rather than slipped past by omission.
  for (const [rel, args] of callSites()) {
    assert.ok(args.length >= 3,
      `${rel} asks whether the name is free without saying whose it may already be`);
    assert.ok(args[2] && args[2] !== "undefined" && args[2] !== "null",
      `${rel} passes an empty own-id, which excludes nobody`);
  }
});

test("onboarding asks with the id it resolved, not the state that may not have arrived", () => {
  // `userId` is filled by the effect one round trip after mount, and this
  // screen's input is autoFocused — passing it here would exclude nobody for
  // the student who types fast, which is the same dead end by a slower route.
  // `uid` is `getSession()`'s answer, resolved and null-checked just above.
  const [[, args]] = callSites().filter(([rel]) => rel === "app/onboarding/page.tsx");
  assert.equal(args[2], "uid");
});

// ── the behaviour underneath, against a stub PostgREST ────────────────

type Row = Record<string, unknown>;

/**
 * A `profiles` table that actually applies the filters, so the chain
 * `isUsernameTaken` builds decides the answer rather than a fixture does.
 * tests/read-profile.test.ts records the filters; this one runs them.
 */
function profiles(rows: Row[]): SupabaseClient {
  return {
    from() {
      return {
        select() {
          let out = [...rows];
          const chain = {
            eq(col: string, val: unknown) { out = out.filter((r) => r[col] === val); return chain; },
            neq(col: string, val: unknown) { out = out.filter((r) => r[col] !== val); return chain; },
            limit(n: number) { out = out.slice(0, n); return chain; },
            then: (res: (v: { data: Row[]; error: null }) => unknown) =>
              Promise.resolve({ data: out, error: null }).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
}

/** One student, already holding the name they are about to retype. */
const HELD = [{ user_id: "me", username: "brandon" }];

test("a student retyping the name their own row already holds is told it is free", async () => {
  const { taken, error } = await isUsernameTaken(profiles(HELD), "brandon", "me");
  assert.equal(taken, false, "their own row is not somebody else holding the name");
  assert.equal(error, null);
});

test("the same name held by somebody else is still taken", async () => {
  // The exemption is one row wide. Excluding the asker must not turn into
  // excluding the check — two students on one name is what this function is
  // the only defence against, `profiles.username` having no unique index.
  const { taken, error } = await isUsernameTaken(
    profiles([{ user_id: "someone-else", username: "brandon" }]), "brandon", "me"
  );
  assert.equal(taken, true);
  assert.equal(error, null);
});

test("asking without the id calls the student's own name taken", async () => {
  // The defect itself, at the level below the screen: this is the answer
  // /onboarding was getting and showing as "that username is taken". Kept as a
  // test rather than deleted with the fix, because it is what makes the source
  // scan above mean something — the id is not decoration, and dropping it
  // changes the verdict on a name nobody else has.
  const { taken } = await isUsernameTaken(profiles(HELD), "brandon");
  assert.equal(taken, true);
});

test("a name nobody holds is free whether or not the asker is named", async () => {
  for (const except of [undefined, "me"]) {
    const { taken, error } = await isUsernameTaken(profiles(HELD), "someone-new", except);
    assert.equal(taken, false, String(except));
    assert.equal(error, null);
  }
});
