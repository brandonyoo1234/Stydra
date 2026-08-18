/**
 * The dashboard's search box, and the half of the library it could not reach.
 *
 * One box sits above two grids. Below it the student's own packs are listed,
 * and below those the packs somebody shared with them — a class group's decks,
 * a friend's. `matchingPacks` was applied to the first list only, so the box
 * was a claim the screen could keep about half of what it was drawn over.
 *
 * The two failures that came out of that are the two shapes a student meets:
 *
 *  - A student with packs of their own types "bio". The owned grid empties,
 *    "No packs match “bio”" appears, and three inches under that sentence the
 *    Shared-with-me grid is still listing Biology 101, unfiltered — one screen
 *    naming the pack it has just said it cannot find. Two contradictory claims
 *    on one screen, which is the defect on its own.
 *  - A student whose whole library is shared has `packs === []` forever, so the
 *    box filtered nothing that existed. It accepted their typing, cleared
 *    nothing, changed nothing, and offered a ✕ to clear a search that had never
 *    had an effect. A control is a claim.
 *
 * The rule this file encodes, in three parts:
 *
 *  1. The search is one rule, applied to each list of packs the box sits above
 *     — so the two grids together show exactly the packs of the whole library
 *     whose titles match, and neither grid can answer the query differently
 *     from the other.
 *  2. A heading's count is about the list it heads. "Shared with me · 5" over a
 *     grid of one is the pill disagreeing with the grid beneath it, so the
 *     count and the gate move with the filter.
 *  3. "No packs match" is a claim about the library, so it is stated only when
 *     every grid the box feeds is empty — never while any of them is drawing a
 *     pack.
 *
 * Checked two ways. The rule itself is exercised over a seeded corpus of
 * libraries and queries, generated so that the case the old screen got wrong —
 * a query that matches only the shared half — is a large share of it, and the
 * corpus is scored to prove it. The screen is checked by shape: the grids are
 * enumerated out of the source, and each one found is required to be fed
 * through the shared rule and to be accounted for in the sentence that speaks
 * for all of them, so a third grid added later inherits the rule rather than
 * the defect.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { matchingPacks } from "../lib/pack-search";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

// ── The rule ───────────────────────────────────────────────────────────────

/**
 * Seeded so a failing case is reproducible from its index alone.
 *
 * Warmed by twelve discarded draws: a bare LCG's first output is very nearly
 * linear in its seed, so seeding 0…N and reading one value hands back N numbers
 * from one narrow band and every generated library takes the same branch.
 */
