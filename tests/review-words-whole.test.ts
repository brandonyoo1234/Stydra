/**
 * Daily Review on a 320 and a 360 px phone: no word is cut in half.
 *
 * Two places cut one, on every card of every review (measured on the build
 * before this file, headless Chrome, 320x568 and 360x740):
 *
 * The rating row. Three `flex-1` buttons share the 288 px inside the page's
 * padding. At `px-4` with a 12 px gap each had 54 px for its word at 320 and
 * 67 at 360, and German's "Vergessen" is 71 px of 14 px semibold: it was drawn
 * "Verges" / "sen" at both widths, and all three buttons grew from 44 to
 * 55.6 px to hold the second line. `px-2` with the gap cut to 8 px was
 * measured too: 72.7 px for a 71 px word, which one font substitution undoes.
 * `px-1` leaves it 78 and the gap alone.
 *
 * The heading. Its column carried `[overflow-wrap:anywhere]` for the pack
 * name under it, and that property also lets a flex item shrink to the width
 * of one letter. Beside the reserved Exit slot and the counter the column was
 * 107 px at 320, so "Tägliche Wiederholung" was "Tägliche" / "Wiederh" /
 * "olung" — German and Sinhala at 320 and 360, French at 320.
 *
 * What is held here is the source: the classes that make the room, and the
 * Exit slot that must stay reserved. A class name is not a measurement. The
 * proof is the browser sweep — all ten languages at 320 and 360, the first
 * card, the flipped card and the card after one rating, counting the line
 * boxes of every word with `Range.getClientRects()` — and its output is kept
 * in the wave's scratchpad at `w59/review-words-whole/out/` (`before-*.jsonl`
 * from main, `after-*.jsonl` from this change; `sweep.mjs` beside them is the
 * script).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SESSION = withoutComments(src("components/ReviewSession.tsx"));

/** The class list of the opening tag at `open`, as a set of names. */
function classes(open: number): string[] {
  const m = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(tag(SESSION, open));
  assert.ok(m, `no className on ${tag(SESSION, open).slice(0, 80)}`);
  return (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, " ").split(/\s+/).filter(Boolean);
}

/** The opening tag of the review heading — the h1 that draws `{title}`. */
function heading(): number {
  const at = SESSION.indexOf(">{title}</h1>");
  assert.notEqual(at, -1, "the review has no <h1>{title}</h1>");
  assert.equal(SESSION.indexOf(">{title}</h1>", at + 1), -1, "two headings draw the title");
  return SESSION.lastIndexOf("<h1", at);
}

const ratingButtons = () =>
  (["hard", "medium", "easy"] as const).map((r) => {
    const at = SESSION.indexOf(`<button onClick={() => rate("${r}")}`);
    assert.notEqual(at, -1, `no ${r} button on the review`);
    return [r, at] as const;
  });

