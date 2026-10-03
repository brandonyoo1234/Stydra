/**
 * Two notices on the pack screen that go on being true after they stop being.
 *
 * The first is the red banner across the top, the one the app raises when the
 * database refuses a write. It is dismissible only by its ✕, so it survives
 * anything that doesn't take it down deliberately — which is why every write
 * on this screen clears it on the way in. Every write but one: setting the
 * exam date raised the banner on a failure and never lowered it, so a student
 * whose first Save was refused and whose second Save worked got the panel
 * closing, the countdown pill appearing, "Generate plan" appearing, and a red
 * line above all three saying the exam date could not be saved. The countdown
 * reads as decoration and the date reads as lost, and the obvious answer —
 * press Save again — is a third insert into a table whose unique key on
 * (user_id, pack_id) is a migration rather than a property of this screen,
 * which is the failure the handler's own comment was written about.
 *
 * The second is "✓ Copied!" under the invite link. **New link** sits beside
 * **Copy link** and rotates the invite: `replaceInvite` deletes the old row
 * before inserting the new one, so the token on the clipboard is dead the
 * instant the rotate lands. The URL on screen changed; the button still said
 * the clipboard matched it. The owner pastes what they copied and their
 * classmate gets a 404 on a pack they were invited to. The unconditional 2s
 * timeout on the copy state means that claim cannot outlive two seconds — it is
 * still a false claim, in the two seconds between copying and sending, and the
 * two neighbouring branches that also kill the link on the clipboard both
 * cleared it already.
 *
 * There is no DOM in this suite, so the wiring is read as text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { block, closeParen, skipString, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// Comments out first. This file's subject is prose the screen writes about its
// own banners, and every comment around these handlers names the call it is
// there to explain — a scan that counts those is a scan that says a deleted
// line is still there.
const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** Every `async function NAME(…) { … }` on the screen, name → body, braces balanced. */
function asyncFunctions(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of code.matchAll(/async function (\w+)\s*\(/g)) {
    const open = code.indexOf("(", m.index);
    const brace = code.indexOf("{", closeParen(code, open));
    assert.ok(brace > 0, `${m[1]}: no body`);
    out.set(m[1], block(code, brace));
  }
  return out;
}

/** The innermost `{ … }` around `at` — the branch a statement actually lives in. */
function enclosingBlock(code: string, at: number): string {
  const open: number[] = [];
  for (let i = 0; i < at; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "{") open.push(i);
    else if (c === "}") open.pop();
  }
  assert.ok(open.length > 0, "the statement isn't inside a block");
  return block(code, open[open.length - 1]);
}

function body(name: string): string {
  const fn = asyncFunctions(PAGE).get(name);
  assert.ok(fn, `${name} is gone from the pack screen`);
  return fn;
}

// ── The banner over the write that worked ─────────────────────────────────

/**
 * Handlers that can put the write banner up: anything spelling `setWriteError`
 * with something other than `null`. Derived rather than listed, so the rule
 * reaches the eleventh handler somebody adds without anyone remembering to add
 * it here.
 */
const raisesBanner = (fn: string) => /setWriteError\((?!null\))/.test(fn);

/**
 * `rateCard` is the one write that keeps the banner up on purpose, and it is
 * named here rather than filtered out by a pattern so that dropping it is a
 * decision somebody has to make in this file.
 *
 * Every other handler here retries *the same write*: press Save again, press
 * New link again, and a success means the sentence on screen about that write
 * has become false. A rating is a different card each press. Card 12's rating
 * being refused is not made untrue by card 13's going through, and clearing on
 * the way in would take that warning down mid-session — with the student's
 * spaced repetition quietly missing a card and nothing left saying so.
 */
const KEEPS_THE_BANNER = new Set(["rateCard"]);

test("every write clears the failure banner before it writes", () => {
  const stale: string[] = [];
  for (const [name, fn] of asyncFunctions(PAGE)) {
    if (!raisesBanner(fn) || KEEPS_THE_BANNER.has(name)) continue;
    const cleared = fn.indexOf("setWriteError(null)");
    const wrote = fn.indexOf("await ");
    if (cleared < 0) {
      stale.push(`${name}: never clears the banner, so a refusal it reported once outlives the retry that worked`);
      continue;
    }
    if (wrote >= 0 && cleared > wrote) {
      stale.push(`${name}: clears the banner after the write is already in flight`);
    }
  }
  assert.deepEqual(stale, [], "a red banner is left standing over a write that succeeded");
});

test("the scan is reading the whole screen", () => {
  // Not a target to hit: the handlers that were there when the rule was
  // written, so a slicer that stops finding function bodies fails here instead
  // of passing by looking at nothing.
  const found = [...asyncFunctions(PAGE)].filter(([, fn]) => raisesBanner(fn)).map(([n]) => n).sort();
  assert.deepEqual(found, [
    "deleteThisPack",
    "generateInviteLink",
    "generateShareLink",
    "leavePack",
    "rateCard",
    "removeMember",
    "revokeInviteLink",
    "runGenerateStudyPlan",
    "saveEdits",
    "saveExamDateHere",
    "stopSharing",
  ], "a handler that can raise the write banner was added, renamed, or is no longer being found");
  for (const name of KEEPS_THE_BANNER) {
    assert.ok(found.includes(name), `${name} no longer raises the banner — the exception above is stale`);
  }
});

