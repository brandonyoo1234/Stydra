/**
 * The whole library row opens the pack, and coming back lands on that row.
 *
 * Two things a phone student with a real library met on every pack they
 * opened. The row's link closed after the title, so the card count, the date
 * and the due badge under it — most of the row — did nothing when pressed: a
 * 344 x 28 px link in a 358 x 129 px row at 390 px wide. And the way back
 * dropped them at the top: the dashboard draws its rows after its reads, so
 * the browser restored Back against the loading screen (202 px, where the row
 * had been at 4,334) and the pack page's "My packs" link is a fresh visit.
 *
 * Two halves, as in tests/dashboard-return.test.ts. The decisions are
 * functions (lib/dashboard-scroll.ts) and are tested as values: what is
 * remembered, that it is spent by being read, how old is too old, and where
 * the page should land when the library is not what it was. The drawing has
 * no DOM in this suite, so the page's wiring is read as text — each test there
 * is a way the row could go back to being a strip, or the return could stop
 * happening.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DASHBOARD_SCROLL_KEY, DASHBOARD_SCROLL_MAX_AGE_MS, DASHBOARD_RETURN_SETTLE_MS,
  consumeDashboardScroll, landingTop, packOfHref, rememberDashboardScroll,
} from "../lib/dashboard-scroll";
import { scopedKey } from "../lib/user-scope";
import { src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const NOW = Date.UTC(2026, 9, 10, 9, 0, 0);
const KEY = scopedKey(DASHBOARD_SCROLL_KEY, ALICE)!;

/** A sessionStorage that is a Map, with a count of what was asked of it. */
function memory(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
  };
}

const PRESS = { packId: "5021", y: 4334, rowTop: 357 };

// ── What is remembered ─────────────────────────────────────────────────────

test("a press is remembered and the next draw gets it back", () => {
  const storage = memory();
  assert.equal(rememberDashboardScroll(ALICE, PRESS, { storage, now: NOW }), true);
  assert.deepEqual(consumeDashboardScroll(ALICE, { storage, now: NOW + 20_000 }), {
    uid: ALICE, packId: "5021", y: 4334, rowTop: 357, at: NOW,
  });
});

test("it is spent by being read: one press buys one return", () => {
  // The tab bar's Home ten minutes later, a reload, the next visit: all of
  // them open at the top, because the first draw after the press took it.
  const storage = memory();
  rememberDashboardScroll(ALICE, PRESS, { storage, now: NOW });
  assert.ok(consumeDashboardScroll(ALICE, { storage, now: NOW + 1 }));
  assert.equal(consumeDashboardScroll(ALICE, { storage, now: NOW + 2 }), null);
  assert.equal(storage.held.size, 0, "the marker is still in the tab's storage");
});

test("a marker older than half an hour is a new visit, and is removed", () => {
  for (const [age, kept] of [
    [DASHBOARD_SCROLL_MAX_AGE_MS, true],
    [DASHBOARD_SCROLL_MAX_AGE_MS + 1, false],
    // A clock that has gone backwards since the press says nothing about how
    // long ago it was.
    [-1, false],
  ] as const) {
    const storage = memory();
    rememberDashboardScroll(ALICE, PRESS, { storage, now: NOW });
    assert.equal(consumeDashboardScroll(ALICE, { storage, now: NOW + age }) !== null, kept, `age ${age}`);
    assert.equal(storage.held.size, 0, `age ${age}: left behind`);
  }
  assert.equal(DASHBOARD_SCROLL_MAX_AGE_MS, 30 * 60 * 1000);
});

test("the newest press is the one kept", () => {
  const storage = memory();
  rememberDashboardScroll(ALICE, PRESS, { storage, now: NOW });
  rememberDashboardScroll(ALICE, { packId: "5003", y: 2100, rowTop: 40 }, { storage, now: NOW + 5 });
  assert.equal(consumeDashboardScroll(ALICE, { storage, now: NOW + 9 })?.packId, "5003");
});

test("one account's place is never another's", () => {
  // A second student signing in on the same tab of a shared computer reads
  // their own key, which is empty, and Alice's stays hers.
  const storage = memory();
  rememberDashboardScroll(ALICE, PRESS, { storage, now: NOW });
  assert.equal(consumeDashboardScroll(BOB, { storage, now: NOW + 1 }), null);
  assert.equal(storage.held.size, 1, "Bob's read removed Alice's marker");
  // And a marker under Alice's key that names somebody else is not believed.
  const forged = memory({ [KEY]: JSON.stringify({ uid: BOB, packId: "5021", y: 10, rowTop: 0, at: NOW }) });
  assert.equal(consumeDashboardScroll(ALICE, { storage: forged, now: NOW + 1 }), null);
  assert.equal(forged.held.size, 0);
});

