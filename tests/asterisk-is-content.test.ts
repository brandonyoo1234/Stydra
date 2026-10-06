/**
 * The multiplication sign the photo solver deleted.
 *
 * /solve exists to photograph a problem and read the worked answer back. It
 * drew that answer with a hand-rolled markdown renderer whose whole cleaning
 * step was: strip every `[*][*]`, then strip every `[*]`. That is not removing
 * the emphasis markers, it is removing the asterisks — and in a worked maths
 * solution the asterisk is the multiplication sign. `3 * (x + 2) = 15` was
 * drawn as `3  (x + 2) = 15`; `Area = 1/2 * b * h` as `Area = 1/2  b  h`;
 * `5 * 10^3 kg` as `5  10^3 kg`; `2 ** 3` as `2  3`. Nothing said anything had
 * changed, and nothing looked broken — the student reads a complete-looking
 * equation that is not the one the model wrote, and copies it down. The tutor
 * sidebar in app/loading-wrapper.tsx carried a byte-identical copy of the same
 * stripper.
 *
 * The rule held here is not "the solver was fixed". It is: **an asterisk is a
 * delimiter only when it delimits something; every other one is content.** The
 * flanking condition is what decides — an opening marker is immediately
 * followed by a non-space character, a closing marker immediately preceded by
 * one — and an outside letter or number conservatively makes the star content.
 * That is what makes `*4*` emphasis, `3 * 4` a spaced product, and keeps two
 * unspaced products on one line from becoming one accidental emphasis run.
 *
 * Two halves, neither a list of examples:
 *
 *   1. The rule as a property, over a generated corpus of lines built the way a
 *      model builds them — bold labels, italic asides, and arithmetic. The
 *      corpus is itself put on trial against the stripper it replaced: if it
 *      ever stops containing lines the two answer differently, these properties
 *      are being checked against cases the old code would also have passed.
 *   2. The rule over the tree, because the defect was a copy. A screen that
 *      renders a model's prose by hand may not delete arithmetic asterisks from
 *      it, whatever regex it spells that with — the check builds each candidate
 *      pattern and asks it directly whether it alters arithmetic content.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { stripEmphasis } from "../lib/markdown-inline";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the corpus ─────────────────────────────────────────────────────────────

/** Seeded so a failure names the same line every time it is run. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Arithmetic as a model writes it in prose. The vision prompt in
 * lib/vision-extract.ts asks for exactly this — "plain readable notation" —
 * and the solve prompt asks for full working, so a spaced operator is not an
 * exotic input to this screen, it is the ordinary one.
 */
const MATHS = [
  "3 * 4 = 12",
  "Area = 1/2 * b * h",
  "the mass is 5 * 10^3 kg",
  "2 ** 3 = 8",
  "F = m * a",
  "n * (n - 1) / 2",
  "u = 2*x",
  "so 4*3 = 12",
  "rate * time = distance",
];

/** Prose with no markers in it at all. */
const PLAIN = [
  "Start by writing down what you know.",
  "Now solve for x.",
  "Substitute that back into the first equation.",
  "The answer is 12.",
];

/** A marked-up run, and the text that has to come out of it. */
const MARKED: { raw: string; text: string }[] = [
  { raw: "**Step 1:**", text: "Step 1:" },
  { raw: "**Final answer:**", text: "Final answer:" },
  { raw: "*note*", text: "note" },
  { raw: "*x*", text: "x" },
  { raw: "**the product rule**", text: "the product rule" },
];

type Line = { text: string; expected: string; marked: { raw: string; text: string }[] };

/** One rendered line: a few segments, joined the way a sentence joins them. */
function line(rnd: () => number): Line {
  const pieces: string[] = [];
  const expected: string[] = [];
  const marked: { raw: string; text: string }[] = [];
  const count = 1 + Math.floor(rnd() * 4);
  for (let i = 0; i < count; i++) {
    const roll = rnd();
    if (roll < 0.4) {
      const maths = MATHS[Math.floor(rnd() * MATHS.length)];
      pieces.push(maths);
      expected.push(maths);
    } else if (roll < 0.75) {
      const m = MARKED[Math.floor(rnd() * MARKED.length)];
      pieces.push(m.raw);
      expected.push(m.text);
      marked.push(m);
    } else {
      const plain = PLAIN[Math.floor(rnd() * PLAIN.length)];
      pieces.push(plain);
      expected.push(plain);
    }
  }
  return { text: pieces.join(" "), expected: expected.join(" "), marked };
}

