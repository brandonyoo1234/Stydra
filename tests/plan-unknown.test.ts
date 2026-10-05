/**
 * A plan nobody could read is not the free plan.
 *
 * `readPlan` answers null for exactly one thing: the query failed. Its docblock
 * has said since it was written that callers "should treat as unknown, never as
 * free". Every caller wrote `?? "free"` anyway, and on the screens that put
 * their whole body behind a plan check that turns a dropped request into the
 * upgrade wall — shown to somebody already subscribed, with a live checkout
 * button on it. The cheapest outcome is a confused subscriber; the expensive one
 * is a second subscription to the plan they already pay for.
 *
 * These are source guards. The rule they protect is a two-line pattern spread
 * across six files, so what has to hold is that no seventh caller writes it the
 * old way, and that every walled screen keeps a way back from a failed read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { readProfile, readPlan } from "../lib/profile";
import { block, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}

const SOURCES = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib")), ...walk(join(ROOT, "components"))];

/**
 * Every screen whose entire body is behind a plan check, with the exact
 * comparison that decides what a student sees. Each one reads null-as-free as
 * "show the wall", which is why each one has to catch null before it.
 *
 * /friends was the fourth until the paywall on it came off. It was the one
 * entry here that guarded nothing a subscriber pays for — the wall in front of
 * it was a client `if` over a PostgREST table that RLS governs, and RLS cannot
 * see a plan. Deleting the wall deleted this whole failure mode with it: there
 * is no plan read left on that screen to fail.
 */
const WALLED = [
  { file: "app/deepdive/page.tsx", wall: 'plan === "free" ? (', key: "setReloadKey" },
  // By rank rather than by name, since tests/plan-unrecognised.test.ts: the
  // comparison is still the one that decides what this screen shows, and null
  // still has to be caught before it — `planRank(null)` is -1, which walls.
  { file: "app/podcast/page.tsx", wall: 'planRank(plan) < planRank("max") ? (', key: "setReloadKey" },
  // /voice-tutor was the third until 2026-09-07. The tutor is metered now
  // rather than walled — PLAN_CHAT_QUOTA — so there is no comparison left on
  // that screen for an unknown plan to fall the wrong side of. It still holds
  // the plan as `string | null` and still shows PlanUnknown, which is now a
  // failed *session* read rather than a failed plan read; that screen's own
  // guards are in tests/plan-unknown-screen.test.ts, and what belongs here is
  // only the ordering between an unknown plan and a wall.
];

test("the walled screens are the ones this file thinks they are", () => {
  // Every guard that iterates a hand-written list can be emptied by a rename.
  assert.equal(WALLED.length, 2);
});

test("a failed plan read is never written in as the free plan", () => {
  // `(await readPlan(...)) ?? "free"` — the whole bug in one expression, and it
  // was in all six callers. `|| "free"` is the same mistake spelled differently.
  const guilty = SOURCES
    .filter((f) => /readPlan\([^)]*\)\s*\)?\s*(\?\?|\|\|)\s*"free"/.test(withoutComments(readFileSync(f, "utf8"))))
    .map((f) => relative(ROOT, f));
  assert.deepEqual(guilty, [], "these show the upgrade wall when a query times out");
});

test("the walled screens hold the plan as unknown, not as free", () => {
  for (const { file } of WALLED) {
    assert.match(
      src(file),
      /\[\s*plan\s*,\s*setPlan\s*\]\s*=\s*useState<string \| null>\(null\)/,
      `${file}: a plan that starts at a value shows that value's screen before the read lands`,
    );
  }
});

test("the walled screens decide the unknown case before the wall", () => {
  for (const { file, wall } of WALLED) {
    const s = src(file);
    const unknown = s.indexOf("plan === null");
    const walled = s.indexOf(wall);
    assert.ok(unknown !== -1, `${file}: nothing handles an unknown plan`);
    assert.ok(walled !== -1, `${file}: the wall comparison moved — update WALLED`);
    // Ordering, not presence: `null !== "max"` is true, so a podcast wall that
    // rendered first would greet an unknown plan with an upgrade button.
    assert.ok(unknown < walled, `${file}: the wall renders before the unknown plan is caught`);
  }
});

