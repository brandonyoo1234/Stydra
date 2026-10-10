/**
 * "You have nothing yet" is a claim, and an empty array is not evidence for it.
 *
 * Every screen that lists a student's packs holds them in `useState<Pack[]>([])`
 * and fills that array from an effect. So on the first render — and on these
 * screens for two or three network round trips, because the plan and the usage
 * count are read first and the gate above the list opens the moment the plan
 * lands — `packs.length === 0` is true of a library with forty packs in it.
 * Drawn then, the empty state tells a paying subscriber their work is gone and
 * hands them a button to go and make their first one.
 *
 * The invitation is the thing worth scanning for rather than the sentence
 * beside it: a link to /upload under a "there are none" condition is the app
 * saying "you have not made one of these yet" whatever words are in the
 * paragraph above it, and it is a control, which is a claim a student can act
 * on. What has to be true for it to be honest is that the read came back — so
 * it has to be drawn on the branch a flag reaches only once the read has, or
 * after a return the component takes while that flag is still set.
 *
 * `useState(true)` is what defines that flag here, rather than a list of names.
 * A boolean that is true before any effect has run is by construction "nothing
 * has been read yet"; a screen that invents `fetching` or `booting` tomorrow is
 * covered by the same sentence, and a screen that quietly defaults its flag to
 * `false` stops satisfying this at all, which is the point — a pending flag
 * that starts out saying "done" is the bug wearing the fix's name.
 *
 * That is the first test. The second is the same sentence about the second
 * read. A flag that is only ever raised by `useState` is honest exactly once:
 * the retry button restarts the loader with the flag still lowered from the
 * attempt that failed, and the screen spends the whole of the second read
 * saying what it concluded during the first. On /podcast and /deepdive that
 * was reachable — a failed session read lowers the flag and leaves `plan`
 * null, and the retry offered for it is the one that lands a plan, opens the
 * picker, and shows a full library as an empty one. So: whatever restarts the
 * read has to put the flag back in the same breath.
 *
 * In the same breath and not in the effect, which is where it belongs and where
 * react-hooks/set-state-in-effect will not have it. That is the reason this is
 * worth a guard rather than a convention: the one place that could promise it
 * for every restart at once is closed, so the promise has to be re-made at each
 * button, and a button is easy to add.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, guardsAt, closeParen, block, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The invitation. /upload is the only page in the app that makes a pack. */
const INVITATION = /href="\/upload"/g;

/** "…and there are none of them." */
const EMPTY = /\.length\s*===?\s*0|!\s*\w+\.length/;

/** A flag whose value before anything has happened is "we don't know yet". */
const PENDING = /const \[(\w+),\s*set\w+\](?:\s*:[^=]+?)?\s*=\s*useState(?:<[^>]*>)?\(true\)/g;

/** The other way to be sure: the component returned before it got here. */
const returnsEarlyOn = (flag: string) =>
  new RegExp(String.raw`\bif\s*\(\s*${flag}\s*\)\s*\{?\s*return\b`);

/** `loading` → `setLoading`, which is how every one of these is named. */
const setterFor = (name: string) => `set${name[0].toUpperCase()}${name.slice(1)}`;

const raises = (flag: string) => new RegExp(String.raw`\b${setterFor(flag)}\s*\(\s*true\s*\)`);
const lowers = (flag: string) => new RegExp(String.raw`\b${setterFor(flag)}\s*\(\s*false\s*\)`);

/**
 * Is there a `:` at `from`'s own depth before the guard head runs out — i.e. is
 * the position this head was cut at on the far side of a ternary's colon.
 * Parens are stepped over whole so a parenthesised branch doesn't answer for
 * the ternary that holds it; braces never appear, guardsAt having taken them.
 */
function pastColon(head: string, from: number): boolean {
  let depth = 0;
  for (let i = from; i < head.length; i++) {
    const c = head[i];
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      while (++i < head.length && head[i] !== q) if (head[i] === "\\") i++;
      continue;
    }
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === ":" && depth === 0) return true;
  }
  return false;
}