test("nobody signed in remembers nothing and reads nothing", () => {
  const storage = memory();
  for (const nobody of [null, undefined, ""]) {
    assert.equal(rememberDashboardScroll(nobody, PRESS, { storage, now: NOW }), false);
    assert.equal(consumeDashboardScroll(nobody, { storage, now: NOW }), null);
  }
  assert.equal(storage.held.size, 0);
});

test("a pack link outside the library keeps the offset and no row", () => {
  // The hero's "study this pack" link: the student left from the top of the
  // page, and the return must not go looking for that pack's row 4,000 px down.
  const storage = memory();
  rememberDashboardScroll(ALICE, { packId: null, y: 120, rowTop: 300 }, { storage, now: NOW });
  assert.deepEqual(consumeDashboardScroll(ALICE, { storage, now: NOW }), {
    uid: ALICE, packId: null, y: 120, rowTop: null, at: NOW,
  });
});

test("an offset that is not a place on a page is not remembered", () => {
  const storage = memory();
  for (const y of [NaN, Infinity, -1, "40" as unknown as number, undefined as unknown as number]) {
    assert.equal(rememberDashboardScroll(ALICE, { packId: "1", y, rowTop: 0 }, { storage, now: NOW }), false, String(y));
  }
  assert.equal(storage.held.size, 0);
});

test("what is under the key but is not a marker is removed and ignored", () => {
  for (const raw of [
    "not json",
    "null",
    "42",
    JSON.stringify({ uid: ALICE, packId: "5021", y: "4334", at: NOW }),
    JSON.stringify({ uid: ALICE, packId: "5021", y: -5, at: NOW }),
    JSON.stringify({ uid: ALICE, packId: "5021", y: 4334 }),
    JSON.stringify({ uid: ALICE, packId: "5021", y: 4334, at: "now" }),
  ]) {
    const storage = memory({ [KEY]: raw });
    assert.equal(consumeDashboardScroll(ALICE, { storage, now: NOW }), null, raw);
    assert.equal(storage.held.size, 0, `${raw}: left behind`);
  }
  // A pack id or a row position of the wrong kind costs the row, not the offset.
  const loose = memory({ [KEY]: JSON.stringify({ uid: ALICE, packId: 5021, y: 900, rowTop: "12", at: NOW }) });
  assert.deepEqual(consumeDashboardScroll(ALICE, { storage: loose, now: NOW }), {
    uid: ALICE, packId: null, y: 900, rowTop: null, at: NOW,
  });
});

test("storage that throws, answers null or is not there is harmless", () => {
  const boom = () => { throw new Error("SecurityError"); };
  const throwing = { getItem: boom, setItem: boom, removeItem: boom };
  assert.equal(rememberDashboardScroll(ALICE, PRESS, { storage: throwing, now: NOW }), false);
  assert.equal(consumeDashboardScroll(ALICE, { storage: throwing, now: NOW }), null);

  const empty = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  assert.equal(consumeDashboardScroll(ALICE, { storage: empty, now: NOW }), null);

  assert.equal(rememberDashboardScroll(ALICE, PRESS, { storage: null, now: NOW }), false);
  assert.equal(consumeDashboardScroll(ALICE, { storage: null, now: NOW }), null);

  // Off a browser there is no sessionStorage at all, and that is not a crash.
  assert.equal(typeof sessionStorage, "undefined");
  assert.equal(rememberDashboardScroll(ALICE, PRESS), false);
  assert.equal(consumeDashboardScroll(ALICE), null);
});

test("a marker the store will not let go of is not used", () => {
  // One that cannot be spent would scroll every visit to the dashboard.
  const stuck = {
    getItem: () => JSON.stringify({ uid: ALICE, packId: "5021", y: 4334, rowTop: 357, at: NOW }),
    setItem: () => {},
    removeItem: () => { throw new Error("no"); },
  };
  assert.equal(consumeDashboardScroll(ALICE, { storage: stuck, now: NOW }), null);
});

// ── Which links count ──────────────────────────────────────────────────────

test("a pack's own page is a pack link and nothing else is", () => {
  assert.equal(packOfHref("/pack/5021"), "5021");
  assert.equal(packOfHref("/pack/5021/"), "5021");
  assert.equal(packOfHref("/pack/5021?from=home"), "5021");
  assert.equal(packOfHref("/pack/5021#cards"), "5021");
  assert.equal(packOfHref("/pack/0b7c-uuid_like"), "0b7c-uuid_like");
  for (const not of ["/pack", "/pack/", "/pack/5021/quiz", "/packs/5021", "/quiz/5021", "/dashboard",
    "https://stydra.xyz/pack/5021", "/share/pack/5021", "", null, undefined]) {
    assert.equal(packOfHref(not), null, String(not));
  }
});

// ── Where to land ──────────────────────────────────────────────────────────

const PHONE = 844;
const ROW = 129;

