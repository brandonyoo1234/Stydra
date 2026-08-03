/**
 * The two things an invite link is: a door that shuts, and a door only.
 *
 * `app/api/invite/[token]/route.ts` is the whole of the invite feature — the
 * token is a secret, `pack_invites` is closed to the browser by
 * db/invite-tokens.sql, and this route is the only thing that can resolve one.
 * Both of its verbs read the same row through the same loader, and both got
 * something out of that row they shouldn't have.
 *
 * **The door that shuts.** The expiry was compared as
 * `new Date(data.expires_at) < new Date()`. That is the spelling everybody
 * writes and it fails open: `new Date(x)` is `Invalid Date` for anything it
 * can't parse, NaN loses every comparison, and so a timestamp this code cannot
 * read means the link never expires. Not for a week — for good, on a token
 * somebody pasted into a group chat. `lib/dates.ts` already says out loud that
 * this repo cannot know what type a date column is (db/ holds migration
 * snippets, not a schema), and `dayKey` defends accordingly; the invite expiry,
 * the one date in the app that is a security boundary, defended not at all.
 * `deadlinePassed` is that defence, and the first half of this file is its
 * table of cases — most of which are about the direction it fails in.
 *
 * **The door only.** The route's own docblock says an invite is "a door, not a
 * copy of what's behind it", and the response honours that: a title and a card
 * count, never the cards. The *read* didn't. Both verbs pulled
 * `packs(title, flashcards, user_id)` — the entire card array, every question
 * and every answer, as jsonb — and POST used exactly one field of it to ask
 * whether the joiner already owned the pack. So the Join click, the one request
 * a real invite always makes, downloaded and parsed somebody's whole pack in
 * order to throw it away.
 *
 * The second half generalises that instead of pinning it: what a verb asks the
 * pack for and what it reads off the pack have to be the same set. A list
 * nobody reads from is a list nobody notices growing, which is how this one got
 * there — GET needs the cards to count them, POST inherited them by sharing the
 * loader. The other direction is checked by the same line because it is the
 * same mistake pointed the other way: a field read but never selected is
 * `undefined`, and `undefined` renders as an empty title and counts as zero
 * cards without anything going wrong out loud.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { deadlinePassed } from "../lib/dates";
import { src } from "./source-scan";

const HOUR = 3_600_000;

test("a deadline that has gone by has gone by", () => {
  const now = Date.parse("2026-07-31T12:00:00.000Z");
  assert.equal(deadlinePassed("2026-07-31T11:59:59.000Z", now), true);
  assert.equal(deadlinePassed("2026-07-31T12:00:01.000Z", now), false);
  assert.equal(deadlinePassed(new Date(now - HOUR), now), true);
  assert.equal(deadlinePassed(new Date(now + HOUR), now), false);
  assert.equal(deadlinePassed(now - 1, now), true);
  assert.equal(deadlinePassed(now + 1, now), false);
  // The boundary belongs to the past. A link is dead at its expiry, not one
  // millisecond after it, and the alternative is a window whose width is
  // however long the request took.
  assert.equal(deadlinePassed(now, now), true);
});

test("a deadline seven days out is not passed yet", () => {
  // The shape the column actually holds: `now() + interval '7 days'`, read back
  // through PostgREST. Both spellings of the offset, because which one comes
  // back depends on the column's type and this repo cannot say which it is.
  const now = Date.parse("2026-07-31T12:00:00.000Z");
  assert.equal(deadlinePassed("2026-08-07T12:00:00+00:00", now), false);
  assert.equal(deadlinePassed("2026-08-07T12:00:00.000Z", now), false);
  assert.equal(deadlinePassed("2026-07-24T12:00:00+00:00", now), true);
});

test("a deadline that can't be read counts as passed", () => {
  // This is the whole point. Every one of these was `false` — "not expired" —
  // under `new Date(x) < new Date()`, except `null`, which lands on the epoch
  // and was the single case that happened to fail safely.
  //
  // `undefined` is not a hypothetical: it is what a renamed or dropped column
  // arrives as, and what the row hands back if the select ever stops naming
  // `expires_at`. The failure would be silent, permanent, and on the one value
  // in this app that exists to stop being true.
  for (const unreadable of [undefined, null, "", "   ", "not a date", "2026-13-45",
    {}, [], Number.NaN, Infinity, true, () => "2099-01-01"]) {
    assert.equal(
      deadlinePassed(unreadable, Date.now()), true,
      `${String(unreadable)} was treated as a live link`,
    );
  }
});

test("a stored epoch is a time, not the year 1736", () => {
  // The obvious defensive spelling is `new Date(String(stored ?? ""))`, and it
  // reads a numeric timestamp as a four-digit year: `new Date("1736899200000")`
  // is not 2025, it is a RangeError's worth of nonsense. The three input shapes
  // are handled apart for this reason, so the check is here to say so.
  const now = Date.parse("2026-07-31T12:00:00.000Z");
  assert.equal(deadlinePassed(now + HOUR, now), false);
  assert.equal(deadlinePassed(String(now + HOUR), now), true, "a numeric string is not a date");
});

/** The route file, once, for the source-derived half. */
const ROUTE = "app/api/invite/[token]/route.ts";

