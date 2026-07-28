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
 * itself declares. `await name()` stops at the await and belongs to whoever is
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
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** Every file the app is built from, so a new screen can't opt out. */
function sources(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ["app", "components", "lib"]) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".ts") || rel.endsWith(".tsx")) out.push([`${dir}/${rel}`, src(`${dir}/${rel}`)]);
    }
  }
  return out;
}

/** The `{…}` block that opens at `open`, braces balanced. */
function block(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

/** The index just past the closing quote of the literal opening at `start`. */
function skipString(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === "\\") { i++; continue; }
    if (source[i] === quote) return i;
  }
  return source.length;
}

/** The index just past the `)` closing the `(` at `open`, quotes stepped over. */
function closeParen(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i + 1;
  }
  return source.length;
}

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

type Loader = { rel: string; name: string; body: string; handler: string | null };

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
          if (!";{}".includes(before.at(-1) ?? "") && !/\bvoid$/.test(before)) continue;
          out.push({
            rel, name, body: declared,
            handler: catchArg(body.slice(call.index + call[0].length)),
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
    .filter((l) => !/console\.error\(/.test(l.handler ?? ""))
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
  assert.match(code, /\{!loadFailed && \(/, "the plan badge");
  assert.match(code, /loadFailed \? \(\s*<p[\s\S]{0,200}?common\.loadFailed[\s\S]{0,80}?\) : plan === "free" \?/,
    "the checkout buttons and the manage link both hang off `plan`");
  assert.match(code, /loadFailed \? null : \{ username, plan, language: locale \}/,
    "a copy of your account is the wrong place to be told you're on a tier you might not be on");
});
