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
import { deadlineAt, deadlinePassed } from "../lib/dates";
import { inviteExpiryLine } from "../lib/pack-invite";
import { closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import { LOCALES } from "../lib/i18n/config";
import { formatNumber, loadDictionary, translate } from "../lib/i18n";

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

/** The `mode: "col, col"` map the route selects with, off the source. */
function packColumns(code: string): Record<string, string[]> {
  const at = code.indexOf("const PACK_COLUMNS");
  assert.ok(at >= 0, "the route stopped naming its column lists");
  const body = code.slice(at, code.indexOf("\n};", at));
  const out: Record<string, string[]> = {};
  // A list is a plain string now that neither verb asks for the count column,
  // whose name is the one thing the route could not spell for itself. The arrow
  // is still matched, and optional: the day a verb needs `readCounted` again the
  // list goes back to being a function of that name, and COUNT_SLOT below is
  // still armed for it.
  for (const m of body.matchAll(/^\s*(\w+):\s*(?:\([^)]*\)\s*=>\s*)?[`"]([^`"]*)[`"],$/gm)) {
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

// ── how much of it is left ────────────────────────────────────────────
//
// The other half of the same row. `expires_at` decided whether the route
// opened the door; the panel that shows an owner their own link printed a
// sentence about it — "Link expires in 7 days", flat, under every link, on the
// day it was made and on the day it died. Seven days is how long a link starts
// out lasting and nothing else about that sentence was ever true again. The
// owner's one decision at that panel is *post this, or press New link first*,
// and the screen answered it with a constant while `readInvite` was reading
// the real value off the row and dropping it on the floor.

test("the two readings of an expiry agree about whether it has gone", () => {
  // `deadlinePassed` is now `deadlineAt` plus a comparison. It is the security
  // boundary of the whole invite feature, so the refactor that made the parse
  // reusable has to be provably not a change.
  const now = Date.parse("2026-08-14T09:00:00.000Z");
  const values: unknown[] = [
    null, undefined, "", "  ", "whenever", {}, [], NaN, Infinity, -Infinity,
    now, now - 1, now + 1, String(now), new Date(now - HOUR), new Date(now + HOUR),
    new Date(now).toISOString(), "2026-08-14T09:00:00+00:00", "2026-08-13", "not a date",
  ];
  for (const v of values) {
    const at = deadlineAt(v);
    assert.equal(
      deadlinePassed(v, now), at === null || at <= now,
      `the two readings of ${JSON.stringify(v)} disagree`,
    );
  }
});

test("an expiry nobody can read is no sentence at all", () => {
  // Not a fallback to the days line. The whole defect was a screen that said
  // seven days when it didn't know, and "unreadable" is the case where it
  // knows least. `readInvite` already refuses to call such a row a live link,
  // so this is the shape that arrives when the column changes underneath us.
  for (const v of [null, undefined, "", "whenever", {}, [], NaN]) {
    assert.equal(
      inviteExpiryLine(v, Date.now()), null,
      `an unreadable expiry (${JSON.stringify(v)}) was turned into a sentence`,
    );
  }
});

/**
 * How long the sentence claims is left, back in milliseconds.
 *
 * The point of going back the way we came: a test that asserts "3 days" for a
 * particular input is a test that agrees with whatever the code does. This one
 * asks whether the number on screen describes the row, which is the thing the
 * old line got wrong.
 */
type Line = NonNullable<ReturnType<typeof inviteExpiryLine>>;

/** The number the sentence is counting, or `null` where it counts nothing. */
function countIn(line: Line): number | null {
  return "vars" in line ? line.vars.count : null;
}

function claimedMs(line: Line): number {
  const n = countIn(line);
  if (n === null) return 0;
  return n * (line.key === "pack.linkExpiresHours" ? HOUR : 24 * HOUR);
}

test("the sentence counts down with the link rather than beside it", () => {
  const now = Date.parse("2026-08-14T09:00:00.000Z");
  const counts = new Set<number>();
  let checked = 0;

  // Every seven minutes from a day dead to ten days out — so a fresh link, a
  // link on its last afternoon, and everything between, without any of them
  // being a case somebody wrote down.
  for (let minutes = -1440; minutes <= 10 * 1440; minutes += 7) {
    const left = minutes * 60_000;
    const line = inviteExpiryLine(now + left, now);
    assert.ok(line, `no sentence for a link with ${minutes} minutes on it`);
    checked++;
    counts.add(claimedMs(line));

    if (left <= 0) {
      assert.equal(line.key, "pack.linkExpired", `a link ${-minutes} minutes dead is being counted down`);
      continue;
    }
    assert.notEqual(line.key, "pack.linkExpired", `a link with ${minutes} minutes on it is called expired`);

    // Hours below a day and days above it, and the two meet at 24 so nothing
    // ever reads "in 24 hours".
    const slot = line.key === "pack.linkExpiresHours" ? HOUR : 24 * HOUR;
    // A counting sentence has to arrive carrying its number. Without this the
    // fill could go missing and every check below would still read 0 and pass.
    const n = countIn(line);
    assert.ok(n !== null, `${line.key} counts, and this one was handed no number`);
    assert.ok(n >= 1, `a sentence about ${n} of anything`);
    if (slot === HOUR) assert.ok(n < 24, `${n} hours is a day`);

    // Close to the truth, in the direction the unit rounds. Hours round up, so
    // fifty minutes reads as an hour and never as none; days round to the
    // nearest, so a link minted a moment ago reads as the seven days it is.
    // Either way the number is a reading of this row rather than one the
    // sentence was born with — which is the whole claim.
    const claimed = claimedMs(line);
    const off = slot === HOUR ? claimed - left : Math.abs(claimed - left);
    assert.ok(
      off >= 0 && off <= (slot === HOUR ? slot : slot / 2) + 1,
      `a link with ${minutes} minutes left says ${n} ${line.key}`,
    );
  }

  assert.ok(checked > 1000, `only ${checked} points were checked, so this proves nothing`);
  assert.ok(counts.size > 20, `the sentence only ever said ${counts.size} different things`);
});

test("more time left is never a smaller number of anything", () => {
  // A swapped branch — hours where days belong — passes every single-point
  // check and still tells an owner with six days left that they have six
  // hours. Monotonicity is what a countdown is, and it is what says the two
  // units are the right way round.
  const now = Date.parse("2026-08-14T09:00:00.000Z");
  let previous = -1;
  for (let minutes = 0; minutes <= 10 * 1440; minutes += 3) {
    const line = inviteExpiryLine(now + minutes * 60_000, now);
    assert.ok(line);
    const claimed = claimedMs(line);
    assert.ok(claimed >= previous, `the countdown went backwards at ${minutes} minutes left`);
    previous = claimed;
  }
});

test("a sentence is handed a number when it counts one, and not when it doesn't", () => {
  // Read off `en` rather than written down: a sentence is counted when it is a
  // plural node, and a plural node is what `translate` picks `one` or `other`
  // from by reading `vars.count`. So the rule is the dictionary's to state, and
  // a fourth expiry sentence added later is covered the day it is added.
  //
  // Both directions matter and they fail differently. A counted sentence with
  // no number quietly answers `other`, which is right for every quantity except
  // the one an owner sees on the last day. An uncounted sentence handed one
  // costs a reader nothing today and offers the next translator a variable the
  // English never used — "This link has expired" is one edit away from claiming
  // it expired 0 days ago, in a language nobody here can proofread.
  const now = Date.parse("2026-08-14T09:00:00.000Z");
  const seen = new Set<string>();

  for (let minutes = -2880; minutes <= 30 * 1440; minutes += 11) {
    const line = inviteExpiryLine(now + minutes * 60_000, now);
    assert.ok(line, `no sentence for a link with ${minutes} minutes on it`);
    seen.add(line.key);

    const short = line.key.replace(/^pack\./, "");
    const sentence = (en.pack as Record<string, unknown>)[short];
    assert.ok(sentence !== undefined, `${line.key} is not a sentence this app has`);
    const isCounted = typeof sentence === "object" && sentence !== null && "other" in sentence;

    assert.equal(
      countIn(line) !== null, isCounted,
      isCounted
        ? `${line.key} counts, and it was handed no number`
        : `${line.key} counts nothing, and it was handed a number anyway`,
    );
  }

  // And the walk reached every sentence the function can return, so a rule that
  // only ever met one of them isn't passing on the strength of that one.
  assert.deepEqual(
    [...seen].sort(),
    ["pack.linkExpired", "pack.linkExpiresDays", "pack.linkExpiresHours"],
    "the walk never reached one of the sentences this function returns",
  );
});

test("every locale says how long is left, and never says seven", async () => {
  // The rule the old line broke, in the one place a number can hide: the
  // sentence itself. A translation that spells the duration into the words —
  // any of the ten — is the defect again, in a language nobody here reads.
  const keys = Object.keys(en.pack).filter((k) => /^linkExpir/.test(k));
  assert.deepEqual(
    keys.sort(), ["linkExpired", "linkExpiresDays", "linkExpiresHours"],
    "the panel's expiry sentences changed shape",
  );

  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      const counted = key !== "linkExpired";
      const three = translate(locale, `pack.${key}`, { count: 3 });
      assert.notEqual(three, `pack.${key}`, `${locale} has no ${key}`);

      // The rendered 3 comes out; anything numeric still standing is a number
      // this sentence was born with.
      const rest = counted ? three.replace(formatNumber(locale, 3), "") : three;
      assert.doesNotMatch(
        rest, /\p{Nd}/u,
        `${locale}'s ${key} states a number of its own: ${three}`,
      );

      if (!counted) continue;
      assert.notEqual(
        translate(locale, `pack.${key}`, { count: 1 }), three,
        `${locale}'s ${key} renders the same sentence for one and for three, so the count never reaches the screen`,
      );
    }
  }
});

