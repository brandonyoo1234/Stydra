/**
 * The documents that are instructions, held to the tree they describe.
 *
 * Two of the markdown files at the root of this repo are not prose about the
 * project — they are the project's control surface. `AGENTS.md` is loaded ahead
 * of every session and says which four commands gate a change; the whole point
 * of it is that it is obeyed without being re-derived. `HANDOFF-CONVERSION.md`
 * is the list of things only the account owner can do, in order, most of them
 * "open the Supabase SQL editor and paste this file".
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
 *      a claim about a line and not just a file. A path git is under
 *      instructions to ignore is excused from existing, because the tree was
 *      never going to hold it and its absence therefore says nothing about the
 *      sentence naming it; it is excused nothing else.
 *   2. Every migration in `db/` is accounted for in the handoff. This is the
 *      one with teeth: a migration nobody writes into that table is a migration
 *      nobody runs, and the feature it belongs to silently doesn't work against
 *      a database that never grew the column.
 *   3. The counts. `LOCALES` decides how many languages there are and `en.ts`
 *      decides how many keys, so both documents are read against those rather
 *      than against a number typed a month ago. And the counts with no source
 *      to be read against — commits, files on the branch, tests in the suite —
 *      are not stated at all, because there is nothing that could keep them
 *      current and every one of them was wrong when this was written.
 *   4. The handoff's own joins: a numbered step and the section that says what
 *      to paste, and a `#link` and the anchor it lands on.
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
import { execFileSync } from "node:child_process";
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

/**
 * What git says about a set of paths.
 *
 * `ignored` is the paths it is under instructions to ignore; `refused` is the
 * paths it would not judge at all, each with the reason it gave. The two are
 * separate because "git says no" and "git will not say" are different answers,
 * and the whole of the defect below was spending one of them as the other.
 */
type IgnoreAnswer = {
  ignored: Set<string>;
  refused: Map<string, string>;
};

/** One `git check-ignore` run: an answer, or a refusal to give one. */
type GitAnswer = { answered: true; ignored: string[] } | { answered: false; reason: string };

/**
 * One `git check-ignore --stdin` run, and which of four things happened.
 *
 * Exit 0 is the matched paths on stdout. Exit 1 is "none of them", which is an
 * answer and the common one. Any other exit is git declining to answer: it
 * prints a `fatal:` and stops, which for `check-ignore` means it was handed
 * something that is not a path in this repository — an absolute one, or one
 * that climbs out with `..`.
 *
 * The fourth is the command not starting at all, and it throws. `status` is a
 * number only when git ran; ENOENT and a kill signal both leave it null, and
 * there is no path-shaped answer to give when the question was never asked.
 * Nor is there anything to fall back to — `the ignore set is read from git`
 * below already requires git to be on this machine and to call
 * `.vercel/project.json` ignored, so a quiet "nothing is ignored" here would
 * not rescue a git-less run. It would only make this one report the wrong
 * documents as stale on the way to failing anyway.
 *
 * `binary` is a parameter for the same reason `exists` is one further down:
 * that last branch cannot be provoked on a machine that has git, and a branch
 * no test can reach is a branch that rots.
 */