const LINES: Line[] = (() => {
  const rnd = prng(20260815);
  return Array.from({ length: 400 }, () => line(rnd));
})();

/**
 * What both screens did before: every pair of asterisks, then every remaining
 * one, deleted where it stood.
 *
 * Kept here so the corpus can be asked whether it still tells the two answers
 * apart. A property test whose corpus has drifted to cases both answers agree
 * on passes forever and checks nothing.
 */
function deleteEveryAsterisk(str: string): string {
  return str.replace(/\*\*/g, "").replace(/\*/g, "");
}

/** Asterisks with whitespace on both sides — the operator, in prose. */
function spacedAsterisks(str: string): number {
  return (str.match(/(?:^|\s)\*(?=\s|$)/g) ?? []).length;
}

// ── the corpus can still catch the thing it is here to catch ───────────────

test("the lines being checked still tell the old stripper and the new one apart", () => {
  const differing = LINES.filter((l) => deleteEveryAsterisk(l.text) !== stripEmphasis(l.text));
  assert.ok(differing.length >= 250, `only ${differing.length}/400 lines discriminate`);

  // And the harm itself, named rather than implied: lines where the old answer
  // takes an operator out of the middle of a sum. If this reaches zero the
  // properties below are checking a corpus with no arithmetic left in it.
  const losesAnOperator = LINES.filter(
    (l) => spacedAsterisks(l.text) > spacedAsterisks(deleteEveryAsterisk(l.text)),
  );
  assert.ok(losesAnOperator.length >= 150, `only ${losesAnOperator.length}/400 lines lose an operator`);

  // The other half of the corpus's job: it has to contain real emphasis too,
  // or "leave every asterisk alone" would pass every property below.
  const withMarkup = LINES.filter((l) => l.marked.length > 0);
  assert.ok(withMarkup.length >= 200, `only ${withMarkup.length}/400 lines carry emphasis`);
});

// ── what an asterisk is ────────────────────────────────────────────────────

test("an asterisk that delimits nothing is content, and stays", () => {
  for (const l of LINES) {
    assert.equal(
      stripEmphasis(l.text),
      l.expected,
      `markers or content were misread in ${JSON.stringify(l.text)}`,
    );
  }
});

test("nothing but asterisks is ever removed", () => {
  // The other side of it: a stripper is allowed to drop markers and nothing
  // else. Character for character, in order, the line is the line it was.
  for (const l of LINES) {
    assert.equal(
      stripEmphasis(l.text).replace(/\*/g, ""),
      l.text.replace(/\*/g, ""),
      `the text itself changed in ${JSON.stringify(l.text)}`,
    );
  }
});

test("a marker that does delimit something is removed, with its partner", () => {
  for (const l of LINES) {
    const out = stripEmphasis(l.text);
    for (const m of l.marked) {
      assert.ok(!out.includes(m.raw), `${m.raw} kept its markers in ${JSON.stringify(l.text)}`);
      assert.ok(out.includes(m.text), `${m.text} was lost from ${JSON.stringify(l.text)}`);
    }
  }
});

test("the flanking condition, at the edges the corpus cannot reach", () => {
  // A reply cut off at its token ceiling ends part-way through a marker —
  // components/PartialAnswer.tsx is the note that says so — and an unclosed
  // marker is not a pair. Showing the star is honest; deleting it is the same
  // mistake as deleting an operator, made on a line the student is already
  // being told is incomplete.
  assert.equal(stripEmphasis("**Final answer:"), "**Final answer:");
  assert.equal(stripEmphasis("* "), "* ");
  assert.equal(stripEmphasis("a * "), "a * ");
  assert.equal(stripEmphasis(""), "");
  assert.equal(stripEmphasis("***"), "***");
  // And the pair that spans an operator keeps the operator it spans.
  assert.equal(stripEmphasis("**multiply 3 * 4**"), "multiply 3 * 4");
  assert.equal(stripEmphasis("**a** and **b**"), "a and b");
  assert.equal(stripEmphasis("***both***"), "both");
  assert.equal(stripEmphasis("4*3 and 2*x"), "4*3 and 2*x");
  assert.equal(stripEmphasis("2**3 and 4**5"), "2**3 and 4**5");
  assert.equal(stripEmphasis("Δ*χ and ප*ව"), "Δ*χ and ප*ව");
});

// ── nowhere else deletes one ───────────────────────────────────────────────