/**
 * The slot the count column is interpolated into, as it is spelled in the list.
 *
 * `card_count` is not written into either list: the name is handed in, because
 * lib/pack-counts.ts has to be able to hand in `flashcards` instead on a
 * database where db/pack-card-count.sql has not been run. So what the source
 * says is a hole, and this is the hole.
 */
const COUNT_SLOT = "${column}";

/** The `mode: (column) => "col, col"` map the route selects with, off the source. */
function packColumns(code: string): Record<string, string[]> {
  const at = code.indexOf("const PACK_COLUMNS");
  assert.ok(at >= 0, "the route stopped naming its column lists");
  const body = code.slice(at, code.indexOf("\n};", at));
  const out: Record<string, string[]> = {};
  // Each entry is a function of the count column's name, so the list is behind
  // an arrow — including the one that ignores the argument it is given.
  for (const m of body.matchAll(/^\s*(\w+):\s*\([^)]*\)\s*=>\s*[`"]([^`"]*)[`"],$/gm)) {
    out[m[1]] = m[2].split(",").map((c) => c.trim()).filter(Boolean);
  }
  return out;
}

/** Each exported handler's body, keyed by verb. */
function handlers(code: string): Record<string, string> {
  const starts = [...code.matchAll(/export async function (GET|POST)\(/g)];
  const out: Record<string, string> = {};
  starts.forEach((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index! : code.length;
    out[m[1]] = code.slice(m.index!, end);
  });
  return out;
}

test("what each verb asks the pack for is what that verb reads off it", () => {
  const code = src(ROUTE);
  const columns = packColumns(code);
  const bodies = handlers(code);
  assert.deepEqual(Object.keys(bodies).sort(), ["GET", "POST"], "the route's verbs changed");

  let checked = 0;
  for (const [verb, body] of Object.entries(bodies)) {
    // Which list this verb asked the shared loader for.
    const mode = body.match(/loadInvite\([^)]*"(\w+)"\)/);
    assert.ok(mode, `${verb} no longer says which columns it needs`);
    const asked = columns[mode[1]];
    assert.ok(asked?.length, `${verb} asks for a column list that isn't defined: ${mode[1]}`);

    // `pack.title`, not `title`: the bare word turns up in a response key, a
    // comment and an insert payload, and matching those would let any column at
    // all look read. `invite.packId` doesn't match — the dot is load-bearing.
    const read = [...body.matchAll(/\bpack\.(\w+)/g)].map((m) => m[1]);
    checked += asked.length;

    // Set-equal, both directions, because both directions are a bug and only
    // one of them is visible. A column asked for and not read is a field
    // fetched and parsed to be discarded, on a request made with the service
    // role for a stranger holding a link. A column read and not asked for is
    // `undefined` rendered as a title — no error, no log, just a screen quietly
    // saying something untrue.
    //
    // The count is excluded from that comparison and checked on its own line,
    // because it is the one column nothing reads as a field: which of the two
    // names came back is not knowable here, so `cardCount` is what reads it.
    // Asking for it and not calling that is the old bug in a new spelling.
    const named = asked.filter((c) => c !== COUNT_SLOT);
    assert.deepEqual(
      [...new Set(named)].sort(), [...new Set(read)].sort(),
      `${verb} selects ${named.join(", ")} and reads ${[...new Set(read)].join(", ")}`,
    );
    assert.equal(
      /\bcardCount\(\s*\w+\.pack\s*\)/.test(body), asked.includes(COUNT_SLOT),
      `${verb} asks for the count and doesn't count with it, or counts without asking`,
    );
  }
  assert.ok(checked >= 4, `only ${checked} columns were checked, so this proves nothing`);
});

test("the expiry is the shared one, not a comparison written again", () => {
  // A `new Date(...)` against the expiry column is the exact line this change
  // removed, and it is what anyone editing this route would reach for next.
  const code = src(ROUTE);
  assert.match(code, /deadlinePassed\(\s*data\.expires_at\s*\)/, "the expiry check went somewhere else");
  assert.doesNotMatch(code, /new Date\([^)]*expires_at/, "the expiry is being compared inline again");
});
