/**
 * Two people on the same score are ahead of nobody.
 *
 * The leaderboard used to number its rows: sort by XP descending, then take
 * each row's position in the list as its place. Sorting is stable, so rows on
 * equal scores kept the order they arrived in — and they arrive from
 * `boardIds`, which puts the reader first. So a tie was never drawn as a tie.
 * Two friends with the same number of cards were shown one above the other,
 * one wearing the silver medal and one the bronze, and it was always the
 * friend who got the bronze.
 *
 * XP is `cards * 10`, so an exact tie is ordinary rather than freakish, and a
 * group of friends who all signed up this week are all on zero — a board that
 * handed the gold medal to whoever opened the page. `app/api/leaderboard/
 * route.ts` says in its own docblock that it exists to end "a competitive
 * feature that always says you're winning". That was true of the read. It
 * stayed false in the last three lines of the page.
 *
 * The rule held here is not "the leaderboard was fixed". It is: **a rank is a
 * claim about who is ahead, and a position in a list is not that claim.** Your
 * place is one more than the number of people strictly ahead of you, and the
 * board must read the same whoever is holding the phone. Both halves are
 * checked as properties over a generated corpus rather than against a handful
 * of written-out boards, and the corpus has to prove it still contains the
 * cases that would catch the old behaviour — otherwise a test that generated
 * nothing but boards with no ties in them would pass in silence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { rankByScore } from "../lib/leaderboard";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the corpus ─────────────────────────────────────────────────────────────

type Member = { user_id: string; username: string; xp: number };

/** Seeded so a failure names the same board every time it is run. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Scores drawn from a short list, because ties are the whole subject and a
 * uniform draw over a wide range almost never produces one. Two of the seven
 * are zero for the case a real board is in most often: nobody has started yet.
 */
const SCORES = [0, 0, 10, 10, 20, 20, 50];
const NAMES = ["ana", "bo", "cai", "dee", "eli", "fern", "gus", ""];

/** One board: the reader first, the way `boardIds` hands it over. */
function board(rnd: () => number): Member[] {
  const size = 2 + Math.floor(rnd() * 6);
  const out: Member[] = [];
  for (let i = 0; i < size; i++) {
    out.push({
      user_id: `u${i}-${Math.floor(rnd() * 1e6)}`,
      // A row whose profile read came back without a name is a real row, and
      // several of them on one board is the case where a tie-break on the name
      // alone stops being unique.
      username: NAMES[Math.floor(rnd() * NAMES.length)],
      xp: SCORES[Math.floor(rnd() * SCORES.length)],
    });
  }
  return out;
}

const BOARDS: Member[][] = (() => {
  const rnd = prng(20260814);
  return Array.from({ length: 240 }, () => board(rnd));
})();

const score = (m: Member) => m.xp;
const tieKey = (m: Member) => `${m.username || "￿"}\n${m.user_id}`;
const ranked = (b: readonly Member[]) => rankByScore(b, score, tieKey);

/**
 * The two kinds of key a caller can hand over: one no two rows share, and one
 * several rows do — which is what a board of people who never set a username
 * looks like. Neither may leave the answer depending on the order the rows
 * arrived in, so the properties below are checked under both.
 */
const KEYS: { what: string; of: (m: Member) => string }[] = [
  { what: "name and id", of: tieKey },
  { what: "name alone", of: (m) => m.username },
];

/**
 * What the board did before: sort by score descending — stably, which every
 * engine has done since ES2019 — and count the rows off from the top.
 *
 * Kept here so the corpus can be asked whether it still contains boards that
 * tell the two apart. A property test whose corpus has drifted to cases both
 * answers agree on passes forever and checks nothing.
 */
function numbered(b: readonly Member[]): (Member & { rank: number })[] {
  return [...b].sort((x, y) => y.xp - x.xp).map((m, i) => ({ ...m, rank: i + 1 }));
}

// ── the corpus can still catch the thing it is here to catch ───────────────

test("the boards being checked still contain ties, and still tell the two answers apart", () => {
  const withTie = BOARDS.filter((b) => new Set(b.map((m) => m.xp)).size < b.length);
  assert.ok(withTie.length >= 150, `only ${withTie.length}/240 boards contain a tie`);

  // A board where numbering the rows and ranking them disagree. If this ever
  // reaches zero the properties below are being checked against a corpus that
  // the old code would also have passed.
  const discriminating = BOARDS.filter((b) => {
    const a = ranked(b).map((m) => `${m.user_id}:${m.rank}`).sort();
    const n = numbered(b).map((m) => `${m.user_id}:${m.rank}`).sort();
    return a.join("|") !== n.join("|");
  });
  assert.ok(discriminating.length >= 150, `only ${discriminating.length}/240 boards discriminate`);

  // And the harm itself: the reader is first in the list, so under the old
  // answer a tie with the reader resolved in the reader's favour.
  const flattered = BOARDS.filter((b) => {
    const me = b[0];
    const n = numbered(b);
    const mine = n.find((m) => m.user_id === me.user_id)!.rank;
    return n.some((m) => m.user_id !== me.user_id && m.xp === me.xp && m.rank > mine);
  });
  assert.ok(flattered.length >= 60, `only ${flattered.length}/240 boards put the reader above a friend they tied with`);
});

// ── what a rank means ──────────────────────────────────────────────────────

