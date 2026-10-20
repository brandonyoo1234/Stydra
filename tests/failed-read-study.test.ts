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
 * its progress ring is filled from `dailyGoal(reviewedToday, scheduledCount)`,
 * and with that count zeroed by the failure the ring reads 100% for anyone
 * whose browser remembers a single card reviewed today. (It was `dueCount` when
 * this was written; the ring moved to a count of what was actually scheduled
 * for today — see tests/goal-reachable.test.ts — and a failed read zeroes that
 * one exactly the same way, which is why these tests still hold.)
 *
 * app/dashboard was read as already telling the truth, on the strength of its
 * own two-level banner, and it was the one screen here that said the invitation
 * word for word. That banner is a dismissible overlay with its own ✕, and the
 * panel it floats over is "Let's build your first pack" — so a student whose
 * library failed to load closed the warning and was left with the app inviting
 * them to start the library they already have. The rule is one rule, so it is
 * asked as one: the scan below reads the keys that offer a first pack out of
 * en.ts and holds every screen that knows a read can fail to them, whichever
 * screens those turn out to be. The last three tests hold every paged read on
 * every screen to checking whether it got all of it.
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
import { withoutComments } from "./strip-comments";
import { block, closeParen, guardsAt, skipString, typeArgsEnd } from "./source-scan";
import { readCounted } from "../lib/pack-counts";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");

const REVIEW_PATH = "app/review/page.tsx";
const WEAK_PATH = "app/weak-spots/page.tsx";
const HOME_PATH = "app/signed-in-home.tsx";

function read(rel: string): string {
  return withoutComments(readFileSync(join(ROOT, rel), "utf8"));
}

const DASH_PATH = "app/dashboard/page.tsx";

const REVIEW = read(REVIEW_PATH);
const WEAK = read(WEAK_PATH);
const HOME = read(HOME_PATH);
const DASH = read(DASH_PATH);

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
    // Handed to the session rather than drawn around it — see
    // tests/session-banner.test.ts. Drawn around it, the warning outlived the
    // cards it was about: `loadFailed` and `queue` both stop changing once the
    // load lands, so it stood over the summary saying "We couldn't load this",
    // and the Retry beside it threw that summary away and started the session
    // over. The `queue.length > 0` this used to check is the slot's own
    // meaning now — the session draws a banner only while it has a card.
    const decl = src.indexOf("const sessionBanner");
    assert.ok(decl > 0, `${name} has no banner to hand the session`);
    const banner = src.slice(decl, src.indexOf(";", decl));
    assert.match(banner, /loadFailed/, `${name} warns whether or not the read failed`);
    assert.match(banner, /<LoadFailed onRetry=\{retry\} \/>/, `${name} stopped warning at all`);
    assert.match(src, /banner=\{sessionBanner\}/, `${name} keeps the warning to itself`);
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
  assert.match(HOME, /setLoad\(readSettled\(!!profileRes\.error \|\| !!packsRes\.error \|\|/);
});

test("a queue cut off at a thousand rows is a failure too, not a short day", () => {
  for (const [name, src] of SESSIONS) {
    assert.match(src, /\|\| !progressRes\.complete\);/, name);
  }
  assert.match(HOME, /\|\| !progressRes\.complete \|\|/);
});

test("the streak calendar's own read is checked, not just the cards", () => {
  assert.match(HOME, /\|\| !sessionsRes\.complete\)\);/);
});

test("a read that threw is reported instead of leaving a screen of zeroes", () => {
  assert.match(HOME, /catch \(error\) \{[\s\S]{0,300}?if \(alive\) setLoad\(readSettled\(true\)\);/);
});

test("retrying re-runs the read rather than only hiding the banner", () => {
  const screens: [string, string][] = [...SESSIONS, ["home", HOME], ["dashboard", DASH]];
  for (const [name, src] of screens) {
    assert.match(src, /const retry = \(\) => \{[\s\S]{0,200}?setReloadKey\(\(k\) => k \+ 1\);/, name);
  }
  // And the second attempt has to be visible while it runs. Without that the
  // failed screen stays up untouched for as long as the read takes, which is
  // how a Retry comes to look like a button that does nothing.
  //
  // The two screens show it differently because they had different things to
  // put back. The dashboard has a skeleton, so it raises it. The home has no
  // skeleton and its banner is inside the hero it replaces, so the signal is
  // the button standing down for the length of the read — which is also what
  // stops a second read being started over the first. What neither of them may
  // do is show progress by taking the failure message away: see
  // tests/home-retry-does-not-answer-itself.test.ts, which is where the home's
  // version of this used to lower `loadFailed` in the click handler and put
  // "You're all clear!" over a library nobody had managed to read.
  assert.match(DASH, /const retry = \(\) => \{[\s\S]{0,200}?setLoading\(true\);/);
  assert.match(HOME, /const retry = \(\) => \{[\s\S]{0,200}?setLoad\(pressedRetry\);/);
});

test("the effect is listening for that retry, so a second attempt happens", () => {
  assert.match(REVIEW, /\}, \[reloadKey\]\);/);
  assert.match(WEAK, /\}, \[reloadKey\]\);/);
  assert.match(HOME, /\}, \[userId, reloadKey\]\);/);
  // `router` beside it since the dashboard sends an unfinished signup back to
  // /onboarding from this effect; it is the same object on every render, so
  // reloadKey is still the only thing that reruns the load.
  assert.match(DASH, /\}, \[reloadKey, router\]\);/);
});

