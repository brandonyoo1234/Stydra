/**
 * A free account at 3 of 3 meets the wall on arrival at /upload, not at the end
 * of the work it was always going to refuse.
 *
 * The screen read the plan and the month's count on mount, drew "3 of 3" on the
 * meter, and said nothing else until Generate. So a student at the cap pasted a
 * lecture, or had a photo or a deck read — an upload off a phone and a model
 * call of ours — and only then was told the pack would not be made. The server
 * (enforcePlanQuota) was deciding that all along; nothing about it changes here.
 *
 * What is pinned: when the screen may say "cap reached" at all
 * (`freeCapReached`), that the mount says it, where it says it (above the fold,
 * not under the notes box), and that neither extraction starts past it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivalWall, freeCapReached } from "../lib/free-cap";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));

test("a free account is at the cap from its last pack onwards, and never before", () => {
  assert.equal(freeCapReached("free", { used: 3, quota: 3 }), 3);
  // Over is still at: a month that ran over (a refund race, a quota lowered
  // under someone) is not a month with packs left.
  assert.equal(freeCapReached("free", { used: 4, quota: 3 }), 3);
  assert.equal(freeCapReached("free", { used: 2, quota: 3 }), null);
  assert.equal(freeCapReached("free", { used: 0, quota: 3 }), null);
});

test("nothing the screen can't vouch for reads as the cap", () => {
  // A subscriber, and a plan nobody has answered for yet: the wall sells an
  // upgrade, and to either of these it would be selling their own plan or a
  // guess. The press-time check asks `=== "free"` for the same reason.
  assert.equal(freeCapReached("pro", { used: 3, quota: 3 }), null);
  assert.equal(freeCapReached("max", { used: 99, quota: 3 }), null);
  assert.equal(freeCapReached(null, { used: 3, quota: 3 }), null);
  // No count came back: no meter is drawn, and no wall either.
  assert.equal(freeCapReached("free", null), null);
  assert.equal(freeCapReached("free", { used: Number.NaN, quota: 3 }), null);
  assert.equal(freeCapReached("free", { used: 3, quota: Number.POSITIVE_INFINITY }), null);
});

test("the page back from a checkout doesn't put the wall up, whatever its plan read said", () => {
  // Its read may land before the webhook does, and say free at 3 of 3 to a
  // student who has just paid: the wall it raised carried a live buy button
  // and "Free packs 3/3", and nothing took it down once the plan turned Pro.
  // The press still re-reads the plan and still refuses at the cap.
  const capped = { used: 3, quota: 3 };
  assert.equal(arrivalWall("free", capped, true), null, "the free wall meets a student back from paying");
  assert.equal(arrivalWall("free", capped, false), 3, "an ordinary arrival at the cap lost its wall");
  assert.equal(arrivalWall("free", { used: 2, quota: 3 }, false), null);
  assert.equal(arrivalWall("pro", capped, false), null);
});

test("the mount puts the wall up from the same read that draws the meter", () => {
  const at = UPLOAD.indexOf("supabase.auth.getUser().then(");
  assert.ok(at > 0, "the mount's account read moved");
  const mount = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("=>", at)));
  const meter = mount.indexOf("setUsage(now.allowance);");
  const check = mount.indexOf("const capped = arrivalWall(now.plan, now.allowance, backFromCheckout.current);");
  assert.ok(meter > 0, "the meter no longer comes from the mount's read");
  assert.ok(check > meter, "the arrival check is gone, or runs before the read it answers from");
  // The same sentence in the same amber box the Generate press raises, and in
  // the language chosen by the time the read answers.
  assert.match(
    mount,
    /if \(capped !== null\) \{\s*setError\(tRef\.current\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);\s*setWallAtTop\(true\);\s*\}/,
    "the arrival check doesn't raise the free wall, or raises it below the fold",
  );
});

test("the wall stands where it was raised: under the meter on arrival, under the button on a press", () => {
  // At 390×844 the press's place — after the notes box and Generate — was
  // y≈810, under the tab bar: raised on arrival and not seen until the paste
  // it was there to save had been made.
  const meter = UPLOAD.indexOf("<UsageMeter used={usage.used}");
  const top = UPLOAD.indexOf("{wallAtTop && freeWall}");
  const notesBox = UPLOAD.indexOf('id="upload-notes"');
  const bottom = UPLOAD.indexOf("{!wallAtTop && freeWall}");
  assert.ok(meter > 0 && top > meter, "the arrival wall isn't under the meter");
  assert.ok(notesBox > top, "the arrival wall is below the notes box again");
  assert.ok(bottom > notesBox, "the press's wall isn't after the input any more");
  // One definition, so `upgrade_shown` still has one source on this screen.
  assert.equal([...UPLOAD.matchAll(/<UpgradePrompt /g)].length, 1, "the wall is written twice");
  assert.match(UPLOAD, /const freeWall = error && quota \? \(/);
  // A press that raises it raises it where the press was; nothing else puts it
  // at the top. An Extract press finding it already up leaves it there: moved,
  // the button just pressed would jump up the page by the wall's height.
  const refuse = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("function refuseAtCap(")));
  const keep = refuse.indexOf('if (quota === "free") return true;');
  assert.ok(keep > 0 && keep < refuse.indexOf("setError("), "an Extract press moves a wall that was already up");
  assert.match(refuse, /setError\(t\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);\s*setWallAtTop\(false\);/, "an Extract press at the cap answers at the top of the page");
  assert.match(UPLOAD, /setError\(null\);\s*setNowPaid\(null\);\s*setWallAtTop\(false\);/, "a Generate press answers at the top of the page");
  assert.equal([...UPLOAD.matchAll(/setWallAtTop\(true\)/g)].length, 1, "something other than the arrival check raises the wall at the top");
});

test("neither extraction starts at the cap", () => {
  for (const name of ["runExtractFromFiles", "runExtractFromYoutube"]) {
    const at = UPLOAD.indexOf(`async function ${name}(`);
    assert.ok(at > 0, `${name} moved`);
    const body = block(UPLOAD, UPLOAD.indexOf("{", at));
    const refuse = body.indexOf("if (refuseAtCap()) return;");
    assert.ok(refuse > 0, `${name} no longer refuses at the cap`);
    // Before anything that counts as starting: the spinner, and the request.
    assert.ok(refuse < body.indexOf("setExtracting(true)"), `${name} starts extracting before it asks`);
    const firstFetch = body.search(/fetch\(|readApi\(|extractPdfInBrowser|await /);
    assert.ok(firstFetch < 0 || refuse < firstFetch, `${name} sends before it asks`);
  }
  const at = UPLOAD.indexOf("function refuseAtCap(");
  assert.ok(at > 0, "refuseAtCap moved");
  const body = block(UPLOAD, UPLOAD.indexOf("{", at));
  assert.match(body, /freeCapReached\(plan, usage\)/);
  assert.match(body, /setError\(t\("upload\.errQuotaFree", \{ quota: capped \}\), "free"\);/);
});

test("a tab, the topic box or a picked file doesn't take the wall down", () => {
  // Each used to clear whatever the screen had said, the wall included, so a
  // student at 3 of 3 who tapped "Photo or file" watched it go and met it again
  // on the next press — as if the tab had been a way round it.
  const at = UPLOAD.indexOf("function clearForNewInput(");
  assert.ok(at > 0, "clearForNewInput moved");
  assert.match(block(UPLOAD, UPLOAD.indexOf("{", at)), /^\{\s*if \(quota !== "free"\) setError\(null\);\s*\}$/);
  for (const move of ["setMode(m.key); ", 'setMode("pdf"); ', "setTopicOpen(true); ", "setTopicOpen(false); "]) {
    assert.ok(UPLOAD.includes(`onClick={() => { ${move}clearForNewInput(); }}`), `${move.trim()} clears the wall again`);
  }
  const pick = block(UPLOAD, UPLOAD.indexOf("{", UPLOAD.indexOf("async function acceptFiles(")));
  assert.ok(pick.includes("clearForNewInput();"), "a picked file no longer clears the last file's complaint");
  assert.ok(!pick.includes("setError(null)"), "a picked file clears the wall again");
});

test("Generate still asks for itself, against a count it reads at the press", () => {
  // The arrival check is a mount-time count, which a month boundary or a pack
  // made in another tab can make stale. It decides what the screen says first;
  // the press re-reads, and the server decides.
  assert.ok(
    UPLOAD.includes('if (userPlan === "free" && allowance.used >= allowance.quota)'),
    "the press-time check went, leaving a stale arrival read as the only one",
  );
});