test("each of them offers a retry that re-runs the read", () => {
  for (const { file, key } of WALLED) {
    const s = withoutComments(src(file));
    // What the retry does, not how it is spelled. This used to look for the
    // one-line arrow verbatim, which said nothing about whether the arrow was
    // even the one handed to PlanUnknown, and stopped matching the moment a
    // handler had a second thing to do — putting the screen back to not having
    // read the library, per tests/library-not-yet-read.test.ts. So: find the
    // PlanUnknown, take its onRetry, follow it to a named handler if that is
    // what it is, and require the reload key to be bumped in there.
    const tagStart = s.indexOf("<PlanUnknown");
    assert.ok(tagStart !== -1, `${file}: nothing renders PlanUnknown`);
    const props = tag(s, tagStart);
    const at = props.indexOf("onRetry={");
    assert.ok(at !== -1, `${file}: PlanUnknown got no way to retry`);
    let handler = block(props, at + "onRetry=".length);
    const named = /^\{\s*(\w+)\s*\}$/.exec(handler);
    if (named) {
      const decl = new RegExp(String.raw`\b(?:const ${named[1]}\s*=|function ${named[1]}\s*\()`).exec(s);
      assert.ok(decl, `${file}: onRetry names ${named[1]}, which this file doesn't define`);
      handler = block(s, s.indexOf("{", decl.index + decl[0].length));
    }
    assert.ok(
      handler.includes(`${key}((k) => k + 1)`),
      `${file}: PlanUnknown's retry doesn't re-run the read`,
    );
    // And the key has to be what the loader depends on, or Retry is a button
    // that re-renders the same failure.
    const dep = new RegExp(`\\}, \\[[^\\]]*\\b${key.replace(/^set/, "").replace(/^./, (c) => c.toLowerCase())}\\b[^\\]]*\\]\\)`);
    assert.match(s, dep, `${file}: the retry key isn't a dependency of the load effect`);
  }
});

test("each of them remembers that the read failed, rather than that it hasn't answered", () => {
  for (const { file } of WALLED) {
    const s = src(file);
    // Derived from the read, not a constant: a screen that never sets this
    // shows the loading line forever, which is the same dead end wearing a
    // politer face. The null test itself is what distinguishes the two.
    assert.match(s, /setPlanFailed\([A-Za-z][\w.]*(?: |)[!=]== null\)/, `${file}: nothing records the failure`);
    assert.match(s, /failed=\{planFailed\}/, `${file}: the failure is recorded and then ignored`);
  }
});

test("the retry is on screen instead of the wall, not above it", () => {
  const s = src("components/PlanUnknown.tsx");
  assert.match(s, /<LoadFailed onRetry=\{onRetry\} \/>/, "no way out of a failed read");
  // The failed branch and the loading branch have to be different things. A
  // spinner that never resolves is bug #25 all over again, on every one.
  assert.match(s, /failed \?/, "the failure isn't distinguished from still-loading");
  for (const { file } of WALLED) {
    assert.match(src(file), /import PlanUnknown from "@\/components\/PlanUnknown";/, `${file} doesn't use it`);
  }
});

test("the podcast screen tells a failed profile read from an account with no profile", async () => {
  // It reads plan and portal URL together with readProfile, so its null check
  // is on `error` rather than on the row — and the two really are different:
  // no row with no error is a real account that simply has no profile yet.
  const s = src("app/podcast/page.tsx");
  assert.match(s, /error: profileError/, "the read's error is dropped");
  // That it leaves, not that leaving is all it does: the same branch now also
  // puts the pack list back to unread, since a plan that never arrived means a
  // library that is never read either.
  assert.match(s, /if \(profileError\)[^\n]*\breturn;/, "a failed read falls through to the plan default");

  const empty = await readProfile(fakeClient({ data: [], error: null }), "u");
  assert.equal(empty.row, null);
  assert.equal(empty.error, null);

  const failed = await readProfile(fakeClient({ data: null, error: BOOM }), "u");
  assert.equal(failed.row, null);
  assert.notEqual(failed.error, null);
});

test("the pack cap doesn't fire on a plan it couldn't read", async () => {
  // Both screens that spend a pack, held to the same line. enforcePlanQuota on
  // the server is what actually refuses, with the service role. An unknown plan
  // goes there rather than being told, by a client that doesn't know, that it
  // has used up free packs it may not have.
  //
  // readAllowance is where "unknown plan" and "count that failed" both become a
  // null allowance — the two halves of the same rule, since refusing on a
  // number that never arrived is the same guess from the other direction. So
  // what has to hold on each screen is that the refusal is inside the branch
  // that has one, and still names the plan it applies to. See lib/usage-month.
  for (const file of ["app/upload/page.tsx", "app/notes/page.tsx"]) {
    const s = withoutComments(src(file));
    assert.match(
      s,
      /const \{ allowance, plan: userPlan, error: usageError \} =\s*\n?\s*await readAllowance\(supabase, uid, "generate", PLAN_PACK_QUOTA\);/,
      `${file} no longer reads the allowance the way the refusal below it assumes`,
    );
    assert.match(
      s,
      /\} else if \(allowance\) \{/,
      `${file} acts on an allowance that may not be there`,
    );
    assert.match(
      s,
      /if \(userPlan === "free" && allowance\.used >= allowance\.quota\)/,
      `${file}'s cap stopped naming the plan it applies to`,
    );
  }
  assert.equal(await readPlan(fakeClient({ data: null, error: BOOM }), "u"), null);
});