test("the home hero says what happened instead of guessing from nothing", () => {
  assert.match(HOME, /\{loadFailed \? \(\s*(?:\/\/[^\n]*\n\s*)*<LoadFailed onRetry=\{offersRetry\(load\) \? retry : undefined\} \/>\s*\) : \(/);
});

test("a student with a full library is not told to create their first pack", () => {
  // The label used to be the whole consequent, so the condition and the key
  // sat on one line. It is a `<Link>` of its own now — the branch it shares
  // with "+ New pack" needed one arrow and not the other, and a ternary
  // inside the button could not give it one — which put a tag between them.
  // What is being asserted has not moved: the condition immediately above the
  // key is still this one. The 200-character window is the same bounded
  // lookahead the retry assertions above use, and it is short enough that a
  // second branch cannot hide in it.
  assert.match(HOME, /packsCount === 0 && !loadFailed \? \([\s\S]{0,200}?t\("home\.createFirstPack"\)/);
  // It is three sites now, not one: the glow button of the all-clear hero,
  // and the second button beside "Start review" and beside "Study anyway",
  // which say it to a student whose only pack is the sample. Each of them
  // sits directly behind the same guard, so a failed read — which is where a
  // full library reads as none — says "+ New pack" at all three.
  const sites = [...HOME.matchAll(/t\("home\.createFirstPack"\)/g)].map((m) => m.index);
  assert.equal(sites.length, 3, `expected three first-pack labels, found ${sites.length}`);
  assert.equal((HOME.match(/createFirstPack/g) ?? []).length, sites.length);
  for (const at of sites) {
    assert.match(HOME.slice(Math.max(0, at - 200), at), /packsCount === 0 && !loadFailed \?\s*(?:\(\s*<Link[^>]*>\s*\{)?$/,
      `a first-pack label is not directly behind the failed-read guard: ${HOME.slice(Math.max(0, at - 80), at + 30)}`);
  }
});

test("the way back to those packs is not hidden by the read that lost them", () => {
  // `libraryCount === null` is the same failure said in the count's own terms:
  // it is what an unread library holds now, so the link has to survive it too.
  // `libraryCount` and not `packsCount` since the sample stopped counting as a
  // pack the student made — it is still a pack they can open, and this link
  // is the question "is there anything to open". tests/sample-only-home.test.ts
  // holds the two counts apart.
  assert.match(HOME, /\{\(libraryCount === null \|\| libraryCount > 0 \|\| loadFailed\) && \(/);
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
  // minimum makes the button wrap under it instead. The minimum is capped at
  // the row's own width (tests/mobile-overflow-app holds why), and it is still
  // a floor in rem: `min-w-0` and a floor of `100%` alone both fail here.
  const banner = read("components/LoadFailed.tsx");
  assert.match(banner, /flex flex-wrap items-center/);
  assert.match(banner, /className="flex-1 min-w-\[min\(\d+rem,100%\)\]"/);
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
  // (`void … .then(`: its answer is now kept, for the finish's streak line.)
  assert.match(PACK, /incrementReviewedToday\(userId\);\s*(?:void )?logStudySession\(supabase, userId\)[;.]/);
});

/*
 * The other half of the pack screen's version: it checked the read that
 * fetches the pack and not the two that fetch this student's history of it.
 * `progressRes.data ?? []` turned a dropped connection into a study history —
 * a deck worked through for weeks rendered as one nobody had opened, with no
 * "Due for review", no weak spots and no "Last rated" under any card.
 *
 * The counts are the smaller half. `rateCard` grades the next rating against
 * that array, so a rating made over an empty one is graded as a first sighting
 * and writes day-one spacing over a card the student has known for a month.
 * The read didn't only misreport the data, it destroyed it.
 */

test("every read in the pack's load is checked before its data becomes state", () => {
  // Derived from the file rather than listed: a third read added to that
  // `Promise.all` has to be checked too, and a rule that names the two reads
  // it was written for stops applying the moment there is a third. `…Res` is
  // this repo's name for a supabase response everywhere it destructures one.
  const names = [...new Set([...PACK.matchAll(/\b([a-z][A-Za-z]*Res)\b/g)].map((m) => m[1]))];
  assert.ok(names.length >= 2, `found ${names.length} reads on the pack screen`);
  for (const name of names) {
    // `!!name.error`, not merely a mention of it: logging `progressRes.error`
    // inside a branch decided by `examRes.error` reads as a checked file and
    // leaves the ratings read as unchecked as it ever was.
    assert.match(PACK, new RegExp(`!!${name}\\.error`), `${name} becomes state without being checked`);
  }
});

test("a history that never arrived is not rendered as a pack nobody has opened", () => {
  assert.match(PACK, /setHistoryFailed\(progressFailed \|\| examFailed\);/);
  // Said in this screen's own words: what is wrong is specific, and
  // components/LoadFailed.tsx says so itself — the screens with something more
  // precise to say say it themselves.
  assert.match(PACK, /historyFailed && \(/);
  const open = PACK.indexOf("{historyFailed && (");
  const banner = PACK.slice(open, PACK.indexOf('t("common.retry")', open));
  assert.ok(banner.length > 0 && banner.length < 2000, "couldn't find the history banner");
  assert.match(banner, /t\("pack\.historyFailed"\)/);
  // The sentence says a rating won't save yet, so the way out of it has to be
  // wired: a Retry that does nothing is worse than no Retry at all.
  assert.match(banner, /onClick=\{retry\}/, "the banner's Retry is a dead button");
});

test("the ratings are only written into state when the read that fetched them worked", () => {
  const decl = PACK.indexOf("const progressFailed");
  assert.ok(decl > 0, "the progress read is unchecked again");
  const guard = PACK.indexOf("if (progressFailed) {", decl);
  assert.ok(guard > 0, "nothing branches on the progress read having failed");
  assert.ok(
    guard < PACK.indexOf("setCardProgress((progressRes.data", decl),
    "an empty history is written into state before anything asks whether it is one",
  );
});

test("a rating is not graded against a history we don't have", () => {
  const rate = block(PACK, PACK.indexOf("{", PACK.indexOf("async function rateCard(")));
  assert.ok(rate.length > 200, "couldn't find rateCard");
  const refused = rate.indexOf("if (historyFailed) {");
  assert.ok(refused > 0, "a rating is written whether or not there is a history to grade it against");
  // Before the grading, not merely somewhere in the function: `existing` is
  // what decides the interval, and undefined is what makes it day one.
  assert.ok(refused < rate.indexOf("const existing"), "the refusal comes after the grading it exists to prevent");
  assert.ok(refused < rate.indexOf("saveCardRating"), "the rating is written before the refusal");
});

/** The text of the statement beginning at `from`, up to its own `;`. */
function statementAt(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === ";" && depth === 0) return source.slice(from, i);
  }
  return source.slice(from);
}

const mentions = (text: string, names: Iterable<string>) =>
  [...names].reduce((at, n) => {
    const m = new RegExp(`\\b${n}\\b`).exec(text);
    return m && (at < 0 || m.index < at) ? m.index : at;
  }, -1);

/**
 * The screen's own values that are counted off the history read: `cardProgress`
 * and the transitive closure of the component-scope `const`s built from it.
 *
 * Derived rather than listed. `hardCardPairs`, `mediumCount`, `easyCount` and
 * `unseenCount` are four counts sitting in a row, and the fifth one someone
 * adds beside them inherits this rule without having to be remembered here.
 */
function countedOffHistory(source: string): Set<string> {
  const names = new Set(["cardProgress"]);
  for (let grew = true; grew;) {
    grew = false;
    for (const m of source.matchAll(/\n {2}const (\w+) = /g)) {
      if (names.has(m[1])) continue;
      if (mentions(statementAt(source, m.index + m[0].length), names) < 0) continue;
      names.add(m[1]);
      grew = true;
    }
  }
  return names;
}

test("nothing on the pack screen is asked of the model from a history we don't have", () => {
  // `rateCard` above is one instance of a rule the whole screen is under, and
  // `runGenerateStudyPlan` was the one that got away with it: the four counts
  // it sends — hard, medium, easy, unstudied — are read off `cardProgress`, so
  // a failed history read described a pack the student had worked for a month
  // as forty cards nobody has opened. That plan cost a model call and a slice
  // of the month they are allowed, and it was stored for up to seven days, so
  // it outlived the outage that made it wrong.
  const counted = countedOffHistory(PACK);
  assert.ok(counted.size >= 5,
    `the closure collapsed to ${[...counted].join(", ")} — the derivation stopped following the counts`);
  for (const name of ["hardCardPairs", "mediumCount", "easyCount", "unseenCount"]) {
    assert.ok(counted.has(name), `${name} is no longer read off the history — check this derivation still works`);
  }

  const unguarded: string[] = [];
  const staged: string[] = [];
  let held = 0;
  for (const m of PACK.matchAll(/\n {2}async function (\w+)\(/g)) {
    const body = block(PACK, PACK.indexOf("{", closeParen(PACK, m.index + m[0].length - 1)));
    assert.ok(body.length > 20, `couldn't read the body of ${m[1]}`);
    const uses = mentions(body, counted);
    if (uses < 0) continue;
    // Before the use, not merely somewhere in the function — a refusal after
    // the fetch has gone out is a refusal that costs the same as not having it.
    const refused = body.indexOf("if (historyFailed) {");
    if (refused < 0 || refused > uses) { unguarded.push(m[1]); continue; }
    // And before the screen has moved, not merely before the counts are read.
    // The undo for what a handler puts on screen lives in the `finally` under
    // the call it is refusing to make, so a refusal that returns past it never
    // runs: `setGeneratingPlan(true)` ahead of this one opens the plan panel on
    // a spinner that spins until the page is reloaded, under a banner saying we
    // couldn't load the history — the screen building a plan and disowning it
    // at the same time. Only the banner the refusal is about to write into may
    // be touched first. Comments are stripped from PACK, so this is code.
    const moved = /\bset(?!WriteError\b)[A-Z]\w*\(/.exec(body.slice(0, refused));
    if (moved) staged.push(`${m[1]}: ${moved[0]}…) runs before the refusal and is never taken back`);
    held++;
  }
  assert.deepEqual(unguarded, [],
    "an empty cardProgress is what a failed read looks like, not a deck nobody has studied");
  assert.deepEqual(staged, [],
    "the screen starts the action, then declines it, and leaves what it started standing");
  assert.ok(held >= 2, "the rule stopped reaching any of the screen's async work");
});

test("the plan we refuse to build names the read, not the plan", () => {
  // Named as well as scanned, because the sweep above only asks *where* the
  // refusal is and never what it says — and the sentence is the whole reason
  // ten dictionaries were touched for this. `pack.planFailed`, the line right
  // beside it, is for a generation that ran and came back empty: "Could not
  // generate plan. Please try again." Pressing Generate again is the one
  // thing that cannot work here — the history is still missing, so the second
  // press is refused in the same place as the first, and a student reading
  // that sentence has been sent in a circle. The Retry that ends this is on
  // the history banner at the top of the page, and the refusal has to point
  // there instead.
  const gen = block(PACK, PACK.indexOf("{", PACK.indexOf("async function runGenerateStudyPlan(")));
  assert.ok(gen.length > 200, "couldn't find runGenerateStudyPlan");
  const at = gen.indexOf("if (historyFailed)");
  assert.ok(at > 0, "the plan is built whether or not there is a history to build it from");
  const refusal = block(gen, gen.indexOf("{", at));
  assert.match(refusal, /setWriteError\(t\("pack\.planNeedsHistory"\)\)/,
    "the refusal is silent, or borrows a sentence written about something else");
  assert.doesNotMatch(refusal, /planFailed/,
    'a refusal dressed as a failed attempt tells the student to "try again" at the press that cannot work');
});

test("a session we couldn't read raises the same banner a lost history does", () => {
  // It is the same situation from the student's side — the counts below are
  // not theirs and a rating won't save — so it gets the same sentence. Logging
  // it and rendering the screen unchanged is the version that shipped.
  const at = PACK.indexOf("isSessionOutage(");
  assert.ok(at > 0, "the pack no longer tells an outage from a signed-out visitor");
  const branch = block(PACK, PACK.indexOf("{", at));
  assert.match(branch, /setHistoryFailed\(true\)/,
    "the outage goes to the console and the screen says nothing about it");
});

test("a rating pressed without a session is refused out loud, not swallowed", () => {
  // `rateCard` opened `if (!userId || !pack) return;`, and the session read
  // above it threw its error away — so a phone that lost signal for a moment
  // got the whole pack, the Study button, a filling progress bar and "Session
  // complete — you reviewed all 40 cards", with forty silent returns behind it.
  const rate = block(PACK, PACK.indexOf("{", PACK.indexOf("async function rateCard(")));
  const bail = rate.indexOf("if (!userId)");
  assert.ok(bail > 0, "the missing-session bail is gone or back inside another guard");
  const open = rate.indexOf("{", bail);
  // The brace has to be this guard's own. `if (!userId) return;` would send the
  // slice below off into the next guard's block, and pass on its wording.
  assert.match(rate.slice(bail + "if (!userId)".length, open + 1), /^\s*\{$/,
    "the missing-session bail is a bare return again");
  const branch = block(rate, open);
  assert.match(branch, /setWriteError\(/, "the student presses a rating and hears nothing back");
});

test("the study plan is not deleted over an exam date we never read", () => {
  // The panel invites a student who has a date set to set one, so the date
  // they type is quite likely the one already stored — and "the stored plan
  // would be rejected anyway" is only true when we know the date changed.
  assert.match(PACK, /if \(!historyFailed\) clearStudyPlan\(userId, pack\.id\);/);
});

test("the pack screen's retry clears both banners, not only the one it sits under", () => {
  const retry = block(PACK, PACK.indexOf("{", PACK.indexOf("const retry = () =>")));
  assert.match(retry, /setLoadFailed\(false\);/);
  assert.match(retry, /setHistoryFailed\(false\);/);
  assert.match(retry, /setReloadKey\(\(k\) => k \+ 1\);/);
});

test("each of these screens has something to say when the read fails", () => {
  const screens: [string, string][] = [...SESSIONS, ["home", HOME], ["dashboard", DASH]];
  for (const [name, src] of screens) {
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

/**
 * Every key whose English offers a student their first pack, read out of the
 * dictionary rather than listed.
 *
 * Five sections write one today and no two of them agree on a name —
 * `emptyTitle`, `emptyCta`, `createFirstPack`, `noSubjects` — so a list of
 * names here would be a list that the sixth screen isn't on. What they have in
 * common is the sentence, which is the thing a student reads.
 *
 * The two marketing copies of it come back too, and are filtered out below by
 * the screens they live on rather than here: a page with no read to fail has no
 * failure to keep quiet about, and the day app/landing-page.tsx grows one this
 * question starts applying to it.
 */
function invitations(): string[] {
  const out: string[] = [];
  (function walk(node: unknown, path: string[]) {
    if (typeof node === "string") {
      if (/first pack/i.test(node)) out.push(path.join("."));
    } else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
    }
  })(en, []);
  return out;
}

/**
 * The names a screen keeps "we couldn't read it" under, all of them.
 *
 * Both shapes: the flag is usually its own `useState` tuple, and on the home it
 * is a plain `const` read off the reload machine in lib/reload-state.ts. Only
 * the tuple was matched here, so the day the home stopped storing a boolean it
 * dropped out of this sweep entirely — a screen with no failure state is
 * skipped as a screen with nothing to hide, which is the one reading of it that
 * lets an invitation to start over go unguarded. The control below is what
 * caught that, and it is why it is there.
 */
const FAILURE_STATE = /const (?:\[)?(load(?:Failed|Error)\w*)\s*[,=]/g;

test("no screen invites a first pack while it knows it couldn't read the library", () => {
  const keys = invitations();
  assert.ok(keys.length >= 4, `only ${keys.length} invitations in en.ts — the sentence read stopped reading`);

  const offered: string[] = [];
  const blind: string[] = [];
  for (const rel of clientScreens().sort()) {
    const code = read(rel);
    const failures = [...code.matchAll(FAILURE_STATE)].map((m) => m[1]);
    // A screen with nothing to fail is a screen with nothing to hide: the two
    // marketing pages that say this are inviting a visitor who has no library.
    if (failures.length === 0) continue;
    for (const key of keys) {
      for (const m of code.matchAll(new RegExp(`t\\("${key.replace(/\./g, "\\.")}"`, "g"))) {
        const where = `${rel}:${code.slice(0, m.index).split("\n").length}`;
        offered.push(where);
        // Any enclosing condition will do, and it has to be an enclosing one:
        // the dashboard's warning was elsewhere on the page, above this panel
        // and dismissible, which is how the panel came to be the last word.
        if (!guardsAt(code, m.index).some((g) => failures.some((f) => g.includes(f)))) {
          blind.push(`${where} offers ${key} without asking whether the library was read`);
        }
      }
    }
  }

  // The control. This is a "nothing is wrong" assertion, and a key renamed or a
  // `t(` spelled some new way would satisfy it by finding nothing at all.
  const screens = [...new Set(offered.map((o) => o.split(":")[0]))].sort();
  assert.deepEqual(screens, [
    "app/dashboard/page.tsx",
    "app/deepdive/page.tsx",
    "app/knowledge/page.tsx",
    "app/review/page.tsx",
    "app/signed-in-home.tsx",
  ], "the set of screens offering a first pack changed — if one dropped out, this scan is now looking at less than it thinks");

  assert.deepEqual(blind, [],
    "a student whose packs didn't arrive is being told they have none and invited to start over — the library is still there, and the screen is the only thing saying otherwise");
});

/**
 * The helpers in lib/paged.ts that read a table a page at a time, read out of
 * that file rather than named here.
 *
 * There are three, and the scan below used to watch one. A screen paging only
 * through `fetchAllIn` or `fetchAllPages` was invisible to it; /dashboard and
 * /profile were seen at all only because they call `fetchAllRows` as well, which
 * is to say by luck. The comment under it promised that a screen added tomorrow
 * would be covered without anyone coming back here, and for two of the three
 * ways to page a read that was not true.
 *
 * `export async function` is the shape. Reading pages is asynchronous, and the
 * one export in that file which isn't — `chunkIds`, which slices a list of ids —
 * reads nothing, so it has no truncation to report.
 */
const PAGERS = [
  ...withoutComments(readFileSync(join(ROOT, "lib/paged.ts"), "utf8"))
    .matchAll(/export async function (\w+)/g),
  // And lib/study-packs.ts, which is three of those reads behind one name and
  // one `complete` — the packs a student owns, the packs they joined, and the
  // memberships that name the second from the first. Four screens read their
  // whole pack list through it now rather than each writing the join out, so a
  // scan that only knew lib/paged.ts had just stopped watching the pack read on
  // /review, /weak-spots, the home and the dashboard at once. Same reasoning as
  // the cron's `fetchAll` wrapper in tests/paged.test.ts: a paged read under a
  // different name is still the read whose truncation empties a screen.
  ...withoutComments(readFileSync(join(ROOT, "lib/study-packs.ts"), "utf8"))
    .matchAll(/export async function (\w+)/g),
].map((m) => m[1]);

/** A call to one of them. Global, so it is only ever used with `matchAll`. */
const PAGED_CALL = new RegExp(`\\b(?:${PAGERS.join("|")})\\s*[<(]`, "g");

/**
 * A paged read, and the name the screen holds its result under.
 *
 * `bare` is how that name has to be read: false when it is an object with a
 * `complete` on it, true when the flag was destructured out and is in scope
 * on its own. Both are written in this app, and the difference is the whole
 * difference between looking for `packsRes.complete` and looking for
 * `packsComplete`.
 */
type PagedRead = { rel: string; at: number; line: number; result: string; bare: boolean; from?: number };

/**
 * Where a read started early is finally awaited.
 *
 * /profile asks for its packs, its streak and its badge counts beside the
 * profile row rather than behind it, so those calls are held in a name —
 * `const packsP = fetchAllRows(…)` — and the result is bound further down, at
 * `const { …, complete: packsComplete } = await packsP;`. That binding is the
 * one that matters, so this finds it and hands it to the same shapes as a call
 * awaited in place. `end` is where the binding stops, which is where a use of a
 * destructured flag has to be looked for from: the binding itself names it.
 * Null when the name is never awaited in one of those shapes, which reads as a
 * read nothing here can follow.
 */
function heldBinding(code: string, name: string, from: number):
  { fields?: string; names?: string; direct?: string; end: number } | null {
  const held = name.replace(/\$/g, "\\$");
  const re = new RegExp(`const\\s*(?:\\{([^}]*)\\}|\\[([^\\]]*)\\]|([\\w$]+))\\s*=\\s*await\\s+${held}\\s*;`, "g");
  re.lastIndex = from;
  const m = re.exec(code);
  if (!m) return null;
  return { fields: m[1], names: m[2], direct: m[3], end: m.index + m[0].length };
}

/** `const name =` and nothing else just before `at`: a promise held, not awaited. */
const heldName = (code: string, at: number) =>
  code.slice(Math.max(0, at - 300), at).match(/const\s+([\w$]+)\s*=\s*$/)?.[1] ?? null;

/**
 * How many top-level commas of the bracketed list opening at `open` fall before
 * `at`, and where that list closes.
 *
 * Quotes are stepped over, and a type argument list at the top level is skipped
 * whole — `fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>(…)` is
 * why: that comma sits at the top level of the array as far as brackets are
 * concerned, so counting commas without it made the third element of
 * /dashboard's `Promise.all` read as the fourth and the fourth read as off the
 * end of the list. Angles are read only there — a `<` deeper in is a comparison
 * as often as not, and a walker that guessed wrong about one would stop
 * separating the elements it was written to separate.
 *
 * `- 1` because `typeArgsEnd` answers with the index past the `>`, and this
 * loop's own `i++` is what steps off the character it is handed.
 */
function element(code: string, open: number, at: number): { index: number; end: number } {
  let depth = 0, index = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "<" && depth === 1 && /[\w$>\]]/.test(code[i - 1] ?? "")) { i = typeArgsEnd(code, i) - 1; continue; }
    if (c === "[" || c === "(" || c === "{") depth++;
    else if (c === "]" || c === ")" || c === "}") { if (--depth === 0) return { index, end: i }; }
    else if (c === "," && depth === 1 && i < at) index++;
  }
  return { index, end: code.length };
}

/**
 * The name bound to the `Promise.all` element holding the call at `at`.
 *
 * Four of the five screens read this way, so this is the shape that matters:
 * the flag a paged read returns is a positional slot in a destructuring fifteen
 * lines above the call, and nothing but counting commas connects the two.
 */
function slot(code: string, at: number): string | null {
  const call = code.lastIndexOf("Promise.all([", at);
  if (call < 0) return null;
  const { index, end } = element(code, code.indexOf("[", call), at);
  // A `Promise.all` that closed before this call is a different one.
  if (end < at) return null;
  const head = code.slice(Math.max(0, call - 300), call).match(/const\s*\[([^\]]*)\]\s*=\s*await\s*$/)?.[1];
  // Or held in a name and destructured where it is awaited — /profile's
  // `const restP = Promise.all([…])` … `const [easyRes, membersRes] = await restP;`.
  const held = heldName(code, call);
  const names = head ?? (held ? heldBinding(code, held, end)?.names : undefined);
  return names !== undefined ? names.split(",").map((n) => n.trim())[index] ?? null : null;
}

/**
 * What can sit between the binding and the call: nothing, or the wrapper that
 * asks for a pack's card count as a column.
 *
 * `readCounted((column) => fetchAllRows(…))`. That wrapper's whole contract is
 * to hand back the result it was given — see lib/pack-counts.ts — so the name
 * on the left still holds this read's rows and this read's `complete`. Optional
 * rather than a shape of its own, because the four pickers that page a count
 * through it bind exactly the way the seven that page rows do. Spelled from the
 * function itself rather than typed out, so renaming it moves the guard instead
 * of silently exempting the reads underneath it.
 */
const THROUGH = `await\\s+(?:${readCounted.name}\\(\\s*\\([\\w$]+\\)\\s*=>\\s*)?$`;

/**
 * The name `complete` is in scope under, read out of a destructuring's fields.
 *
 * `{ rows, complete }` and `{ rows: packsData, complete: packsComplete }` are
 * one binding under two spellings, and a scan that knew only the first read the
 * second as a shape it could not follow — which is to say as a read it silently
 * stopped checking. Null when the flag was never taken out at all, which is a
 * read whose truncation nothing in the screen can see.
 */
function flagName(fields: string): string | null {
  for (const f of fields.split(",")) {
    const [key, alias] = f.split(":").map((n) => n.trim());
    if (key === "complete") return alias || key;
  }
  return null;
}

/**
 * Every paged read in `code`, paired with the name its result is bound to.
 *
 * Which is the point of naming them. The old check asked whether the word
 * `complete` appeared anywhere in the file, and /dashboard has four paged reads
 * in it — so three of them could stop being checked without a word from this
 * suite.
 *
 * Three binding shapes, each of them optionally through `THROUGH`, and each of
 * them also where a call started early is awaited (`heldBinding`), which is all
 * the app writes. A call bound some fourth way comes back as `?` and fails, on
 * purpose: a result nothing here can name is a result nothing here can follow.
 */
function pagedReadsIn(code: string, rel: string): PagedRead[] {
  const out: PagedRead[] = [];
  for (const m of code.matchAll(PAGED_CALL)) {
    const before = code.slice(0, m.index);
    // `const packsRes = await fetchAllRows(…)`, and the same through the
    // wrapper — the result is an object, and the flag is a field on it.
    const direct = before.match(new RegExp(`const\\s+([\\w$]+)\\s*=\\s*${THROUGH}`));
    // `const { rows, complete } = await fetchAllRows(…)` — the flag arrives in
    // scope under its own name, with nothing to qualify it with.
    const fields = before.match(new RegExp(`const\\s*\\{([^}]*)\\}\\s*=\\s*${THROUGH}`))?.[1];
    // `const packsP = fetchAllRows(…)`, awaited further down in one of the two
    // shapes above. A Promise.all held this way is `slot`'s to follow.
    const held = heldName(code, m.index);
    const later = held ? heldBinding(code, held, m.index) : null;
    if (later && (later.direct !== undefined || later.fields !== undefined)) {
      out.push({
        rel,
        at: m.index,
        line: before.split("\n").length,
        bare: later.fields !== undefined,
        from: later.end,
        result: later.direct ?? flagName(later.fields ?? "") ?? "?",
      });
      continue;
    }
    out.push({
      rel,
      at: m.index,
      line: before.split("\n").length,
      bare: fields !== undefined,
      result:
        direct?.[1] ??
        (fields !== undefined ? flagName(fields) ?? "?" : slot(code, m.index) ?? "?"),
    });
  }
  return out;
}

const pagedReads = (rel: string) => pagedReadsIn(read(rel), rel);

/** Does the screen ask whether this particular read finished? */
function checks(code: string, r: PagedRead): boolean {
  if (r.result === "?") return false;
  // Destructured: the name is in scope on its own, so what has to be shown is a
  // use of it after the call rather than a use qualified by a result name.
  if (r.bare) return new RegExp(`\\b${r.result}\\b`).test(code.slice(r.from ?? closeParen(code, code.indexOf("(", r.at))));
  return new RegExp(`\\b${r.result}\\.complete\\b`).test(code);
}

const PAGED_READS = clientScreens().sort().flatMap(pagedReads);

test("all three paging helpers are watched, not just the one the screens happen to share", () => {
  for (const name of ["fetchAllRows", "fetchAllIn", "fetchAllPages"]) {
    assert.ok(PAGERS.includes(name),
      `lib/paged.ts exports ${name} and the scan is not looking for it — ${JSON.stringify(PAGERS)}`);
  }
  // And the shape discriminates rather than taking every export: `chunkIds`
  // slices a list of ids and reads nothing, so it has no `complete` to check.
  assert.ok(!PAGERS.includes("chunkIds"), `chunkIds is not a read — ${JSON.stringify(PAGERS)}`);
});

test("every paged read on a screen is traced to the name holding its result", () => {
  // The control on the tracing, and the reason the check below is not vacuous:
  // a binder that quietly stopped working would hand back an empty list, and an
  // empty list passes every assertion about what is in it.
  const byScreen: Record<string, string[]> = {};
  for (const r of PAGED_READS) (byScreen[r.rel] ??= []).push(r.result);
  assert.deepEqual(byScreen, {
    // The dashboard's membership read and its joined-pack read are inside
    // `readStudyPacks` now, and `packsRes` is the one flag covering all three.
    "app/ai-tutor-chrome.tsx": ["complete"],
    "app/dashboard/page.tsx": ["packsRes", "examRes", "progressRes", "sessionsRes"],
    "app/deepdive/page.tsx": ["packsComplete", "divesComplete"],
    "app/knowledge/page.tsx": ["complete"],
    "app/podcast/page.tsx": ["complete"],
    "app/profile/page.tsx": ["packsComplete", "easyRes", "membersRes", "joinedRes"],
    "app/quiz/page.tsx": ["complete"],
    "app/review/page.tsx": ["packsRes", "progressRes"],
    "app/signed-in-home.tsx": ["packsRes", "progressRes", "sessionsRes", "examRes"],
    "app/voice-tutor/page.tsx": ["packsComplete"],
    "app/weak-spots/page.tsx": ["packsRes", "progressRes"],
  }, "a screen started or stopped paging, or the binder stopped following one — a read that isn't found here is a read nothing below can check");
});

test("the shapes a paged read is bound in, including the one that is not bound", () => {
  const found = (code: string) => pagedReadsIn(code, "fixture");
  const one = (code: string) => {
    const rs = found(code);
    assert.equal(rs.length, 1, `expected one paged read in ${JSON.stringify(code)}`);
    return rs[0];
  };

  // A plain const, which is how both fetchAllIn reads are written.
  const direct = 'const sharedRes = await fetchAllIn<Row, number>(ids, b, "id");\nif (!sharedRes.complete) fail();';
  assert.equal(one(direct).result, "sharedRes");
  assert.ok(checks(direct, one(direct)));
  const ignored = 'const sharedRes = await fetchAllIn<Row, number>(ids, b, "id");\nsetPacks(sharedRes.rows);';
  assert.equal(checks(ignored, one(ignored)), false, "a read nobody checked read as checked");

  // A positional slot, which is how the other five are written.
  const promised = 'const [packsRes, progressRes] = await Promise.all([\n  supabase.from("packs").select("id"),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nif (!progressRes.complete) fail();';
  assert.equal(one(promised).result, "progressRes");
  assert.ok(checks(promised, one(promised)));

  // The neighbour's flag is not this read's flag. Two paged reads in one
  // `Promise.all` with one check between them is the whole reason for tracing
  // names instead of grepping the file for `complete`, so the fixture puts the
  // check on the first slot and leaves the second unwatched.
  const wrongSlot = 'const [aRes, bRes] = await Promise.all([\n  fetchAllRows<Row>(() => q, "id"),\n  fetchAllRows<Row>(() => r, "id"),\n]);\nif (!aRes.complete) fail();';
  assert.deepEqual(found(wrongSlot).map((r) => r.result), ["aRes", "bRes"]);
  assert.ok(checks(wrongSlot, found(wrongSlot)[0]));
  assert.equal(checks(wrongSlot, found(wrongSlot)[1]), false, "bRes went unchecked and nothing said so");

  // A bracket inside a string is not a bracket. Take it as one and the array
  // closes early, which makes the read after it look like a read outside the
  // array — and a read the walker cannot place is a read it cannot name.
  const quoted = 'const [aRes, bRes] = await Promise.all([\n  supabase.rpc("f", { where: "a)b" }),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nif (!bRes.complete) fail();';
  assert.equal(one(quoted).result, "bRes");

  // A `<` that is no type argument at all has to be left where it is. The next
  // `>` in this app is nearly always the one in an arrow, so consuming up to it
  // would swallow the comma between two elements — which is why the scan for the
  // closing angle steps over `=>` and gives up rather than guessing.
  const compare = 'const [aRes, bRes] = await Promise.all([\n  n<3 ? f() : g(),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nif (!bRes.complete) fail();';
  assert.equal(one(compare).result, "bRes");

  // The destructuring immediately above the call, not the first one in the
  // neighbourhood: every screen has a dozen `const [x, setX] = useState(…)`
  // lines, and any of them would serve as a source of names for a match that
  // isn't anchored to the end of the window.
  const decoy = 'const [loading, setLoading] = useState(true);\nconst [aRes, bRes] = await Promise.all([\n  f(),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nif (!bRes.complete) fail();';
  assert.equal(one(decoy).result, "bRes");

  // Nor the first `await Promise.all` in the window. /dashboard and /profile
  // both read twice in one loader, and the first read's slot names are no use to
  // the second's.
  const twice = 'const [aRes, bRes] = await Promise.all([f(), g()]);\nconst [cRes, dRes] = await Promise.all([\n  h(),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nif (!dRes.complete) fail();';
  assert.equal(one(twice).result, "dRes");

  // A comma inside a type argument is not an element boundary. /dashboard writes
  // `fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>(…)`, and reading
  // that comma as a separator moved every read after it one name along — which
  // reported two of the four as unchecked when all four are.
  const typed = 'const [aRes, bRes] = await Promise.all([\n  fetchAllRows<Omit<Row, "ease"> & { ease: string }>(() => q, "id"),\n  fetchAllRows<Row>(() => r, "id"),\n]);\nif (!aRes.complete || !bRes.complete) fail();';
  assert.deepEqual(found(typed).map((r) => r.result), ["aRes", "bRes"]);

  // Through the wrapper that reads a pack's card count instead of its cards.
  // The paged call is inside a callback there, so none of the shapes above
  // reach it, and before this it came back `?` — a read the suite could no
  // longer follow, which is the one thing this file is for.
  const counted =
    'const sharedRes = await readCounted((column) =>\n  fetchAllIn<Row, number>(ids, b, "id"),\n);\nif (!sharedRes.complete) fail();';
  assert.equal(one(counted).result, "sharedRes");
  assert.ok(checks(counted, one(counted)));

  // And only that wrapper. Any other function taking a callback might return
  // something other than what it was handed, in which case the name on the
  // left is not this read's flag — so an unfamiliar one stays unfollowed.
  const stranger =
    'const sharedRes = await withRetries((column) =>\n  fetchAllIn<Row, number>(ids, b, "id"),\n);\nif (!sharedRes.complete) fail();';
  assert.equal(one(stranger).result, "?");

  // Destructured, which no screen writes today — named so that the first one to
  // write it is checked rather than exempted by the shape being unfamiliar.
  const fields = 'const { rows, complete } = await fetchAllRows<Row>(() => q, "id");\nif (!complete) fail();';
  assert.equal(one(fields).result, "complete");
  assert.ok(checks(fields, one(fields)));
  const unused = 'const { rows, complete } = await fetchAllRows<Row>(() => q, "id");\nsetPacks(rows);';
  assert.equal(checks(unused, one(unused)), false, "a flag destructured and never read counted as a check");
  const norows = 'const { rows } = await fetchAllRows<Row>(() => q, "id");\nsetPacks(rows);';
  assert.equal(one(norows).result, "?");

  // Renamed on the way out, which is how three of the screens write it: a
  // loader that already has a `data` and an `error` in scope has to call this
  // read's something else. Before this the rename read as an unfamiliar shape,
  // and an unfamiliar shape is a read that stops being checked.
  const renamed = 'const { rows: packsData, complete: packsComplete, error: packsError } =\n  await fetchAllRows<Row>(() => q, "id");\nif (packsError || !packsComplete) fail();';
  assert.equal(one(renamed).result, "packsComplete");
  assert.ok(checks(renamed, one(renamed)));
  const renamedIgnored = 'const { rows: packsData, complete: packsComplete } =\n  await fetchAllRows<Row>(() => q, "id");\nsetPacks(packsData);';
  assert.equal(checks(renamedIgnored, one(renamedIgnored)), false, "a renamed flag nobody read counted as a check");

  // And destructured through the wrapper, which is how the four pickers that
  // page a card count are written — a destructuring on the left and the call
  // inside a callback, neither of which the shapes above reach on their own.
  const countedFields = 'const { rows, complete, error } = await readCounted((column) =>\n  fetchAllRows<Row>(() => q, "id"),\n);\nif (error || !complete) fail();';
  assert.equal(one(countedFields).result, "complete");
  assert.ok(checks(countedFields, one(countedFields)));

  // And a call bound in some way nothing here follows, which has to fail rather
  // than pass by not being understood.
  const unbound = 'return [await fetchAllRows<Row>(() => q, "id")];';
  assert.equal(one(unbound).result, "?");
  assert.equal(checks(unbound, one(unbound)), false);

  // The same, downstream of a `Promise.all` it is not inside — /dashboard's
  // fourth paged read sits eighty lines under the array holding the other three.
  // Without checking that the array closes after the call, the last slot of it
  // would be handed back as the name holding this one's result.
  const after = 'const [aRes, bRes] = await Promise.all([f(), g()]);\nreturn [await fetchAllRows<Row>(() => q, "id")];';
  assert.equal(one(after).result, "?");

  // Started early and awaited further down, which is how /profile asks for its
  // reads beside the profile row. The binding at the `await` is the one that
  // names the flag, and a destructured flag has to be used after that binding —
  // the binding itself names it, so looking from the call would always pass.
  const heldFields = 'const p = fetchAllRows<Row>(() => q, "id");\np.catch(() => {});\nconst { rows: packsData, complete: packsComplete } = await p;\nif (!packsComplete) fail();';
  assert.equal(one(heldFields).result, "packsComplete");
  assert.ok(checks(heldFields, one(heldFields)));
  const heldIgnored = 'const p = fetchAllRows<Row>(() => q, "id");\nconst { rows: packsData, complete: packsComplete } = await p;\nsetPacks(packsData);';
  assert.equal(checks(heldIgnored, one(heldIgnored)), false, "a held read's flag counted as checked by the line that binds it");
  const heldDirect = 'const p = fetchAllRows<Row>(() => q, "id");\nconst res = await p;\nif (!res.complete) fail();';
  assert.equal(one(heldDirect).result, "res");
  const heldAll = 'const restP = Promise.all([\n  f(),\n  fetchAllRows<Row>(() => q, "id"),\n]);\nrestP.catch(() => {});\nconst [aRes, bRes] = await restP;\nif (!bRes.complete) fail();';
  assert.equal(one(heldAll).result, "bRes");
  assert.ok(checks(heldAll, one(heldAll)));
  // Held and never awaited in a shape this follows is not followed.
  const heldLost = 'const p = fetchAllRows<Row>(() => q, "id");\np.then((r) => setRows(r.rows));';
  assert.equal(one(heldLost).result, "?");
  const heldAllLost = 'const restP = Promise.all([\n  fetchAllRows<Row>(() => q, "id"),\n]);\nrestP.then(use);';
  assert.equal(one(heldAllLost).result, "?");

  // A helper named in prose is not a call. Every docblock in lib/paged.ts and
  // half of them in this file would otherwise read as one.
  assert.deepEqual(found("// fetchAllRows reports a page it could not finish in `complete`"), []);
});

test("every screen that pages a read checks whether it got all of it", () => {
  const unchecked = PAGED_READS.filter((r) => !checks(read(r.rel), r))
    .map((r) => `${r.rel}:${r.line} pages a read into ${r.result} and never asks whether it finished`);
  assert.deepEqual(unchecked, [],
    "a paged read that came back short is a prefix, and a prefix rendered as a total is a smaller library, a shorter streak or an emptier queue than the student has");
});
