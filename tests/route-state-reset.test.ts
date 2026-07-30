/**
 * One link's pack under another link's heading.
 *
 * React decides whether to reuse a component or build a new one by comparing
 * element type and position, not by comparing props. A route change from
 * `/share/A` to `/share/B` renders the same component in the same place, so
 * without a `key` React keeps the instance and every piece of state in it: the
 * pack that was loaded, the signed-out gate, the id it was saved under. The new
 * load starts, and until it lands the reader is looking at the previous pack's
 * cards under a heading the new one will replace — and at an "open it in your
 * library" link pointing at somebody else's pack.
 *
 * `key={id}` is the whole fix: React treats a changed key as a different
 * element, unmounts the old instance and mounts a fresh one, so nothing carries
 * over and the effects re-run from a clean slate. `/pack/[id]` and `/quiz/[id]`
 * have done this since #65. `/share/[share_id]` and `/invite/[token]` did not,
 * which is two of the four dynamic routes in the app disagreeing about
 * something that has one right answer.
 *
 * Both of those are reached by pasting a URL today, and a pasted URL is a
 * document load, which remounts everything anyway. That is a fact about the
 * links that exist, not about the screens: it stops being true the first time
 * anything in the app links to a share or an invite, and the failure is a
 * rendering one — nothing throws, nothing logs, the wrong pack is just on
 * screen. The precondition for it is a `<Link>` somebody adds without reading
 * this file.
 *
 * The rule below is the shape rather than the behaviour, because there is no
 * DOM here: a page under a dynamic segment hands its state to a child keyed on
 * that segment, and holds none itself. The second half matters as much as the
 * first — a key on a child does nothing for state the page is keeping above it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, block, closeParen } from "./source-scan";

type DynamicPage = {
  rel: string;
  /** The route params in the path, in order: `["share_id"]`. */
  params: string[];
  /** The body of the default export, braces included. */
  entry: string;
};

/** The `{…}` body of the file's `export default function`. */
function entryBody(code: string): string | null {
  const m = /export default (?:async )?function \w+\s*\(/.exec(code);
  if (!m) return null;
  const afterArgs = closeParen(code, m.index + m[0].length - 1);
  const brace = code.indexOf("{", afterArgs);
  return brace < 0 ? null : block(code, brace);
}

function dynamicPages(): DynamicPage[] {
  const out: DynamicPage[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith("/page.tsx")) continue;
    const params = [...rel.matchAll(/\[(\w+)\]/g)].map((m) => m[1]);
    if (!params.length) continue;
    const code = withoutComments(raw);
    const entry = entryBody(code);
    assert.ok(entry, `${rel}: no default-exported function found — the scan can't see the entry point`);
    out.push({ rel, params, entry });
  }
  return out;
}

const PAGES = dynamicPages();

test("every dynamic route is keyed on its own segment", () => {
  const unkeyed: string[] = [];
  for (const p of PAGES) {
    const keys = [...p.entry.matchAll(/\bkey=\{([^}]*)\}/g)].map((m) => m[1]);
    for (const param of p.params) {
      if (keys.some((k) => new RegExp(`\\b${param}\\b`).test(k))) continue;
      unkeyed.push(`${p.rel}: nothing is keyed on \`${param}\``);
    }
  }
  assert.deepEqual(unkeyed, [],
    "a segment change reuses the instance, so the previous link's state stays on screen");
});

test("the page that receives the segment holds no state of its own", () => {
  // The key resets the child. Anything the page keeps above the key survives the
  // route change untouched, which is the same bug with an extra step.
  const stateful: string[] = [];
  for (const p of PAGES) {
    for (const hook of p.entry.matchAll(/\buse(State|Reducer|Ref)\s*\(/g)) {
      stateful.push(`${p.rel}: use${hook[1]}() above the key it would have to survive`);
    }
  }
  assert.deepEqual(stateful, [], "state declared above the key is state the key cannot reset");
});

test("the keyed child is given the segment as well as keyed on it", () => {
  // `key` is React's bookkeeping and is not readable from inside the component.
  // A child keyed on the id but reading the id some other way is a child that
  // can be remounted with the value it had before.
  const mismatched: string[] = [];
  for (const p of PAGES) {
    for (const param of p.params) {
      if (new RegExp(`\\b${param}=\\{${param}\\}`).test(p.entry)) continue;
      mismatched.push(`${p.rel}: \`${param}\` is not passed down as a prop`);
    }
  }
  assert.deepEqual(mismatched, [], "keyed on a value the child cannot see");
});

test("the scan still finds every dynamic route", () => {
  // /pack/[id], /quiz/[id], /share/[share_id], /invite/[token]. Not a target to
  // hit: the number that was there when the rule was written, so a route that
  // stops being matched is noticed rather than passing by not being looked at.
  const found = PAGES.map((p) => p.rel).sort();
  assert.deepEqual(found, [
    "app/invite/[token]/page.tsx",
    "app/pack/[id]/page.tsx",
    "app/quiz/[id]/page.tsx",
    "app/share/[share_id]/page.tsx",
  ], "a dynamic route was added or moved — it needs the key, and this list needs it");
});