test("nothing changed: the page lands on the offset it was left at", () => {
  // Row 21 of 34 at 390 x 844: the page is 6,667 px, the row starts 4,691 px
  // down and sat 357 px below the top of the window.
  assert.equal(landingTop({ y: 4334, rowTop: 357, maxScroll: 6667 - PHONE, viewport: PHONE, row: { top: 4691, height: ROW } }), 4334);
});

test("the page above the row is shorter or taller now: the row goes back where it sat", () => {
  // Back, measured: the panels above the library had not all arrived when the
  // rows did, so the row started 515 px higher up the page than at the press.
  // The remembered offset would show a different row; the row's own place does not.
  assert.equal(landingTop({ y: 4334, rowTop: 357, maxScroll: 6152 - PHONE, viewport: PHONE, row: { top: 4176, height: ROW } }), 3819);
  assert.equal(landingTop({ y: 4334, rowTop: 357, maxScroll: 7000 - PHONE, viewport: PHONE, row: { top: 5024, height: ROW } }), 4667);
});

test("the row cannot sit where it sat: it is put in the middle of the window", () => {
  // Left from a search for one pack, which the remount emptied: the row was
  // the first under the search box and is now the 30th of 34.
  const top = landingTop({ y: 1317, rowTop: 700, maxScroll: 6667 - PHONE, viewport: PHONE, row: { top: 5700, height: ROW } });
  assert.equal(top, 5000, "kept where it sat, which is still on screen");
  // Pressed while half under the bottom edge: putting it back there hides it again.
  const half = landingTop({ y: 4334, rowTop: 800, maxScroll: 6667 - PHONE, viewport: PHONE, row: { top: 5134, height: ROW } });
  assert.equal(half, Math.round(5134 - (PHONE - ROW) / 2));
  // The page ends before the row can reach its old place: the end of the page,
  // and the row is on screen there.
  const end = landingTop({ y: 5700, rowTop: 100, maxScroll: 5694, viewport: PHONE, row: { top: 6400, height: 78 } });
  assert.equal(end, 5694);
});

test("an old marker with no row position falls back to the offset, then to the row", () => {
  assert.equal(landingTop({ y: 4334, rowTop: null, maxScroll: 5823, viewport: PHONE, row: { top: 4691, height: ROW } }), 4334);
  // …unless the row is not on screen at that offset.
  assert.equal(landingTop({ y: 200, rowTop: null, maxScroll: 5823, viewport: PHONE, row: { top: 4691, height: ROW } }),
    Math.round(4691 - (PHONE - ROW) / 2));
});

test("the pack was deleted: the offset is kept as far as the shorter page goes, and nothing throws", () => {
  assert.equal(landingTop({ y: 5753, rowTop: 357, maxScroll: 5694, viewport: PHONE, row: null }), 5694);
  assert.equal(landingTop({ y: 3000, rowTop: 357, maxScroll: 5694, viewport: PHONE, row: null }), 3000);
  // A library that no longer scrolls at all.
  assert.equal(landingTop({ y: 3000, rowTop: 357, maxScroll: -200, viewport: PHONE, row: null }), 0);
});

test("a row taller than the window lands with its top at the top", () => {
  assert.equal(landingTop({ y: 900, rowTop: 300, maxScroll: 4000, viewport: 400, row: { top: 1200, height: 620 } }), 1200);
});

test("numbers that are not numbers land somewhere on the page", () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const top = landingTop({ y: bad, rowTop: bad, maxScroll: 1000, viewport: PHONE, row: { top: bad, height: bad } });
    assert.ok(top >= 0 && top <= 1000, `${bad} → ${top}`);
    assert.equal(landingTop({ y: 400, rowTop: 10, maxScroll: bad, viewport: bad, row: null }), 0);
  }
});

// ── The page ───────────────────────────────────────────────────────────────

const page = withoutComments(src("app/dashboard/page.tsx"));

/** The library row's Link: from its opening tag to its closing one. */
function rowLink(): string {
  const open = page.indexOf("<Link href={`/pack/${pack.id}`} className=\"group ");
  assert.ok(open > 0, "the library row's Link was not found");
  assert.equal(page.indexOf("<Link href={`/pack/${pack.id}`} className=\"group ", open + 1), -1, "two library row Links");
  const close = page.indexOf("</Link>", open);
  assert.ok(close > open);
  return page.slice(open, close);
}

test("the row's link holds the title and the whole line under it", () => {
  const link = rowLink();
  assert.match(link, /<h2\b[\s\S]*\{pack\.title\}/, "the title left the link");
  for (const inside of ['t("dashboard.flashcardsCount"', "formatDate(locale, pack.created_at)", "<ExamPill ", 't("dashboard.dueBadge"']) {
    assert.ok(link.includes(inside), `${inside} is outside the row's link: pressing it does nothing`);
  }
});

