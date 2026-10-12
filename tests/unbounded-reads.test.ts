/**
 * A read that grows with an account is paged, or it is a prefix.
 *
 * PostgREST caps a select at 1000 rows and returns no error saying so. That is
 * not a failure any caller can see: `data` is an array, `error` is null, and
 * the thousandth row is followed by nothing. Every number derived from such a
 * read is then computed over a slice, and the account it is wrong for is the
 * oldest and heaviest one — which is to say the paying one.
 *
 * The shape that can happen to is narrow and worth naming: a select filtered to
 * one container and nothing else. `packs` where `user_id` is mine, `deepdives`
 * where `user_id` is mine, `pack_members` where `pack_id` is this pack. The
 * length of the answer is a fact about how much is in that container, and the
 * containers in this app only grow.
 *
 * A read that states its own length cannot be shortened without somebody
 * noticing, and there are five ways to state it: `head: true` returns no rows
 * at all; `.limit(…)`, `.single()` and `.maybeSingle()` name a number; `.in(col,
 * …)` is bounded by the list the caller is already holding; a second equality
 * names a container inside a container — the cards in one pack, the sessions on
 * one day — and a unique index declared in `db/` makes one equality mean one
 * row.
 *
 * Everything else pages. tests/paged.test.ts pins how `fetchAllRows` pages and
 * tests/failed-read-study.test.ts pins that each screen tells the student when
 * a read came back short; what is here is the rule about which reads need it,
 * derived from the tree and from the schema rather than listed, so the next one
 * is caught the day it is written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { blockEnd, closeParen, skipString, src, sources, typeArgsEnd } from "./source-scan";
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
 * chain and the comma after `)` in a `Promise.all` ends it. Type arguments are
 * stepped over the same way, because `.single<{ pack_id: number }>()` is a bound
 * and a walk that stopped at the `<` would not see the `.single` in front of it.
 */
function chainEnd(code: string, at: number): number {
  let i = at;
  while (i < code.length) {
    if (code[i] === "(") { i = closeParen(code, i); continue; }
    if (code[i] === "<") { i = typeArgsEnd(code, i); continue; }
    if (/[\s.\w$]/.test(code[i])) { i++; continue; }
    break;
  }
  return i;
}

/** The columns a chain pins with `.eq("col", …)`. */
function equalities(chain: string): string[] {
  return [...chain.matchAll(/\.eq\(\s*"(\w+)"/g)].map((m) => m[1]);
}

/**
 * The unique indexes the schema files declare, as table → column sets.
 *
 * Read out of `db/` rather than written down here, because this is the one
 * bound that is a fact about the database instead of about the query.
 * `readProfile` asks for every row with a given `user_id` on purpose — a
 * duplicate row is the failure it exists to survive — and what makes that a
 * bounded read rather than an unpaged one is `profiles_user_id_key`. If that
 * index ever leaves `db/`, the read stops being bounded and this guard says so.
 */
function uniqueKeys(): Map<string, string[][]> {
  const keys = new Map<string, string[][]>();
  for (const file of readdirSync(new URL("../db", import.meta.url))) {
    if (!file.endsWith(".sql")) continue;
    const sql = src(`db/${file}`).replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(/create\s+unique\s+index[^;]*?\son\s+(\w+)\s*\(([^)]*)\)/gi)) {
      const cols = m[2].split(",").map((c) => c.trim()).filter(Boolean);
      keys.set(m[1], [...(keys.get(m[1]) ?? []), cols]);
    }
  }
  return keys;
}

/**
 * Is this read one whose length nobody wrote down?
 *
 * Writes are out because `.insert(…).select()` hands back the row it just
 * wrote. Everything else ruled out below is a read that states its own size, in
 * one of the five ways the docblock at the top names.
 */