/**
 * Whether this guard puts the code it wraps on `flag`'s false branch — the one
 * reached once the read is in. Naming the flag is not enough: `loading ? …`
 * and `!loading ? …` mention it identically and show opposite things.
 */
function onlyWhenSettled(head: string, flag: string): boolean {
  const m = new RegExp(String.raw`(!\s*)?\b${flag}\b\s*(\?(?![?.])|&&)`).exec(head);
  if (!m) return false;
  const negated = m[1] !== undefined;
  if (m[2] === "&&") return negated;
  return negated !== pastColon(head, m.index + m[0].length);
}

/** One screen's answer to both questions. */
type Screen = {
  rel: string;
  code: string;
  /** Invitations drawn under a "there are none" condition. */
  sites: number;
  /** Flags that were the evidence for at least one of them. */
  proving: Set<string>;
  /** Sites with no evidence at all. */
  unread: string[];
};

function scan(): Screen[] {
  const out: Screen[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    const pending = [...code.matchAll(PENDING)].map((m) => m[1]);
    const screen: Screen = { rel, code, sites: 0, proving: new Set(), unread: [] };

    for (const m of code.matchAll(INVITATION)) {
      const guards = guardsAt(code, m.index);
      // An invitation that is always on screen — the "add more" link under a
      // list that already has things in it — makes no claim about how many
      // packs there are, and needs no evidence for one.
      if (!guards.some((g) => EMPTY.test(g))) continue;
      screen.sites++;

      const before = code.slice(0, m.index);
      const proved = pending.filter(
        (flag) =>
          guards.some((g) => onlyWhenSettled(g, flag)) || returnsEarlyOn(flag).test(before)
      );
      for (const flag of proved) screen.proving.add(flag);
      if (proved.length === 0) {
        screen.unread.push(`${rel}: ${(guards[0] ?? "").replace(/\s+/g, " ").slice(0, 90)}…`);
      }
    }
    if (screen.sites > 0) out.push(screen);
  }
  return out;
}

/** Every `useEffect(…)` in a file, as its call text and its dependency names. */
function effects(code: string): { open: number; end: number; text: string; deps: string[] }[] {
  const out: { open: number; end: number; text: string; deps: string[] }[] = [];
  for (const m of code.matchAll(/\buseEffect\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const end = closeParen(code, open);
    const text = code.slice(open, end);
    const deps = /,\s*\[([^\]]*)\]\s*\)\s*$/.exec(text);
    out.push({
      open,
      end,
      text,
      deps: deps ? deps[1].split(",").map((d) => d.trim()).filter((d) => /^\w+$/.test(d)) : [],
    });
  }
  return out;
}

/**
 * The `{…}` a position sits directly inside — the handler, for a call written
 * in one. `onRetry={() => { … }}` gives the arrow's body; `onRetry={() => …}`,
 * which has no body of its own, gives the JSX expression container, and that is
 * the right answer: a one-line arrow that only bumps the reload key has nowhere
 * to have put the flag back.
 */
function enclosingBlock(code: string, at: number): string {
  const opens: number[] = [];
  for (let i = 0; i < at; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "{") opens.push(i);
    else if (c === "}") opens.pop();
  }
  const open = opens[opens.length - 1];
  return open === undefined ? "" : block(code, open);
}

/**
 * The dashboard's morning re-read restarts the library read without the
 * skeleton, on purpose: the library on screen is still the student's. That is
 * only true when a library is on screen. When last night's pack read failed,
 * what is on screen is the LoadFailed panel, and a quiet restart that clears
 * the error draws "Let's build your first pack" over an intact library until
 * the read lands. So the quiet restart passes only behind a first statement
 * that sends exactly that case to Retry, and only if Retry raises the flag.
 */
