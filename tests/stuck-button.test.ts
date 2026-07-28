/**
 * The button that never comes back.
 *
 * Every action in this app raises a flag while it runs — `saving`, `joining`,
 * `streaming`, `grading` — and every one of those flags is wired to a
 * `disabled=` prop. That is the right pattern: it stops a double-click buying
 * two of the same generation (task #94). It also means the flag is the only
 * thing standing between a student and the control they just pressed, and a
 * flag is a `useState` boolean that nothing on earth will clear except the code
 * that set it.
 *
 * So a throw is the whole problem. `setSaving(true)` … `await` … reject, and
 * the `setSaving(false)` sitting after the `catch` is skipped. What the student
 * sees is a greyed-out button, no error, and no second attempt short of a
 * reload — and a reload on /upload or /notes is the pack they just paid for in
 * tokens and monthly quota. Task #153 made this reachable rather than
 * theoretical: `fetchWithDeadline` *throws* after thirty seconds where the
 * browser used to wait forever, so every one of these functions now has a real
 * path that ends in a rejection.
 *
 * Two rules, and they are one idea:
 *
 *   1. Once the flag is up, a throw has to reach a `setFlag(false)`. In
 *      practice that means a `try` with a `finally` that clears it — or a
 *      `catch` that does, where the success path deliberately hands the flag to
 *      somebody else (app/podcast's `speak` returns while the audio is still
 *      playing; `onEnd` owns `playing` from there).
 *   2. Nothing that can throw may run between the flag going up and that `try`.
 *      A guard on the wrong side of the brace is not a guard, and both of the
 *      ones this found were real: `newShareId()` calls
 *      `crypto.getRandomValues`, which is not defined outside a secure context,
 *      and /settings wrote its churn note over the network before opening the
 *      try that clears the Delete button.
 *
 * Scope is async functions. A synchronous one can only throw from the
 * statements around the flag, which are in plain sight; /podcast's `playScript`
 * raises `playing` as its last act and needs nothing.
 *
 * Which flags count: the ones a `disabled=` prop reads, found by looking rather
 * than by listing, so a new button is in scope the day it is written. `VIEW_GATES`
 * is the short hand-written addition for flags that gate a whole view instead of
 * one control — /podcast renders `{generating && …}` over its entire body, so a
 * stuck flag there isn't a dead button, it's a screen that says "Generating…"
 * forever with no error and no way back.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, blockEnd, skipString } from "./source-scan";

/** Flags that gate a whole view rather than one control. See the note above. */
const VIEW_GATES: Record<string, string[]> = {
  "app/podcast/page.tsx": ["generating", "playing"],
};

const setterOf = (flag: string) => `set${flag[0].toUpperCase()}${flag.slice(1)}`;

/**
 * Named `function` declarations and arrow consts, with their bodies.
 *
 * `async` is captured because the rule only applies to functions that have an
 * `await` to be thrown at — see the scope note above.
 */
const FN = /\b(async\s+)?function\s+(\w+)\s*\([^)]*\)\s*(?::\s*[^{;=]+?)?\s*\{|\b(?:const|let)\s+(\w+)\s*(?::[^=]+?)?=\s*(async\s*)?\([^)]*\)\s*(?::\s*[^={;]+?)?\s*=>\s*\{/g;

type Fn = { name: string; async: boolean; open: number; end: number };

function functions(code: string): Fn[] {
  const out: Fn[] = [];
  for (const m of code.matchAll(FN)) {
    const open = m.index + m[0].length - 1;
    out.push({
      name: m[2] ?? m[3],
      async: Boolean(m[1] ?? m[4]),
      open,
      end: blockEnd(code, open),
    });
  }
  return out;
}

/** The flags a file's own markup disables a control on, plus its view gates. */
function busyFlags(rel: string, code: string): string[] {
  const named = new Set<string>(VIEW_GATES[rel] ?? []);
  for (const m of code.matchAll(/disabled=\{([^}]*)\}/g)) {
    for (const id of m[1].matchAll(/\b([a-z]\w*)\b/g)) named.add(id[1]);
  }
  // `disabled={i > 0}` and `disabled={!pack}` both put things in that set that
  // are not state. The declaration is what makes one a flag.
  return [...named].filter((v) => new RegExp(`const \\[${v}, ${setterOf(v)}\\]`).test(code));
}

/**
 * A call to `=> {` closure inside `gap` doesn't run there — it runs later,
 * inside the try, when whatever was handed the closure calls it. Blanking those
 * bodies is what keeps rule 2 from flagging the stream handlers that /try and
 * /upload declare before opening their request.
 */
function withoutClosureBodies(gap: string): string {
  let out = gap;
  for (;;) {
    const m = /=>\s*\{/.exec(out);
    if (!m) return out;
    const open = m.index + m[0].length - 1;
    out = out.slice(0, m.index) + "=> " + out.slice(blockEnd(out, open));
  }
}

/**
 * The offset of the first `try` in `rest` that is a statement at the same level
 * as the raise, rather than one nested inside a branch or a loop, or -1.
 *
 * *First*, and at that level, is the whole of it. Everything before it is
 * unguarded, which is rule 2. Everything after its handlers have run has the
 * flag already down, which is nobody's problem. So the first one is the one
 * that has to do the clearing — the study screen graded the answer in one try
 * and cleared `grading` in a second one after it, and a throw out of the first
 * one's `catch` went past both. Depth matters for the same reason: /settings
 * wraps its churn-note write in its own swallowing try, and reading that as
 * the answer would call the Delete button guarded by a catch that only logs.
 */
function topLevelTry(rest: string): number {
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(rest, i); continue; }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth === 0 && rest.startsWith("try {", i)) return i;
  }
  return -1;
}

