/**
 * A flashcard is as tall as its answer.
 *
 * Every flip card in this app was a fixed box — `h-48` on the grid cards,
 * `h-56 sm:h-72` in study mode, `h-72 sm:h-80` in review — with two faces
 * pinned `absolute inset-0`. Absolute faces cannot make the box grow and
 * nothing set `overflow`, so an answer that ran past the height simply drew
 * outside it: the last line and the "Click to see the question" hint hanging
 * below the rounded border, on top of the next card, and swinging out of the
 * card with it during the flip.
 *
 * The budget was four lines on a 375px phone — 192px, less 48px of padding,
 * less two 18px labels, over a 26px line — and /api/generate asks the model
 * for "a tight, correct answer — 1-3 sentences". Three sentences is 5 lines.
 * The app's own demo packs sat exactly at the ceiling: the longest of the
 * sixteen English answers fits at four lines with nothing to spare, and
 * overflows at 360px, which is what a Pixel reports.
 *
 * The screen that made this worth fixing is /share — a classmate's link,
 * opened on a phone, is the first and only thing a new student sees, and the
 * part that got cut across was the answer they were sent to read.
 *
 * The fix is a single-cell grid: both faces keep sharing one cell (the flip
 * needs them both mounted and superimposed), the row grows to the taller of
 * them, and the old height becomes a `min-h-` floor so nothing that already
 * fitted moved. Not `overflow-y-auto` — tests/wrapping.test.ts rightly wants
 * every scroll container keyboard-reachable, and these faces live inside a
 * tap-to-flip button. Not `line-clamp` either; the answer is the point.
 *
 * So this scans for the shape rather than the five files that have it today.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** `h-48`, `sm:h-72`, `h-full`, `max-h-40` — but not `min-h-48`. */
const FIXED_HEIGHT = /(?<![\w-])(?:max-)?h-(?:\d|full|screen|\[)/;

const FILES = sources().filter(([rel]) => rel.endsWith(".tsx")).map(([rel, raw]) => [rel, withoutComments(raw)] as const);

/** Every opening tag in the tree whose class list holds `marker`. */
function tagsWith(marker: string): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, code] of FILES) {
    for (let at = code.indexOf(marker); at !== -1; at = code.indexOf(marker, at + 1)) {
      const open = code.lastIndexOf("<", at);
      assert.ok(open !== -1, `${rel}: ${marker} outside any tag`);
      out.push([rel, tag(code, open)]);
    }
  }
  return out;
}

test("the scan still finds the flip cards", () => {
  // Five: /share, the pack page's grid card and its study card, the review
  // session's card, and the marketing example. A rename that hides them from
  // this scan is a rule that passes by looking at nothing.
  const found = tagsWith("[transform-style:preserve-3d]");
  assert.equal(found.length, 5);
  assert.deepEqual(
    [...new Set(found.map(([rel]) => rel))].sort(),
    [
      "app/pack/[id]/page.tsx",
      "app/share/[share_id]/SharePackView.tsx",
      "components/ExamplePack.tsx",
      "components/ReviewSession.tsx",
    ],
  );
});

test("nothing above a flip card pins its height", () => {
  // Both halves of the scaffolding: the `[perspective:…]` element the card is
  // seen through, and the `preserve-3d` element the faces sit in. A height on
  // either one is a box the answer can outgrow.
  for (const marker of ["[perspective:", "[transform-style:preserve-3d]"]) {
    for (const [rel, opening] of tagsWith(marker)) {
      const bad = opening.match(FIXED_HEIGHT);
      assert.ok(
        !bad,
        `${rel}: ${marker} carries ${bad?.[0]}… — a flip card sizes to its answer, so use min-h-`,
      );
    }
  }
});

test("a face shares the card's cell instead of being pinned over it", () => {
  // `absolute inset-0` is what stopped the box growing: a face taken out of
  // flow contributes no height to anything. `col-start-1 row-start-1` keeps
  // the two superimposed for the flip and still measures.
  for (const [rel, opening] of tagsWith("[backface-visibility:hidden]")) {
    assert.ok(!/\babsolute\b/.test(opening), `${rel}: an absolutely-positioned face cannot make its card taller`);
    assert.match(opening, /col-start-1 row-start-1/, `${rel}: a face has to share the grid cell to stack`);
  }
});

test("the floor that keeps today's cards looking the same", () => {
  // The heights that were there before, now as minimums. Worth pinning: the
  // whole argument for `min-h-` over deleting the height is that a one-line
  // answer still draws the card it always did.
  const share = FILES.find(([rel]) => rel === "app/share/[share_id]/SharePackView.tsx")![1];
  assert.match(share, /grid min-h-48 w-full/);
  const pack = FILES.find(([rel]) => rel === "app/pack/[id]/page.tsx")![1];
  assert.match(pack, /grid min-h-48 w-full/);
  assert.match(pack, /grid min-h-56 w-full rounded-xl sm:min-h-72/);
  // The review's floor is 18rem (min-h-72) where the screen has room, and 40%
  // of a short one — on 375x667 the fixed 18rem put the rating row under the
  // bottom nav. See tests/review-screen.test.ts.
  assert.match(FILES.find(([rel]) => rel === "components/ReviewSession.tsx")![1], /grid min-h-\[min\(18rem,40svh\)\] w-full min-w-0 grid-cols-\[minmax\(0,1fr\)\] rounded-xl sm:min-h-80/);
  assert.match(FILES.find(([rel]) => rel === "components/ExamplePack.tsx")![1], /grid min-h-52 w-full/);
});
