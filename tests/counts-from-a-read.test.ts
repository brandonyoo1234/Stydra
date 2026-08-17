/**
 * A number counted over rows that never arrived is not a smaller number.
 *
 * supabase-js reports a dropped read in `error` rather than by throwing, and
 * PostgREST caps a select at 1000 rows without saying so, so the two ways a
 * read goes wrong both land in the same place: `rows` is empty, or `rows` is a
 * prefix, and either way `.length` and `.reduce` answer confidently. Every
 * count on these screens is one of those two calls over one of those arrays.
 *
 * The screens already know this about one number each. The signed-in home
 * writes a dash where the streak would be, the dashboard writes one in 3rem
 * type beside a grey flame, and both carry a comment saying why. What none of
 * them had was a reason that stopped at the streak — the same `Promise.all`
 * that fed it fed the library counts, and the momentum rail on the home page
 * put "0 packs built · 0 cards created · 0 XP · 🌱 Curious" directly beneath
 * that dash. One panel, one read, two answers: "we don't know" about the
 * streak and "you have built nothing" about the library, and the second one is
 * a demotion a student can see, on a screen with a Retry button four inches to
 * the left explaining that the read failed.
 *
 * So the rule is about the read rather than about the streak: **a number a
 * screen counted from rows it fetched may be drawn only where something knows
 * whether those rows all arrived.** Not "the streak may be null" and not a list
 * of the counts that exist today; a count added tomorrow is the same claim
 * made with the same evidence, and this is the shape of it.
 *
 * Which numbers those are is derived rather than named. A read is whatever the
 * file itself asks `.complete` or `.error` of; a counted number is a numeric
 * `useState` the loader fills from that read's `.rows`, plus whatever is
 * computed from one; and the evidence is any name whose value can change
 * because a read did not land — a `!res.error && res.complete` const, a flag
 * raised inside `if (!res.complete)`, or a count that has already been given a
 * `null` to be. Naming the counts instead would make this a table of the four
 * that exist, and the fifth would arrive unguarded and unnoticed.
 *
 * "Knows" is about the value and not the vocabulary. A loader that consults
 * `complete`, writes a zero when it comes back false, and keeps a dash in the
 * markup for a null that can no longer happen has every word of the fix and
 * none of it: the dash is unreachable, and the screen says "0 packs" in the
 * same type as before. So a count is treated as carrying the unknown only if
 * something, somewhere, can actually write it one.
 *
 * Two deliberate stopping points, both in the direction of saying less:
 *
 *  - `?? 0` ends the chain. A screen that writes `streak: streak ?? 0` into an
 *    achievement tally has decided in writing that an unknown streak counts as
 *    no streak — and for a badge that is right, because a badge is permanent
 *    once unlocked and nothing is lost by waiting for the next load. That is a
 *    decision about a different question, and this scan has no business
 *    overruling it.
 *  - a name in a comparison is not a number on screen. `streak > 0` and
 *    `packsCount === null` are how a screen decides what to say, not the saying
 *    of it, and requiring evidence for the test itself would require every
 *    guard to be guarded.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, guardsAt, closeParen, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The `;` ending the statement that starts at `from`, brackets stepped over. */
function endOfStatement(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === ";" && depth === 0) return i;
  }
  return code.length;
}

/** `setPacksCount` → `packsCount`, which is how every one of these is named. */
const stateFor = (setter: string) => setter[3].toLowerCase() + setter.slice(4);

/** The same token test source-scan.ts uses: a `{` a statement lives in. */
const STATEMENT_BLOCK = /(?:\)|=>|\b(?:try|else|do|finally))\s*$/;

/**
 * The `if`/`while`/`catch` heads the code at `at` is written inside.
 *
 * `guardsAt` answers the JSX question — what decides whether this is *drawn* —
 * and skips exactly these, because a component body holds every condition in
 * the component. This is the statement half of the same walk, and it is what
 * finds the flag /profile raises: `setLoadFailed(true)` says nothing about a
 * read on its own, and everything about one under `if (packsError ||
 * !packsComplete)`.
 */
function conditionsAt(code: string, at: number): string[] {
  const opens: number[] = [];
  for (let i = 0; i < at; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "{") opens.push(i);
    else if (c === "}") opens.pop();
  }
  const out: string[] = [];
  for (const open of opens) {
    const before = code.slice(Math.max(0, open - 400), open);
    if (!STATEMENT_BLOCK.test(before)) continue;
    const head = /(?:if|catch|while)\s*\(([\s\S]*)\)\s*$/.exec(before);
    if (head) out.push(head[1]);
  }
  return out;
}