function lcg(seed: number): () => number {
  let s = (seed ^ 0x2f1b3ac7) >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

/**
 * Words real pack titles are made of, across the scripts this app ships in.
 *
 * Ten locales, and case-folding is not the same operation in all of them: the
 * CJK and Devanagari words below have no case at all, "İ" folds to a dotted i,
 * and "ß" is longer folded than not. A corpus of ASCII titles would prove the
 * rule only where it is easiest.
 */
const WORDS = [
  "Biology", "biología", "Photosynthesis", "Unit", "Chapter", "Revision",
  "生物学", "細胞", "जीवविज्ञान", "화학", "Química", "Chimie", "ÜBUNG",
  "Straße", "İstanbul", "Mitosis", "MITOCHONDRIA", "notes", "  spaced  ",
  "රසායන", "Geschichte", "Álgebra", "Trigonometry", "quiz", "FINAL",
];

/**
 * The narrower bank titles are actually built from.
 *
 * A student's library is not twenty-five unrelated subjects; it is a term's
 * worth of one or two, which is why a word typed into the box lands on both
 * sides of the screen at all. Drawing titles from the whole list above made
 * every query match in at most one grid, and "matches in both" is a shape the
 * rule has to be exercised on. The full list stays in use for queries that are
 * meant to find nothing.
 */
const TITLE_WORDS = WORDS.slice(0, 14);

type Titled = { id: number; title: string };

function title(rand: () => number, id: number): Titled {
  const n = 1 + Math.floor(rand() * 3);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(TITLE_WORDS[Math.floor(rand() * TITLE_WORDS.length)]);
  return { id, title: parts.join(" ") };
}

type Library = { owned: Titled[]; shared: Titled[]; query: string };

/**
 * A library and something typed into the box over it.
 *
 * Four kinds of account, because the rule is different at each: packs of their
 * own only, shared only (the student whose box did nothing), both, and empty.
 * The query is drawn from a real substring of some title as often as not — a
 * random string almost never matches anything, and "matches nothing" is the one
 * case the old screen got right.
 */
const LIBRARIES: Library[] = Array.from({ length: 240 }, (_, i) => {
  const rand = lcg(20260818 + i);
  const pick = (n: number) => Math.floor(rand() * n);

  const roll = rand();
  const ownedOnly = roll < 0.25;
  const sharedOnly = roll >= 0.25 && roll < 0.55;
  const empty = roll >= 0.92;

  const ownedCount = sharedOnly || empty ? 0 : 1 + pick(5);
  const sharedCount = ownedOnly || empty ? 0 : 1 + pick(5);
  let id = 0;
  const owned = Array.from({ length: ownedCount }, () => title(rand, ++id));
  const shared = Array.from({ length: sharedCount }, () => title(rand, ++id));

  // Where the query comes from. Half the time out of a title that is actually
  // on the screen — and deliberately out of the *shared* half as often as the
  // owned one, because that is the case the box could not reach.
  const all = [...owned, ...shared];
  const from = rand();
  let query: string;
  if (all.length > 0 && from < 0.4) {
    // A whole word out of a title on the screen — usually a subject, which is
    // how a query comes to match on both sides of it. Taken from the shared
    // half half the time, because that is the half the box could not reach.
    const pool = from < 0.2 && shared.length > 0 ? shared : all;
    const words = pool[pick(pool.length)].title.trim().split(" ");
    query = words[pick(words.length)];
  } else if (all.length > 0 && from < 0.58) {
    const t = all[pick(all.length)].title;
    const start = pick(Math.max(1, t.length - 2));
    query = t.slice(start, start + 2 + pick(6));
  } else if (from < 0.68) {
    query = WORDS[pick(WORDS.length)];
  } else if (from < 0.78) {
    query = "";
  } else {
    query = `zzq${pick(1000)}`;
  }

  // Typed, not composed: a third of the queries arrive shouted or padded, and
  // the box has to answer them the same way it answers the tidy spelling.
  const style = rand();
  if (style < 0.15) query = query.toUpperCase();
  else if (style < 0.25) query = query.toLowerCase();
  else if (style < 0.35) query = `  ${query} `;

  return { owned, shared, query };
});

/** Titles of what a call returns, so a failure reads as what was on the screen. */
const shown = (list: readonly Titled[]) => list.map((p) => p.title);

test("the box answers both halves of the library the same way", () => {
  let sharedOnlyHits = 0;
  let ownedOnlyHits = 0;
  let bothHits = 0;
  let noHits = 0;
  let untidy = 0;
  let deadBox = 0;
  let caseVariants = 0;

  for (const [i, lib] of LIBRARIES.entries()) {
    const q = lib.query.trim().toLowerCase();
    const o = matchingPacks(lib.owned, lib.query);
    const s = matchingPacks(lib.shared, lib.query);

    // 1. Every pack drawn matches, and every pack withheld does not. Stated
    //    over both grids at once, because that is the claim the box makes.
    for (const p of [...o, ...s]) {
      assert.ok(p.title.toLowerCase().includes(q),
        `library ${i}: “${p.title}” is on the screen for the query “${lib.query}”`);
    }
    for (const p of [...lib.owned, ...lib.shared]) {
      const drawn = o.includes(p) || s.includes(p);
      assert.equal(drawn, p.title.toLowerCase().includes(q),
        `library ${i}: “${p.title}” ${drawn ? "shown" : "hidden"} for the query “${lib.query}”`);
    }

    // 2. The box over the whole library is the box over each half. This is
    //    exactly what the screen relies on when it draws the halves apart.
    const whole = matchingPacks([...lib.owned, ...lib.shared], lib.query);
    assert.deepEqual(shown(whole), [...shown(o), ...shown(s)],
      `library ${i}: the two grids together are not the library filtered`);

    // 3. A filter is not a sort.
    assert.deepEqual(shown(o), shown(lib.owned.filter((p) => o.includes(p))),
      `library ${i}: the owned grid came back reordered`);
    assert.deepEqual(shown(s), shown(lib.shared.filter((p) => s.includes(p))),
      `library ${i}: the shared grid came back reordered`);

    // 4. Typed, not composed: what the box answers depends on the query only
    //    through `trim().toLowerCase()`, so any two spellings that fold
    //    together are one request. Stated that way rather than as "shouting
    //    changes nothing", because case folding is not an involution in every
    //    language this app ships in — "aße".toUpperCase() is "ASSE", which
    //    folds back to "asse" and is a genuinely different query, and a rule
    //    written over `toUpperCase()` would be asserting that German search
    //    works differently than it does.
    for (const spelling of [`  ${lib.query}\t`, `\n${lib.query}  `, lib.query.toUpperCase(), lib.query.toLowerCase()]) {
      if (spelling.trim().toLowerCase() !== q) continue;
      if (spelling.trim() !== lib.query.trim()) caseVariants++;
      assert.deepEqual(shown(matchingPacks(lib.shared, spelling)), shown(s),
        `library ${i}: “${spelling}” and “${lib.query}” are answered differently`);
      assert.deepEqual(shown(matchingPacks(lib.owned, spelling)), shown(o),
        `library ${i}: “${spelling}” and “${lib.query}” are answered differently`);
    }

    // 5. An untouched box hides nothing. The whole list, not a copy of it.
    assert.equal(matchingPacks(lib.shared, ""), lib.shared,
      `library ${i}: an empty query filtered the shared library`);
    assert.equal(matchingPacks(lib.owned, "   "), lib.owned,
      `library ${i}: a whitespace query filtered the owned library`);

    if (q !== "") {
      if (s.length > 0 && o.length === 0) sharedOnlyHits++;
      else if (o.length > 0 && s.length === 0) ownedOnlyHits++;
      else if (o.length > 0 && s.length > 0) bothHits++;
      else if (lib.owned.length + lib.shared.length > 0) noHits++;
    }
    if (lib.query !== lib.query.trim() || lib.query !== lib.query.toLowerCase()) untidy++;
    if (lib.owned.length === 0 && lib.shared.length > 0) deadBox++;
  }

  // The corpus has to contain the shapes the rule is about, or it proves
  // nothing. The first of these is the defect itself: a query that matches
  // only in the half the box could not reach.
  assert.ok(sharedOnlyHits >= 50,
    `only ${sharedOnlyHits} of ${LIBRARIES.length} queries match in the shared half alone`);
  assert.ok(ownedOnlyHits >= 30,
    `only ${ownedOnlyHits} queries match in the owned half alone`);
  assert.ok(bothHits >= 15, `only ${bothHits} queries match on both sides of the screen`);
  assert.ok(noHits >= 50, `only ${noHits} queries genuinely match nothing in the library`);
  assert.ok(untidy >= 80, `only ${untidy} queries are shouted or padded, so trim is untested`);
  assert.ok(caseVariants >= 150,
    `only ${caseVariants} spellings differ from their query in case alone, so case folding is untested`);
  assert.ok(deadBox >= 60,
    `only ${deadBox} libraries are entirely shared, which is the student the box did nothing for`);
});

/**
 * The two decisions the screen makes out of the rule, as the screen makes them.
 *
 * `sharedFiltered.length` is a heading count and a gate; the no-match sentence
 * is stated on every grid being empty at once. Written here as one function so
 * the assertions below are about the arrangement rather than about a spelling
 * of it, and so the shape half further down can be checked against the same
 * names the page uses.
 */
function screen(lib: Library) {
  const ownedShown = matchingPacks(lib.owned, lib.query);
  const sharedShown = matchingPacks(lib.shared, lib.query);
  return {
    ownedShown,
    sharedShown,
    sharedPill: sharedShown.length,
    sharedSection: sharedShown.length > 0,
    noMatch: lib.owned.length + lib.shared.length > 0
      && ownedShown.length === 0 && sharedShown.length === 0,
  };
}

test("the screen never names a pack it says it cannot find", () => {
  let contradictions = 0;
  let honestNoMatch = 0;

  for (const [i, lib] of LIBRARIES.entries()) {
    const v = screen(lib);

    // The defect, stated as the thing that must not happen: the sentence and a
    // visible pack on the same screen.
    if (v.noMatch) {
      assert.equal(v.ownedShown.length + v.sharedShown.length, 0,
        `library ${i}: “no packs match” drawn over ${shown([...v.ownedShown, ...v.sharedShown]).join(", ")}`);
      honestNoMatch++;
    } else if (lib.owned.length + lib.shared.length > 0) {
      assert.ok(v.ownedShown.length + v.sharedShown.length > 0,
        `library ${i}: every grid is empty and nothing on the screen says why`);
      contradictions++;
    }

    // A heading's count is about the list it heads, and a heading with nothing
    // under it is not a heading.
    assert.equal(v.sharedPill, v.sharedShown.length,
      `library ${i}: the Shared-with-me count is not the number of packs under it`);
    assert.equal(v.sharedSection, v.sharedShown.length > 0,
      `library ${i}: the Shared-with-me heading is drawn over an empty grid`);
  }

  assert.ok(honestNoMatch >= 50,
    `only ${honestNoMatch} libraries reach the no-match sentence, so the sentence is untested`);
  assert.ok(contradictions >= 120,
    `only ${contradictions} libraries have something on the screen, so the sentence's absence is untested`);

  // And the arrangement is load-bearing: somewhere in the corpus, filtering the
  // owned half alone — which is what the screen used to do — would have printed
  // the sentence over packs that were still on the screen.
  const wouldHaveLied = LIBRARIES.filter((lib) => {
    const o = matchingPacks(lib.owned, lib.query);
    const s = matchingPacks(lib.shared, lib.query);
    return lib.owned.length > 0 && o.length === 0 && s.length !== lib.shared.length && lib.shared.length > 0;
  }).length;
  assert.ok(wouldHaveLied >= 25,
    `only ${wouldHaveLied} libraries would have shown the old contradiction, so the corpus does not reach it`);
});

// ── The screen ─────────────────────────────────────────────────────────────

/**
 * Every grid of packs on the dashboard, by the name of the list it draws.
 *
 * `X.map((pack)` is how this page turns a list into a grid, which makes it the
 * enumerable form of "a grid the search box sits above". Everything below is
 * stated about whatever this finds rather than about two known names, so a
 * third grid added later is held to the same rule instead of quietly inheriting
 * the defect.
 */
const GRIDS = [...new Set([...DASH.matchAll(/\{(\w+)\.map\(\(pack\)/g)].map((m) => m[1]))];

/** Names whose value is `matchingPacks` applied to something, transitively. */
function filteredNames(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(/const (\w+) = (?:useMemo\(\(\) => )?matchingPacks\(/g)) {
    names.add(m[1]);
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const m of source.matchAll(/const (\w+) = ([^\n]*)/g)) {
      if (names.has(m[1])) continue;
      if ([...names].some((n) => new RegExp(`\\b${n}\\b`).test(m[2]))) names.add(m[1]);
    }
  }
  return names;
}

test("every pack grid on the dashboard is drawn through the search box", () => {
  assert.ok(GRIDS.length >= 2,
    `only ${GRIDS.length} pack grids found on the dashboard — the scan stopped finding them`);

  const filtered = filteredNames(DASH);
  for (const grid of GRIDS) {
    assert.ok(filtered.has(grid),
      `the dashboard draws a grid from ${grid}, which the search box never touches — filtered names were ${JSON.stringify([...filtered])}`);
  }

  // Both halves are read through the one rule, with the box's own state as the
  // query. `matchingPacks(list, "")` would satisfy the check above and filter
  // nothing, which is the defect wearing the fix's clothes.
  for (const [name, list] of [["filtered", "packs"], ["sharedFiltered", "sharedPacks"]] as const) {
    assert.ok(DASH.includes(`const ${name} = useMemo(() => matchingPacks(${list}, search), [search, ${list}])`),
      `${list} is no longer filtered by what the student typed`);
  }

  // One box. Two boxes over two grids is a different screen and a different
  // rule, and this one would not describe it.
  const boxes = [...DASH.matchAll(/onChange=\{\(e\) => setSearch\(/g)].length;
  assert.equal(boxes, 1, `the dashboard has ${boxes} search fields, and this rule is about one`);
});

test("the no-match sentence waits for every grid to be empty", () => {
  const at = DASH.indexOf("dashboard.noMatch");
  assert.notEqual(at, -1, "the dashboard no longer tells the student that nothing matched");
  const under = guardsAt(DASH, at);

  for (const grid of GRIDS) {
    assert.ok(under.some((g) => g.includes(`${grid}.length === 0`)),
      `“no packs match” can be drawn while the ${grid} grid is showing a pack — guards were ${JSON.stringify(under)}`);
  }

  // And it is a claim about the library, so it needs a library to be about:
  // on the owned half alone it was withheld from exactly the student whose
  // whole library is shared, who is the one the box did nothing for.
  assert.ok(under.some((g) => /studyPacks\.length > 0/.test(g)),
    `the no-match sentence is not asking whether there is a library at all — guards were ${JSON.stringify(under)}`);
  assert.ok(!under.some((g) => /(?<!study)\bpacks\.length > 0/.test(g)),
    `the no-match sentence is back behind “did this student make a pack” — guards were ${JSON.stringify(under)}`);
});

test("the Shared-with-me heading counts and gates the grid beneath it", () => {
  const head = DASH.indexOf("dashboard.sharedWithMe");
  assert.notEqual(head, -1, "the Shared-with-me section is gone");
  const badge = DASH.indexOf("dashboard.sharedBadge");
  assert.ok(badge > head, "the shared pack cards no longer sit under their heading");

  // Nothing in the section reads the unfiltered list. This is the closure that
  // makes the two assertions below more than a pair of spellings: the count,
  // the gate and anything added beside them all have to go through the filter.
  const section = DASH.slice(head, badge + 4000);
  assert.ok(!/\bsharedPacks\b/.test(section),
    "the Shared-with-me section reads the unfiltered library, so it can disagree with the box above it");

  // The number beside the heading is the number of cards under it.
  const counts = [...section.matchAll(/formatNumber\(locale, (\w+)\.length\)/g)].map((m) => m[1]);
  assert.deepEqual(counts, ["sharedFiltered"],
    `the Shared-with-me count is ${JSON.stringify(counts)}, not the list it heads`);

  // And a heading with nothing under it is not a heading.
  const under = guardsAt(DASH, badge);
  assert.ok(under.some((g) => g.includes("sharedFiltered.length > 0")),
    `the Shared-with-me heading is drawn over whatever the filter left — guards were ${JSON.stringify(under)}`);
});
