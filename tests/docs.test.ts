/**
 * The documents that are instructions, held to the tree they describe.
 *
 * Two of the markdown files at the root of this repo are not prose about the
 * project — they are the project's control surface. `AGENTS.md` is loaded ahead
 * of every session and says which four commands gate a change; the whole point
 * of it is that it is obeyed without being re-derived. `HANDOFF-CONVERSION.md`
 * is the list of things only the account owner can do: nine ordered steps, most
 * of them "open the Supabase SQL editor and paste this file".
 *
 * So a wrong number in either one is not a typo, it is a wrong instruction, and
 * it fails in the direction nobody notices. `AGENTS.md` claimed ESLint had a
 * baseline of ten errors long after the baseline became silence — which reads
 * as permission to leave ten real ones behind. It said a key goes in nine
 * dictionaries after Korean made it ten. And the handoff's `?lang=` list, the
 * one a reader copies into a bio link, named nine of the ten locales: Korean
 * shipped, and the only document that tells anyone the feature exists never
 * mentioned it, so the one audience it was added for could not be sent to it.
 *
 * What is checkable is checked here. Three kinds:
 *
 *   1. Every path a document names resolves — including `file.ts:60`, which is
 *      a claim about a line and not just a file.
 *   2. Every migration in `db/` is accounted for in the handoff. This is the
 *      one with teeth: a migration nobody writes into that table is a migration
 *      nobody runs, and the feature it belongs to silently doesn't work against
 *      a database that never grew the column.
 *   3. The counts. `LOCALES` decides how many languages there are and `en.ts`
 *      decides how many keys, so both documents are read against those rather
 *      than against a number typed a month ago.
 *
 * Deliberately not swept: the changelog's own "all nine languages" phrasings.
 * That section is a record of what each fix touched when it landed, and eight
 * of those fixes shipped before Korean existed. Rewriting them to say ten would
 * make the document wrong in a way that is much harder to see than a stale
 * count — so the present-tense claims carry the count and the history doesn't.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "../lib/i18n/config";

const ROOT = join(import.meta.dirname, "..");

/** Every markdown file at the root, as `[name, text]`. A new one is covered by being new. */
function docs(): [string, string][] {
  return readdirSync(ROOT)
    .filter((f) => f.endsWith(".md"))
    .map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as [string, string]);
}

/**
 * The file paths a document points at, as `[path, line | null]`.
 *
 * Two spellings, because the documents use both: a markdown link, and a
 * backticked path in the middle of a sentence. The backticked form needs an
 * extension *and* a slash to count — `route.ts` and `en.ts` are named bare
 * dozens of times to mean "the one being discussed", and resolving those
 * against the repo root would be inventing a claim the sentence never made.
 */
function pathsNamedIn(doc: string): [string, number | null][] {
  const raw = new Set<string>();
  for (const m of doc.matchAll(/\]\(([^)\s]+)\)/g)) raw.add(m[1]);
  for (const m of doc.matchAll(/`([A-Za-z0-9_./[\]-]+\.(?:ts|tsx|sql|json|js|css|md)(?::\d+)?)`/g)) {
    if (m[1].includes("/")) raw.add(m[1]);
  }
  const out: [string, number | null][] = [];
  for (const target of raw) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const at = target.match(/^(.*?):(\d+)$/);
    out.push(at ? [at[1], Number(at[2])] : [target, null]);
  }
  return out;
}

test("every path a document names is a path that exists", () => {
  const broken: string[] = [];
  let checked = 0;
  for (const [name, text] of docs()) {
    for (const [rel, line] of pathsNamedIn(text)) {
      checked++;
      const full = join(ROOT, rel);
      if (!existsSync(full)) {
        broken.push(`${name}: ${rel} — no such file`);
        continue;
      }
      if (line === null) continue;
      // `lib/reminders.ts:17` is a claim about a line. A file that has since
      // been cut shorter than the line named is the same broken pointer as a
      // missing file, and reads as a working link right up to the click.
      //
      // The trailing newline comes off first. Splitting a file that ends in one
      // yields an empty last element, which would make the count one too high
      // and wave through exactly the off-by-one this is here to catch: the line
      // just past the end, which is what a link to a since-shortened file
      // usually points at.
      const lines = readFileSync(full, "utf8").replace(/\n$/, "").split("\n").length;
      if (line > lines) broken.push(`${name}: ${rel}:${line} — the file has ${lines} lines`);
    }
  }
  assert.deepEqual(broken, []);
  // A run that resolves nothing has a broken extractor, not a clean tree.
  assert.ok(checked >= 20, `only ${checked} paths were checked`);
});

