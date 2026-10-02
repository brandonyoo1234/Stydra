/**
 * /solve shows a spent month before the photo, not after it.
 *
 * Seen on a free account with five of five solves used: the meter read "5/5"
 * over a live drop zone and a live camera button. The student photographed
 * the problem, the phone uploaded it, and the answer was a 403: the amber box
 * and the buy button arrived only then. The count that draws the meter is the
 * count the server refuses on, so the screen knew on arrival.
 *
 * The decision is lib/solve-wall.ts and is run here. That the page asks it,
 * and draws one box from the answer, is read from the page.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";

import { solveWall, solveWallOnArrival } from "../lib/solve-wall";
import { PLAN_SOLVE_QUOTA } from "../lib/plan";
import { LOCALES, loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/solve/page.tsx"));

before(async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
});

test("a spent month raises the wall from the count alone; anything short of spent raises nothing", () => {
  assert.equal(solveWallOnArrival({ used: 5, quota: 5 }, "free"), "free");
  assert.equal(solveWallOnArrival({ used: 7, quota: 5 }, "free"), "free", "over the ceiling is spent too");
  assert.equal(solveWallOnArrival({ used: 40, quota: 40 }, "pro"), "plan", "a Pro month spent sells Max");
  assert.equal(solveWallOnArrival({ used: 4, quota: 5 }, "free"), null, "one solve left is not a wall");
  assert.equal(solveWallOnArrival({ used: 0, quota: 5 }, "free"), null);
  assert.equal(solveWallOnArrival({ used: 39, quota: 40 }, "pro"), null);
});

test("no count is not a spent month: Max, a failed count and an unread plan all draw the picker", () => {
  // readAllowance answers null for all three (lib/usage-month.ts).
  assert.equal(solveWallOnArrival(null, "max"), null);
  assert.equal(solveWallOnArrival(null, "free"), null);
  assert.equal(solveWallOnArrival(null, null), null);
  assert.equal(solveWallOnArrival({ used: 5, quota: 5 }, null), null, "the sentence names the plan, so an unknown plan draws none");
});

test("on arrival with the month spent the wall stands in place of the picker", () => {
  assert.deepEqual(
    solveWall({ refused: null, arrival: "free", photo: false, answer: false }),
    { kind: "free", replacesPicker: true },
  );
  assert.deepEqual(
    solveWall({ refused: null, arrival: "plan", photo: false, answer: false }),
    { kind: "plan", replacesPicker: true },
  );
  assert.equal(solveWall({ refused: null, arrival: null, photo: false, answer: false }), null);
});

test("an answer put back from the last visit keeps its screen: the count's wall waits for it", () => {
  assert.equal(solveWall({ refused: null, arrival: "free", photo: false, answer: true }), null);
  // And comes up when the student moves on from it ("Try another problem").
  assert.deepEqual(
    solveWall({ refused: null, arrival: "free", photo: false, answer: false }),
    { kind: "free", replacesPicker: true },
  );
});

test("the server's refusal still raises the wall, under the photo it refused", () => {
  // Spent in another tab after this one loaded: the count here said 4/5.
  assert.deepEqual(
    solveWall({ refused: "free", arrival: null, photo: true, answer: false }),
    { kind: "free", replacesPicker: false },
  );
  // The re-read before the request caught up, so both say spent. One wall.
  assert.deepEqual(
    solveWall({ refused: "plan", arrival: "plan", photo: true, answer: false }),
    { kind: "plan", replacesPicker: false },
  );
  // Then Clear: the photo goes, the refusal goes, and the count's wall is the
  // same box in the picker's place.
  assert.deepEqual(
    solveWall({ refused: null, arrival: "plan", photo: false, answer: false }),
    { kind: "plan", replacesPicker: true },
  );
});

test("the page asks the count on arrival and takes the picker and the camera away behind the wall", () => {
  assert.match(PAGE, /const arrival = solveWallOnArrival\(usage, plan\);/, "the page never asks whether the month is spent");
  assert.match(
    PAGE,
    /solveWall\(\{\s*refused: error \? upsell : null,\s*arrival,\s*photo: image !== null,\s*answer: hint !== null,\s*\}\)/,
    "the wall is not decided from the refusal, the count, the photo and the stored answer together",
  );
  // The plan the count was read against has to reach the screen, or the
  // arrival wall above is never anything but null.
  assert.match(PAGE, /const \{ allowance, plan: known, error \} = await readAllowance\(supabase, uid, "solve", PLAN_SOLVE_QUOTA\);/);
  assert.match(PAGE, /setUsage\(allowance\);\s*setPlan\(known\);/);

  // One block holds the drop zone, the camera input and its button, and it is
  // the block the wall replaces.
  const gate = PAGE.indexOf("{!image && !wall?.replacesPicker && (");
  assert.notEqual(gate, -1, "the upload block is drawn whether or not the month is spent");
  const preview = PAGE.indexOf("{image && !hint && (");
  assert.ok(preview > gate);
  const upload = PAGE.slice(gate, preview);
  for (const control of ['htmlFor="solve-photo"', 'id="solve-camera"', "cameraRef.current?.click()"]) {
    assert.ok(upload.includes(control), `${control} is outside the block the wall replaces`);
  }
  assert.equal(PAGE.split("{!image && (").length, 1, "an ungated upload block is still on the page");
});

test("the wall is one box however it was raised, so it is never drawn twice and the prompt counts once", () => {
  assert.equal(PAGE.split("<UpgradePrompt").length, 2, "the page mounts more than one upgrade prompt");
  assert.match(PAGE, /\{wall && wallText && \(/);
  assert.match(PAGE, /<UpgradePrompt kind=\{wall\.kind\} userId=\{userId\} email=\{userEmail\} portalUrl=\{portalUrl\} \/>/);
  assert.equal(PAGE.split('role="status"').length - 1 >= 1, true);
  assert.doesNotMatch(PAGE, /\{error && upsell && \(/, "the 403's box is still its own element beside the arrival wall");
  // The red failure box is untouched and still excludes a quota.
  assert.match(PAGE, /\{error && !upsell && \(/);
});

test("the arrival wall says what the 403 says: the same keys with the vars the route sends", () => {
  // lib/rate-limit.ts sends { quota, pro: PLAN_SOLVE_QUOTA.pro } on the free
  // refusal and { quota } on the Pro one.
  assert.match(PAGE, /t\("errors\.quotaSolveFree", \{ quota: usage\.quota, pro: PLAN_SOLVE_QUOTA\.pro \}\)/);
  assert.match(PAGE, /t\("errors\.quotaSolvePlan", \{ quota: usage\.quota \}\)/);
  // The server's own sentence wins when there is one.
  assert.match(PAGE, /const wallText = error && upsell\s*\? error\s*:/);
  for (const locale of LOCALES) {
    const free = translate(locale, "errors.quotaSolveFree", { quota: PLAN_SOLVE_QUOTA.free, pro: PLAN_SOLVE_QUOTA.pro });
    const paid = translate(locale, "errors.quotaSolvePlan", { quota: PLAN_SOLVE_QUOTA.pro });
    for (const s of [free, paid]) {
      assert.doesNotMatch(s, /[{}]/, `${locale}: a placeholder the page does not fill: ${s}`);
      assert.notEqual(s.startsWith("errors."), true, `${locale}: the key did not resolve`);
    }
    assert.ok(free.includes(String(PLAN_SOLVE_QUOTA.pro)), `${locale}: the free wall does not say what Pro gives`);
  }
});

test("a Pro wall raised by the count has the billing portal to send its button to", () => {
  // The 403 path reads the portal address when the refusal lands. On arrival
  // there has been no refusal.
  assert.match(PAGE, /if \(arrival !== "plan" \|\| !userId\) return;/);
  assert.match(PAGE, /if \(alive && row\?\.customer_portal_url\) setPortalUrl\(row\.customer_portal_url\);/);
});
