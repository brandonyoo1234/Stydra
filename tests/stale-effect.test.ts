/**
 * The Retry that puts the error back.
 *
 * Every screen in this app that can fail to load offers the same way out: a
 * Retry button whose handler is `setLoadFailed(false); setLoading(true);
 * setReloadKey((k) => k + 1)`. Bumping the key is a dep change, so the loading
 * effect runs again — but it does not stop the run it replaced. Two loads are
 * now in flight against the same setters, and the screen shows whichever
 * finishes last.
 *
 * Which is the wrong one, in the case Retry exists for. The student pressed it
 * because the first attempt failed; the first attempt is failing *slowly* —
 * a stalled request, a thirty-second deadline about to throw — and the retry
 * comes back first because the connection recovered. Then the abandoned attempt
 * lands, its `catch` runs, and `setLoadFailed(true)` puts the error banner back
 * over a screen that had already loaded. There is nothing to do but press Retry
 * again, and the same thing can happen again. The people this hits are the ones
 * on a bad connection, which is exactly the population Retry is for.
 *
 * `/share/[share_id]` has no Retry and gets caught by the same rule for a
 * different reason: its dep is the share id, two links in a row reuse the
 * component rather than remounting it, and the loser of that race puts one
 * pack's cards under the other's heading.
 *
 * The fix is a flag the effect's teardown clears — `let alive = true` … `return
 * () => { alive = false; }` — consulted after every await before anything is
 * written. React runs the teardown before the next run, so a replaced run's
 * flag is false by the time its request comes back and it writes nothing. The
 * name isn't fixed: `cancelled` is here too, and both the `if (!alive) return;`
 * and the `if (alive) setX(…)` spellings are accepted, because a rule that
 * demands one spelling is a rule that gets satisfied by renaming.
 *
 * An empty dep array is exempt, and by the rule rather than by a list: it runs
 * once per mount, so there is no second run for the first to be stale against.
 * Two effects with live deps are exempt by name below, both because a re-run
 * would write the same thing the first run wrote.
 *
 * There is no DOM here, so the wiring is checked by reading it. That makes the
 * checks text-ordered: a guard is credited if it appears between an await and a
 * write, not if control-flow analysis proves it runs. A guard hidden inside a
 * branch the write isn't in would be credited wrongly — worth knowing, and
 * still far better than not looking, since the failure this file is about is
 * silent and intermittent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, block, closeParen } from "./source-scan";

/** `setTimeout` and friends are not state, and every loader calls one. */
const NOT_STATE = /^set(?:Timeout|Interval|Immediate|Item|Attribute|Property)$/;

/** The declaration of a cancellation flag, whatever this file's author called it. */
const FLAG = /\b(?:let|const)\s+(alive|cancelled|canceled|ignore|stale)\b/;

/**
 * The two effects with live deps that may write unconditionally, and why.
 *
 * Keyed on the file and its dep array together, so adding a dep — the thing
 * that could make one of these races reachable — retires the exemption instead
 * of extending it.
 */
const EXEMPT = new Map<string, string>([
  ["app/onboarding/page.tsx [router, next]",
    // The only write is `setUserId(data.user.id)` from the session read. Two
    // runs read the same session and write the same id, so which one lands last
    // cannot be seen. `router` is stable and `next` is a query param on a screen
    // nothing navigates to from itself.
    "writes the session's own user id, which every run reads the same"],
  ["app/upload/page.tsx [packId, userId, title, studyGuide, keyConcepts, flashcards, t]",
    // The autosave. Its one write is `setError(t("upload.editSaveFailed"))`,
    // about a save that really did fail; a later keystroke changing the deps
    // does not make that untrue, and the banner should stay. The stamp it
    // compares against is a ref on purpose — it has to survive the re-run.
    "reports a save that really failed, which the next keystroke does not undo"],
]);

type Effect = {
  rel: string;
  line: number;
  /** The whole `useEffect(…)` call, comments stripped. */
  call: string;
  /** The dep array as written, or null if there isn't one. */
  deps: string | null;
  /** The cancellation flag's name, or null if the effect declares none. */
  flag: string | null;
};