test("nothing in the tree still tells an owner a flat seven days", () => {
  // Derived from the dictionary rather than from a list: any sentence whose
  // English carries a `{count}` has to be called with one, or the hole renders
  // literally and the number the sentence is about is missing. The expiry line
  // is the one that got there by having no hole at all.
  const counted = new Set<string>();
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") { if (node.includes("{count}")) counted.add(path); return; }
    if (!node || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node)) {
      // A plural node's forms are the same sentence, not two keys.
      walk(v, k === "one" || k === "other" || k === "few" || k === "many" || k === "two" || k === "zero" ? path : path ? `${path}.${k}` : k);
    }
  };
  walk(en, "");
  assert.ok(counted.size > 20, `only ${counted.size} counted sentences were found`);

  const wrong: string[] = [];
  let calls = 0;
  for (const [file, code] of sources()) {
    if (!/\.tsx?$/.test(file)) continue;
    const clean = withoutComments(code);
    for (const m of clean.matchAll(/\bt\(\s*"([\w.]+)"/g)) {
      if (!counted.has(m[1])) continue;
      calls++;
      const open = clean.indexOf("(", m.index!);
      const call = clean.slice(open, closeParen(clean, open));
      // `{ count }` as often as `{ count: n }` — the shorthand is a call that
      // passes it, and reading it as one that doesn't is how a rule like this
      // gets weakened into a list of exceptions.
      if (!/\bcount\s*[:,}]/.test(call)) wrong.push(`${file}: t("${m[1]}") is drawn with no count`);
    }
  }
  assert.deepEqual(wrong, [], "a sentence about a number is being rendered without the number");
  assert.ok(calls > 5, `only ${calls} counted sentences are drawn anywhere, so this proves nothing`);
  // The screens only, because this file names the dead key in order to say it
  // is dead. The dictionary side of the same rule is the key list asserted in
  // "every locale says how long is left".
  assert.deepEqual(
    sources()
      .filter(([file]) => !file.startsWith("tests/"))
      .filter(([, code]) => withoutComments(code).includes('"pack.linkExpires' + '"'))
      .map(([file]) => file),
    [], "the flat seven-day sentence is back",
  );
});

