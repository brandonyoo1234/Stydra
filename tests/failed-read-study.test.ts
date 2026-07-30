/**
 * A failed read is not a celebration.
 *
 * supabase-js reports a timeout or a dropped connection in `error` rather than
 * by throwing, and `fetchAllRows` reports a page it could not finish in
 * `complete`. Ignore either one and the failure arrives as an empty array —
 * which the three screens a student actually studies on then presented as good
 * news:
 *
 *   /review        "All caught up!" — the one message that sends someone away
 *                  from the app for the day. The streak they lose to it is most
 *                  of why they came back.
 *   /weak-spots    "You crushed them all" — about the cards they got wrong,
 *                  which is the exact list they opened the page to see.
 *   the home       "You're all clear", or, to a student with a full library,
 *                  "Create your first pack" — the app telling them we lost it.
 *
 * The home hero was the worst of the three, because it does not stop at words:
 * its progress ring is filled from `dailyGoal(reviewedToday, dueCount)`, and
 * with `dueCount` zeroed by the failure that ring reads 100% for anyone whose
 * browser remembers a single card reviewed today.
 *
 * app/dashboard already told the truth (it has its own two-level banner). These
 * tests hold the other three to the same standard, and the last one holds every
 * screen that pages a read to checking whether it got all of it.
 *
 * The pack screen is here for the other half of the same mistake. It said the
 * right thing on a failed read and then logged a study day anyway, on every
 * mount, whether or not a pack had arrived — so the streak grew while the
 * student sat looking at "we couldn't load this".
 *
 * There is no DOM here, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { dailyGoal } from "../lib/daily";

const ROOT = join(import.meta.dirname, "..");

/** The same code with its comments taken out, so prose can't satisfy a guard. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const REVIEW_PATH = "app/review/page.tsx";
const WEAK_PATH = "app/weak-spots/page.tsx";
const HOME_PATH = "app/signed-in-home.tsx";

function read(rel: string): string {
  return withoutComments(readFileSync(join(ROOT, rel), "utf8"));
}

const REVIEW = read(REVIEW_PATH);
const WEAK = read(WEAK_PATH);
const HOME = read(HOME_PATH);

/** The two study screens share a shape, so they share their guards. */
const SESSIONS: [string, string][] = [["review", REVIEW], ["weak spots", WEAK]];

test("a review queue that never loaded is not announced as a cleared one", () => {
  assert.match(REVIEW, /empty=\{loadFailed \? <LoadFailed onRetry=\{retry\} \/> : emptyState\}/);
});

test("a weak-spots list that never loaded is not announced as a beaten one", () => {
  assert.match(WEAK, /empty=\{loadFailed \? <LoadFailed onRetry=\{retry\} \/> : emptyState\}/);
});

test("the cards that did arrive are still offered, with the warning above them", () => {
  for (const [name, src] of SESSIONS) {
    assert.match(src, /\{loadFailed && queue\.length > 0 && <LoadFailed onRetry=\{retry\} \/>\}/, name);
  }
});

// `||`, not `&&`: any one of these on its own means the screen is about to
// state something it doesn't know. Requiring two at once is how a plain
// dropped connection goes back to being reported as a cleared queue.
test("a dropped connection is read as a failure, not as an empty deck", () => {
  for (const [name, src] of SESSIONS) {
    assert.match(src, /setLoadFailed\(!!packsRes\.error \|\|/, name);
  }
  // The home reads a profile alongside the packs, and the plan that read
  // carries decides more of this screen than the packs do: the badge, the
  // nudge, the banner and the padlocks. It was the one read here whose failure
  // wasn't in this list — see tests/read-profile.test.ts.
  assert.match(HOME, /setLoadFailed\(!!profileRes\.error \|\| !!packsRes\.error \|\|/);
});

test("a queue cut off at a thousand rows is a failure too, not a short day", () => {
  for (const [name, src] of SESSIONS) {
    assert.match(src, /\|\| !progressRes\.complete\);/, name);
  }
  assert.match(HOME, /\|\| !progressRes\.complete \|\|/);
});

test("the streak calendar's own read is checked, not just the cards", () => {
  assert.match(HOME, /\|\| !sessionsRes\.complete\);/);
});

