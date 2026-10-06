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

import { canTryAnother, solveWall, solveWallOnArrival, solveWallSentence } from "../lib/solve-wall";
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
    { kind: "free", replacesPicker: true, overAnswer: false },
  );
  assert.deepEqual(
    solveWall({ refused: null, arrival: "plan", photo: false, answer: false }),
    { kind: "plan", replacesPicker: true, overAnswer: false },
  );
  assert.equal(solveWall({ refused: null, arrival: null, photo: false, answer: false }), null);
});

test("an answer put back from the last visit does not hold the wall off: the picker goes and the answer stays under it", () => {
  // Seen before this: a solve that works always stores its answer for seven
  // days (lib/solve-store.ts), so the free account back within the week of
  // its fifth solve had `answer: true`, got null here, and was handed a live
  // picker to a 403, with the stored answer wiped by the new photo.
  assert.deepEqual(
    solveWall({ refused: null, arrival: "free", photo: false, answer: true }),
    { kind: "free", replacesPicker: true, overAnswer: true },
  );
  assert.deepEqual(
    solveWall({ refused: null, arrival: "plan", photo: false, answer: true }),
    { kind: "plan", replacesPicker: true, overAnswer: true },
  );
  // "Try another problem" takes the answer away and the wall is the same wall.
  assert.deepEqual(
    solveWall({ refused: null, arrival: "free", photo: false, answer: false }),
    { kind: "free", replacesPicker: true, overAnswer: false },
  );
  // A month with a solve left is still the picker over the answer, as it was.
  assert.equal(solveWall({ refused: null, arrival: null, photo: false, answer: true }), null);
  // A photo on screen is the one thing the count's wall waits for: the fifth
  // solve's own answer, with its photo above it, is not walled mid-read.
  assert.equal(solveWall({ refused: null, arrival: "free", photo: true, answer: true }), null);
  // And a refusal under a photo is not "over an answer" whatever else is said.
  assert.deepEqual(
    solveWall({ refused: "free", arrival: "free", photo: true, answer: true }),
    { kind: "free", replacesPicker: false, overAnswer: false },
  );
});