function quietMorningReread(rel: string, code: string, handler: string, flag: string): boolean {
  if (rel !== "app/dashboard/page.tsx" || flag !== "loading") return false;
  const at = code.indexOf(handler);
  if (at < 0 || !/useNewDay\(\(\) => $/.test(code.slice(0, at))) return false;
  const failedFirst =
    /^\{\s*if \(loadError === "loadFailed" && packs\.length === 0 && sharedPacks\.length === 0\) \{\s*retry\(\);\s*return;\s*\}/;
  if (!failedFirst.test(handler)) return false;
  // And the panel it stands in for is drawn on that same question.
  if (!/!loading && studyPacks\.length === 0 && \(\s*loadError === "loadFailed" \?\s*\(?\s*<LoadFailed onRetry=\{retry\} \/>/.test(code)) return false;
  const retryAt = code.indexOf("const retry = () => {");
  return retryAt >= 0 && raises(flag).test(block(code, code.indexOf("{", retryAt)));
}

/**
 * The dashboard's same-day return — the tab shown again after half a minute —
 * restarts the read without the skeleton too, and needs no failed-first
 * statement, for a different reason: it changes nothing else. The error it
 * found standing is still standing while the read is out, so a library that
 * never arrived keeps its LoadFailed panel and there is no moment at which
 * "Let's build your first pack" could be drawn; the loader alone replaces the
 * error, once, when it has the answer.
 *
 * So it passes only as exactly the bump, as the second argument of the call
 * whose first is the morning's, and only while the loader's one write of its
 * verdict comes after the pack read.
 */
function quietSameDayReturn(rel: string, code: string, handler: string, flag: string): boolean {
  if (rel !== "app/dashboard/page.tsx" || flag !== "loading") return false;
  if (!/^\{\s*setReloadKey\(\(k\) => k \+ 1\);\s*\}$/.test(handler)) return false;
  const call = code.indexOf("useNewDay(() => {");
  if (call < 0) return false;
  const morning = block(code, code.indexOf("{", call));
  if (!quietMorningReread(rel, code, morning, flag)) return false;
  const after = code.slice(call + "useNewDay(() => ".length + morning.length);
  if (!after.startsWith(", () => " + handler + ");")) return false;
  const loader = code.indexOf("async function loadAll() {");
  const read = code.indexOf("await reads(userData.user.id)", loader);
  const verdict = code.indexOf("setLoadError(verdict);", loader);
  return loader >= 0 && read > loader && verdict > read && !/setLoadError\(null\)/.test(code.slice(loader, verdict));
}

test("nothing invites a student to build their first pack before their packs have been read", () => {
  const screens = scan();
  const sites = screens.reduce((n, s) => n + s.sites, 0);
  const unread = screens.flatMap((s) => s.unread);

  // A screen that stops linking to /upload leaves this scan, and a scan that
  // has quietly stopped finding anything passes for the wrong reason.
  assert.ok(sites >= 6, `only ${sites} empty-library invitations — the scan is not scanning`);
  assert.deepEqual(unread, [], "a full library shown as an empty one while the read is still in flight");
});

test("restarting the read puts the screen back to not knowing", () => {
  const stale: string[] = [];
  let restarts = 0;

  for (const { rel, code, proving } of scan()) {
    for (const flag of proving) {
      // The effects that finish this read are the ones that lower the flag;
      // what re-runs them is a setter for something in their dependency list.
      const loaders = effects(code).filter((e) => lowers(flag).test(e.text));
      assert.ok(loaders.length > 0, `${rel}: nothing ever lowers ${flag} — the scan has lost the loader`);

      for (const dep of new Set(loaders.flatMap((e) => e.deps))) {
        for (const m of code.matchAll(new RegExp(String.raw`\b${setterFor(dep)}\s*\(`, "g"))) {
          // A write from inside the loader itself is that run reporting, not a
          // second run being asked for.
          if (loaders.some((e) => m.index >= e.open && m.index < e.end)) continue;
          restarts++;
          const handler = enclosingBlock(code, m.index);
          if (raises(flag).test(handler)) continue;
          if (quietMorningReread(rel, code, handler, flag)) continue;
          if (quietSameDayReturn(rel, code, handler, flag)) continue;
          stale.push(`${rel}: ${setterFor(dep)} starts the read again with ${flag} still saying it finished`);
        }
      }
    }
  }

  // Same reason as above: no restarts found means the walk stopped walking,
  // and every screen here has a retry.
  assert.ok(restarts >= 6, `only ${restarts} restarts of a library read — the scan is not scanning`);
  assert.deepEqual(stale, [], "a retry that reloads the library behind a screen still showing the last answer");
});