test("the panel's expiry line is about the link the panel is showing", () => {
  const code = withoutComments(src("app/pack/[id]/page.tsx"));

  // One value holds both, so there is no arrangement of this screen in which
  // the sentence outlives the link it sits under or describes a different one.
  const state = code.match(/const \[inviteLink, setInviteLink\] = useState<([^>]*)>/);
  assert.ok(state, "the invite panel no longer holds its link in one value");
  assert.match(state[1], /url/, "the link's URL left the value the panel keeps");
  assert.match(state[1], /expiresAt/, "the link's expiry is being kept somewhere else again");

  // And the sentence is worked out from it, rather than chosen here.
  assert.match(
    code, /const inviteExpiry = inviteLink && inviteExpiryLine\(inviteLink\.expiresAt\)/,
    "the countdown is no longer read off the link on screen",
  );
  // Key and fill both come off the same value, and the fill is passed through
  // rather than rebuilt here: a panel that assembles `{ count: … }` of its own
  // is a panel that can hand a number to the one sentence that counts nothing.
  assert.match(
    code, /\{t\(inviteExpiry\.key, "vars" in inviteExpiry \? inviteExpiry\.vars : undefined\)\}/,
    "the panel picks the sentence itself instead of drawing the one the expiry chose",
  );
  assert.match(
    code, /\{inviteExpiry && \(/,
    "an expiry nothing could read still draws a line, and the only line it could draw is wrong",
  );

  // Both writes carry an expiry, and it is the one that arrived with the token
  // beside it. That the field is *present* is the type's doing; that it was
  // read off the same answer is not, and the defect was precisely a screen
  // filling this in from something other than the row — a constant it was
  // born with. So the rule is written as a join: whatever object the URL's
  // token came from is the object the expiry has to come from.
  const writes = [...code.matchAll(/setInviteLink\(\{/g)];
  assert.equal(writes.length, 2, "the link is put on screen in a number of places this rule hasn't seen");
  for (const m of writes) {
    const call = code.slice(m.index!, closeParen(code, code.indexOf("(", m.index!)));
    const from = call.match(/\/invite\/\$\{(\w+)\.token\}/);
    assert.ok(from, `a link is built from something other than a token that came back: ${call}`);
    assert.match(
      call, new RegExp(`expiresAt: ${from[1]}\\.expiresAt\\b`),
      `the expiry beside the link is not the one ${from[1]} came back with: ${call}`,
    );
  }
});