test("the page draws the wall and the stored answer as siblings: neither waits for the other", () => {
  // The answer panel is drawn on the hint alone. Gated on the wall, a spent
  // month would cost the student the answer they came back to.
  assert.match(PAGE, /\{hint && \(\s*<section ref=\{hintRef\} tabIndex=\{-1\} aria-labelledby="solve-hint-title"/);
  assert.equal(PAGE.split("{hint && (").length, 2, "the answer panel has a second, differently gated copy");
  assert.doesNotMatch(PAGE, /hint && !wall|!wall && hint|wall \? null/, "the answer panel is hidden behind the wall");

  // The wall is drawn on the wall alone, after the photo preview has closed
  // and before the answer opens: inside either, a restored answer (no photo)
  // or a refusal (no answer) would lose it.
  const preview = PAGE.indexOf("{image && !hint && (");
  const box = PAGE.indexOf("{wall && wallText && (");
  const failure = PAGE.indexOf("{error && !upsell && (");
  const answer = PAGE.indexOf("{hint && (");
  assert.ok(preview !== -1 && box > preview && failure > box && answer > failure, "the wall is not between the preview and the answer");
  const between = PAGE.slice(preview, box);
  assert.equal(
    between.split("(").length, between.split(")").length,
    "the preview block has not closed where the wall opens, so the wall is inside it",
  );

  // Room between the two only when both are there: the picker's place has no
  // margin of its own, and the answer panel brings none.
  assert.match(PAGE, /\$\{wall\.replacesPicker \? "" : "mt-4 "\}\$\{wall\.overAnswer \? "mb-4 " : ""\}rounded-lg/);

  // The wall clears nothing. The stored answer goes at the three moments it
  // stops being the answer (a new photo, Analyze, Try another) and no fourth.
  assert.equal(PAGE.split("clearSolve(userId)").length - 1, 3, "something new clears the stored answer");
  assert.doesNotMatch(PAGE, /wall[^;\n]*clearSolve|clearSolve[^;\n]*wall/);

  // "Try another problem" leaves the wall up: it does not touch the count or
  // the plan the wall is drawn from.
  const reset = PAGE.slice(PAGE.indexOf("function reset() {"), PAGE.indexOf("return (", PAGE.indexOf("function reset() {")));
  assert.ok(reset.includes("setHint(null);"), "reset no longer takes the answer away");
  assert.doesNotMatch(reset, /setUsage|setPlan/, "reset drops the count, and the wall with it");

  // Focus on arrival is the student's own move and nothing else: a restored
  // answer under a wall does not pull the page down to itself.
  assert.match(PAGE, /useFocusOnArrival<HTMLElement>\(hint !== null && arrivedThisVisit\)/);
});

test("the server's refusal still raises the wall, under the photo it refused", () => {
  // Spent in another tab after this one loaded: the count here said 4/5.
  assert.deepEqual(
    solveWall({ refused: "free", arrival: null, photo: true, answer: false }),
    { kind: "free", replacesPicker: false, overAnswer: false },
  );
  // The re-read before the request caught up, so both say spent. One wall.
  assert.deepEqual(
    solveWall({ refused: "plan", arrival: "plan", photo: true, answer: false }),
    { kind: "plan", replacesPicker: false, overAnswer: false },
  );
  // Then Clear: the photo goes, the refusal goes, and the count's wall is the
  // same box in the picker's place.
  assert.deepEqual(
    solveWall({ refused: null, arrival: "plan", photo: false, answer: false }),
    { kind: "plan", replacesPicker: true, overAnswer: false },
  );
});

test("the page asks the count on arrival and takes the picker and the camera away behind the wall", () => {
  assert.match(PAGE, /const arrival = solveWallOnArrival\(usage, plan\);/, "the page never asks whether the month is spent");
  assert.match(
    PAGE,
    /const refused = error \? upsell : null;\s*const wall = solveWall\(\{\s*refused,\s*arrival,\s*photo: image !== null,\s*answer: hint !== null,\s*\}\)/,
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

test("the arrival wall says what the 403 says: each kind gets its own key with the vars the route sends", () => {
  // lib/rate-limit.ts sends { quota, pro: PLAN_SOLVE_QUOTA.pro } on the free
  // refusal and { quota } on the Pro one.
  assert.deepEqual(
    solveWallSentence("free", PLAN_SOLVE_QUOTA.free),
    { key: "errors.quotaSolveFree", vars: { quota: PLAN_SOLVE_QUOTA.free, pro: PLAN_SOLVE_QUOTA.pro } },
    "a free student is not told the free sentence",
  );
  assert.deepEqual(
    solveWallSentence("plan", PLAN_SOLVE_QUOTA.pro),
    { key: "errors.quotaSolvePlan", vars: { quota: PLAN_SOLVE_QUOTA.pro } },
    "a Pro student is not told the Pro sentence",
  );

  // The page says that sentence, for the kind of the wall it drew, and has no
  // second way to choose one.
  assert.match(PAGE, /const said = wall && usage \? solveWallSentence\(wall\.kind, usage\.quota\) : null;/);
  assert.match(PAGE, /const wallText = error && upsell\s*\? error\s*: said\s*\? t\(said\.key, said\.vars\)\s*: null;/);
  assert.doesNotMatch(PAGE, /errors\.quotaSolve(Free|Plan)/, "the page picks a quota sentence of its own");

  for (const locale of LOCALES) {
    const f = solveWallSentence("free", PLAN_SOLVE_QUOTA.free);
    const p = solveWallSentence("plan", PLAN_SOLVE_QUOTA.pro);
    const free = translate(locale, f.key, f.vars);
    const paid = translate(locale, p.key, p.vars);
    for (const s of [free, paid]) {
      assert.doesNotMatch(s, /[{}]/, `${locale}: a placeholder the wall does not fill: ${s}`);
      assert.notEqual(s.startsWith("errors."), true, `${locale}: the key did not resolve`);
    }
    assert.notEqual(free, paid, `${locale}: both walls read the same`);
    assert.ok(free.includes(String(PLAN_SOLVE_QUOTA.pro)), `${locale}: the free wall does not say what Pro gives`);
    assert.ok(free.includes(String(PLAN_SOLVE_QUOTA.free)), `${locale}: the free wall does not say the free ceiling`);
  }
});

test("an allowance read that was overtaken does not land: each of the three asks counts, and the two that wait check", () => {
  // The mount's read: numbered before it is sent, and dropped on return if a
  // later one (Analyze, or the plan changing) was asked meanwhile. Without the
  // check a slow first read puts "5/5" and its wall back over a purchase.
  const mount = PAGE.slice(PAGE.indexOf("const last = readSolve(uid);"), PAGE.indexOf("console.error(\"[solve] session lookup failed:\""));
  assert.match(
    mount,
    /const ask = \+\+allowanceAsk\.current;\s*const \{ allowance, plan: known, error \} = await readAllowance\(/,
    "the mount's read is not numbered before it is sent",
  );
  const check = mount.indexOf("if (!alive || ask !== allowanceAsk.current) return;");
  const write = mount.indexOf("setUsage(allowance);");
  assert.ok(check !== -1 && write > check, "the mount's read lands whether or not a later one was asked");
  assert.equal(mount.split("setUsage(").length, 2, "the mount writes the count somewhere the check does not cover");

  // Analyze's read: it writes unguarded, so it has to take the number, or the
  // mount's read still out lands over it afterwards.
  const analyze = PAGE.slice(PAGE.indexOf("clearSolve(userId);"), PAGE.indexOf('fetchWithDeadline("/api/solve"'));
  const counted = analyze.indexOf("allowanceAsk.current++;");
  const asked = analyze.indexOf('await readAllowance(supabase, userId, "solve", PLAN_SOLVE_QUOTA)');
  assert.ok(counted !== -1 && asked > counted, "Analyze re-reads the month without overtaking the reads still out");

  // Three asks, three numbers taken.
  assert.equal(PAGE.split("readAllowance(supabase,").length - 1, 3);
  assert.equal(PAGE.split(/\+\+allowanceAsk\.current|allowanceAsk\.current\+\+/).length - 1, 3);
});

test("a Pro wall raised by the count has the billing portal to send its button to", () => {
  // The 403 path reads the portal address when the refusal lands. On arrival
  // there has been no refusal.
  assert.match(PAGE, /if \(arrival !== "plan" \|\| !userId\) return;/);
  assert.match(PAGE, /if \(alive && row\?\.customer_portal_url\) setPortalUrl\(row\.customer_portal_url\);/);
});

test("Try another is not offered once the month is spent, wall or no wall: there it only deleted the kept answer", () => {
  const screens = [];
  for (const refused of [null, "free", "plan"] as const)
    for (const arrival of [null, "free", "plan"] as const)
      for (const photo of [false, true])
        for (const answer of [false, true]) screens.push({ refused, arrival, photo, answer });
  let hidden = 0;
  for (const screen of screens) {
    const spent = screen.arrival !== null || screen.refused !== null;
    assert.equal(canTryAnother(screen), !spent, JSON.stringify(screen));
    // Never drawn under the wall that took the picker's place, and never drawn
    // where one press would raise that wall over an emptied screen.
    if (solveWall(screen)?.replacesPicker) assert.equal(canTryAnother(screen), false, JSON.stringify(screen));
    if (solveWall({ ...screen, photo: false, answer: false })?.replacesPicker) {
      assert.equal(canTryAnother(screen), false, `one press leaves the wall alone: ${JSON.stringify(screen)}`);
    }
    if (!canTryAnother(screen)) hidden++;
  }
  assert.ok(hidden > 0 && hidden < screens.length);

  // Free 5/5 back on a kept answer: the wall, the answer, and no button.
  assert.equal(canTryAnother({ refused: null, arrival: "free" }), false);
  assert.equal(canTryAnother({ refused: null, arrival: "plan" }), false);
  // The fifth solve, just answered. Its photo is still held, so the wall
  // waits (null), and the month is spent all the same. Seen before this: the
  // button was asked of the wall, was drawn here, and one press deleted the
  // answer and the photo and left the wall where the picker had been.
  assert.equal(solveWall({ refused: null, arrival: "free", photo: true, answer: true }), null);
  assert.equal(canTryAnother({ refused: null, arrival: "free" }), false);
  // One solve left, or Max: no wall, and the button clears for the next photo.
  assert.equal(canTryAnother({ refused: null, arrival: null }), true);

  // The one button that clears the answer from under the wall is behind it.
  assert.equal(PAGE.split('t("solve.tryAnother")').length, 2, "a second Try another is on the page");
  assert.match(
    PAGE,
    /\{canTryAnother\(\{ refused, arrival \}\) && \(\s*<button onClick=\{reset\}[^>]*>\s*\{t\("solve\.tryAnother"\)\}\s*<\/button>\s*\)\}/,
  );
});
