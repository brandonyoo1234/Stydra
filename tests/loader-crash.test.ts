/**
 * The spinner that never stops.
 *
 * Every screen in the app loads the same way: a `useEffect` declares an async
 * function and calls it. The call is a statement, so its promise floats — and
 * for fifteen of them nothing was waiting on the far end. A rejection anywhere
 * inside went to the same place: an unhandled rejection in the console, the
 * screen still on its spinner, no message and nothing to press.
 *
 * The `catch` inside a loader only covers what it wraps, and these loaders do
 * plenty outside it: `localStorage` in a browser that refuses to hand it over,
 * `JSON.parse` on a value some other tab wrote, a coercion helper walking a row
 * that isn't shaped how it used to be. Task #153 added one more and made the
 * whole class easier to reach — `fetchWithDeadline` *throws* after thirty
 * seconds where the browser used to wait forever. That is the right behaviour
 * and it is exactly the throw that used to disappear here.
 *
 * So the rule below has no exceptions, including for the three loaders whose
 * bodies already handle their own failures. A body that handles everything
 * today is a body someone edits tomorrow, and the failure mode is silent: the
 * screen looks like it is still working.
 *
 * Scope is the statement form — `name();` — for an async function the effect
 * itself declares, and the form that keeps the promise as well as starting it,
 * `const load = name();`. Both float: the second one is a screen that needs the
 * promise for something else as well, not a screen that is waiting on it.
 * `await name()` stops at the await and belongs to whoever is
 * awaiting; `return name()` hands it to the caller. `void name()` is *not*
 * exempt: elsewhere it marks a click handler this codebase floats on purpose,
 * but it handles nothing, and inside an effect it is the same abandoned promise
 * with a keyword in front of it. Click handlers are a different and milder
 * class — a handler that throws leaves a button, not a whole screen — and are
 * worth their own pass, not this one.
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, src, block, closeParen } from "./source-scan";

/**
 * The argument to the `.catch()` in the chain that follows a call, or null.
 *
 * The whole chain has to be walked rather than just the first link: the plan
 * refresh's schedule is `read().then(…).catch(…)`, and a `.then` with nothing
 * after it is the shape this file exists to reject.
 */
