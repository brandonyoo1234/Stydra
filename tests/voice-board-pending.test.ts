/**
 * /voice-tutor loads the whiteboard chunk after the reply is on screen. With no
 * placeholder the board arriving pushed the status, controls and talk row down
 * ~300px: CLS 0.373 at 360 wide, 0.08 with the slot held. The slot is phone
 * only; a wide screen keeps its old flow.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("the lazy board holds its slot on a phone and not on a wide screen", () => {
  const page = withoutComments(src("app/voice-tutor/page.tsx"));
  const at = page.indexOf('import("@/components/TutorBoard"), {');
  assert.ok(at > 0, "TutorBoard is no longer a dynamic import with options");
  const opts = page.slice(at, page.indexOf("});", at));
  assert.match(opts, /loading:/, "no loading slot: the board's arrival shifts the page again");
  assert.match(opts, /min-h-\[(2\d(\.\d+)?rem|max\(16\.5rem,min\(28rem)/, "the slot lost its reserved height");
  assert.match(opts, /md:hidden/, "the slot must not change the wide layout");
});