function askGit(paths: string[], binary = "git"): GitAnswer {
  try {
    const out = execFileSync(binary, ["check-ignore", "--stdin"], {
      cwd: ROOT,
      input: paths.join("\n"),
      encoding: "utf8",
      // Spelled out so git's `fatal:` arrives in `stderr` here rather than in
      // the test runner's output, where it would be a line no test owns and
      // nothing explains.
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { answered: true, ignored: out.split("\n").filter(Boolean) };
  } catch (e) {
    const { status, stderr } = e as { status?: number | null; stderr?: string };
    if (status === 1) return { answered: true, ignored: [] };
    if (typeof status !== "number") {
      throw new Error(`${binary} check-ignore could not be run: ${(e as Error).message}`);
    }
    const said = (stderr ?? "").split("\n")[0].replace(/^fatal: /, "").trim();
    return { answered: false, reason: said || `git exited ${status}` };
  }
}

/**
 * Which of these paths git is under instructions to ignore, and which it will
 * not be asked about.
 *
 * Asked of git rather than parsed out of `.gitignore`, because the answer
 * depends on nested ignore files, negations and the exclude file, and a
 * half-implementation of those rules would be wrong in whichever direction
 * nobody tested. The same reasoning covers the refusals: which paths git will
 * read is git's rule as well, so it is asked and not guessed at from the shape
 * of the string.
 *
 * `--stdin` is one process for the whole set, and that makes the set's answer
 * all-or-nothing: git stops at the first path it refuses, so the paths after
 * it are never read and the ones before it may still be sitting in a buffer it
 * never flushed. What this used to do then was return the empty set, arguing
 * that the empty set is the safe direction — a test that asks too much rather
 * than one that asks nothing.
 *
 * That argument is about git being absent, and it was being applied to git
 * being handed something it could not read, which is a different failure with
 * a much larger blast radius. One absolute path in one document turned the
 * exemption off for every path in every document, and `.vercel/project.json` —
 * the one reference the exemption exists for — came back "no such file"
 * against HANDOFF-CONVERSION.md, which nobody had touched. One stale reference,
 * three failures, two of them untrue. And a false name is worse than a missing
 * one: it is the line a reader acts on, and it sends them to the wrong file to
 * look for a problem that is not there.
 *
 * So a refused batch is halved and both halves are put again, down to the
 * single path that is still refused when there is nothing left to halve. Every
 * path git can answer about keeps its own answer, and the one it cannot is
 * named, as itself, in the document that names it. Halving rather than asking
 * two hundred paths one at a time because this runs while the test is already
 * red, and a gate that takes fifteen seconds to say which line to fix is one
 * more reason to stop running it.
 */
function ignoreVerdicts(paths: string[]): IgnoreAnswer {
  const answer: IgnoreAnswer = { ignored: new Set(), refused: new Map() };
  if (paths.length > 0) askInto(paths, answer);
  return answer;
}

/** One batch, split in half for as long as git refuses it. */
function askInto(paths: string[], answer: IgnoreAnswer): void {
  const batch = askGit(paths);
  if (batch.answered) {
    for (const rel of batch.ignored) answer.ignored.add(rel);
    return;
  }
  if (paths.length === 1) {
    answer.refused.set(paths[0], batch.reason);
    return;
  }
  // Both halves, not just the one git stopped in: a second unreadable path
  // further down the list is a second document to fix, and finding one of them
  // per run is how the second one gets found by the next person instead.
  const half = Math.ceil(paths.length / 2);
  askInto(paths.slice(0, half), answer);
  askInto(paths.slice(half), answer);
}

/**
 * The references a document makes that the tree does not answer to.
 *
 * Split out from the test that walks the real documents so the rule can be
 * put to synthetic inputs below. `exists` and `lineCount` are passed in for
 * the same reason.
 */
function brokenReferences(
  entries: [string, string, number | null][],
  ignore: IgnoreAnswer,
  exists: (rel: string) => boolean,
  lineCount: (rel: string) => number,
): string[] {
  const broken: string[] = [];
  for (const [name, rel, line] of entries) {
    // A path git would not read is not a path this test can judge either way,
    // and the honest thing to do with it is say so about that path. It used to
    // be spent as "nothing is ignored" for the whole run, which is how one
    // absolute path in one document produced two extra failures naming a file
    // in a document nobody had edited. Reported before the existence check
    // because whether `ROOT + this` happens to resolve is beside the point: the
    // sentence names a path this repository has no opinion about.
    const refusal = ignore.refused.get(rel);
    if (refusal !== undefined) {
      broken.push(`${name}: ${rel} — git cannot say whether this is ignored: ${refusal}`);
      continue;
    }
    if (!exists(rel)) {
      // A path git is told to ignore is not in the tree to be found, so its
      // absence says nothing about whether the sentence naming it is stale.
      // `.vercel/project.json` is the case that forced this: the handoff
      // names it to say which Vercel team the project belongs to, `vercel
      // link` writes it, and `.gitignore` keeps it out — so this test failed
      // in every worktree and every fresh clone, and could only pass on a
      // machine where someone had run that command.
      //
      // That is worse than it sounds. The four gates are the whole contract,
      // and a gate that cannot be green is a gate people learn to read past;
      // the next real broken reference arrives to an audience already in the
      // habit of waving this one through. So the exemption is exactly as wide
      // as git says it is and no wider.
      if (!ignore.ignored.has(rel)) broken.push(`${name}: ${rel} — no such file`);
      continue;
    }
    if (line === null) continue;
    // `lib/reminders.ts:17` is a claim about a line. A file that has since
    // been cut shorter than the line named is the same broken pointer as a
    // missing file, and reads as a working link right up to the click.
    //
    // An ignored path that is present is checked like any other: being
    // untracked excuses being absent, and nothing else.
    const lines = lineCount(rel);
    if (line > lines) broken.push(`${name}: ${rel}:${line} — the file has ${lines} lines`);
  }
  return broken;
}

test("every path a document names is a path that exists", () => {
  const entries: [string, string, number | null][] = [];
  for (const [name, text] of docs()) {
    for (const [rel, line] of pathsNamedIn(text)) entries.push([name, rel, line]);
  }
  const broken = brokenReferences(
    entries,
    ignoreVerdicts([...new Set(entries.map(([, rel]) => rel))]),
    (rel) => existsSync(join(ROOT, rel)),
    // The trailing newline comes off first. Splitting a file that ends in one
    // yields an empty last element, which would make the count one too high
    // and wave through exactly the off-by-one this is here to catch: the line
    // just past the end, which is what a link to a since-shortened file
    // usually points at.
    (rel) => readFileSync(join(ROOT, rel), "utf8").replace(/\n$/, "").split("\n").length,
  );
  assert.deepEqual(broken, []);
  // A run that resolves nothing has a broken extractor, not a clean tree.
  assert.ok(entries.length >= 20, `only ${entries.length} paths were checked`);
});

test("a missing path is excused by git ignoring it, and by nothing else", () => {
  // The rule, put to the six cases rather than to the one path that found it.
  // Absence is forgiven only where git says the tree was never going to hold
  // the file; every other absence is the stale reference this test exists for,
  // and being ignored buys a present file nothing at all.
  const never = () => false;
  const always = () => true;
  const entry = (rel: string, line: number | null = null): [string, string, number | null][] => [
    ["DOC.md", rel, line],
  ];
  const verdict = (ignored: string[] = [], refused: [string, string][] = []): IgnoreAnswer =>
    ({ ignored: new Set(ignored), refused: new Map(refused) });

  assert.deepEqual(
    brokenReferences(entry("gone/stale.ts"), verdict(), never, () => 0),
    ["DOC.md: gone/stale.ts — no such file"],
    "a missing path nobody ignores is still a broken reference",
  );
  assert.deepEqual(
    brokenReferences(entry("gone/stale.ts"), verdict(["gone/stale.ts"]), never, () => 0),
    [],
    "a missing path git ignores is not a broken reference",
  );
  assert.deepEqual(
    brokenReferences(entry("here.ts", 99), verdict(["here.ts"]), always, () => 10),
    ["DOC.md: here.ts:99 — the file has 10 lines"],
    "being ignored does not excuse a line claim the present file cannot meet",
  );
  assert.deepEqual(
    brokenReferences(entry("other/file.ts"), verdict(["gone/stale.ts"]), never, () => 0),
    ["DOC.md: other/file.ts — no such file"],
    "the exemption covers the ignored path and not its neighbours",
  );

  // And the two the refusal adds. A path git will not read is reported as
  // itself and in git's own words, rather than as "no such file" — which was
  // the old message for it and was not true of a file sitting on this disk at
  // the very path the document spells out.
  assert.deepEqual(
    brokenReferences(entry("/tmp/x.ts"), verdict([], [["/tmp/x.ts", "outside repository"]]), never, () => 0),
    ["DOC.md: /tmp/x.ts — git cannot say whether this is ignored: outside repository"],
    "a path git refuses is reported as that, by name",
  );
  // The defect in one line: the refusal belongs to the path that earned it and
  // buys nothing, and costs nothing, anywhere else in the run.
  assert.deepEqual(
    brokenReferences(entry("gone/stale.ts"), verdict(["gone/stale.ts"], [["/tmp/x.ts", "outside repository"]]), never, () => 0),
    [],
    "a refusal elsewhere costs this path nothing, git having answered about it",
  );
});

test("the ignore set is read from git and is not everything", () => {
  // Two ways the exemption could quietly swallow the whole test: by answering
  // "ignored" to everything, or by being wired to something that always says
  // yes. A tracked file this repo certainly has must not come back ignored,
  // and the path that forced the exemption must.
  const answers = ignoreVerdicts(["tests/docs.test.ts", ".vercel/project.json"]);
  assert.equal(answers.ignored.has("tests/docs.test.ts"), false, "a tracked file is not ignored");
  assert.equal(answers.ignored.has(".vercel/project.json"), true, "the ignored path is reported ignored");
  assert.deepEqual([...answers.refused.keys()], [], "git refused a path it can perfectly well read");
});

test("a path git will not read costs no other path its answer", () => {
  // `check-ignore` dies on the first path that is not inside the repository,
  // so the batch has no answer — and the answer this used to give instead was
  // the empty set, which does not read as "unknown", it reads as "none of
  // these are ignored". Every exemption in the run went with it.
  //
  // Both ends, because they fail differently: refused first and git has
  // written nothing at all, refused last and it has already flushed the real
  // answers for the paths ahead of it. Neither may change what those paths get
  // told, and the refusal has to land on the path that caused it.
  const outside = "/nowhere/does/this/live.ts";
  for (const batch of [
    [outside, "tests/docs.test.ts", ".vercel/project.json"],
    ["tests/docs.test.ts", ".vercel/project.json", outside],
  ]) {
    const where = batch[0] === outside ? "first" : "last";
    const answers = ignoreVerdicts(batch);
    assert.equal(answers.ignored.has(".vercel/project.json"), true,
      `refused ${where}: the exemption was voided for a path git can read`);
    assert.equal(answers.ignored.has("tests/docs.test.ts"), false,
      `refused ${where}: a tracked file came back ignored`);
    assert.deepEqual([...answers.refused.keys()], [outside],
      `refused ${where}: the refusal did not land on the path that earned it`);
    // git's own sentence and not a phrase of ours, which is what carries a
    // reader from the failure to the document that has to change. It words
    // this two ways — "is outside repository at" when the directory exists and
    // "Invalid path" when it does not, and the version in hand decides which —
    // but both name the path it choked on, and that is the part worth holding.
    assert.match(answers.refused.get(outside) ?? "", /\/nowhere/,
      `refused ${where}: the reason is not git's, and does not name the path`);
  }

  // And two of them, one on either side of the first split, because a search
  // that stops at the first refusal names one document and quietly leaves the
  // other for whoever runs this next.
  const escapes = "../out-of-this-tree.ts";
  const both = ignoreVerdicts([outside, "tests/docs.test.ts", ".vercel/project.json", escapes]);
  assert.deepEqual([...both.refused.keys()].sort(), [escapes, outside].sort(),
    "one refused path in a batch hid the other");
  assert.equal(both.ignored.has(".vercel/project.json"), true,
    "two refused paths cost a third path the answer git gave it");
});

test("git that will not run is not an answer that nothing is ignored", () => {
  // The other half of failing open, and the half no machine with git installed
  // will ever reach by accident. A command that cannot start has told us
  // nothing about any path; returning "none of them are ignored" would dress
  // that up as a measurement and report `.vercel/project.json` broken in two
  // documents on the strength of it.
  assert.throws(
    () => askGit(["tests/docs.test.ts"], "git-this-machine-does-not-have"),
    /could not be run/,
    "a git that never started was read as an answer",
  );
  // And the same question through the real binary is answered, so the throw
  // above is about the binary and not about the question being unanswerable.
  assert.deepEqual(askGit(["tests/docs.test.ts"]), { answered: true, ignored: [] });
});

test("every migration in db/ is accounted for in the handoff", () => {
  // The handoff is the only place that says what to run and in what order.
  // A .sql file that lands without a line here is one the owner never sees,
  // and the code that needs its column fails against a database that never
  // got it — as a 42703 on a screen, weeks later, with nothing connecting the
  // two. Named anywhere in the file counts: a numbered step, or the paragraph
  // under them that says which ones predate this branch and are already live.
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const unmentioned = readdirSync(join(ROOT, "db"))
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => !handoff.includes(`db/${f}`));
  assert.deepEqual(unmentioned, [], "migrations nobody is told to run");
});

test("every numbered step has the section that says how to do it", () => {
  // The table at the top of the handoff is a summary — one line of "why now"
  // per step. The section further down is the one that says what to paste, what
  // it changes and what to check afterwards. A row added without its section is
  // a step whose reason the owner reads and whose instructions do not exist,
  // which is most of the way back to a migration nobody runs.
  //
  // The number is the whole join between the two, so it has to be 1..N with
  // nothing skipped and nothing used twice — a second "8" reads as an ordering
  // in the table and lands on one section.
  const handoff = readFileSync(join(ROOT, "HANDOFF-CONVERSION.md"), "utf8");
  const rows = [...handoff.matchAll(/^\| \*\*(\d+)\*\* \|/gm)].map((m) => Number(m[1]));
  // One heading may answer two rows: "## 6 and 7. Google sign-in" is a single
  // set of instructions for two steps, and splitting it would be worse writing.
  const sections = [...handoff.matchAll(/^## (\d+(?: and \d+)*)\. /gm)]
    .flatMap((m) => m[1].split(" and ").map(Number));

  // What this used to assert was `rows.length >= 5`, as a canary: if the row
  // regex ever stopped matching it would find nothing, and two empty lists are
  // deepEqual to each other, so the join below would pass while checking air.
  // But a floor on the number of open steps is a floor on how much of this list
  // is allowed to be *finished* — it went red when the checklist got down to its
  // last item, which is the one direction the list is supposed to move.
  //
  // So count the table instead of guessing at it: find the header, take every
  // row under it, and require that as many of them carry a step number as there
  // are rows. That is the same canary — bolding dropped, a row typed without its
  // number, the regex outliving the format — and it holds at one step or twenty.
  //
  // And then the list reached zero, which is the one thing "find the header"
  // can't survive: the table goes when the last step is done, so its absence is
  // either the finished state or the regex having rotted, and this has to tell
  // them apart. What separates them is that nothing else is left behind. A step
  // row outside the table, or a section still numbered as an instruction for a
  // step nobody is being asked to take, is the rot; an empty document that says
  // in prose that it is empty is the finish.
  const table = handoff.match(/^\| # \| What \| Why now \|$\n(?:^\|.*$\n?)+/m)?.[0];
  if (!table) {
    assert.deepEqual(rows, [], "a numbered step row with no checklist table above it");
    assert.deepEqual(sections, [], "a numbered section for a step that is no longer on any list");
    assert.match(handoff, /^## Nothing is waiting on you$/m, "the checklist emptied without the document saying so");
    return;
  }
  const dataRows = table.split("\n").filter((l) => l.startsWith("|")).slice(2);
  assert.equal(rows.length, dataRows.length, "a table row that carries no step number");
  assert.ok(rows.length >= 1, "no steps at all — say so in prose and delete the table");
  assert.deepEqual(rows, rows.map((_, i) => i + 1), "the steps are not numbered 1..N in order");
  assert.deepEqual(sections, rows, "a step with no section, or a section with no step");
});

test("every in-document link lands on an anchor the document declares", () => {
  // `pathsNamedIn` skips these on purpose: a `#target` is not a path, and it
  // resolves inside the file rather than against the tree. It is still a link
  // somebody clicks, and the handoff's are the way from the table of steps into
  // the two longest sections.
  //
  // Only an explicit `<a id="…">` counts. Renderers disagree about the id a
  // heading gets — GitHub, VS Code's preview and every other markdown pipeline
  // slug punctuation and emoji differently, and these headings have both, so a
  // link to a heading is a link that works in one of them. Both documents
  // already write the anchor out; this is what keeps them doing it.
  const broken: string[] = [];
  let checked = 0;
  for (const [name, text] of docs()) {
    const declared = new Set([...text.matchAll(/<a id="([^"]+)">/g)].map((m) => m[1]));
    for (const m of text.matchAll(/\]\(#([^)\s]+)\)/g)) {
      checked++;
      if (!declared.has(m[1])) broken.push(`${name}: #${m[1]} — no <a id> with that name`);
    }
  }
  assert.deepEqual(broken, []);
  assert.ok(checked >= 2, `only ${checked} in-document links were checked`);
});

test("no document freezes a count that the next commit moves", () => {
  // The counts elsewhere in this file are checked against something that
  // decides them. These three have no such thing — the number of commits on the
  // branch, of files it touches, of tests in the suite. Nothing can keep them
  // current, and a reader has no way to tell a measured number from one that
  // was measured once. All three were stated here and all three were wrong —
  // the branch count by nearly forty, the file count by more than twenty, and
  // the suite total in the two places it appeared — inside a fortnight.
  //
  // So they are not stated. `git log --oneline main..HEAD` prints the first two
  // and `npm test` prints the third, and the documents say to run them.
  //
  // A count starts with a digit. `[\d,]+` on its own also matched the bare
  // comma in "eslint, tests", which is a list, not a number.
  //
  // And a count starts a number, which is the second false positive this
  // pattern collected. `\b` matches between the hyphen and the `30` of
  // "2026-08-30", so the runbook's sentence about a test purchase on a date
  // read as a claim that there are thirty tests, and the suite went red on a
  // line that states no count at all. The lookbehind says the digits have to
  // begin the number rather than end one: "30 commits" still matches, the tail
  // of a date no longer does.
  const frozen: string[] = [];
  for (const [name, text] of docs()) {
    for (const m of text.matchAll(/(?<![\d,.-])\d[\d,]* (?:commits?|files?|tests?)\b/g)) {
      frozen.push(`${name}: "${m[0]}"`);
    }
  }
  assert.deepEqual(frozen, [], "a count nothing can keep current — name the command instead");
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
  // Every place the claim is made, not just one of them: a second sentence
  // quoting last wave's count would sit beside the right one and still be read.
  const claims = [...handoff.matchAll(/confirms ([\d,]+)\/([\d,]+) keys/g)].flatMap((m) => [m[1], m[2]]);
  assert.deepEqual(claims.filter((n) => n !== quoted), [], `en.ts has ${total} keys`);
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

test("the runbook's language matrix names every locale the app has", () => {
  // The matrix is the instruction "ad language = ?lang= code = ad-set geo",
  // and it is followed by copying rows out of it. A locale missing from it is
  // a language nobody buys traffic for, and — worse — the row that is there
  // for a neighbouring language is the one that gets reused for it, which puts
  // an advert in one language in front of a page in another.
  const runbook = readFileSync(join(ROOT, "META-ADS-RUNBOOK.md"), "utf8");
  const missing = LOCALES.filter((code) => !runbook.includes(`| \`${code}\` |`));
  assert.deepEqual(missing, [], "locales with no row in the ?lang= matrix");
});

test("every environment variable the runbook tells the owner to set is one the code reads", () => {
  // The pre-flight table is pasted into Vercel. A name that has been renamed
  // in the code — or typed slightly wrong here — is a variable that gets set,
  // costs a redeploy, and does nothing, with the feature it was supposed to
  // switch on staying dark and nothing anywhere saying why.
  const runbook = readFileSync(join(ROOT, "META-ADS-RUNBOOK.md"), "utf8");
  const table = runbook.match(/^\| Variable \| Value \| Notes \|$\n(?:^\|.*$\n?)+/m)?.[0];
  assert.ok(table, "the runbook stopped having an environment table");
  const named = [...table.matchAll(/^\| `([A-Z0-9_]+)` \|/gm)].map((m) => m[1]);
  assert.ok(named.length >= 5, `only ${named.length} variables were read out of the table`);

  const source = ["app", "lib"]
    .flatMap((dir) =>
      (readdirSync(join(ROOT, dir), { recursive: true }) as string[])
        .filter((rel) => rel.endsWith(".ts") || rel.endsWith(".tsx"))
        .map((rel) => readFileSync(join(ROOT, dir, rel), "utf8")),
    )
    .join("\n");
  const unread = named.filter((name) => !source.includes(`process.env.${name}`));
  assert.deepEqual(unread, [], "variables the owner is told to set that nothing reads");
});