test("your place is the number of people ahead of you, plus one", () => {
  for (const b of BOARDS) {
    for (const m of ranked(b)) {
      const ahead = b.filter((other) => other.xp > m.xp).length;
      assert.equal(m.rank, ahead + 1, `${m.user_id} on ${m.xp} XP with ${ahead} ahead`);
    }
  }
});

test("two people on the same score are in the same place", () => {
  for (const b of BOARDS) {
    const byScore = new Map<number, Set<number>>();
    for (const m of ranked(b)) {
      if (!byScore.has(m.xp)) byScore.set(m.xp, new Set());
      byScore.get(m.xp)!.add(m.rank);
    }
    for (const [xp, ranks] of byScore) {
      assert.equal(ranks.size, 1, `${ranks.size} different places handed out on ${xp} XP`);
    }
  }
});

test("everyone on the board is somewhere on it, exactly once", () => {
  // The count is the other half of the rule above: sharing a place must not
  // mean sharing a row, and skipping to 4 after 2, 2 must not mean dropping
  // anyone. Rank 1 has to exist on every board — nobody is ahead of the top.
  for (const b of BOARDS) {
    const r = ranked(b);
    assert.equal(r.length, b.length);
    assert.deepEqual(
      r.map((m) => m.user_id).sort(),
      b.map((m) => m.user_id).sort(),
    );
    assert.ok(r.some((m) => m.rank === 1), "no first place on this board");
    assert.ok(r.every((m) => m.rank >= 1 && m.rank <= b.length), "a place off the end of the board");
  }
});

// ── the board reads the same whoever is looking at it ──────────────────────

test("who is holding the phone does not change the board", () => {
  // The list arrives with the reader on the front. Every member of the board
  // takes that turn here — the answer has to be the same one each time, row
  // for row, not just place for place.
  for (const key of KEYS) {
    for (const b of BOARDS) {
      const expected = JSON.stringify(rankByScore(b, score, key.of));
      for (let i = 0; i < b.length; i++) {
        const readerFirst = [b[i], ...b.filter((_, j) => j !== i)];
        assert.equal(
          JSON.stringify(rankByScore(readerFirst, score, key.of)),
          expected,
          `board reordered for ${b[i].user_id}, tie-broken on ${key.what}`,
        );
      }
      assert.equal(
        JSON.stringify(rankByScore([...b].reverse(), score, key.of)),
        expected,
        `board reordered when reversed, tie-broken on ${key.what}`,
      );
    }
  }
});

test("the board comes back in descending order of score, ties by name", () => {
  for (const key of KEYS) {
    for (const b of BOARDS) {
      const r = rankByScore(b, score, key.of);
      for (let i = 1; i < r.length; i++) {
        assert.ok(r[i - 1].xp >= r[i].xp, `${r[i - 1].xp} XP listed above ${r[i].xp} XP`);
        // Which of two equals is printed first is not a claim about either of
        // them, but it has to be decided by something about the people on the
        // board rather than by the order they were handed over. Not strict:
        // two rows can share a key, and then only the order has to hold.
        if (r[i - 1].xp === r[i].xp) {
          assert.ok(
            key.of(r[i - 1]) <= key.of(r[i]),
            `${r[i - 1].user_id} and ${r[i].user_id} are out of ${key.what} order`,
          );
        }
      }
    }
  }
});

// ── nowhere else counts rows off as places ─────────────────────────────────

/** A screen showing someone their place, in words or in metal. */
const CLAIMS_A_RANK = /leaderboard\.rank"|🥇|🥈|🥉/;

/** A position in a list, turned into a number a reader is shown. */
const COUNTS_ROWS_OFF = /\b(?:i|idx|index)\s*\+\s*1\b/;

const OWNER = "lib/leaderboard.ts";

const CLAIMING: string[] = [];
for (const [rel, raw] of sources()) {
  if (CLAIMS_A_RANK.test(withoutComments(raw))) CLAIMING.push(rel);
}

test("the scan can still see where this app tells someone their place", () => {
  assert.ok(CLAIMING.length >= 1, "no screen claims a rank — the scan has stopped matching");
  // The pattern has to catch the line that caused this and leave alone the
  // increments that are nobody's place. `setReloadKey((k) => k + 1)` is on the
  // same screen and is not a rank.
  assert.match("const rank = i + 1;", COUNTS_ROWS_OFF);
  assert.match("entries.map((_, index) => index + 1)", COUNTS_ROWS_OFF);
  assert.doesNotMatch("setReloadKey((k) => k + 1)", COUNTS_ROWS_OFF);
  assert.doesNotMatch("const next = reviewCount + 1", COUNTS_ROWS_OFF);
});

test("no screen turns a row's position into the place it tells someone they are in", () => {
  const counting = CLAIMING.filter((rel) => {
    const code = withoutComments(sources().find(([r]) => r === rel)![1]);
    return COUNTS_ROWS_OFF.test(code);
  });
  assert.deepEqual(
    counting,
    [],
    "a place counted off the list is a claim that whoever arrived first is ahead — " +
      `ask rankByScore() from @/${OWNER.replace(/\.ts$/, "")} instead`,
  );
});

test("a screen that shows a place gets its numbers from the one thing that works them out", () => {
  for (const rel of CLAIMING) {
    if (rel === OWNER) continue;
    const code = withoutComments(sources().find(([r]) => r === rel)![1]);
    assert.match(
      code,
      /import \{[^}]*\brankByScore\b[^}]*\} from "@\/lib\/leaderboard"/,
      `${rel} shows a place it did not get from rankByScore()`,
    );
  }
});
