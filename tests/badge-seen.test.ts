/**
 * A badge is said once (lib/badge-seen.ts).
 *
 * The dashboard lit a badge's tile the moment its count was reached and said
 * nothing: on a phone the tile was somewhere along a row wider than the
 * screen. The fix says "Badge unlocked" once, and everything that makes it
 * once is in one function that remembers, per account, which badges have been
 * said. These are its rules, each of which is a way the moment goes wrong:
 *
 * - a first call that returned what is lit would greet an account that already
 *   had nine badges with nine of them;
 * - a key without the account in it tells the next student on a school
 *   computer nothing about their own badge, because somebody else's was said;
 * - storage that throws and still returned the badge would say it on every
 *   visit, because it can never be written down.
 *
 * The last test reads the dashboard: the claim is only safe on a read that
 * landed whole, and that is wiring, which only the source shows.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { BADGES_SEEN_KEY, claimNewBadges, unseenBadges } from "../lib/badge-seen";
import { scopedKey } from "../lib/user-scope";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** A localStorage that behaves, and two switches that make it one that doesn't. */
function fakeStorage() {
  const map = new Map<string, string>();
  const state = { refuseReads: false, refuseWrites: false, writes: 0 };
  const store = {
    getItem: (k: string) => {
      if (state.refuseReads) throw new Error("SecurityError");
      return map.has(k) ? map.get(k)! : null;
    },
    setItem: (k: string, v: string) => {
      if (state.refuseWrites) throw new Error("QuotaExceededError");
      state.writes += 1;
      map.set(k, String(v));
    },
    removeItem: (k: string) => void map.delete(k),
  };
  return { map, state, store };
}

const g = globalThis as unknown as { localStorage?: unknown };
let had: unknown;
let storage: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  had = g.localStorage;
  storage = fakeStorage();
  g.localStorage = storage.store;
});
afterEach(() => {
  g.localStorage = had;
});

const stored = (user: string): unknown => {
  const raw = storage.map.get(scopedKey(BADGES_SEEN_KEY, user)!);
  return raw === undefined ? undefined : JSON.parse(raw);
};

test("an account's first visit is told nothing, and everything lit is written down", () => {
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "streak_3"]), []);
  assert.deepEqual(stored(ALICE), ["first_pack", "cards_50", "streak_3"]);
});

test("a first visit with nothing lit still starts the list, so the first badge can be said", () => {
  assert.deepEqual(claimNewBadges(ALICE, []), []);
  assert.deepEqual(stored(ALICE), []);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack"]), ["first_pack"]);
});

test("a badge earned since is returned exactly once", () => {
  claimNewBadges(ALICE, ["first_pack", "cards_50"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "master_25"]), ["master_25"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "master_25"]), []);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "master_25"]), []);
  assert.deepEqual(stored(ALICE), ["first_pack", "cards_50", "master_25"]);
});

test("several earned at once come back in the order given, and all are written down", () => {
  claimNewBadges(ALICE, ["first_pack"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "five_packs", "cards_50", "master_25"]), [
    "five_packs",
    "cards_50",
    "master_25",
  ]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "five_packs", "cards_50", "master_25"]), []);
});

test("an id handed over twice is one badge", () => {
  claimNewBadges(ALICE, []);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "first_pack"]), ["first_pack"]);
  assert.deepEqual(stored(ALICE), ["first_pack"]);
});

test("a badge that is no longer lit is not forgotten", () => {
  // The list is added to, never rewritten from one read: a read that came back
  // short would otherwise un-say a badge and the next read would say it again.
  claimNewBadges(ALICE, ["first_pack", "cards_50"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack"]), []);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), []);
  // The case that matters: something new arrives on the read that came back
  // short, so the list is written while the old badge is missing from it.
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "master_25"]), ["master_25"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "master_25"]), []);
  assert.deepEqual(stored(ALICE), ["first_pack", "cards_50", "master_25"]);
});