test("each rating button gives its word the narrow-screen padding", () => {
  for (const [r, at] of ratingButtons()) {
    const cls = classes(at);
    // 16 px a side is what left "Vergessen" 54 px. Any unprefixed px-* other
    // than px-1 is a different width than the one that was measured.
    const px = cls.filter((c) => /^px-/.test(c));
    assert.deepEqual(px, ["px-1"], `${r}: padding on a phone is ${px.join(" ") || "unset"}`);
    assert.ok(cls.includes("sm:px-4"), `${r}: lost its padding from sm up: ${cls.join(" ")}`);
    // The row's height and the label's size are not what paid for the room.
    assert.ok(cls.includes("min-h-11"), `${r}: under 44 px: ${cls.join(" ")}`);
    assert.ok(cls.includes("flex-1"), `${r}: the three are no longer equal: ${cls.join(" ")}`);
    assert.ok(cls.includes("text-sm"), `${r}: the type was shrunk to fit: ${cls.join(" ")}`);
    assert.ok(!cls.some((c) => /^(text-xs|text-\[|whitespace-nowrap|truncate)/.test(c)), `${r}: ${cls.join(" ")}`);
  }
  const [, first] = ratingButtons()[0];
  const row = classes(SESSION.lastIndexOf("<div", first));
  assert.ok(row.includes("study-fx-ratings"), `the buttons' parent is not the rating row: ${row.join(" ")}`);
  // 12 px is what the 78 was measured with; a wider gap takes it from the word.
  assert.deepEqual(row.filter((c) => /^gap-/.test(c)), ["gap-3"], `the row's gap: ${row.join(" ")}`);
});

test("the rating buttons still announce their shortcuts and hide the numeral on a phone", () => {
  for (const [r, at] of ratingButtons()) {
    const n = { hard: "1", medium: "2", easy: "3" }[r];
    assert.match(tag(SESSION, at), new RegExp(`aria-keyshortcuts="${n}"`), `${r} lost its shortcut`);
    const body = SESSION.slice(at, SESSION.indexOf("</button>", at));
    assert.match(body, new RegExp(`<span className="key-hint text-xs" aria-hidden>${n}</span>`), `${r}'s numeral: ${body}`);
  }
});

test("the heading is a step smaller on a phone and never breaks inside a word to make itself narrower", () => {
  const h1 = heading();
  const cls = classes(h1);
  assert.deepEqual(cls.filter((c) => /^text-(xs|sm|base|lg|\dxl|xl)$/.test(c)), ["text-xl"], `the heading's size on a phone: ${cls.join(" ")}`);
  assert.ok(cls.includes("sm:text-3xl"), `the heading lost its size from sm up: ${cls.join(" ")}`);

  // `anywhere` on the heading or on any box around it, up to the header row,
  // is what let its column shrink to a letter. `break-all` cuts every word.
  const row = SESSION.lastIndexOf('<div className="mb-2 ', h1);
  assert.notEqual(row, -1, "the header row is not where it was");
  const around = SESSION.slice(row, SESSION.indexOf("</h1>", h1));
  assert.doesNotMatch(around, /overflow-wrap:anywhere|wrap-anywhere|break-all/, "the heading's column may be one letter wide again");
});

test("the title's column asks for its longest word, and the row wraps when the Exit slot cannot sit beside it", () => {
  const h1 = heading();
  const column = classes(SESSION.lastIndexOf("<div", h1));
  // min-content is the longest word: the row wraps on that, not on the whole
  // title, so English and Korean keep one line beside Exit.
  assert.ok(column.includes("basis-[min-content]"), `the column's basis: ${column.join(" ")}`);
  assert.ok(column.includes("flex-1"), `the column does not take the rest of the row: ${column.join(" ")}`);
  assert.ok(column.includes("min-w-0"), `a long pack name can widen the page: ${column.join(" ")}`);

  const row = classes(SESSION.lastIndexOf('<div className="mb-2 ', h1));
  assert.ok(row.includes("flex") && row.includes("flex-wrap"), `the header row cannot wrap: ${row.join(" ")}`);

  // The pack name is the line a student typed; it still breaks anywhere.
  const from = SESSION.indexOf('{t("review.from")}', h1);
  const line = classes(SESSION.lastIndexOf("<p", from));
  assert.ok(line.includes("[overflow-wrap:anywhere]"), `a pack name with no space in it: ${line.join(" ")}`);
});

test("the Exit slot is still reserved before anything is rated, in a group that keeps its width", () => {
  const at = SESSION.indexOf("data-exit");
  assert.notEqual(at, -1, "no Exit on the review");
  const open = SESSION.lastIndexOf("<a ", at);
  // Mounted from the first card, not on the first rating.
  assert.doesNotMatch(SESSION.slice(open - 40, open), /&&\s*\(\s*$/, "the Exit is mounted on the first rating again");
  assert.match(tag(SESSION, open), /className=\{`[^`]*\$\{session\.rated > 0 \? "" : " invisible"\}`\}/, "the slot is not hidden-but-present before a rating");
  assert.ok(classes(open).includes("whitespace-nowrap"), "Exit can wrap");

  const group = classes(SESSION.lastIndexOf("<div", open));
  assert.ok(group.includes("shrink-0"), `the Exit group can be squeezed: ${group.join(" ")}`);
  // On a line of its own it stays at the right edge, where it is on a wide one.
  assert.ok(group.includes("ml-auto"), `the wrapped group sits at the left: ${group.join(" ")}`);
});