test("saving an exam date clears the banner from the save that failed", () => {
  // Named as well as scanned. This is the handler the rule was written for, and
  // a filter that quietly stopped matching it would leave the scan above green
  // over exactly the bug: the countdown and "Generate plan" on screen under a
  // line saying the date never reached the server.
  const fn = body("saveExamDateHere");
  const cleared = fn.indexOf("setWriteError(null)");
  const saved = fn.indexOf("saveExamDate(supabase");
  assert.ok(cleared > 0, "a refused exam-date save goes on being reported over the retry that worked");
  assert.ok(saved > 0, "the exam date no longer goes through saveExamDate");
  assert.ok(cleared < saved, "the banner comes down after the write, so a throw leaves it up");
  assert.match(fn, /examDateFailed/, "a refused exam-date save says nothing at all now");
});

// ── "✓ Copied!" over a link that has changed ──────────────────────────────

test("every branch that changes the invite link resets the copy button", () => {
  // The trigger, not a list of names: `setInviteLink` in either handler that
  // touches an existing link means the URL on screen is no longer the one on
  // the clipboard — a new token, or none. Whichever branch it happens in has to
  // stop claiming the two match.
  //
  // Matched on the state and the value rather than on one spelling of the call:
  // the withdrawal goes through `reportCopy` now, so that it cancels the
  // countdown the last press left running instead of leaving it to fire over
  // the next one. See lib/clipboard.ts.
  const withdrawn = /setInviteCopied[^;]{0,40}"idle"/;
  const wrong: string[] = [];
  let branches = 0;
  for (const name of ["generateInviteLink", "revokeInviteLink"]) {
    const fn = body(name);
    for (const m of fn.matchAll(/setInviteLink\(/g)) {
      branches++;
      const branch = enclosingBlock(fn, m.index);
      if (!withdrawn.test(branch)) {
        wrong.push(`${name}: a branch swaps the link on screen and leaves "Copied!" standing over it`);
      }
    }
  }
  assert.deepEqual(wrong, [], "the owner is told their clipboard holds a link that has been replaced");
  // Three: the rotate that worked, the rotate that lost the old link without
  // making a new one, and the cancel. A count, so a branch that stops being
  // found is noticed rather than silently exempted.
  assert.equal(branches, 3, "the invite link is changed in a number of places this rule hasn't seen");
});

test("the rotate that succeeded is the one that kills the copied token", () => {
  // Why the success branch is not the harmless one. `replaceInvite` deletes the
  // old row before inserting the new — pinned by "a new link deletes the old one
  // before it exists" in tests/pack-invite.test.ts, and not repeated here — so
  // by the time this branch runs, what the owner copied a moment ago has already
  // stopped resolving. There is no window in which "✓ Copied!" is still true.
  const fn = body("generateInviteLink");
  const ok = block(fn, fn.indexOf("{", fn.indexOf("if (result.ok)")));
  assert.match(fn, /replaceInvite\(supabase/, "New link no longer goes through the replace that revokes first");
  assert.match(ok, /setInviteLink\(\{[\s\S]{0,80}?url: `\$\{window\.location\.origin\}\/invite\/\$\{result\.token\}`/,
    "the success branch no longer puts the new token on screen");
  assert.match(ok, /setInviteCopied[^;]{0,40}"idle"/,
    'the new token replaces the old one under a button still reading "Copied!"');
});

test("the copy state has one way back to idle and it is short", () => {
  // The bound, stated rather than implied: the copy button resets itself after
  // two seconds no matter what. That is what caps the false claim above at two
  // seconds — and it is also why the reset in the rotate branch cannot be left
  // to the timeout, because two seconds is long enough to paste and send.
  //
  // The countdown itself lives in `reportCopy` rather than here, so that the
  // press that raised a report is the press that withdraws it — a timeout
  // written out beside the setter fires over whatever a later press had said.
  // tests/copy-report-window.test.ts owns that rule; what this needs from it is
  // only that the bound exists and is still two seconds.
  const fn = body("copyInviteLink");
  // The answer is named rather than inlined into the report because the failure
  // now does two things with it — focus the field the owner can copy by hand,
  // and say so — and a second `await copyText` to get the same answer twice
  // would put the link on the clipboard twice and ask iOS for two gestures.
  assert.match(fn, /const ok = await copyText\(shareLinkFor\(inviteLink\.url, locale\)\);/,
    "the copy button no longer asks the clipboard whether it worked");
  assert.match(fn, /reportCopy\([\s\S]{0,80}?setInviteCopied,\s*ok \? "ok" : "failed"\)/,
    "the copy button no longer reports what actually happened");
  assert.match(
    withoutComments(src("lib/clipboard.ts")),
    /COPY_REPORT_MS = 2000/,
    "the copy state is no longer bounded, so a stale Copied! now lasts until the page reloads",
  );
});