test("nothing inside the row's link is a control of its own", () => {
  // A button or a second link nested in a link is a press with two meanings.
  // The exam editor has buttons, and stays in the column after the link.
  const link = rowLink();
  assert.doesNotMatch(link.slice(1), /<(button|a|Link|input|select)\b|onClick=/);
  const after = page.slice(page.indexOf("</Link>", page.indexOf(link)));
  assert.match(after.slice(0, 4000), /t\("dashboard\.setExamDate"\)|setExamEditor\(/, "the exam editor is no longer after the link");
  // And the pill is words, not a control.
  assert.doesNotMatch(withoutComments(src("components/ExamPill.tsx")), /<(button|a|Link)\b|onClick=/);
});

test("the row's link reaches into the row's padding without moving anything", () => {
  const link = rowLink();
  const cls = /className="([^"]*)"/.exec(link.slice(0, tagEnd(link, 0)))![1].split(/\s+/);
  assert.ok(cls.includes("block"));
  // Each negative margin is paid back by the same padding, so the title and
  // the line under it are where they were.
  for (const [margin, padding] of [["-my-2", "py-2"], ["-ml-3", "pl-3"]]) {
    assert.ok(cls.includes(margin) && cls.includes(padding), `${margin} without ${padding}, or neither`);
  }
});

test("a press on any pack link is remembered, from one listener", () => {
  // On the document, so the "Shared with me" rows and the hero's link are
  // covered without an onClick on each — and so nothing is a click handler on
  // an element a keyboard cannot reach (tests/clickable-elements.test.ts).
  const at = page.indexOf('document.addEventListener("click", rememberPackPress)');
  assert.ok(at > 0, "no click listener remembers the press");
  assert.ok(page.includes('document.removeEventListener("click", rememberPackPress)'), "the listener is never taken off");
  const body = page.slice(page.lastIndexOf("useEffect(", at), at);
  assert.match(body, /packOfHref\(/, "the listener does not ask whether the link is a pack");
  assert.match(body, /rememberDashboardScroll\(userId,/, "the press is not kept for this account");
  assert.match(body, /e\.metaKey \|\| e\.ctrlKey/, "a press that opens a new tab is remembered as if it left this one");
  assert.match(body, /closest\("\.rows"\)/, "a link outside the library is remembered as a row");
  assert.match(body, /window\.scrollY/);
});

test("the return happens when the rows are drawn, once, and before the paint", () => {
  const at = page.indexOf("consumeDashboardScroll(userId)");
  assert.ok(at > 0, "the marker is never taken");
  assert.equal(page.indexOf("consumeDashboardScroll(", at + 1), -1, "the marker is taken in two places");
  const start = page.lastIndexOf("useLayoutEffect(", at);
  assert.ok(start > 0 && page.lastIndexOf("useEffect(", at) < start, "the return is not in a layout effect: the library is painted at the top first");
  const body = page.slice(start, page.indexOf("}, [loading, userId]);", at));
  assert.ok(body.length > 0 && body.length < 3000, "the return effect does not wait on `loading` and the account");
  // Not before the rows exist, and not for nobody.
  assert.match(body.slice(0, body.indexOf("consumeDashboardScroll(")), /if \(loading \|\| !userId\) return;/);
  assert.match(body, /landingTop\(\{/);
  // The page scrolls smoothly (globals.css), and a return that glides is
  // 4,000 px of library sliding past. The call itself names no behaviour
  // (tests/motion-safe-scroll.test.ts): the root's own is pinned for as long
  // as the return is held, and given back.
  assert.match(body, /const smooth = root\.style\.scrollBehavior;\s*root\.style\.scrollBehavior = "auto";/, "the return glides");
  assert.match(body, /window\.scrollTo\(0, top\)/);
  assert.match(body, /const stop = \(\) => \{[^}]*root\.style\.scrollBehavior = smooth;/, "the page is left unable to scroll smoothly");
});

test("the return is held for a moment, and let go at the student's first touch", () => {
  const at = page.indexOf("consumeDashboardScroll(userId)");
  const body = page.slice(at, page.indexOf("}, [loading, userId]);", at));
  assert.match(body, /requestAnimationFrame\(hold\)/, "one scroll, with the browser's own restore still gliding under it");
  assert.match(body, /DASHBOARD_RETURN_SETTLE_MS/);
  assert.ok(DASHBOARD_RETURN_SETTLE_MS >= 300 && DASHBOARD_RETURN_SETTLE_MS <= 2000, "long enough to outlast a glide, short enough that nobody meets it");
  for (const hand of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    assert.ok(body.includes(`"${hand}"`), `a ${hand} does not end the hold: the page fights the student`);
  }
  assert.match(body, /window\.addEventListener\(hand, stop,/);
  assert.match(body, /return stop;/, "the hold outlives the screen");
});
