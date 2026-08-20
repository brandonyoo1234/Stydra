/**
 * The offer under the red box belongs to the sentence in the red box.
 *
 * /notes draws one refusal in two parts: the words, and — only for a quota a
 * student can pay to lift — the Upgrade buttons under them. They are two states
 * on purpose, so the buttons never depend on matching message text. That only
 * works if the pair moves together, and it did not: seven places wrote `error`
 * and two wrote `quota`, so an offer raised by one sentence outlived it.
 *
 * The reachable path was ordinary. A free account out of packs is refused, with
 * the upgrade under it. Nothing was generated, so the recorder is still on the
 * screen; Start recording withdrew the sentence and left the offer standing;
 * the microphone was then denied. The box came back saying "Microphone access
 * denied" with "Upgrade to Pro" under it — a subscription sold as the fix for a
 * permission dialog.
 *
 * THE RULE, in two halves that have to hold together:
 *
 *   1. What the box shows is a function of the last write to it and nothing
 *      else. No sentence inherits the previous sentence's offer.
 *   2. A write offers the upgrade exactly when its sentence is the pack-quota
 *      refusal — the key `CODE_KEYS` maps `quota_packs_free` to, read out of
 *      lib/api-response.ts rather than spelled here.
 *
 * Neither half is restated from the screen's behaviour. The transition is
 * compiled out of the body of the one function allowed to write those two
 * states, so a write it stops making reads as "unchanged" and the corpus finds
 * the stale offer. The call sites are lifted with their own arguments and their
 * own enclosing conditions. The render is lifted as its own JSX guards.
 *
 * Which refusals may honestly sell an upgrade — as opposed to when the offer is
 * withdrawn, which is this file — is tests/quota-refusal-offers-the-upgrade.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block, closeParen, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));
const API = withoutComments(src("lib/api-response.ts"));

/** The i18n key the server's pack-quota refusal resolves to, per the contract. */
const QUOTA_KEY = (() => {
  const table = block(API, API.indexOf("{", API.indexOf("const CODE_KEYS")));
  const hit = table.match(/quota_packs_free:\s*"([\w.]+)"/);
  assert.ok(hit, "CODE_KEYS should map quota_packs_free to an i18n key");
  return hit[1];
})();

/* ------------------------------------------------------------------ *
 * Half one, structurally: there is exactly one writer.
 * ------------------------------------------------------------------ */

/**
 * The one function allowed to write the box, found by what it writes.
 *
 * The smallest function whose body holds both writes — the component around it
 * holds them too, by containing this one, and that is not the same claim.
 */
const SAY = (() => {
  const found = [...NOTES.matchAll(/function\s+(\w+)\s*\(([^)]*)\)\s*\{/g)]
    .map((m) => ({
      name: m[1],
      params: m[2],
      at: m.index,
      open: m.index + m[0].length - 1,
      body: block(NOTES, m.index + m[0].length - 1),
    }))
    .filter(({ body }) => body.includes("setError("))
    .sort((a, b) => a.body.length - b.body.length);
  assert.ok(found.length >= 1, "some function writes the sentence");
  const w = found[0];
  // Every other candidate is one that merely contains it.
  for (const other of found.slice(1)) {
    assert.ok(
      other.open < w.open && other.open + other.body.length > w.open + w.body.length,
      `${other.name}() writes both halves without containing ${w.name}()`
    );
  }
  return { name: w.name, params: w.params, body: w.body, at: w.at, end: w.open + w.body.length };
})();

test("nothing outside that function writes either half", () => {
  // The whole defect was seven writers for one of them and two for the other.
  // A caller that reaches past this function can raise a sentence without
  // deciding the offer, and that is the stale offer coming straight back.
  for (const setter of ["setError", "setQuota"]) {
    const sites = [...NOTES.matchAll(new RegExp(`\\b${setter}\\b`, "g"))].map((m) => m.index);
    // One is the useState destructuring that names it; one is the write inside.
    const declared = sites.filter((i) => /useState/.test(NOTES.slice(i, i + 120).split("\n")[0]));
    assert.equal(declared.length, 1, `${setter} should be declared exactly once`);
    const outside = sites.filter((i) => !declared.includes(i) && (i < SAY.at || i > SAY.end));
    assert.deepEqual(
      outside.map((i) => NOTES.slice(i, NOTES.indexOf("\n", i)).trim()),
      [],
      `${setter} is written outside ${SAY.name}()`
    );
  }
});

/* ------------------------------------------------------------------ *
 * The transition, compiled out of that function's body.
 * ------------------------------------------------------------------ */

