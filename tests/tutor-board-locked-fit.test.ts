import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A locked board's step controls and Unlock link must clear the pinned talk row
// (4.5rem nav + 96px row = 168px) at phone widths without scrolling. The board
// is capped by the window height minus 26rem, and only on a phone.
const board = readFileSync("components/TutorBoard.tsx", "utf8");
const page = readFileSync("app/voice-tutor/page.tsx", "utf8");

test("a locked board's picture is capped to the room above the talk row", () => {
  assert.match(board, /LOCKED_FIT = "\[&_svg\]:max-h-\[max\(12rem,calc\(100dvh-26rem-var\(--safe-bottom\)\)\)\] md:\[&_svg\]:max-h-none"/);
  assert.match(board, /\$\{locked \? LOCKED_FIT : ""\}/);
});

test("the cap stays in step with the talk row it clears", () => {
  // 26rem = 416px must cover the 4.5rem nav + the 96px row (py-3 + 72px orb) with the header and lines above.
  assert.match(page, /sticky bottom-\[calc\(4\.5rem\+var\(--safe-bottom\)\)\]/);
  assert.match(page, /h-\[72px\] w-\[72px\]/);
});
