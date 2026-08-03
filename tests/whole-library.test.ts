/**
 * A student's library is read whole, or the screen says it wasn't.
 *
 * `packs` is the table every number in this app is derived from. Packs owned,
 * cards owned, XP, the level badge, the review button's count, the readiness
 * bars, the subject shelf, the weak-spot list, the pack pickers on /quiz,
 * /podcast and /deepdive, and the material both tutors answer from — all of it
 * is a reduction over one `select` per screen.
 *
 * PostgREST caps a select at 1000 rows and returns no error saying so. Eleven of
 * those reads asked for the whole library without a range on them, so past a
 * thousand packs every one of those numbers was computed over a prefix: an
 * account that quietly lost XP, a review button offering a shorter day than the
 * student had, a subject the picker no longer listed. Nothing anywhere reported
 * it, because as far as supabase-js is concerned nothing went wrong.
 *
 * `fetchAllRows` is the fix and `complete` is the honesty — tests/paged.test.ts
 * pins how it pages and tests/failed-read-study.test.ts pins that every screen
 * asks. What is left is the rule itself, which is what this file holds: a read
 * of the whole library goes through the helper. Derived from the tree rather
 * than listed, so the twelfth one is caught the day it is written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The end of the method chain starting at `at`.
 *
 * supabase-js queries are one expression built by chaining, so the filters that
 * decide what a read is are not next to `.from(…)` — `.eq("user_id", …)` can be
 * four lines below it and `.order(…)` four below that. Anything that continues
 * a chain is a name, a dot, whitespace or a call; the first character that is
 * none of those is where this read stops and its caller's syntax resumes. Calls
 * are stepped over whole, so the comma in `.eq("user_id", uid)` is inside the
 * chain and the comma after `)` in a `Promise.all` ends it.
 */
function chainEnd(code: string, at: number): number {
  let i = at;
  while (i < code.length) {
    if (code[i] === "(") { i = closeParen(code, i); continue; }
    if (/[\s.\w$]/.test(code[i])) { i++; continue; }
    break;
  }
  return i;
}

/**
 * Is this chain a read of one student's whole library?
 *
 * `.select` and `.eq("user_id", …)` are what make it one: a read scoped to a
 * person and to no particular row is a read whose length is a fact about that
 * person's account, which is the only kind PostgREST's cap can silently shorten.
 *
 * Everything ruled out below is a read whose length is written in the source
 * instead. A pack named by id, a chunk of ids the caller already holds, a
 * `.limit(…)`, a `.single()` — each of those bounds itself, and none of them can
 * come back short without the caller noticing something is missing. Writes are
 * out for the same reason: `.insert(…).select()` returns the row it just wrote.
 */