/** `message` and `kind` — the two parameters, and the default of the second. */
const PARAMS = SAY.params.split(",").map((p) => p.trim());
const MESSAGE_PARAM = PARAMS[0].split(/[:=]/)[0].trim();
const KIND_PARAM = PARAMS[1].split(/[:=]/)[0].trim();
const KIND_DEFAULT = (() => {
  const d = PARAMS[1].split("=")[1];
  return d === undefined ? undefined : d.trim();
})();

test("the writer takes a sentence and an offer, and the offer defaults to none", () => {
  assert.equal(PARAMS.length, 2, `${SAY.name}() takes the sentence and the offer`);
  assert.equal(KIND_DEFAULT, "null", "an omitted offer means no offer, not the last one");
  // Both halves, in one act. A writer that settles only the sentence is the
  // defect itself: the offer it leaves behind belongs to whatever spoke last.
  assert.match(SAY.body, /\bsetQuota\(/, `${SAY.name}() must settle the offer too`);
});

/** The argument a setter is called with inside the body, or null if it isn't. */
function writes(setter: string): string | null {
  const m = SAY.body.match(new RegExp(`\\b${setter}\\(\\s*([^;]*?)\\s*\\)\\s*;`));
  return m ? m[1] : null;
}

type State = { error: string | null; quota: string | null };

/**
 * The state after one write.
 *
 * A setter the body does not call leaves its half alone — which is exactly the
 * shape of the defect, so it is modelled rather than assumed away.
 */
const step = new Function(
  "prev",
  MESSAGE_PARAM,
  KIND_PARAM,
  `return { error: ${writes("setError") ?? "prev.error"}, quota: ${writes("setQuota") ?? "prev.quota"} };`
) as (prev: State, message: string | null, kind: string | null) => State;

/* ------------------------------------------------------------------ *
 * The call sites, lifted with their arguments and their conditions.
 * ------------------------------------------------------------------ */

/** Split an argument list at top-level commas, stepping over strings. */
function args(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(inner, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) { out.push(inner.slice(start, i).trim()); start = i + 1; }
  }
  const last = inner.slice(start).trim();
  if (last) out.push(last);
  return out;
}

/** The open braces enclosing `to`, outermost first, quotes stepped over. */
function enclosingBraces(from: number, to: number): number[] {
  const stack: number[] = [];
  for (let i = from; i < to; i++) {
    const c = NOTES[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(NOTES, i); continue; }
    if (c === "{") stack.push(i);
    else if (c === "}") stack.pop();
  }
  return stack;
}