/** The dep array of a `useEffect(` call: what follows its callback body. */
function depsOf(call: string): string | null {
  const brace = call.indexOf("{");
  if (brace < 0) return null;
  const body = block(call, brace);
  const m = /^\s*,\s*(\[[^\]]*\])\s*\)$/.exec(call.slice(brace + body.length));
  return m ? m[1].replace(/\s+/g, " ") : null;
}

/**
 * Every effect that waits for something and then writes state.
 *
 * An effect with no await and no `.then` finishes before anything else can
 * start, so it cannot be raced. An effect that waits but writes nothing has
 * nothing to write late.
 */
function asyncEffects(): Effect[] {
  const out: Effect[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/useEffect\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      const call = code.slice(open, closeParen(code, open));
      const wait = call.search(/\bawait\b|\.then\s*\(/);
      if (wait < 0) continue;
      const writes = [...call.slice(wait).matchAll(/\bset[A-Z]\w*(?=\s*\()/g)]
        .filter((s) => !NOT_STATE.test(s[0]));
      if (writes.length === 0) continue;
      const flag = FLAG.exec(call);
      out.push({
        rel,
        line: code.slice(0, m.index).split("\n").length,
        call,
        deps: depsOf(call),
        flag: flag ? flag[1] : null,
      });
    }
  }
  return out;
}

const ASYNC = asyncEffects();
const GUARDED = ASYNC.filter((e) => e.flag !== null);
const where = (e: Effect) => `${e.rel}:${e.line} deps=${e.deps ?? "(none)"}`;

/** Every write in `call`, paired with the last await before it. */
function writesAfterWaiting(call: string): { name: string; from: number; at: number }[] {
  const waits = [...call.matchAll(/\bawait\b|\.then\s*\(/g)].map((w) => w.index);
  const out: { name: string; from: number; at: number }[] = [];
  for (const w of call.matchAll(/\bset[A-Z]\w*(?=\s*\()/g)) {
    if (NOT_STATE.test(w[0])) continue;
    const from = waits.filter((i) => i < w.index).pop();
    if (from !== undefined) out.push({ name: w[0], from, at: w.index });
  }
  return out;
}

test("an async effect whose deps can change disowns the run it replaced", () => {
  const offenders = ASYNC
    .filter((e) => e.flag === null && e.deps !== "[]")
    .filter((e) => !EXEMPT.has(`${e.rel} ${e.deps}`))
    .map(where);
  assert.deepEqual(offenders, [],
    "a dep change starts a second run without stopping the first, and the loser writes last");
});

test("a guard that is declared is also cleared", () => {
  // A flag nobody sets to false is a flag that is always true: every check
  // passes, the file reads as guarded, and the race is exactly as it was.
  const dangling = GUARDED
    .filter((e) => !new RegExp(`return \\(\\)\\s*=>\\s*\\{[^}]*\\b${e.flag}\\b[^}]*\\}`).test(e.call))
    .map((e) => `${where(e)} declares ${e.flag} and never clears it`);
  assert.deepEqual(dangling, [], "React clears it in the teardown or not at all");
});

test("nothing a replaced run read reaches the screen", () => {
  // The check has to sit between the await and the write. One at the top of the
  // effect is checked before the request that makes it go stale.
  const holes: string[] = [];
  for (const e of GUARDED) {
    const seen = new Set<string>();
    for (const w of writesAfterWaiting(e.call)) {
      if (new RegExp(`\\b${e.flag}\\b`).test(e.call.slice(w.from, w.at))) continue;
      if (seen.has(w.name)) continue;
      seen.add(w.name);
      holes.push(`${where(e)} → ${w.name}() is written without checking ${e.flag}`);
    }
  }
  assert.deepEqual(holes, [], "a write reachable from an await with no guard in between");
});

test("the failure arms check the guard too", () => {
  // This is where the defect actually bit. A `catch` that sets the error flag
  // unconditionally is a banner the abandoned attempt puts back over the screen
  // the retry already loaded — and the guards in the success path above it do
  // nothing about that, because the failure path skipped them.
  const arms: string[] = [];
  for (const e of GUARDED) {
    const check = (kind: string, body: string) => {
      const writes = [...body.matchAll(/\bset[A-Z]\w*(?=\s*\()/g)].filter((s) => !NOT_STATE.test(s[0]));
      if (!writes.length) return;
      if (new RegExp(`\\b${e.flag}\\b`).test(body)) return;
      arms.push(`${where(e)} → ${kind} writes ${writes[0][0]}() without checking ${e.flag}`);
    };
    for (const c of e.call.matchAll(/\bcatch\s*(?:\([^)]*\))?\s*\{/g)) {
      check("catch", block(e.call, c.index + c[0].length - 1));
    }
    for (const c of e.call.matchAll(/\bfinally\s*\{/g)) {
      check("finally", block(e.call, c.index + c[0].length - 1));
    }
    for (const c of e.call.matchAll(/\.catch\s*\(/g)) {
      check(".catch()", e.call.slice(c.index, closeParen(e.call, c.index + c[0].length - 1)));
    }
  }
  assert.deepEqual(arms, [], "the abandoned attempt's failure lands over the retry's success");
});

test("every Retry that restarts a load restarts a guarded one", () => {
  // `set…((k) => k + 1)` is how all fifteen retries in this app work: bump a
  // number that is in a loading effect's deps. This is the rule stated from the
  // other end — from the button rather than the effect — so a new screen that
  // copies the Retry pattern without the guard is caught even if its effect
  // somehow reads as guarded to the scan above.
  const unguarded: string[] = [];
  let keys = 0;
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    const bumped = new Set(
      [...code.matchAll(/\bset([A-Z]\w*)\(\(k\) => k \+ 1\)/g)]
        .map((m) => m[1][0].toLowerCase() + m[1].slice(1)),
    );
    for (const key of bumped) {
      keys++;
      const effects = ASYNC.filter((e) => e.rel === rel && new RegExp(`\\b${key}\\b`).test(e.deps ?? ""));
      if (!effects.length) {
        unguarded.push(`${rel}: nothing loads on ${key}`);
      } else if (effects.some((e) => e.flag === null)) {
        unguarded.push(`${rel}: ${key} restarts an unguarded load`);
      }
    }
  }
  assert.deepEqual(unguarded, [], "Retry starts a second load without stopping the first");
  assert.ok(keys >= 15, `only ${keys} retry keys found — did the scan stop matching?`);
});

test("the exemptions still name effects that are really unguarded", () => {
  // A list checked against nothing drifts. If one of these grows a guard, or
  // moves, or has a dep added, the entry has to go rather than sit here
  // exempting whatever ends up matching its key next.
  const unguarded = new Set(
    ASYNC.filter((e) => e.flag === null).map((e) => `${e.rel} ${e.deps}`),
  );
  const stale = [...EXEMPT.keys()].filter((k) => !unguarded.has(k));
  assert.deepEqual(stale, [], "an exemption for an effect that no longer needs one");
});

test("the scan still finds the effects the rule was written about", () => {
  // Not targets to hit: the numbers that were there when the rule was written,
  // so an effect that stops being matched is noticed rather than passing by not
  // being looked at. Twenty-three guarded, six not — four of those with `[]`
  // deps and the two named above.
  assert.ok(ASYNC.length >= 29, `only ${ASYNC.length} async effects found — did the scan stop matching?`);
  assert.ok(GUARDED.length >= 23, `only ${GUARDED.length} guarded — a guard was removed, not just moved`);
  const files = new Set(GUARDED.map((e) => e.rel));
  assert.ok(files.size >= 23, `${files.size} files — a whole file stopped being scanned`);
  // Every effect this file credits has to have a real teardown to credit, so a
  // scan that quietly stopped finding dep arrays would show up here.
  assert.ok(GUARDED.every((e) => e.deps !== null), "an effect with no dep array runs on every render");
});