test("the list is kept per account", () => {
  claimNewBadges(ALICE, ["first_pack"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), ["cards_50"]);

  // Bob, on the same browser: his first visit is his own first visit, silent,
  // and Alice having been told about cards_50 keeps nothing from him.
  assert.deepEqual(claimNewBadges(BOB, ["first_pack"]), []);
  assert.deepEqual(claimNewBadges(BOB, ["first_pack", "cards_50"]), ["cards_50"]);

  assert.deepEqual(stored(ALICE), ["first_pack", "cards_50"]);
  assert.deepEqual(stored(BOB), ["first_pack", "cards_50"]);
  assert.equal(storage.map.size, 2);
  for (const k of storage.map.keys()) assert.ok(k === scopedKey(BADGES_SEEN_KEY, ALICE) || k === scopedKey(BADGES_SEEN_KEY, BOB), k);
});

test("nobody signed in is told nothing and nothing is written", () => {
  for (const nobody of [null, undefined, ""]) {
    assert.deepEqual(claimNewBadges(nobody, ["first_pack"]), []);
  }
  assert.equal(storage.map.size, 0);
});

test("storage that refuses to be read means no moment", () => {
  claimNewBadges(ALICE, ["first_pack"]);
  storage.state.refuseReads = true;
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), []);
});

test("a badge that cannot be written down is not said", () => {
  // Said and not recorded is said again on every visit.
  claimNewBadges(ALICE, ["first_pack"]);
  storage.state.refuseWrites = true;
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), []);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), []);
  // And once it can be, it is said, once.
  storage.state.refuseWrites = false;
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), ["cards_50"]);
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), []);
});

test("no localStorage at all means no moment and no throw", () => {
  delete g.localStorage;
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack"]), []);
});

test("a value that isn't a list starts again in silence", () => {
  const key = scopedKey(BADGES_SEEN_KEY, ALICE)!;
  for (const junk of ["{", "null", '"first_pack"', "{}", "7"]) {
    storage.map.set(key, junk);
    assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50"]), [], junk);
    assert.deepEqual(stored(ALICE), ["first_pack", "cards_50"], junk);
  }
});

test("nothing is written when there is nothing new", () => {
  claimNewBadges(ALICE, ["first_pack"]);
  const before = storage.state.writes;
  claimNewBadges(ALICE, ["first_pack"]);
  claimNewBadges(ALICE, []);
  assert.equal(storage.state.writes, before);
});

// ── The dashboard only claims on a read that landed whole ────────────────────

const page = withoutComments(src("app/dashboard/page.tsx"));

/** The `useEffect(() => { … }` body that holds `needle`. */
function effectHolding(needle: string): string {
  const at = page.indexOf(needle);
  assert.ok(at > 0, `${needle} is not in the dashboard`);
  const start = page.lastIndexOf("useEffect(() => {", at);
  assert.ok(start > 0, `${needle} is not inside an effect`);
  const open = page.indexOf("{", start);
  const end = blockEnd(page, open);
  assert.ok(end > at, `${needle} is outside the effect above it`);
  return page.slice(open, end);
}

test("the dashboard claims badges in one place", () => {
  assert.equal(page.split("claimNewBadges(").length - 1, 1);
});