/** The conditions a position is nested inside, as source text. */
function conditionsAt(at: number): string[] {
  const out: string[] = [];
  for (const brace of enclosingBraces(0, at)) {
    const before = NOTES.slice(0, brace);
    for (const m of [...before.matchAll(/\bif\s*\(/g)].reverse()) {
      const open = m.index + m[0].length - 1;
      const close = closeParen(NOTES, open);
      if (close <= brace && NOTES.slice(close, brace).trim() === "") {
        out.push(NOTES.slice(open + 1, close - 1));
        break;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * The render, lifted as its own two guards.
 * ------------------------------------------------------------------ */

/** The state the Upgrade buttons are drawn from. */
const OFFER_AT = NOTES.search(/\{\s*\w+\s*&&\s*<UpgradePrompt/);
const OFFER_GUARD = (() => {
  assert.ok(OFFER_AT >= 0, "the upgrade prompt should be drawn behind a guard");
  return NOTES.slice(OFFER_AT).match(/^\{\s*(\w+)\s*&&/)![1];
})();

/**
 * The state the box around it is drawn from — found by walking out from the
 * offer rather than by looking for a red `<div>`, because "the box the offer is
 * inside" is the thing the rule is about and there are other boxes on the page.
 */
const BOX_GUARD = (() => {
  for (const brace of enclosingBraces(0, OFFER_AT).reverse()) {
    const m = NOTES.slice(brace).match(/^\{\s*(\w+)\s*&&\s*\(/);
    if (m) return m[1];
  }
  assert.fail("the upgrade prompt is not inside a guarded box");
})();

test("the box and the offer are drawn from the two states this file is about", () => {
  // An offer that could outlive its sentence is only a defect because the two
  // are separate states drawn one inside the other. If the screen ever stops
  // being that shape, this whole file is measuring the wrong thing.
  assert.equal(BOX_GUARD, "error");
  assert.equal(OFFER_GUARD, "quota");
});

/** What a student actually sees, for a given state. */
const shown = (s: State) => ({ sentence: s.error, offer: Boolean(s.error) && Boolean(s.quota) });

type Site = {
  /** The sentence this write puts in the box: an i18n key, a token, or null. */
  message: string | null;
  /** The offer it settles, after the signature's default is applied. */
  kind: string | null;
  /** Whether the sentence is the pack-quota refusal. */
  quotaRefusal: boolean;
  where: string;
};

const SITES: Site[] = (() => {
  const out: Site[] = [];
  for (const m of NOTES.matchAll(new RegExp(`\\b${SAY.name}\\s*\\(`, "g"))) {
    const open = m.index + m[0].length - 1;
    // The declaration itself is not a call.
    if (/function\s+\w+\s*$/.test(NOTES.slice(0, m.index + m[0].length - 1).trimEnd() + " ")) continue;
    if (NOTES.slice(Math.max(0, m.index - 10), m.index).includes("function")) continue;
    const inner = NOTES.slice(open + 1, closeParen(NOTES, open) - 1);
    const [messageArg, kindArg] = args(inner);
    const key = messageArg.match(/^t\(\s*"([\w.]+)"/);
    const message = messageArg === "null" ? null : key ? key[1] : `«${messageArg.split("(")[0]}»`;
    const kindText = kindArg ?? KIND_DEFAULT!;
    const conds = conditionsAt(m.index);
    out.push({
      message,
      kind: kindText === "null" ? null : JSON.parse(kindText.replace(/'/g, '"')),
      // Either the sentence IS that key, or the write is drawn inside the check
      // for the server code that key belongs to. That second shape is the reply
      // from /api/generate, whose words are the table's — proved separately in
      // tests/quota-refusal-offers-the-upgrade.test.ts.
      quotaRefusal: message === QUOTA_KEY || conds.some((c) => c.includes("quota_packs_free")),
      where: `${SAY.name}(${inner})`,
    });
  }
  return out;
})();

test("the corpus of writes holds the shapes the rule is about", () => {
  assert.ok(SITES.length >= 8, `only ${SITES.length} writes lifted`);
  assert.ok(SITES.some((s) => s.message === null), "some write clears the box");
  assert.ok(SITES.filter((s) => s.quotaRefusal).length === 2, "two writes are the quota refusal");
  assert.ok(
    SITES.filter((s) => s.message !== null && !s.quotaRefusal).length >= 4,
    "and several are refusals no payment lifts"
  );
  // Named, because this pair is the reported path: the offer is withdrawn by
  // Start recording and the microphone is what speaks next.
  for (const key of ["live.micDenied", "live.noMic"]) {
    assert.ok(SITES.some((s) => s.message === key), `${key} should be one of the writes`);
  }
});

test("a write offers the upgrade exactly when its sentence is the quota refusal", () => {
  for (const s of SITES) {
    assert.equal(
      s.kind !== null,
      s.quotaRefusal,
      `${s.where} — offer: ${String(s.kind)}, quota refusal: ${s.quotaRefusal}`
    );
  }
  assert.ok(SITES.some((s) => s.kind !== null), "at least one write does offer it");
});

/* ------------------------------------------------------------------ *
 * The rule over a seeded corpus of orderings.
 * ------------------------------------------------------------------ */

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
};

const FRESH: State = { error: null, quota: null };
const apply = (prev: State, s: Site) => step(prev, s.message, s.kind);

test("what the box shows is decided by the last write and by nothing before it", () => {
  const pick = rng(20260820);
  const sequences: Site[][] = [];
  // Every ordered pair, so the reported path is in here by construction rather
  // than by luck, plus longer seeded runs for the histories a pair can't reach.
  for (const a of SITES) for (const b of SITES) sequences.push([a, b]);
  for (let i = 0; i < 400; i++) {
    const len = 3 + Math.floor(pick() * 4);
    sequences.push(Array.from({ length: len }, () => SITES[Math.floor(pick() * SITES.length)]));
  }

  let inherited = 0;
  for (const seq of sequences) {
    let state = FRESH;
    for (const s of seq) state = apply(state, s);
    const last = seq[seq.length - 1];
    // The same write, with nothing behind it. History may not change a word of
    // it, nor a button under it.
    assert.deepEqual(
      shown(state),
      shown(apply(FRESH, last)),
      `after ${seq.map((s) => s.where).join(" then ")}`
    );
    // And the rule the whole screen exists to keep: the offer under the box is
    // the claim that these words can be paid to go away.
    assert.equal(
      shown(state).offer,
      state.error !== null && last.quotaRefusal,
      `after ${seq.map((s) => s.where).join(" then ")} the offer disagrees with the sentence`
    );
    if (seq.slice(0, -1).some((s) => s.kind !== null) && last.kind === null) inherited++;
  }

  // Discrimination: the corpus has to contain the shape that used to break —
  // an offer raised earlier, and a different sentence written over it.
  assert.ok(inherited >= 20, `only ${inherited} sequences put a sentence after an offer`);
});