test("a read that threw is reported instead of leaving a screen of zeroes", () => {
  assert.match(HOME, /catch \(error\) \{[\s\S]{0,300}?if \(alive\) setLoadFailed\(true\);/);
});

test("retrying re-runs the read rather than only hiding the banner", () => {
  for (const [name, src] of [...SESSIONS, ["home", HOME] as [string, string]]) {
    assert.match(src, /const retry = \(\) => \{[\s\S]{0,200}?setReloadKey\(\(k\) => k \+ 1\);/, name);
  }
});

test("the effect is listening for that retry, so a second attempt happens", () => {
  assert.match(REVIEW, /\}, \[reloadKey\]\);/);
  assert.match(WEAK, /\}, \[reloadKey\]\);/);
  assert.match(HOME, /\}, \[userId, reloadKey\]\);/);
});

test("the home hero says what happened instead of guessing from nothing", () => {
  assert.match(HOME, /\{loadFailed \? \(\s*<LoadFailed onRetry=\{retry\} \/>\s*\) : \(/);
});

test("a student with a full library is not told to create their first pack", () => {
  assert.match(HOME, /packsCount === 0 && !loadFailed \? t\("home\.createFirstPack"\)/);
});

test("the way back to those packs is not hidden by the read that lost them", () => {
  assert.match(HOME, /\{\(packsCount > 0 \|\| loadFailed\) && \(/);
});

test("a day that reviewed four cards and then failed is not shown as finished", () => {
  // Why the ring has to go: `due` is zero after a failed read, and a goal of
  // "clear what's due" is met by definition when nothing is due.
  assert.equal(dailyGoal(4, 0).met, true);
  assert.equal(dailyGoal(4, 0).progress, 100);
  assert.match(HOME, /\{!loadFailed && \(\s*<div className="hidden sm:flex justify-center">/);
});

test("the one-line failure message is not squeezed into a five-line column", () => {
  // The home hero puts the banner in the narrowest container it has: a padded
  // card inside a padded page. `flex-1 min-w-0` let the sentence shrink to a
  // ~20-character column so the button could stay on the same line; the
  // minimum makes the button wrap under it instead.
  const banner = read("components/LoadFailed.tsx");
  assert.match(banner, /flex flex-wrap items-center/);
  assert.match(banner, /className="flex-1 min-w-\[\d+rem\]"/);
});

// ── The pack screen: a failed read used to be a day studied ────────────────

const PACK = read("app/pack/[id]/page.tsx");

test("a pack that never arrived is not counted as a day studied", () => {
  // The streak is most of why anyone comes back, and this logged a day on
  // every mount — including the mount that shows LoadFailed, and the one that
  // says the pack doesn't exist. A student staring at an error was having
  // their streak extended by the error.
  assert.match(PACK, /if \(data\) logStudySession\(supabase, userData\.user\.id\)/);
  // And the unconditional form is gone, rather than merely joined by a guard
  // somewhere else in the file.
  assert.doesNotMatch(PACK, /^\s*logStudySession\(supabase, userData\.user\.id\);/m);
});

test("rating a card logs the day as well as the count", () => {
  // The load's call is fire-and-forget and swallows its own failures by
  // design, so a Supabase blip during the mount cost the whole day even when
  // the student then sat and rated forty cards. Adjacent to the count, so a
  // future edit has to notice it.
  assert.match(PACK, /incrementReviewedToday\(userId\);\s*logStudySession\(supabase, userId\);/);
});

test("each of these screens has something to say when the read fails", () => {
  for (const [name, src] of [...SESSIONS, ["home", HOME] as [string, string]]) {
    assert.match(src, /import LoadFailed from "@\/components\/LoadFailed";/, name);
  }
});

/** Every client screen under app/, not counting the API routes. */
function clientScreens(): string[] {
  const found: string[] = [];
  (function walk(dir: string) {
    for (const entry of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${entry}`;
      if (statSync(join(ROOT, rel)).isDirectory()) {
        if (rel !== "app/api") walk(rel);
      } else if (entry.endsWith(".tsx")) {
        found.push(rel);
      }
    }
  })("app");
  return found;
}

test("every screen that pages a read checks whether it got all of it", () => {
  const paged = clientScreens().filter((rel) => /fetchAllRows\s*[<(]/.test(read(rel)));
  // The four that page today; a fifth added tomorrow is covered without anyone
  // remembering to come back here.
  assert.ok(paged.length >= 4, `expected paged screens, found ${paged.join(", ")}`);
  for (const rel of paged) {
    assert.match(read(rel), /\.complete/, `${rel} never asks whether the read finished`);
  }
});
