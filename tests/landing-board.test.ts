import { test } from "node:test";
import assert from "node:assert/strict";
import { LANDING_BOARD } from "../lib/landing-board";
import { validateBoard } from "../lib/whiteboard/validate";
import { layoutBoard } from "../lib/whiteboard/layout";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// The landing plays a fixed board on the tutor's own whiteboard. If the board
// stops validating, TutorBoard draws nothing and the hero's right half is an
// empty box, which no type check would catch.
test("the landing's sample board passes the same check a reply's board does", () => {
  const checked = validateBoard(LANDING_BOARD);
  assert.ok(checked, "validateBoard rejects lib/landing-board.ts");
  assert.equal(checked.steps.length, LANDING_BOARD.steps.length, "validateBoard dropped a step");
  assert.ok(layoutBoard(checked), "layoutBoard cannot lay out the sample");
});

test("the landing asks no model for its board", () => {
  const page = withoutComments(src("app/landing-page.tsx"));
  assert.match(page, /raw=\{LANDING_BOARD\}/, "the landing's board is the fixed sample");
  assert.doesNotMatch(page, /\/api\/(chat|generate|try|solve)/, "the landing calls no AI route");
});