test("the claim waits for a read that landed whole", () => {
  const body = effectHolding("claimNewBadges(");
  const claim = body.indexOf("claimNewBadges(");
  const gate = body.indexOf("if (!wholeReadFor || loading || loadError !== null) return;");
  assert.ok(gate >= 0, "the effect no longer returns early on a read that isn't whole");
  assert.ok(gate < claim, "the claim runs before the check that the read was whole");
  // And the account it claims for is the one the whole read was for, not
  // whoever the page currently thinks is signed in.
  assert.match(body, /claimNewBadges\(\s*wholeReadFor\s*,/);
});

test("only a run whose every read arrived names the account the claim is for", () => {
  const writes = [...page.matchAll(/setWholeReadFor\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(writes, ["null", "verdict === null ? me : null"]);
  // Cleared before the run writes anything, named on its last line: a run that
  // throws between the two leaves nobody named.
  const cleared = page.indexOf("setWholeReadFor(null)");
  const named = page.indexOf("setWholeReadFor(verdict === null ? me : null)");
  const firstWrite = page.indexOf("setPacks(", cleared);
  assert.ok(cleared < firstWrite && firstWrite < named, "the run writes its packs outside the cleared window");
  const verdict = page.indexOf("let verdict", cleared);
  assert.ok(verdict > cleared && verdict < named, "the account is named before the verdict on the reads exists");
});

test("a badge said for one account is not drawn for the next", () => {
  assert.match(page, /badgeMoment\s*&&\s*badgeMoment\.user === userId/);
});

test("the row is scrolled to the new badge, never the page", () => {
  const body = effectHolding("strip.scrollLeft");
  assert.ok(!body.includes("scrollIntoView"), "scrollIntoView moves the page as well as the row");
  assert.ok(!body.includes("window.scroll"), "the page is scrolled");
});

test("the unlocked line is a status region that exists before it has anything to say", () => {
  const at = page.indexOf('<p role="status"');
  assert.ok(at > 0);
  const region = page.slice(at, page.indexOf("</p>", at));
  // Empty until `badgeNow`: a live region that mounts already holding its
  // words is not read out.
  assert.match(region, /\{badgeNow && \(/);
  assert.ok(region.includes('t("dashboard.badgeUnlocked"'));
  assert.ok(!/badgeNow\s*&&\s*\(?\s*$/.test(page.slice(at - 120, at)), "the region itself is conditional on the badge");
});

// ── The line's place is kept from the row's first paint ──────────────────────
//
// The words are said a beat (400ms) after the row is drawn. In a row of their
// own that arrives with them, they push the calendar and the whole library
// down 32px under a student who is already looking at them. So the question is
// asked twice: once without writing, in the render that draws the row, to keep
// the place; once at the beat, to say it and write it down.

test("asking early gives the answer the claim will give, and writes nothing down", () => {
  claimNewBadges(ALICE, ["first_pack", "cards_50"]);
  const before = storage.state.writes;
  const held = [...storage.map.entries()];
  assert.deepEqual(unseenBadges(ALICE, ["first_pack", "cards_50", "master_25", "five_packs"]), ["master_25", "five_packs"]);
  assert.deepEqual(unseenBadges(ALICE, ["first_pack", "cards_50", "master_25", "five_packs"]), ["master_25", "five_packs"]);
  assert.equal(storage.state.writes, before, "asking early wrote the badge down, so the beat finds nothing left to say");
  assert.deepEqual([...storage.map.entries()], held);
  // And the claim at the beat still says it, the same ids in the same order.
  assert.deepEqual(claimNewBadges(ALICE, ["first_pack", "cards_50", "master_25", "five_packs"]), ["master_25", "five_packs"]);
  assert.deepEqual(unseenBadges(ALICE, ["first_pack", "cards_50", "master_25", "five_packs"]), []);
});

test("asking early keeps no place where the claim will say nothing", () => {
  // No list yet: the claim writes everything down in silence.
  assert.deepEqual(unseenBadges(ALICE, ["first_pack", "cards_50"]), []);
  assert.equal(storage.state.writes, 0);
  assert.equal(storage.map.size, 0, "asking early started the list, which is the claim's to start");
  // Another account's list is not this one's.
  claimNewBadges(BOB, ["first_pack"]);
  assert.deepEqual(unseenBadges(ALICE, ["first_pack", "cards_50"]), []);
  assert.deepEqual(unseenBadges(BOB, ["first_pack", "cards_50"]), ["cards_50"]);
  // Nobody signed in, an unreadable list, storage that refuses.
  assert.deepEqual(unseenBadges(null, ["first_pack"]), []);
  storage.map.set(scopedKey(BADGES_SEEN_KEY, ALICE)!, "{not json");
  assert.deepEqual(unseenBadges(ALICE, ["first_pack"]), []);
  storage.state.refuseReads = true;
  assert.deepEqual(unseenBadges(BOB, ["first_pack", "cards_50"]), []);
});

test("the dashboard asks early in the render that draws the row, not in an effect after it", () => {
  assert.equal(page.split("unseenBadges(").length - 1, 1);
  const at = page.indexOf("unseenBadges(");
  // In the body of the component: every effect and timer above it has closed.
  for (const opener of ["useEffect(() => {", "useLayoutEffect(() => {", "setTimeout(() => {"]) {
    const start = page.lastIndexOf(opener, at);
    if (start < 0) continue;
    assert.ok(blockEnd(page, page.indexOf("{", start)) < at, `the early question is asked inside ${opener}, which is after the row has painted`);
  }
  assert.match(page.slice(at - 80, at + 40), /const badgePendingId = badgeAsk && wholeReadFor\s*\?\s*unseenBadges\(wholeReadFor,/);
  assert.match(page, /const badgeAsk = wholeReadFor && !loading && loadError === null && badgeStripDrawn\s*\?/);
});

test("the place is kept for the badge that will be said: the same list, and the first of it", () => {
  // Several can be new at once and one is said. A place kept for another of
  // them is a place for a different title, which in a 320px panel can be a
  // different number of lines, and the panel moves by the difference.
  const list = 'unlockedKey === "" ? [] : unlockedKey.split(",")';
  assert.ok(page.includes(`unseenBadges(wholeReadFor, ${list})[0] ?? null`), "the place is not kept for the first unseen badge");
  const body = effectHolding("claimNewBadges(");
  assert.ok(body.includes(`const fresh = claimNewBadges(wholeReadFor, ${list});`), "the claim is made on a different list from the early question");
  assert.ok(body.includes("setBadgeMoment({ user: wholeReadFor, id: fresh[0] });"), "the badge said is not the first of the claim");
  assert.match(page, /ACHIEVEMENTS\.find\(\(a\) => a\.id === badgePendingId\) \?\? null/);
});

test("the place kept is given back once the claim has answered", () => {
  const body = effectHolding("claimNewBadges(");
  const claim = body.indexOf("claimNewBadges(");
  const asked = body.indexOf("setBadgeAsked(`${wholeReadFor}|${unlockedKey}`)");
  const quiet = body.indexOf("if (fresh.length === 0) return;");
  assert.ok(claim < asked && asked < quiet, "a claim that finds nothing leaves the kept place as a gap");
  // On a line of its own: behind a condition it is the same gap.
  assert.match(body, /\n\s*setBadgeAsked\(`\$\{wholeReadFor\}\|\$\{unlockedKey\}`\);/);
  assert.match(page, /const badgeKept = badgeAsk !== null && badgeAsked !== badgeAsk && wholeReadFor === userId\s*\?/);
});

test("the unlocked line and the place kept for it are one grid cell, so the panel is the same height before and after", () => {
  const at = page.indexOf('<p role="status"');
  const cell = page.lastIndexOf('<div className="grid">', at);
  assert.ok(cell > 0 && at - cell < 600, "the status line is not inside the grid that holds its place");
  const kept = page.slice(cell, at);
  // The same sentence, in the same type and under the same margin as the one
  // that will be said, or it wraps and measures differently.
  const open = kept.match(/\{badgeKept && \(\s*<span ([^>]*)>\s*\{t\("dashboard\.badgeUnlocked", \{ title: t\(achievementTitleKey\(badgeKept\)\) \}\)\}\s*<\/span>\s*\)\}/);
  assert.ok(open, "nothing holds the line's place before it is said");
  const cls = (open[1].match(/className="([^"]*)"/)?.[1] ?? "").split(/\s+/);
  for (const c of ["invisible", "col-start-1", "row-start-1", "block", "mt-3", "text-sm", "font-medium"]) {
    assert.ok(cls.includes(c), `the kept place is missing ${c}`);
  }
  // Unseen is not unread: `visibility: hidden` hides it from a screen reader
  // in practice, and this says so outright.
  assert.match(open[1], /aria-hidden="true"/);
  const region = page.slice(at, page.indexOf("</p>", at));
  const said = region.match(/<p role="status" className="([^"]*)"/)?.[1].split(/\s+/) ?? [];
  for (const c of ["col-start-1", "row-start-1", "text-sm", "font-medium"]) {
    assert.ok(said.includes(c), `the status line is missing ${c}`);
  }
  assert.match(region, /<span className="block mt-3">/);
});