function wholeLibrary(chain: string): boolean {
  if (!/\.select\(/.test(chain)) return false;
  if (!/\.eq\(\s*"user_id"/.test(chain)) return false;
  if (/\.(insert|update|upsert|delete)\(/.test(chain)) return false;
  if (/\.(single|maybeSingle|limit)\(/.test(chain)) return false;
  return !/\.(eq|in)\(\s*"id"/.test(chain);
}

/**
 * The spans of the paging helpers' argument lists.
 *
 * A read is paged when it is built inside one of them. Nothing shorter works:
 * the four pickers write `readCounted((column) => fetchAllRows(() => supabase
 * .from("packs")…))`, so the helper's name is two callbacks above the read and
 * no amount of looking at the line the read is on will find it.
 */
function pagedSpans(code: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of code.matchAll(/\bfetchAll(?:Rows|In|Pages)?\s*[<(]/g)) {
    const open = code.indexOf("(", m.index);
    if (open >= 0) spans.push([open, closeParen(code, open)]);
  }
  return spans;
}

/**
 * Every whole-library read in the tree, as [where, whether it pages].
 *
 * `file:line` inside a fixture, where the line is the point; over the tree, the
 * file alone, because a roster of line numbers goes red on every edit above one
 * of them and a guard that cries wolf gets its expectations pasted over.
 */
function libraryReads(files: Iterable<[string, string]> = sources(), line = false): [string, boolean][] {
  const found: [string, boolean][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    const spans = pagedSpans(code);
    for (const m of code.matchAll(/\.from\(\s*"packs"\s*\)/g)) {
      const chain = code.slice(m.index, chainEnd(code, m.index));
      if (!wholeLibrary(chain)) continue;
      found.push([
        line ? `${file}:${code.slice(0, m.index).split("\n").length}` : file,
        spans.some(([a, b]) => m.index > a && m.index < b),
      ]);
    }
  }
  return found;
}

const READS = libraryReads();

test("every read of a student's whole library is one this suite can find", () => {
  // The control on the walk, and the reason the check below is not vacuous: a
  // classifier that quietly stopped recognising these would hand back an empty
  // list, and an empty list satisfies every assertion about what is in it. Named
  // rather than counted, so the read that goes missing is the one printed.
  assert.deepEqual(READS.map(([where]) => where).sort(), [
    "app/dashboard/page.tsx",
    "app/deepdive/page.tsx",
    "app/knowledge/page.tsx",
    "app/loading-wrapper.tsx",
    "app/podcast/page.tsx",
    "app/profile/page.tsx",
    "app/quiz/page.tsx",
    "app/review/page.tsx",
    "app/signed-in-home.tsx",
    "app/voice-tutor/page.tsx",
    "app/weak-spots/page.tsx",
    // Not a screen: the read that lists what a student owns on the way to
    // deleting one of them. Already paged, and here because the rule is about
    // the read rather than about who does it.
    "lib/pack-delete.ts",
  ], "a library read appeared, moved, or stopped being recognised as one");
});

test("every one of them is paged", () => {
  const unpaged = READS.filter(([, paged]) => !paged).map(([where]) => where);
  assert.deepEqual(unpaged, [],
    "PostgREST stops at 1000 rows and says nothing, so an unpaged library read is a prefix — and every number this app shows a student is a reduction over that prefix");
});

test("what counts as a whole library, and what bounds itself", () => {
  // The classifier in isolation, so a rule that stopped discriminating fails
  // here by naming the shape rather than up there by naming a file.
  const q = (tail: string) => `.from("packs")${tail}`;

  // The eleven screens, in the two spellings they are written in.
  assert.ok(wholeLibrary(q('.select("id, title").eq("user_id", uid)')));
  assert.ok(wholeLibrary(q('.select(`id, title, ${column}`)\n  .eq("user_id", userId)\n  .order("created_at", { ascending: false })')));

  // A pack named by id, which is every study screen: its length is one.
  assert.equal(wholeLibrary(q('.select("id, title").eq("id", packId).single()')), false);
  // A chunk of ids the caller is holding — already bounded, and already paged
  // by `fetchAllIn` besides.
  assert.equal(wholeLibrary(q('.select("id, title").in("id", chunk)')), false);
  // A count written in the source rather than one that depends on the account.
  assert.equal(wholeLibrary(q('.select("id").eq("user_id", uid).limit(3)')), false);
  // And a write, which hands back what it just wrote.
  assert.equal(wholeLibrary(q('.insert({ user_id: uid }).select("id").eq("user_id", uid)')), false);
  // A read of somebody else's shared pack is scoped by the share, not by a
  // student's own library, so `user_id` is what makes this rule apply at all.
  assert.equal(wholeLibrary(q('.select("id, title").eq("share_id", shareId)')), false);
});

test("a read is seen through the two callbacks the pickers wrap it in", () => {
  // /quiz, /knowledge, /podcast and /deepdive all page inside the wrapper that
  // asks for a card count as a column, which puts `.from("packs")` two arrow
  // functions below the helper's name. A span that stopped covering it would
  // report four screens as unpaged on the day they are not.
  const wrapped = [
    'const { rows, complete } = await readCounted((column) =>',
    '  fetchAllRows<Pack>(() =>',
    '    supabase.from("packs").select(`id, ${column}`).eq("user_id", uid), "id",',
    '  )',
    ');',
  ].join("\n");
  assert.deepEqual(libraryReads([["fixture.ts", wrapped]], true), [["fixture.ts:3", true]]);

  // And the control: the same read with the helper taken off it.
  const bare = 'const { data } = await supabase.from("packs").select("id").eq("user_id", uid);';
  assert.deepEqual(libraryReads([["fixture.ts", bare]], true), [["fixture.ts:1", false]]);

  // A paged read of another table does not cover a bare one beside it. The
  // spans are argument lists, not a flag set once per file — before the reads
  // below were paged, five of the eleven sat in a `Promise.all` next to a
  // `fetchAllRows`, and a file-level check would have called them all paged.
  const neighbours = [
    'const [packsRes, progressRes] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("user_id", uid),',
    '  fetchAllRows<Row>(() => supabase.from("card_progress").select("id").eq("user_id", uid), "id"),',
    ']);',
  ].join("\n");
  assert.deepEqual(libraryReads([["fixture.ts", neighbours]], true), [["fixture.ts:2", false]]);

  // A chain is followed past the call that ends the line it starts on, because
  // the filter that decides what a read is can be four lines below `.from(…)`.
  const split = 'supabase\n  .from("packs")\n  .select("id, title")\n  .eq("user_id", uid)\n  .order("created_at");';
  assert.deepEqual(libraryReads([["fixture.ts", split]], true), [["fixture.ts:2", false]]);

  // But not past the end of its own expression. A `Promise.all` puts unrelated
  // reads one comma apart, and a walker that stepped over the comma would let
  // the next element lend this one an `.eq("user_id")` it does not have…
  const lends = [
    'const [a, b] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("share_id", s),',
    '  supabase.from("card_progress").select("card_index").eq("user_id", uid),',
    ']);',
  ].join("\n");
  assert.deepEqual(libraryReads([["fixture.ts", lends]]), []);

  // …or, the other way round, lend it a `.single()` that would exempt a read
  // which really is one. Both directions are silent: one reports a screen that
  // does not exist, the other stops reporting one that does.
  const exempts = [
    'const [a, b] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("user_id", uid),',
    '  supabase.from("profiles").select("plan").eq("user_id", uid).single(),',
    ']);',
  ].join("\n");
  assert.deepEqual(libraryReads([["fixture.ts", exempts]], true), [["fixture.ts:2", false]]);

  // Prose is not a read. Half the docblocks in this suite name the table.
  assert.deepEqual(libraryReads([["fixture.ts", '// .from("packs").select("id").eq("user_id", uid)']]), []);
});