/**
 * The `catch`/`finally` clauses hanging off the try that ends at `from`.
 *
 * Only those, and this is the whole point of the check: with the rest of the
 * function included, a `setSaving(false)` sitting *after* the try — the exact
 * line a throw skips, the bug this file is about — reads as a clear.
 */
function handlerClauses(source: string, from: number): string {
  let at = from;
  let out = "";
  for (;;) {
    const m = /^\s*(catch\s*(?:\([^)]*\))?\s*|finally\s*)\{/.exec(source.slice(at));
    if (!m) return out;
    const open = at + m[0].length - 1;
    const end = blockEnd(source, open);
    out += source.slice(at, end);
    at = end;
  }
}

/** Callables that are not a function this code could have written wrong. */
const NOT_A_CALL = /^(if|for|while|switch|catch|return|typeof|await)$/;

type Raise = {
  rel: string;
  fn: string;
  setter: string;
  /** Whether a catch or finally on that try clears the flag. */
  cleared: boolean;
  /** What runs between the flag going up and that try, closures blanked. */
  gap: string | null;
};

function raises(): Raise[] {
  const out: Raise[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    const flags = busyFlags(rel, code);
    if (!flags.length) continue;
    const fns = functions(code);

    for (const flag of flags) {
      const setter = setterOf(flag);
      for (const up of code.matchAll(new RegExp(`\\b${setter}\\(true\\)`, "g"))) {
        // Innermost enclosing function: the component itself contains all of
        // them, and it is never the one that has to do the clearing.
        const owner = fns
          .filter((f) => f.open < up.index && f.end > up.index)
          .sort((a, b) => (a.end - a.open) - (b.end - b.open))[0];
        if (!owner?.async) continue;

        const rest = code.slice(up.index, owner.end);
        const tryAt = topLevelTry(rest);
        if (tryAt < 0) {
          out.push({ rel, fn: owner.name, setter, cleared: false, gap: null });
          continue;
        }
        const tryEnd = blockEnd(rest, tryAt + "try ".length);
        const handlers = handlerClauses(rest, tryEnd);
        out.push({
          rel,
          fn: owner.name,
          setter,
          // Neither the try body nor the code after it: a clear in either place
          // is a statement a throw walks straight past.
          cleared: handlers.includes(`${setter}(false)`),
          gap: withoutClosureBodies(rest.slice(up[0].length, tryAt)),
        });
      }
    }
  }
  return out;
}

const RAISES = raises();

test("every busy flag has its clear on the throw path", () => {
  const offenders = RAISES
    .filter((r) => !r.cleared)
    .map((r) => `${r.rel} → ${r.fn}() leaves ${r.setter}(true) up`);
  assert.deepEqual(offenders, [],
    "a throw here disables the control for good — no error, no second attempt, reload only");
});

test("nothing that can throw runs before the try that clears the flag", () => {
  const offenders: string[] = [];
  for (const r of RAISES) {
    if (r.gap === null) continue;
    const risky: string[] = [];
    if (/\bawait\b/.test(r.gap)) risky.push("await");
    for (const call of r.gap.matchAll(/(\.?)\b([A-Za-z_$][\w$]*)\s*\(/g)) {
      // Bare calls only. `deleteReason.trim()` on a string this component holds
      // is not the hazard; a helper reaching for `crypto` was.
      if (!call[1] && !/^set[A-Z]/.test(call[2]) && !NOT_A_CALL.test(call[2])) risky.push(`${call[2]}()`);
    }
    if (risky.length) offenders.push(`${r.rel} → ${r.fn}(): ${risky.join(", ")} runs outside the try`);
  }
  assert.deepEqual(offenders, [], "the guard is on the wrong side of the brace");
});

test("the busy flags are still there to be guarded", () => {
  // Not a target to hit: these are the numbers that were there when the rule
  // was written, so deleting a call site rather than fixing it is noticed —
  // and so is a scan that quietly stops matching the shape it looks for.
  assert.ok(RAISES.length >= 33, `only ${RAISES.length} flag raises found — did the scan stop matching?`);
  const screens = new Set(RAISES.map((r) => r.rel));
  assert.ok(screens.size >= 16, `${screens.size} files — a whole file stopped being scanned`);
  const withTry = RAISES.filter((r) => r.gap !== null).length;
  assert.ok(withTry >= 33, `${withTry} of them reached a try — the try scan is finding nothing`);
});

test("the podcast's view gates count as busy flags", () => {
  // The hand-written half of the flag list, and the half that rots: /podcast
  // has no `disabled=` for these, so nothing else would put them in scope.
  const found = RAISES.filter((r) => r.rel === "app/podcast/page.tsx").map((r) => r.setter).sort();
  assert.deepEqual(found, ["setGenerating", "setPlaying"],
    "a stuck flag here is not a dead button — it is 'Generating…' on screen forever");
});
