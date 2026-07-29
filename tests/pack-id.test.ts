/**
 * A pack id arrives as a path segment, which is a string, and every use of it
 * is an integer. That conversion had four answers living in the codebase at
 * once: `Number()` in the two API routes, `parseInt()` on the pack screen's
 * writes, the raw string on its reads, and `Number(id) || 0` in its mock
 * branch. `parseInt("1e3")` is 1 and `Number("1e3")` is 1000, so the screen
 * could be pointed at one pack and made to write to another.
 *
 * It also got the *sentence* wrong. Postgres refuses `'undefined'::int` with
 * 22P02, which is not PGRST116, so `isReadFailure` blamed us: a student who
 * followed a link built from an undefined id — any of the eighteen places that
 * write `/pack/${…}` can produce one — was shown "something went wrong" and a
 * Retry button, over a URL where retrying fails identically every time. The
 * true answer, `pack.packNotFound`, already existed in all nine languages and
 * was unreachable.
 *
 * There was a fifth answer, found later and further away: /voice-tutor takes a
 * pack id out of the *query* string rather than the path — `?pack=` — and used
 * a bare `Number()` for it. Same question, same one home, so the census below
 * covers both shapes.
 *
 * So this file checks two things: that the conversion has one home, and that
 * both screens refuse a segment that isn't an id instead of asking the database
 * about it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { packIdFrom } from "../lib/pack-id";

const HOME = "lib/pack-id.ts";
/** The screens and routes keyed on a `[id]` path segment that is a pack id. */
const KEYED = [
  "app/pack/[id]/page.tsx",
  "app/quiz/[id]/page.tsx",
  "app/api/pack/[id]/route.ts",
  "app/api/pack/[id]/members/route.ts",
];
/** And the screen that is handed one in the query string instead. */
const FROM_QUERY = ["app/voice-tutor/page.tsx"];

test("a path segment becomes a pack id, or it doesn't", () => {
  assert.equal(packIdFrom("12"), 12);
  assert.equal(packIdFrom("012"), 12, "a leading zero is still twelve");
  assert.equal(packIdFrom(" 12 "), 12, "so is the same number with spaces");
  // The four that told parseInt and Number apart, which is the whole point.
  assert.equal(packIdFrom("12abc"), null, "parseInt says 12");
  assert.equal(packIdFrom("1e3"), 1000, "parseInt says 1");
  assert.equal(packIdFrom("12.9"), null, "parseInt says 12");
  assert.equal(packIdFrom("undefined"), null, "parseInt says NaN, and NaN serialises to null");
  // Nothing is not a pack, and neither is a row that cannot exist.
  for (const raw of ["", " ", "abc", "0", "-1", "-12", "NaN", "Infinity", "1/2", "9007199254740993"]) {
    assert.equal(packIdFrom(raw), null, `${JSON.stringify(raw)} is not a pack id`);
  }
});

test("the conversion has one home", () => {
  const offenders: string[] = [];
  for (const [file, source] of sources()) {
    if (file === HOME) continue;
    const code = withoutComments(source);
    // A second copy of the rule, rather than a second call to it.
    if (/function packIdFrom/.test(code)) offenders.push(`${file}: defines it again`);
    // The one it was written to replace. Named exactly, not by shape: `raw` is
    // an ordinary variable name and lib/daily.ts reads a stored counter with
    // parseInt perfectly legitimately. What is never right is parsing the thing
    // a route already handed you.
    if (/parseInt\(\s*(id|packId)\s*[,)]/.test(code)) offenders.push(`${file}: parseInt on a path id`);
    // The same rule for the other shape a pack id arrives in. `Number()` is
    // what `packIdFrom` uses *and* rejects the result of: NaN is not a pack,
    // and neither is 1.5 or 0, all three of which `Number()` hands straight to
    // a `.find()` that then quietly matches nothing.
    if (/Number\(\s*(url)?[Pp]ackId\b/.test(code)) offenders.push(`${file}: Number() on a pack id`);
    if (/Number\(\s*searchParams\.get\("pack"\)/.test(code)) offenders.push(`${file}: Number() on ?pack=`);
  }
  assert.deepEqual(offenders, []);
});

test("every screen keyed on a pack id asks for one", () => {
  for (const file of KEYED) {
    const code = withoutComments(src(file));
    assert.match(code, /packIdFrom\(/, `${file}: converts its own segment`);
    assert.match(code, /from "@\/lib\/pack-id"/, `${file}: from the one place that decides it`);
  }
});

test("and so does the screen that reads its id out of the query string", () => {
  for (const file of FROM_QUERY) {
    const code = withoutComments(src(file));
    assert.match(code, /packIdFrom\(searchParams\.get\("pack"\)/, `${file}: converts it once`);
    assert.match(code, /from "@\/lib\/pack-id"/, `${file}: from the one place that decides it`);
  }
});

test("and refuses a segment that isn't one, before asking the database", () => {
  // The bug this file is named after: without the guard the raw string reaches
  // PostgREST, comes back 22P02, and `isReadFailure` reports our outage.
  for (const file of ["app/pack/[id]/page.tsx", "app/quiz/[id]/page.tsx"]) {
    const code = withoutComments(src(file));
    assert.match(code, /if \(packId === null\) \{\s*setLoading\(false\);\s*return;\s*\}/, file);
    // The refusal has to come first. A guard below the read is not a guard.
    assert.ok(
      code.indexOf("packId === null") < code.indexOf('.from("packs")'),
      `${file}: guards before it reads`,
    );
  }
});

test("nothing reads or writes a pack by the raw path segment", () => {
  // `id` is the string. Reads take the parsed `packId`; writes take `pack.id`,
  // the primary key of the row that was actually read — which is stronger than
  // parsing twice and hoping the two agree.
  for (const file of ["app/pack/[id]/page.tsx", "app/quiz/[id]/page.tsx"]) {
    const code = withoutComments(src(file));
    assert.doesNotMatch(code, /\.eq\("(id|pack_id)", id\)/, `${file}: filters on the string`);
  }
});

test("the pack screen's writes address the row it read", () => {
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  // Each of these used to take its own re-parse of the URL.
  for (const call of [
    /saveCardRating\(supabase, \{\s*userId, packId: pack\.id,/,
    /saveExamDate\(supabase, userId, pack\.id,/,
    /replaceInvite\(supabase, pack\.id, userId\)/,
    /revokeInvites\(supabase, pack\.id, userId\)/,
    /\.eq\("id", pack\.id\)/,
  ]) {
    assert.match(code, call, String(call));
  }
  // And every one of them is behind a `pack` that loaded, because `pack.id` is
  // only a fact once there is a pack.
  for (const fn of [
    "rateCard", "saveExamDateHere", "generateInviteLink",
    "revokeInviteLink", "removeMember", "leavePack", "deleteThisPack",
  ]) {
    const at = code.indexOf(`async function ${fn}(`);
    assert.notEqual(at, -1, `${fn} exists`);
    assert.match(code.slice(at, at + 400), /!pack\b/, `${fn}: guards on a loaded pack`);
  }
});