function unbounded(table: string, chain: string, keys: Map<string, string[][]>): boolean {
  if (!/\.select\(/.test(chain)) return false;
  if (/head:\s*true/.test(chain)) return false;
  if (/\.(insert|update|upsert|delete)\(/.test(chain)) return false;
  // `[<(]` rather than `\(`: `.single<{ pack_id: number }>()` is the same bound
  // with the row type spelled into it, which is how /api/invite/[token] writes
  // it, and a scan for the paren alone reads that read as an unpaged list.
  if (/\.(single|maybeSingle|limit)\s*[<(]/.test(chain)) return false;
  if (/\.in\(/.test(chain)) return false;
  const eqs = equalities(chain);
  if (eqs.length > 1) return false;
  return !(keys.get(table) ?? []).some((key) => key.every((col) => eqs.includes(col)));
}

/**
 * Where a function's body opens, given the end of its parameter list.
 *
 * Not the next `{`: a return type can contain one, and the one that matters
 * does. `readFriendships` is declared `): Promise<{ rows: T[]; complete:
 * boolean; error: unknown }> {`, so a scan for the first brace reads the shape
 * of the return value as the body and finds no paging in it — which reports
 * both friend-list reads, the two this codebase pages most carefully, as
 * unpaged. Angle brackets are counted, and the body is the first brace outside
 * them — as is the `;` that means an overload signature with no body at all,
 * since the one in `{ rows: T[]; complete: boolean }` separates fields.
 */
function bodyStart(code: string, at: number): number {
  let angle = 0;
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "<") angle++;
    else if (c === ">" && code[i - 1] !== "=") angle--;
    else if (angle > 0) continue;
    else if (c === "{") return i;
    else if (c === ";") return -1;
  }
  return -1;
}

/**
 * The names that mean "paged": `lib/paged.ts`'s three, and every function in
 * the tree that hands a read to one of them.
 *
 * Derived rather than listed, because the wrappers are where the reads that
 * most need paging live. `readFriendships` adds the two-sided `or()` filter and
 * pages the result, so both friend-list reads are written with no helper name
 * anywhere near them; the reminders cron wraps `fetchAllPages` to log its own
 * truncation. A guard that knew only the three names would have called four
 * paged reads unpaged, and a guard that cries wolf gets argued down.
 */
function pagingHelpers(files: [string, string][]): Set<string> {
  const names = new Set(["fetchAllRows", "fetchAllIn", "fetchAllPages"]);
  for (const [, source] of files) {
    const code = withoutComments(source);
    for (const m of code.matchAll(/\bfunction\s+([\w$]+)\s*[<(]/g)) {
      const paren = code.indexOf("(", m.index);
      const open = paren < 0 ? -1 : bodyStart(code, closeParen(code, paren));
      if (open >= 0 && /\bfetchAll(?:Rows|In|Pages)\s*[<(]/.test(code.slice(open, blockEnd(code, open)))) {
        names.add(m[1]);
      }
    }
  }
  return names;
}

/**
 * The spans of the paging helpers' argument lists.
 *
 * A read is paged when it is built inside one of them. Nothing shorter works:
 * the four pickers write `readCounted((column) => fetchAllRows(() => supabase
 * .from("packs")…))`, so the helper's name is two callbacks above the read and
 * no amount of looking at the line the read is on will find it.
 */
function pagedSpans(code: string, helpers: Set<string>): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of code.matchAll(new RegExp(`\\b(?:${[...helpers].join("|")})\\s*[<(]`, "g"))) {
    const open = code.indexOf("(", m.index);
    if (open >= 0) spans.push([open, closeParen(code, open)]);
  }
  return spans;
}

/**
 * Every unbounded read in the tree, as [where, whether it pages].
 *
 * `file:line` inside a fixture, where the line is the point; over the tree, the
 * file and the table, because a roster of line numbers goes red on every edit
 * above one of them and a guard that cries wolf gets its expectations pasted
 * over.
 */
function unboundedReads(
  files: [string, string][] = sources(),
  line = false,
  keys: Map<string, string[][]> = uniqueKeys(),
): [string, boolean][] {
  const helpers = pagingHelpers(files);
  const found: [string, boolean][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    const spans = pagedSpans(code, helpers);
    for (const m of code.matchAll(/\.from\(\s*"(\w+)"\s*\)/g)) {
      const chain = code.slice(m.index, chainEnd(code, m.index));
      if (!unbounded(m[1], chain, keys)) continue;
      found.push([
        line ? `${file}:${code.slice(0, m.index).split("\n").length}` : `${file} ${m[1]}`,
        spans.some(([a, b]) => m.index > a && m.index < b),
      ]);
    }
  }
  return found;
}

const READS = unboundedReads();

test("every read whose length is an account's business is one this suite can find", () => {
  // The control on the walk, and the reason the check below is not vacuous: a
  // classifier that quietly stopped recognising these would hand back an empty
  // list, and an empty list satisfies every assertion about what is in it. Named
  // rather than counted, so the read that goes missing is the one printed.
  assert.deepEqual(READS.map(([where]) => where).sort(), [
    // Seven screens read the library directly and four more read it through
    // lib/study-packs.ts, because a library is what this app is about. The rest
    // are the lists that grow beside it: the cards a student has rated, the days
    // they showed up, the people on a shared pack, the friends, the exam dates,
    // the deep dives.
    "app/ai-tutor-chrome.tsx packs",
    // Twice: the rows due today, and — one column, no filter — every student
    // who has ever rated a card at all. The second is what tells the activation
    // nudge who has never started, and a page of it lost is a student mid-course
    // being told their cards are waiting.
    "app/api/cron/reminders/route.ts card_progress",
    "app/api/cron/reminders/route.ts card_progress",
    // Ids and owners, no `flashcards`: which packs each student can still open,
    // which is what stops the email counting rows in a pack they were removed
    // from. Both are whole-table reads on a job that already walks the progress
    // table, and both page for the same reason it does.
    // Every exam date in the system, one column pair, so the subject line can
    // count down to the nearest one. The only read in this job whose truncation
    // costs nothing but a duller sentence — which is exactly why it is the one
    // that must not be allowed to grow into a whole-table read nobody paged.
    "app/api/cron/reminders/route.ts exam_dates",
    "app/api/cron/reminders/route.ts pack_members",
    "app/api/cron/reminders/route.ts packs",
    "app/api/cron/reminders/route.ts profiles",
    "app/api/leaderboard/route.ts friends",
    "app/dashboard/page.tsx card_progress",
    "app/dashboard/page.tsx exam_dates",
    "app/dashboard/page.tsx study_sessions",
    "app/deepdive/page.tsx deepdives",
    "app/deepdive/page.tsx packs",
    "app/friends/page.tsx friends",
    "app/knowledge/page.tsx packs",
    "app/podcast/page.tsx packs",
    "app/profile/page.tsx pack_members",
    "app/profile/page.tsx packs",
    "app/quiz/page.tsx packs",
    "app/review/page.tsx card_progress",
    "app/signed-in-home.tsx card_progress",
    "app/signed-in-home.tsx exam_dates",
    "app/signed-in-home.tsx study_sessions",
    "app/voice-tutor/page.tsx packs",
    // Every rating of the account since the empty list began telling a student
    // who cleared it from one who never had one (lib/weak-spots-empty.ts). With
    // `.eq("ease", "hard")` beside the user this read passed for one that
    // states its own length; it was paged then and is paged now.
    "app/weak-spots/page.tsx card_progress",
    // Not screens: the read that lists what a student owns on the way to
    // deleting one of them, the roster behind a shared pack's member panel, and
    // the sessions the streak is counted from: once for the home, and once for
    // the review's finish, which counts this browser's unsent days in as well.
    "lib/finish-streak.ts study_sessions",
    "lib/pack-delete.ts packs",
    "lib/pack-members.ts pack_members",
    // Every account on a paid plan, so the free plan's day budget can leave
    // their rows out. A truncated list would count a subscriber's packs against
    // the free day, which only closes it sooner; it is paged all the same.
    "lib/rate-limit.ts profiles",
    "lib/streak.ts study_sessions",
    // One row per pack, read so the scheduler can shorten an interval that
    // would otherwise land past the exam. Paged like the rest, but alone among
    // these in not reporting `complete` to its callers: a page it didn't get
    // costs a pack its clamp, which is a longer interval on cards that were in
    // the queue either way — not a count, a queue or a library rendered short.
    // See lib/exam-dates.ts.
    "lib/exam-dates.ts exam_dates",
    // And the library itself, for the four screens that study across packs —
    // the dashboard, the home, /review and /weak-spots each had its own copy of
    // this pair until they were the same read. The joined-pack read beside these
    // two is chunked, so it states its own length and isn't one of these.
    "lib/study-packs.ts pack_members",
    "lib/study-packs.ts packs",
  ].sort(), "an unbounded read appeared, moved, or stopped being recognised as one");
});

test("every one of them is paged", () => {
  const unpaged = READS.filter(([, paged]) => !paged).map(([where]) => where);
  assert.deepEqual(unpaged, [],
    "PostgREST stops at 1000 rows and says nothing, so an unpaged read of a container that grows is a prefix — and every number derived from it is a number about a slice");
});

test("what states its own length, and what doesn't", () => {
  // The classifier in isolation, so a rule that stopped discriminating fails
  // here by naming the shape rather than up there by naming a file.
  const keys = new Map([["profiles", [["user_id"]]], ["exam_dates", [["user_id", "pack_id"]]]]);
  const u = (table: string, tail: string) => unbounded(table, `.from("${table}")${tail}`, keys);

  // One container, one filter, no bound: the shape the cap can shorten.
  assert.ok(u("packs", '.select("id, title").eq("user_id", uid)'));
  assert.ok(u("pack_members", '.select("user_id").eq("pack_id", packId)'));
  assert.ok(u("packs", '.select(`id, title, ${column}`)\n  .eq("user_id", userId)\n  .order("created_at", { ascending: false })'));
  // And with no filter at all — the friend lists, whose filter is added inside
  // the helper that pages them.
  assert.ok(u("friends", '.select("id, user_id, friend_id, status")'));

  // A count, which returns no rows there to be capped.
  assert.equal(u("api_usage", '.select("id", { count: "exact", head: true }).eq("user_id", uid)'), false);
  // A number written in the source rather than one that depends on the account.
  assert.equal(u("packs", '.select("id").eq("user_id", uid).limit(3)'), false);
  assert.equal(u("packs", '.select("id, title").eq("id", packId).single()'), false);
  // The same bound with the row type spelled into it.
  assert.equal(u("pack_invites", '.select("pack_id").eq("token", t).single<{ pack_id: number }>()'), false);
  // A chunk of ids the caller is holding — already bounded, and already paged
  // by `fetchAllIn` besides.
  assert.equal(u("packs", '.select("id, title").in("id", chunk)'), false);
  // A container inside a container: the cards in one pack, the sessions on one
  // day. Both are bounded by something other than how long an account has run.
  assert.equal(u("card_progress", '.select("card_index").eq("user_id", uid).eq("pack_id", id)'), false);
  // One row, because the schema says the column is unique — and the same read
  // with no such index behind it is an unpaged list again.
  assert.equal(u("profiles", '.select("plan").eq("user_id", uid)'), false);
  assert.equal(unbounded("profiles", '.from("profiles").select("plan").eq("user_id", uid)', new Map()), true);
  // A partial cover of a unique key is not a cover.
  assert.equal(u("exam_dates", '.select("exam_date").eq("user_id", uid)'), true);
  // And a write, which hands back what it just wrote.
  assert.equal(u("packs", '.insert({ user_id: uid }).select("id").eq("user_id", uid)'), false);
});

test("the schema's unique indexes are read out of the schema", () => {
  const keys = uniqueKeys();
  // The one the app leans on hardest: `saveProfile`, `readProfile` and the
  // server's plan check are all written around one row per user existing.
  assert.deepEqual(keys.get("profiles"), [["user_id"]]);
  // And a multi-column one, so a parser that stopped at the first column would
  // start reading partial covers as bounded.
  assert.deepEqual(keys.get("card_progress"), [["user_id", "pack_id", "card_index"]]);
});

test("a read is seen through the callbacks and the wrappers it is written inside", () => {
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
  assert.deepEqual(unboundedReads([["fixture.ts", wrapped]], true), [["fixture.ts:3", true]]);

  // And the control: the same read with the helper taken off it.
  const bare = 'const { data } = await supabase.from("packs").select("id").eq("user_id", uid);';
  assert.deepEqual(unboundedReads([["fixture.ts", bare]], true), [["fixture.ts:1", false]]);

  // A function that hands a read to the helper is a paging helper too, and its
  // name is found in the tree rather than written down here.
  const wrapper = [
    'export async function readFriendships<T>(',
    '  build: () => Q<T>,',
    '  uid: string,',
    '): Promise<{ rows: T[]; complete: boolean; error: unknown }> {',
    '  return fetchAllRows<T>(() => build().or(eitherSide(uid)), "id");',
    '}',
    'export function unrelated({ rows }: { rows: number }) {',
    '  return rows;',
    '}',
  ].join("\n");
  const found = pagingHelpers([["lib/friendship.ts", wrapper]]);
  // The return type is the one this fixture is really about. It contains a
  // brace and a semicolon, and the first version of this scan took the brace
  // for the body and the semicolon for the end of a bodyless signature — either
  // mistake reports the two friend reads, the ones paged most deliberately in
  // the codebase, as unpaged.
  assert.ok(found.has("readFriendships"), "the wrapper pages, so its callers do");
  // The body is read from past the parameter list: a destructured parameter's
  // `{` is not the body, and a walk that started there would read the next
  // function's body as this one's.
  assert.ok(!found.has("unrelated"), "and a function that doesn't page is not a pager");

  // A paged read of another table does not cover a bare one beside it. The
  // spans are argument lists, not a flag set once per file — before these reads
  // were paged, five of the eleven library reads sat in a `Promise.all` next to
  // a `fetchAllRows`, and a file-level check would have called them all paged.
  const neighbours = [
    'const [packsRes, progressRes] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("user_id", uid),',
    '  fetchAllRows<Row>(() => supabase.from("card_progress").select("id").eq("user_id", uid), "id"),',
    ']);',
  ].join("\n");
  assert.deepEqual(unboundedReads([["fixture.ts", neighbours]], true),
    [["fixture.ts:2", false], ["fixture.ts:3", true]]);

  // A chain is followed past the call that ends the line it starts on, because
  // the filter that decides what a read is can be four lines below `.from(…)`.
  const split = 'supabase\n  .from("packs")\n  .select("id, title")\n  .eq("user_id", uid)\n  .order("created_at");';
  assert.deepEqual(unboundedReads([["fixture.ts", split]], true), [["fixture.ts:2", false]]);

  // But not past the end of its own expression. A `Promise.all` puts unrelated
  // reads one comma apart, and a walker that stepped over the comma would let
  // the next element lend this one a `.single()` that exempts it…
  const exempts = [
    'const [a, b] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("user_id", uid),',
    '  supabase.from("profiles").select("plan").eq("user_id", uid).single(),',
    ']);',
  ].join("\n");
  assert.deepEqual(unboundedReads([["fixture.ts", exempts]], true), [["fixture.ts:2", false]]);

  // …or, the other way round, lend it a second equality it does not have. Both
  // reads here are unbounded; the point is that the first one survives, and
  // under a walker that steps over the comma it is the one that disappears.
  const lends = [
    'const [a, b] = await Promise.all([',
    '  supabase.from("packs").select("id").eq("user_id", uid),',
    '  supabase.from("card_progress").select("card_index").eq("pack_id", id),',
    ']);',
  ].join("\n");
  assert.deepEqual(unboundedReads([["fixture.ts", lends]], true),
    [["fixture.ts:2", false], ["fixture.ts:3", false]]);

  // A bound written with the row type spelled into it, seen through the walk
  // rather than only by the classifier: `<` is not a character a chain is built
  // out of, and a walk that stopped there would hand the classifier a chain
  // ending in a bare `.single` and read /api/invite/[token] as an unpaged list.
  const generic = 'await db.from("pack_invites").select("pack_id").eq("token", t)\n  .single<{ pack_id: number }>();';
  assert.deepEqual(unboundedReads([["fixture.ts", generic]], true), []);

  // Prose is not a read. Half the docblocks in this suite name a table.
  assert.deepEqual(unboundedReads([["fixture.ts", '// .from("packs").select("id").eq("user_id", uid)']]), []);
});
