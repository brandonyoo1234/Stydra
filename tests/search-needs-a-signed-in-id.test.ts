/**
 * A search may not be built from an identity the screen has not resolved.
 *
 * /friends looked people up with `.neq("user_id", userId)` — "everyone except
 * me" — where `userId` is the page's own `string | null`, null until the
 * session read lands and null for good if it fails. A PostgREST filter value is
 * text on a URL, so a null neither throws nor stops anything: supabase-js sends
 * `user_id=neq.null`, PostgREST reads the unquoted `null` as SQL NULL, and
 * `user_id <> NULL` is NULL for every row alive. HTTP 200, zero rows, and the
 * panel says "No one found with that username." about every student on Stydra
 * — a sentence about who exists, from a query that excluded everybody.
 *
 * The rule is taken from the filter and not from that one null. Anything that
 * is not a user id is refused before a request goes out, whatever it is — a
 * bare `!= null` would have let `""` through, and `""` on the wire is
 * `user_id=neq.`, which is `user_id <> ''`, true for every row: the same
 * unanswered question with the opposite wrong answer. What is refused is
 * refused OUT LOUD, as a failure, because "we could not ask" and "nobody has
 * that name" are different facts and only one of them is known.
 *
 * The other direction is a rule too. An uppercase uuid is a real id — Postgres
 * accepts either case — so a check tightened until it only takes lowercase
 * locks a signed-in student out of the search for nothing. The corpus carries
 * both, and the guards below insist both are reached.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { planUserSearch } from "../lib/user-search";
import { blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

const HEX = "0123456789abcdef";

/** A well-formed lowercase uuid, the shape Postgres stores. */
function uuid(r: () => number): string {
  const hex = (n: number) => Array.from({ length: n }, () => HEX[Math.floor(r() * 16)]).join("");
  return `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
}

type Family =
  | "lower" | "upper" | "mixed"           // real ids, all three acceptable
  | "null" | "undefined" | "empty" | "blank"
  | "nullWord" | "undefinedWord"          // the literal text a null becomes on the URL
  | "short" | "long" | "braced" | "padded" | "word" | "sqlish"
  | "number" | "object" | "array" | "boolean";

/** Families that ARE a user id. Everything else must never reach a query. */
const REAL: Family[] = ["lower", "upper", "mixed"];

function identity(r: () => number, family: Family): unknown {
  const u = uuid(r);
  switch (family) {
    case "lower": return u;
    case "upper": return u.toUpperCase();
    case "mixed": return [...u].map((c, i) => (i % 3 === 0 ? c.toUpperCase() : c)).join("");
    case "null": return null;
    case "undefined": return undefined;
    case "empty": return "";
    case "blank": return "   ";
    case "nullWord": return "null";
    case "undefinedWord": return "undefined";
    case "short": return u.slice(0, u.length - 1);
    case "long": return `${u}${HEX[Math.floor(r() * 16)]}`;
    case "braced": return `{${u}}`;
    case "padded": return ` ${u} `;
    case "word": return "not-a-uuid";
    case "sqlish": return `${u},${uuid(r)}`;
    case "number": return 12345;
    case "object": return { id: u };
    case "array": return [u];
    case "boolean": return false;
  }
}

const FAMILIES: Family[] = [
  "lower", "upper", "mixed", "null", "undefined", "empty", "blank", "nullWord",
  "undefinedWord", "short", "long", "braced", "padded", "word", "sqlish",
  "number", "object", "array", "boolean",
];

const QUERIES = [
  "sam", "samuel", "Sam", "SAM", "jo_e", "jo e", "zed", "élan", "日本",
  "a".repeat(30), "%", "_", "o'brien", "", "   ", "\t\n", " sam ", "  élan\t",
];

type Case = { family: Family; id: unknown; typed: string };

function corpus(): Case[] {
  const r = rng(20260818);
  const cases: Case[] = [];
  // Every family against every query, so no shape is reached only by chance.
  for (const family of FAMILIES) {
    for (const typed of QUERIES) cases.push({ family, id: identity(r, family), typed });
  }
  // Plus a random tail, so the rule is not read off a fixed grid.
  for (let i = 0; i < 240; i++) {
    const family = FAMILIES[Math.floor(r() * FAMILIES.length)];
    const typed = QUERIES[Math.floor(r() * QUERIES.length)] + (r() < 0.3 ? "  " : "");
    cases.push({ family, id: identity(r, family), typed });
  }
  return cases;
}

const CASES = corpus();

/** The rule, stated once, declaratively, and compared against the module. */
function expected(c: Case): "nothing" | "unknown" | "search" {
  if (c.typed.trim() === "") return "nothing";
  return REAL.includes(c.family) ? "search" : "unknown";
}

test("the generated cases reach every identity shape the rule turns on", () => {
  const by = (f: (c: Case) => boolean) => CASES.filter(f).length;
  for (const family of FAMILIES) {
    assert.ok(by((c) => c.family === family) >= 10, `family ${family} barely appears`);
    assert.ok(
      by((c) => c.family === family && c.typed.trim() !== "") >= 8,
      `family ${family} is never asked a real question, so its refusal is never tested`,
    );
  }
  const kinds = new Set(CASES.map((c) => expected(c)));
  assert.deepEqual([...kinds].sort(), ["nothing", "search", "unknown"]);
  assert.ok(by((c) => expected(c) === "search") >= 40, "too few searches ever run");
  assert.ok(by((c) => expected(c) === "unknown") >= 100, "too few identities are refused");
  assert.ok(by((c) => expected(c) === "nothing") >= 40, "the empty box is barely exercised");
  // The two shapes with the sharpest edges: an id that is really an id but not
  // lowercase, and the exact text a null turned into on the wire.
  assert.ok(by((c) => c.family === "upper" || c.family === "mixed") >= 20, "no cased ids");
  assert.ok(by((c) => c.family === "nullWord" && c.typed.trim() !== "") >= 8, "no literal 'null' id");
  assert.ok(by((c) => c.family === "empty" && c.typed.trim() !== "") >= 8, "no empty-string id");
  // A padded id looks right to a human and is a different string on a URL.
  assert.ok(by((c) => c.family === "padded" && c.typed.trim() !== "") >= 8, "no padded id");
});

test("a plan is exactly what the rule says it is, for every case", () => {
  for (const c of CASES) {
    const plan = planUserSearch(c.id, c.typed);
    assert.equal(
      plan.kind,
      expected(c),
      `planUserSearch(${JSON.stringify(c.id)}, ${JSON.stringify(c.typed)}) is ${plan.kind}`,
    );
  }
});

test("an identity the screen has not resolved never becomes a query", () => {
  const refused = CASES.filter((c) => !REAL.includes(c.family) && c.typed.trim() !== "");
  assert.ok(refused.length >= 100);
  for (const c of refused) {
    const plan = planUserSearch(c.id, c.typed);
    assert.equal(plan.kind, "unknown", `${JSON.stringify(c.id)} was allowed to build a filter`);
    // Not merely wrong-valued: absent. There is nothing here to interpolate.
    assert.ok(!("excludeUserId" in plan), `${JSON.stringify(c.id)} still carries an id to filter on`);
  }
});

test("a real id is handed on exactly as it was given, whatever case it is in", () => {
  const real = CASES.filter((c) => REAL.includes(c.family) && c.typed.trim() !== "");
  assert.ok(real.length >= 40);
  const cased = real.filter((c) => c.family !== "lower");
  assert.ok(cased.length >= 25, "an uppercase id is a real id and has to be tried");
  for (const c of real) {
    const plan = planUserSearch(c.id, c.typed);
    assert.equal(plan.kind, "search");
    if (plan.kind !== "search") continue;
    // A filter value is text. Re-casing or trimming it here quietly excludes a
    // different row than the one signed in.
    assert.equal(plan.excludeUserId, c.id);
  }
});

test("an empty box is not a question, whoever is asking", () => {
  const blank = CASES.filter((c) => c.typed.trim() === "");
  assert.ok(blank.length >= 40);
  assert.ok(new Set(blank.map((c) => c.family)).size >= 10, "only one kind of asker types nothing");
  for (const c of blank) {
    const plan = planUserSearch(c.id, c.typed);
    assert.equal(plan.kind, "nothing", "an empty box produced something to say");
    assert.ok(!("term" in plan) && !("excludeUserId" in plan));
  }
});

test("the term a plan carries is the trimmed box, never the raw one", () => {
  const asked = CASES.filter((c) => c.typed.trim() !== "");
  const padded = asked.filter((c) => c.typed !== c.typed.trim());
  assert.ok(padded.length >= 40, "no padded queries, so trimming is never observed");
  for (const c of asked) {
    const plan = planUserSearch(c.id, c.typed);
    assert.notEqual(plan.kind, "nothing");
    if (plan.kind === "nothing") continue;
    assert.equal(plan.term, c.typed.trim());
    assert.notEqual(plan.term, "");
  }
});

test("padding the box does not change the plan; padding the id does", () => {
  const r = rng(1);
  let ids = 0;
  for (let i = 0; i < 60; i++) {
    const id = uuid(r);
    const typed = QUERIES[i % QUERIES.length];
    if (typed.trim() === "") continue;
    ids++;
    assert.deepEqual(planUserSearch(id, `  ${typed}  `), planUserSearch(id, typed));
    // The same characters, one space apart, and one of them is not an id.
    assert.equal(planUserSearch(` ${id}`, typed).kind, "unknown");
    assert.equal(planUserSearch(id, typed).kind, "search");
  }
  assert.ok(ids >= 40);
});

test("/friends builds its people search from the plan, not from page state", () => {
  const page = withoutComments(src("app/friends/page.tsx"));
  const at = page.indexOf("async function runSearchUsers()");
  assert.ok(at > 0, "runSearchUsers is gone or renamed");
  const body = page.slice(at, blockEnd(page, page.indexOf("{", at)));

  assert.match(body, /const plan = planUserSearch\(userId, searchQuery\);/,
    "the search no longer asks whether it knows who is asking");
  // The read is `searchProfiles` in lib/profile.ts, so the filter is built
  // there, from its third argument — and that argument has to be the id the
  // plan vouched for.
  assert.match(body, /searchProfiles<\w+>\(supabase, containsPattern\(query\), plan\.excludeUserId\)/,
    "the filter is not built from the id the plan vouched for");
  const lib = withoutComments(src("lib/profile.ts"));
  const search = lib.indexOf("export async function searchProfiles");
  assert.ok(search > 0, "searchProfiles is gone or renamed");
  assert.match(lib.slice(search, lib.indexOf("\n}\n", search)),
    /\.neq\("user_id", excludeUserId\)/,
    "searchProfiles no longer excludes the id it was handed");
  // The whole point: the nullable state must not reach the wire.
  assert.doesNotMatch(body, /\.(?:eq|neq|in|or)\([^)]*\buserId\b/,
    "page state reaches a PostgREST filter in the search again");
  assert.doesNotMatch(body, /searchProfiles(?:<\w+>)?\((?:[^()]|\([^()]*\))*\buserId\b/,
    "page state is handed to the search read again");
  // And it must not reach it having only been checked for truthiness, which is
  // what `""` and `"null"` walk straight through.
  assert.doesNotMatch(body, /if \(!userId\) return;/,
    "the search is back to a truthiness check, which passes '' and 'null'");

  // Refused out loud. A silent return is a button that does nothing, and
  // `failed: false` is the "no one found" sentence this unit exists to stop.
  const unknown = body.indexOf('if (plan.kind === "unknown")');
  assert.ok(unknown > 0, "the search does not handle not knowing who is asking");
  const arm = body.slice(unknown, blockEnd(body, body.indexOf("{", unknown)));
  assert.match(arm, /setSearchAnswer\(\{ query, failed: true, rows: \[\] \}\)/,
    "not knowing who is asking is reported as a finding rather than a failure");
  // Reached, not merely present. A `return` above the write leaves the arm a
  // silent no-op, which is a Search button that does nothing when pressed —
  // the same dead end as the wrong sentence, with nothing on screen to read.
  const wrote = arm.indexOf("setSearchAnswer(");
  const leaves = arm.indexOf("return;");
  assert.ok(
    wrote > 0 && (leaves === -1 || leaves > wrote),
    "the search gives up without saying anything, so pressing Search does nothing at all",
  );
  assert.ok(
    body.indexOf("setSearching(true)") > unknown,
    "the refusal happens after the search has already been announced as running",
  );
});

test("no filter anywhere on /friends is built from an unvouched-for identity", () => {
  const page = withoutComments(src("app/friends/page.tsx"));
  // Every handler that puts `userId` into a filter has to have established it
  // first — through the plan, or through eitherSide, which refuses a non-uuid.
  const handlers = [...page.matchAll(/async function (\w+)\(/g)];
  assert.ok(handlers.length >= 4, `only ${handlers.length} handlers found, the scan is not looking`);
  let checked = 0;
  for (const h of handlers) {
    const body = page.slice(h.index, blockEnd(page, page.indexOf("{", h.index)));
    const filters = [...body.matchAll(/\.(?:eq|neq|in|or)\([^)]*\buserId\b/g)];
    if (filters.length === 0) continue;
    checked++;
    assert.match(
      body,
      /planUserSearch\(|eitherSide\(|if \(!userId\) return;/,
      `${h[1]} filters on userId without establishing it first`,
    );
  }
  assert.ok(checked >= 2, `only ${checked} handlers filter on userId, the scan found nothing to check`);
});