/** A name, what was written into it, and what was true when it was. */
type Assignment = { name: string; rhs: string; where: string };

/** Every `const x = …` and every `setX(…)` in a file. */
function assignments(code: string): Assignment[] {
  const out: Assignment[] = [];
  for (const m of code.matchAll(/\bconst\s+(\w+)\s*(?::[^=]+)?=\s*/g)) {
    const from = m.index + m[0].length;
    out.push({ name: m[1], rhs: code.slice(from, endOfStatement(code, from)), where: "" });
  }
  for (const m of code.matchAll(/\bset([A-Z]\w*)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    out.push({
      name: stateFor(`set${m[1]}`),
      rhs: code.slice(open + 1, closeParen(code, open) - 1),
      where: conditionsAt(code, m.index).join(" ; "),
    });
  }
  return out;
}

const mentions = (text: string, name: string) => new RegExp(String.raw`\b${name}\b`).test(text);

/** Names reachable from `seed` by being written out of one another. */
function spreads(asg: Assignment[], seed: (a: Assignment) => boolean, from = new Set<string>()): Set<string> {
  const out = new Set(from);
  for (let moved = true; moved;) {
    moved = false;
    for (const a of asg) {
      if (out.has(a.name)) continue;
      if (seed(a) || [...out].some((e) => mentions(`${a.rhs} ${a.where}`, e))) { out.add(a.name); moved = true; }
    }
  }
  return out;
}

/** States holding a number — `useState(0)`, `useState<number | null>(null)`. */
function numericStates(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/const\s+\[\s*(\w+)\s*,\s*set\w+\s*\]\s*=\s*useState\s*(<[^>]*>)?\s*\(([^)]*)\)/g)) {
    if (/^\s*number\b/.test((m[2] ?? "").slice(1)) || /^\s*-?\d+\s*$/.test(m[3])) out.push(m[1]);
  }
  return out;
}

/** The parenthesised JSX a component returns, as [start, end) spans. */
function jsxSpans(code: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of code.matchAll(/(?:\breturn|=>)\s*\(\s*(?=<)/g)) {
    const open = code.indexOf("(", m.index);
    out.push([open, closeParen(code, open)]);
  }
  return out;
}

/** `n === null`, `n > 0`, `n && …` — deciding what to say, not saying it. */
const TESTED = /^\s*(===|!==|==|!=|>=|<=|>|<|&&|\|\||\?[^.])/;

/** A screen that has already decided an unknown counts as none. */
const DECIDED = /\?\?\s*(0|\[|false)/;

export type Finding = { rel: string; line: number; name: string; guards: string[] };

/**
 * Every number drawn from a read, and whether anything on the way to it knew
 * the read had landed.
 */
export function scan(files: [string, string][] = sources()): { sites: number; unread: Finding[] } {
  let sites = 0;
  const unread: Finding[] = [];

  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    const nums = numericStates(code);
    if (nums.length === 0) continue;
    const asg = assignments(code);

    // Anything whose value can be different because a read did not land —
    // except a count that is never written a `null`. `setPacksCount(whole ?
    // rows.length : 0)` consults the read and answers "none" regardless, which
    // is the defect wearing the fix's clothes: it puts the word `complete` in
    // the loader and still hands the rail a number to print. A count carries
    // the unknown only if it is able to be one.
    const nullable = spreads(asg, (a) => /(?:^|[^\w.$])null\b/.test(a.rhs));
    const evidence = spreads(
      asg.filter((a) => !nums.includes(a.name) || nullable.has(a.name)),
      (a) => /\.(complete|error)\b/.test(`${a.rhs} ${a.where}`),
    );
    // Anything counted over rows that came back.
    const fromRows = spreads(asg, (a) => /\.rows\b/.test(a.rhs));
    const counted = nums.filter((n) =>
      asg.some((a) => a.name === n && (/\.rows\b/.test(a.rhs) || [...fromRows].some((r) => mentions(a.rhs, r)))));
    if (counted.length === 0) continue;

    // …and everything worked out from one of those, until a `?? 0` settles it.
    const drawn = spreads(asg.filter((a) => !DECIDED.test(a.rhs) && !nums.includes(a.name)),
      () => false, new Set(counted));
    const spans = jsxSpans(code);

    for (const name of drawn) {
      for (const m of code.matchAll(new RegExp(String.raw`\b${name}\b`, "g"))) {
        if (!spans.some(([s, e]) => m.index > s && m.index < e)) continue;
        if (TESTED.test(code.slice(m.index + name.length))) continue;
        sites++;
        const guards = guardsAt(code, m.index);
        if (guards.some((g) => [...evidence].some((e) => mentions(g, e)))) continue;
        unread.push({
          rel, name,
          line: code.slice(0, m.index).split("\n").length,
          guards: guards.map((g) => g.replace(/\s+/g, " ").slice(0, 80)),
        });
      }
    }
  }
  return { sites, unread };
}