/**
 * A file that draws a model's prose by hand: it reads a whole line wrapped in
 * two asterisks as a heading. Both copies of the defect had this, and so — as
 * this check found on its first run — does the study-plan renderer on the pack
 * screen, whose day headings were trimmed with an anchored `^[*]+` that would
 * take a trailing operator off a line with the markers it was written for.
 */
const RENDERS_PROSE = "/^\\*\\*(";

/**
 * A regex literal handed to `.replace` with an empty string.
 *
 * The alternatives are `[*]` for `\*`, a character class holding a star among
 * other punctuation, paired stars, and different sets of flags — so rather
 * than guess at the spelling, each pattern found is built and asked the only
 * question that matters: does it alter arithmetic content? That is the rule
 * itself, executed.
 */
const DELETION = /\.replace\(\s*(\/(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n])+\/[gimsuy]*)\s*,\s*""\s*\)/g;

/** Forms in which an asterisk is mathematical content, not markup. */
const CONTENT = ["3 * 4", "2 ** 3", "Day 4: revise 3 *"];

/** Every pattern in this file that deletes an arithmetic asterisk. */
function deletesContentAsterisk(code: string): string[] {
  const found: string[] = [];
  for (const m of code.matchAll(DELETION)) {
    const literal = m[1];
    const end = literal.lastIndexOf("/");
    let re: RegExp;
    try {
      re = new RegExp(literal.slice(1, end), literal.slice(end + 1));
    } catch {
      continue;
    }
    if (CONTENT.some((text) => text.replace(re, "") !== text)) found.push(literal);
  }
  return found;
}

/**
 * /solve and the tutor no longer hold that test themselves: the shape of each
 * line is decided in lib/reply-lines.ts, which does. A screen that draws what
 * it returns is still a screen that draws a model's prose by hand, and a
 * deleting `.replace` beside the call would be the same defect.
 */
const DRAWS_REPLY_LINES = "replyLines(";

const DRAWING: [string, string][] = sources()
  .map(([rel, raw]) => [rel, withoutComments(raw)] as [string, string])
  .filter(([, code]) => code.includes(RENDERS_PROSE) || code.includes(DRAWS_REPLY_LINES));

test("the scan can still see the screens that draw a model's prose by hand", () => {
  assert.ok(DRAWING.length >= 2, `only ${DRAWING.length} hand-rolled prose renderers found`);
  assert.ok(
    DRAWING.some(([rel]) => rel === "app/solve/page.tsx"),
    "the photo solver is not in the scanned set — this needs a new anchor",
  );
  for (const rel of ["app/ai-tutor-chrome.tsx", "lib/reply-lines.ts"]) {
    assert.ok(DRAWING.some(([found]) => found === rel), `${rel} is not in the scanned set`);
  }
});

test("that check catches the shape it is for, and leaves the near-miss alone", () => {
  // The line as it stood on both screens.
  assert.deepEqual(
    deletesContentAsterisk('const clean = (s: string) => s.replace(/\\*\\*/g, "").replace(/\\*/g, "");'),
    ["/\\*\\*/g", "/\\*/g"],
  );
  // The same deletion under the spelling somebody reaches for when a guard is
  // watching for the first, and under a class that hides the star among other
  // punctuation — both are the same instruction to the engine.
  assert.deepEqual(deletesContentAsterisk('s.replace(/[*]/g, "")'), ["/[*]/g"]);
  assert.deepEqual(deletesContentAsterisk('s.replace(/[*_`#>~]/g, "")'), ["/[*_`#>~]/g"]);
  // And the near-misses. A bullet marker needs the space after it; a
  // replacement that puts something back is not a deletion; and the slash
  // inside a class does not end the pattern.
  assert.deepEqual(deletesContentAsterisk('line.replace(/^[-*] /, "")'), []);
  assert.deepEqual(deletesContentAsterisk('line.replace(/\\*/g, "×")'), []);
  assert.deepEqual(deletesContentAsterisk('s.replace(/[^/]*\\*/g, "")'), ["/[^/]*\\*/g"]);
});

test("no screen that draws a model's prose deletes an arithmetic asterisk from it", () => {
  const offenders: string[] = [];
  for (const [rel, code] of DRAWING) {
    for (const pattern of deletesContentAsterisk(code)) offenders.push(`${rel}: ${pattern}`);
  }
  assert.deepEqual(
    offenders,
    [],
    "an asterisk in a model's answer is a multiplication sign as often as it is a " +
      "marker, and an unpaired deletion pattern cannot tell which — " +
      'import { stripEmphasis } from "@/lib/markdown-inline" instead',
  );
});
