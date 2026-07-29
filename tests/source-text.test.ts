/**
 * Every file we search has to be searchable.
 *
 * `tests/fetch-deadline.test.ts` spent months holding two raw NUL bytes. They
 * were a sort separator — a reasonable choice, written as the character instead
 * of the escape — and they cost nothing at runtime: the file is valid
 * TypeScript, `readFileSync` reads it, and all twenty of its tests have always
 * passed.
 *
 * What they broke was every tool that treats source as text. `grep` decides a
 * file is binary by looking for a NUL in the first block, and a binary file it
 * skips: `grep -rl fetchWithDeadline tests/` simply does not list it, with no
 * warning and exit 0. `file` calls it "data". Diff viewers render "Binary files
 * differ" instead of the change. An editor's project-wide search misses it.
 *
 * That is a worse failure than a crash, because it answers. Someone asking
 * "what covers lib/fetch-deadline.ts?" gets an empty result that looks like an
 * answer, concludes the file is untested, and writes a second test file for
 * behaviour the first one already pinned — which is exactly what happened, and
 * was caught by luck rather than by anything here.
 *
 * So: nothing in the tree carries a byte that would hide it. The check is about
 * what makes a file binary to the tools, not about style — tabs, CRLF and every
 * printable character are somebody else's argument.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** Where our own source lives. `node_modules`, `.next` and `.git` are full of
 *  legitimately binary files and none of it is ours to fix. */
const DIRS = ["app", "components", "lib", "tests", "db", "public", "scripts"];

/**
 * Bytes that make a file binary, and nothing else.
 *
 * Tab, newline and carriage return are the three control characters that belong
 * in source. The rest of C0, plus DEL, are what a text tool takes as a signal
 * the file isn't text — NUL most decisively, but a stray ESC or a form feed
 * pasted out of a terminal will do it too.
 */
const BINARY = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** The first byte in `source` that would make a tool call it binary. */
function binaryChar(source: string): string | null {
  const at = source.search(BINARY);
  return at < 0 ? null : source[at];
}

const NAMES: Record<string, string> = {
  "\u0000": "NUL",
  "\u0007": "BEL",
  "\u0008": "BS",
  "\u000B": "VT",
  "\u000C": "FF",
  "\u001B": "ESC",
  "\u007F": "DEL",
};

/** A name for the failure to print. `U+0000` beats printing nothing at all. */
const named = (ch: string) =>
  NAMES[ch] ?? `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** Extensions that are text by definition. Anything else in `public/` — a font,
 *  an image, the icons — is binary on purpose and not being checked. */
const TEXT = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".css", ".md", ".sql", ".txt", ".svg", ".html", ".xml", ".yml", ".yaml"]);

function textFiles(): string[] {
  const out: string[] = [];
  for (const dir of DIRS) {
    let entries: string[];
    try {
      entries = readdirSync(join(ROOT, dir), { recursive: true }) as string[];
    } catch {
      continue; // an optional directory that isn't there
    }
    for (const rel of entries) {
      const abs = join(ROOT, dir, rel);
      if (!statSync(abs).isFile()) continue;
      const dot = rel.lastIndexOf(".");
      if (dot < 0 || !TEXT.has(rel.slice(dot))) continue;
      out.push(relative(ROOT, abs));
    }
  }
  return out;
}

test("no source file is binary to the tools that read source", () => {
  const offenders: string[] = [];
  for (const rel of textFiles()) {
    const source = readFileSync(join(ROOT, rel), "utf8");
    const ch = binaryChar(source);
    if (ch === null) continue;
    const line = source.slice(0, source.indexOf(ch)).split("\n").length;
    // Named, because the character itself is invisible in the failure message —
    // which is the whole problem restated.
    offenders.push(`${rel}:${line} contains ${named(ch)}`);
  }
  assert.deepEqual(
    offenders,
    [],
    "grep skips these without saying so — write the escape (\\u0000) rather than the character",
  );
});

test("the check knows a hiding byte from an ordinary one", () => {
  // Without this the rule above is only as good as the tree it runs on: with
  // every file clean, narrowing what counts as binary breaks nothing and
  // passes. These are the fixtures the tree can't provide.
  for (const [label, source] of [
    ["NUL", 'a.join("\u0000")'],
    ["ESC", "const clear = \"\u001B[2J\";"],
    ["DEL", "trailing\u007F"],
    ["BS", "over\u0008written"],
    ["FF", "page\u000Cbreak"],
    // Not in the name table, so this is the fallback doing the naming. A
    // failure that printed the character itself would print nothing at all.
    ["U+0001", "start\u0001of heading"],
  ] as const) {
    const ch = binaryChar(source);
    assert.ok(ch !== null, `a ${label} went unnoticed`);
    assert.equal(named(ch), label);
  }

  // The other half, and the one that would take the whole suite down: source is
  // full of tabs, newlines and characters outside ASCII, and none of them makes
  // a file binary to anything.
  for (const fine of [
    "const x = 1;\n\tconst y = 2;\r\n",
    "// — an em dash, a ✓, and 日本語",
    "const emoji = \"🎓\";",
    "",
  ]) {
    assert.equal(binaryChar(fine), null, `flagged ordinary text: ${JSON.stringify(fine)}`);
  }
});

test("the sweep is actually looking at the tree", () => {
  // A walker that finds nothing passes the test above forever. These are the
  // two counts that would have to collapse together for that to go unnoticed.
  const files = textFiles();
  assert.ok(files.length > 300, `only found ${files.length} files to check`);
  assert.ok(
    files.some((f) => f.endsWith("tests/fetch-deadline.test.ts")),
    "the file this rule was written for isn't in the sweep",
  );
});