/** A screen that counts rows and prints the answer whatever happened. */
const PRINTS_THE_ZERO = `"use client";
export default function Library() {
  const [tab, setTab] = useState(0);
  const [packsCount, setPacksCount] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void (async () => {
      const res = await readPacks(userId);
      setFailed(!!res.error || !res.complete);
      setPacksCount(res.rows.length);
    })();
  }, [userId]);
  return (
    <aside>
      <p>{formatNumber(locale, packsCount)}</p>
      <p>{tab}</p>
    </aside>
  );
}
`;

/**
 * The same screen, honest, and honest in neither of the spellings the app
 * happens to use: the guard reads `!== null` where app/signed-in-home.tsx
 * reads `=== null`, and the branch order is the other way round. A scan
 * matching the sentence rather than the shape passes this and means nothing.
 */
const SAYS_IT_CANNOT = PRINTS_THE_ZERO
  .replace("useState(0);\n  const [failed", "useState<number | null>(null);\n  const [failed")
  .replace("setPacksCount(res.rows.length);", "const whole = !res.error && res.complete;\n      setPacksCount(whole ? res.rows.length : null);")
  .replace("<p>{formatNumber(locale, packsCount)}</p>", '<p>{packsCount !== null ? formatNumber(locale, packsCount) : "—"}</p>');

/** The other honest shape: the count is drawn on the branch that knows. */
const SAYS_THE_READ_FAILED = PRINTS_THE_ZERO
  .replace("<p>{formatNumber(locale, packsCount)}</p>",
    "{failed ? <LoadFailed /> : <p>{formatNumber(locale, packsCount)}</p>}");

/**
 * The near-miss that matters: every word of the honest version, asking the
 * read, testing the count, keeping the dash in the source — and writing a zero
 * on the branch where the read did not land, so the dash is unreachable and
 * the screen says "0 packs" exactly as loudly as before. A scan that reads the
 * shape rather than the value passes this and has checked nothing.
 */
const SAYS_ZERO_ANYWAY = SAYS_IT_CANNOT.replace("whole ? res.rows.length : null", "whole ? res.rows.length : 0");

test("no screen states a number it counted from a read that may not have landed", () => {
  const { sites, unread } = scan();

  // A screen that stops rendering a count leaves this scan, and a scan that
  // has quietly stopped finding anything passes for the wrong reason.
  assert.ok(sites >= 18, `only ${sites} counted numbers drawn — the scan is not scanning`);
  assert.deepEqual(
    unread.map((u) => `${u.rel}:${u.line} ${u.name} — ${u.guards[0] ?? "nothing decides whether it is drawn"}`),
    [],
    "a count that is really an unread failure, printed as a number",
  );
});

test("the scan catches a count printed straight out of a read that failed", () => {
  const { sites, unread } = scan([["synthetic/library.tsx", PRINTS_THE_ZERO]]);
  assert.equal(sites, 1, "the row-counted number is the one site — `tab` is nobody's read");
  assert.deepEqual(unread.map((u) => u.name), ["packsCount"]);
});

test("a count that asks the read and answers zero anyway is still the defect", () => {
  const { sites, unread } = scan([["synthetic/library.tsx", SAYS_ZERO_ANYWAY]]);
  assert.equal(sites, 1, "the scan stopped finding the count it is about");
  assert.deepEqual(unread.map((u) => u.name), ["packsCount"], "a dash nothing can reach counted as knowing");
});

test("…and leaves the same count alone once it can say it does not know", () => {
  for (const [what, source] of [["its own null", SAYS_IT_CANNOT], ["the failure flag", SAYS_THE_READ_FAILED]] as const) {
    const { sites, unread } = scan([["synthetic/library.tsx", source]]);
    assert.equal(sites, 1, `${what}: the scan stopped finding the count it is about`);
    assert.deepEqual(unread, [], `${what}: an honest count reported as a false claim`);
  }
});