test("every migration in db/ is accounted for in the handoff", () => {
  // The handoff is the only place that says what to run and in what order.
  // A .sql file that lands without a line here is one the owner never sees,
  // and the code that needs its column fails against a database that never
  // got it — as a 42703 on a screen, weeks later, with nothing connecting the
  // two. Named anywhere in the file counts: the nine steps, or the paragraph
  // under them that says which ones predate this branch and are already live.
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const unmentioned = readdirSync(join(ROOT, "db"))
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => !handoff.includes(`db/${f}`));
  assert.deepEqual(unmentioned, [], "migrations nobody is told to run");
});

test("the language codes a reader is told to use are the ones the app accepts", () => {
  // This list is the feature's whole interface — `?lang=ko` works whether or
  // not anything says so, and nothing else in the product tells a reader the
  // codes. A locale missing here is a locale nobody can be sent to.
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const listed = handoff.match(/^Codes: `([a-z ]+)`\.$/m);
  assert.ok(listed, "the ?lang= section stopped listing its codes");
  assert.deepEqual([...listed[1].split(" ")].sort(), [...LOCALES].sort());
});

/** Enough of them for a count of languages; a doc that needs more can say the numeral. */
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

test("the counts the documents state are the counts the code has", () => {
  const agents = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const word = WORDS[LOCALES.length];

  // Three present-tense claims, one per place a reader forms the belief:
  // the rule an agent follows when adding a key, the summary of what shipped,
  // and the heading of the section about translations.
  assert.match(agents, new RegExp(`adding it to all ${word}\\.`), "AGENTS.md miscounts the locales");
  assert.match(handoff, new RegExp(`\\*\\*${word[0].toUpperCase()}${word.slice(1)} languages, complete\\*\\*`));
  assert.match(handoff, new RegExp(`^## Translations — all ${LOCALES.length} locales complete$`, "m"));
});

test("the key-parity number the handoff quotes is the number of keys", async () => {
  // `Dictionary = typeof en` makes a *missing* key a type error, so the count
  // is not load-bearing — but it is the one piece of evidence the document
  // offers that the other nine are complete, and a number that drifts is worse
  // than no number, because it reads as having been measured.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  const leaves = (o: object): number =>
    Object.values(o).reduce<number>((n, v) => n + (typeof v === "object" && v !== null ? leaves(v) : 1), 0);
  const total = leaves(en);
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const quoted = total.toLocaleString("en-US");
  assert.match(handoff, new RegExp(`confirms ${quoted}/${quoted} keys`), `en.ts has ${total} keys`);
});

test("the checks AGENTS.md names are the checks that exist", () => {
  // The four commands are the contract this file is read for. `npm test` has
  // to be a script that exists, and the eslint sweep has to name every
  // directory holding source — a directory left off the line is a directory
  // whose lint failures nobody is told to look at.
  const agents = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.scripts?.test, "package.json has no test script");
  assert.ok(pkg.scripts?.build, "package.json has no build script");

  const sweep = agents.match(/^npx eslint ([a-z ]+)$/m);
  assert.ok(sweep, "AGENTS.md stopped naming the eslint sweep");
  const swept = sweep[1].trim().split(" ");
  const sourceDirs = readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
    .map((e) => e.name)
    .filter((d) => readdirSync(join(ROOT, d), { recursive: true }).some(
      (f) => typeof f === "string" && (f.endsWith(".ts") || f.endsWith(".tsx")) &&
        statSync(join(ROOT, d, f)).isFile(),
    ));
  assert.deepEqual(sourceDirs.filter((d) => !swept.includes(d)), [], "directories of source the lint line skips");
});