test("the shell doesn't take the tutor away from a subscriber whose read failed", () => {
  const s = src("app/loading-wrapper.tsx");
  // `plan` starts at "free" here on purpose — hiding a tab is the small wrong.
  // Writing a *failed read* in as free is the other claim, and it sticks.
  // A read that throws is the same failed read, so it is handled here too
  // rather than escaping to the session read, which it once took for a
  // sign-out (tests/shell-session.test.ts).
  assert.match(s, /readPlan\(client, user\.id\)\.then\(\s*\n\s*\(p\) => \{ if \(p && !gone\) setPlan\(p\); \},/);
  assert.doesNotMatch(withoutComments(s), /readPlan\([^)]*\)[^;]*\?\? "free"/);
});

// ── the screen every signed-in visit starts on ─────────────────────────────

/**
 * /home isn't walled — its body renders for everybody — so it was never in the
 * table above, and it read `?? "free"` for longer than any of them. One dropped
 * request drew a Max subscriber the Free badge, an upgrade nudge, a banner
 * selling them Pro with two live checkout buttons on it, and padlocks on the
 * three features they were paying for. No banner said anything had failed,
 * because the failure had been dropped: `setLoadFailed` covered the packs, the
 * progress and the sessions, and not the profile.
 *
 * `usePlanRefresh` doesn't rescue this one. It re-reads on a tab switch, and
 * only once its own timestamp is stale — and that timestamp is set at mount.
 */
test("the home screen holds a plan it couldn't read as unknown, not as free", () => {
  const s = withoutComments(src("app/signed-in-home.tsx"));
  assert.match(
    // `string`, not `Plan`: the value is whatever Lemon Squeezy wrote on the
    // row, and the narrower type is what told six screens their comparisons
    // against three names were exhaustive.
    s, /const \[plan, setPlan\] = useState<string \| null>\(null\)/,
    "a plan that starts at a value shows that value's chrome before the read lands",
  );
  // `?? "free"` is the right reading of the row and the wrong reading of the
  // error, so it stays — behind the check that tells the two apart.
  assert.match(
    s, /if \(!profileRes\.error\) \{\s*\n\s*setPlan\(/,
    "the plan is written in from a read whose failure was dropped",
  );
  assert.match(
    s, /setLoad\(readSettled\([^)]*profileRes\.error/,
    "the student is never told the read that decides their plan failed",
  );
});

test("an unknown plan opens the feature cards rather than padlocking them", () => {
  // The padlocks here are decoration: /deepdive and /podcast check the plan on
  // the server. Guessing open costs a free student one screen that turns them
  // away; guessing shut costs a subscriber the three features they pay for.
  const s = withoutComments(src("app/signed-in-home.tsx"));
  assert.match(
    s, /function canAccess\(access: string\) \{[^}]*if \(!plan\) return true;/,
    "an unresolved plan decides the padlocks",
  );
});

test("nothing on the home screen reads an unknown plan as a plan it isn't", () => {
  const s = withoutComments(src("app/signed-in-home.tsx"));
  // `null !== "pro"` is true, so a negated comparison quietly answers "not
  // that plan" for a plan nobody could read — the same defect spelled
  // backwards, and the reason the walls in the table above are ordered.
  assert.doesNotMatch(s, /\bplan\s*!==\s*"/, "a negated plan comparison decides something here");
  // The two pieces of plan-shaped chrome that aren't a comparison stand down
  // rather than guess. The banner and the on-Pro line already do, by being
  // positive comparisons that a null fails.
  // `isPlan(plan)` is false for null as well as for a tier this build hasn't
  // heard of, so it stands the badge down in both cases — the one it was
  // written for here, and the one in tests/plan-unrecognised.test.ts.
  // `!pending` beside it is the buyer whose webhook is late
  // (tests/checkout-pending.test.ts); `isPlan` still leads.
  assert.match(s, /\{isPlan\(plan\) && !pending && \(/, "the nav badge names a plan the screen may not know");
  // `plan &&` still leads, which is what this line is about. What follows it
  // is the library count standing down for the same reason from the other
  // side: the nudge argues from a number of packs, and a library nobody could
  // read is not a number of packs. See tests/counts-from-a-read.test.ts.
  assert.match(s, /\{plan && (?:!pending && )?packsCount !== null && \(?\s*<UpgradeNudge/, "the upgrade nudge is offered before the plan is known");
});

// ── stubs ──────────────────────────────────────────────────────────────────

const BOOM = { message: "network", code: "08006", details: "", hint: "" } as PostgrestError;

/** A client whose profiles select resolves to the given rows or error. */
function fakeClient(result: { data: Record<string, unknown>[] | null; error: PostgrestError | null }) {
  return {
    from: () => ({
      select: () => {
        const chain = {
          eq: () => chain,
          then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
        };
        return chain;
      },
    }),
  } as unknown as SupabaseClient;
}