function catchArg(after: string): string | null {
  let rest = after;
  for (;;) {
    const m = /^\s*\.(then|catch|finally)\s*\(/.exec(rest);
    if (!m) return null;
    const end = closeParen(rest, m.index + m[0].length - 1);
    if (m[1] === "catch") return rest.slice(m.index + m[0].length, end - 1);
    rest = rest.slice(end);
  }
}

/**
 * The same, for a call whose promise was given a name first.
 *
 * `const load = loadPacks(); packsRef.current = load; load.catch(…)` is one
 * loader with one handler, written in three lines because something else in
 * the effect needs the promise too. Reading only what follows the call would
 * report it as unguarded, and the fix for that would be attaching a second
 * handler to satisfy a scanner.
 */
function chainedTo(after: string, bound: string): string | null {
  const at = new RegExp(`\\b${bound}\\s*\\.`).exec(after);
  return at ? catchArg(after.slice(at.index + bound.length)) : null;
}

type Loader = {
  rel: string;
  name: string;
  body: string;
  handler: string | null;
  /** The effect the loader was declared in — where a named handler is declared too. */
  scope: string;
};

/**
 * What the handler actually does, following a name to its declaration.
 *
 * `.catch((e) => console.error(…))` and `.catch(logFailure)` are the same
 * handler written twice, and an effect that starts two loaders has every reason
 * to write it once. Reading only the argument would push it back to being
 * copied — a rule that can be satisfied by duplicating a line is a rule that
 * gets satisfied that way.
 */
function handlerBody(loader: Loader): string {
  const arg = (loader.handler ?? "").trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return arg;
  const decl = new RegExp(`\\bfunction ${arg}\\s*\\([^)]*\\)\\s*(?::\\s*[^{;]+)?\\{`).exec(loader.scope);
  if (!decl) return arg;
  return block(loader.scope, decl.index + decl[0].length - 1);
}

/**
 * Every async function an effect declares and then calls as a statement.
 *
 * The lookbehind is what separates a statement from the forms in the note above
 * that already have somewhere for a rejection to go.
 */
function loaders(): Loader[] {
  const out: Loader[] = [];
  for (const [rel, code] of sources()) {
    const bare = withoutComments(code);
    for (const effect of bare.matchAll(/useEffect\(\s*\(\s*\)\s*=>\s*\{/g)) {
      const body = block(bare, effect.index + effect[0].length - 1);
      // The optional annotation is not decoration: lib/use-plan-refresh.ts
      // declares `read(): Promise<boolean>`, and a pattern that stopped at
      // the `)` walked straight past both of its call sites.
      for (const decl of body.matchAll(/\basync function (\w+)\s*\([^)]*\)\s*(?::\s*[^{;]+)?\{/g)) {
        const name = decl[1];
        const declared = block(body, decl.index + decl[0].length - 1);
        for (const call of body.matchAll(new RegExp(`\\b${name}\\s*\\(\\s*\\)`, "g"))) {
          const before = body.slice(0, call.index).trimEnd();
          if (/\b(await|return|new)$/.test(before)) continue;
          // The promise kept as well as started. Still nothing waiting on it,
          // so still this rule's business; the handler is just one name away.
          const bound = /\bconst (\w+)\s*=$/.exec(before);
          if (!bound && !";{}".includes(before.at(-1) ?? "") && !/\bvoid$/.test(before)) continue;
          const after = body.slice(call.index + call[0].length);
          out.push({
            rel, name, body: declared, scope: body,
            handler: bound ? chainedTo(after, bound[1]) : catchArg(after),
          });
        }
      }
    }
  }
  return out;
}

const LOADERS = loaders();

test("every loader an effect starts has somewhere for a crash to go", () => {
  const offenders = LOADERS
    .filter((l) => l.handler === null)
    .map((l) => `${l.rel} → ${l.name}()`);
  assert.deepEqual(offenders, [],
    "a rejection here leaves the screen on its spinner with nothing to press");
});

test("the loaders are still there to be guarded", () => {
  // Not a target to hit: it is the number that was there when the rule was
  // written, so deleting a call site rather than fixing it is noticed. Fifteen
  // screens plus the plan-refresh hook, which starts two. app/upload's autosave
  // is the shape left out — a click handler, see the note at the top.
  assert.ok(LOADERS.length >= 17, `only ${LOADERS.length} loaders found — did the scan stop matching?`);
  const screens = new Set(LOADERS.map((l) => l.rel));
  assert.ok(screens.size >= 16, `${screens.size} files — a whole file stopped being scanned`);
});

test("a loader that crashes says why in the log", () => {
  // The screen gets a banner, which says something failed. Only this says what.
  const silent = LOADERS
    .filter((l) => !/console\.error\(/.test(handlerBody(l)))
    .map((l) => `${l.rel} → ${l.name}()`);
  assert.deepEqual(silent, [], "a caught crash with no log is a bug report with no evidence");
});

test("a crash puts the spinner away as well as the request", () => {
  // Setting a failure flag isn't enough on the screens that gate their whole
  // body on `loading` — the banner renders under the spinner, which is to say
  // it doesn't render at all.
  const offenders: string[] = [];
  let checked = 0;
  for (const loader of LOADERS) {
    for (const m of loader.body.matchAll(/\b(set\w*[Ll]oading\w*)\(false\)/g)) {
      checked++;
      if (!(loader.handler ?? "").includes(`${m[1]}(false)`)) {
        offenders.push(`${loader.rel} → ${loader.name}() forgets ${m[1]}(false)`);
      }
    }
  }
  assert.deepEqual(offenders, [], "the failure banner is below the spinner it never took down");
  // Thirteen of the fifteen end a spinner; the other two (/podcast and the
  // tutor's pack list) render their failure inline and never had one.
  assert.ok(checked >= 24, `only ${checked} spinner calls seen — the scan stopped finding them`);
});

// ── the one screen where a failed read was a claim about the account ──

test("settings stops reading a dropped profile as a free account", () => {
  const code = withoutComments(src("app/settings/page.tsx"));
  // `plan` starts at "free" and the read's error used to be dropped, so a
  // request that failed showed a subscriber the free tier — with two live
  // checkout buttons under it and no way to manage what they already pay for.
  assert.match(code, /const \{ row: profile, error: profileError \} = await readProfile/,
    "the error was thrown away here");
  const guard = /if \(profileError\) \{/.exec(code);
  assert.ok(guard, "a failed read has to stop before anything is said about the plan");
  assert.ok(code.indexOf("if (profileError)") < code.indexOf("if (profile) {"),
    "inside the `if (profile)` is too late: a failed read has no row either");
  assert.match(block(code, guard.index + guard[0].length - 1), /setLoadFailed\(true\)/);
});

test("settings says nothing about a plan it couldn't read", () => {
  const code = withoutComments(src("app/settings/page.tsx"));
  // Both the badge and the two branches under it read `plan`. Under a failed
  // read that is still its default, so all three have to stand down together.
  // `isPlan` too, since tests/plan-unrecognised.test.ts: a read that succeeded
  // and returned a tier this build hasn't heard of is the other way to end up
  // drawing a badge for a plan nobody here established.
  assert.match(code, /\{!loadFailed && isPlan\(plan\) && \(/, "the plan badge");
  assert.match(code, /loadFailed \? \(\s*<p[\s\S]{0,200}?common\.loadFailed[\s\S]{0,80}?\) : plan === "free" \?/,
    "the checkout buttons and the manage link both hang off `plan`");
  assert.match(code, /loadFailed \? null : \{ username, plan, language: locale \}/,
    "a copy of your account is the wrong place to be told you're on a tier you might not be on");
});
