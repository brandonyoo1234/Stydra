/**
 * The Office text pass takes time in proportion to the file, on any file.
 *
 * `lib/office-text.ts` flattened a .docx or .pptx with a chain of regular
 * expressions, and seven of them were quadratic on input a real archive can
 * hold: `[ \t]+\n` on a run of spaces with no newline after it, `<[^>]+>` on
 * `<` that never closes, the notes' slide-number strip on a run of line
 * breaks, the relationship reader and both slide-list patterns on tags that
 * never close, and the rels-path rewrite on one long path segment. 80,000
 * spaces in a single `<w:t xml:space="preserve">` — a few hundred bytes once
 * zipped — held `extractDocx` for minutes. The extract route is open to any
 * signed-in account and nothing ends such a request but the platform's
 * timeout; the honest version of the same failure is a real deck padded with
 * preserved spaces that answers "couldn't read that file".
 *
 * Two things are pinned here.
 *
 * The first is time: each hostile archive is read in a child process with a
 * deadline (see office-text-linear.child.ts for why a child), and the
 * extraction alone has to come in under a second at a size where the old
 * pattern needed minutes.
 *
 * The second is that nothing else changed. The scans that replaced the
 * patterns are compared with the patterns themselves — kept below as the
 * oracle — on a table of edge cases, on every UTF-16 code unit where a
 * character class is involved, and on a few hundred thousand generated
 * strings built from the tokens each pattern cares about. One character of
 * difference anywhere is a failure.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  extractDocx,
  extractPptx,
  stripBlanksBeforeNewlines,
  stripTags,
  dropNumberOnlyLines,
  relationshipTags,
  slideIdList,
  slideRelIds,
  relsPartOf,
} from "../lib/office-text";
import { CASES, docx, slide, zip } from "./office-text-linear.child";

/* ------------------------------------------------------------------ time */

const CHILD = join(import.meta.dirname, "office-text-linear.child.ts");

/** The extraction itself, not the process around it. */
const BUDGET_MS = 1_000;
/** When the parent stops waiting. Covers starting node and building the archive. */
const DEADLINE_MS = 20_000;

type Reading = { ms: number; text: string };

function readInChild(name: string, n: number): Promise<Reading> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", CHILD, name, String(n)], {
      cwd: join(import.meta.dirname, ".."),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${name} at ${n}: still reading after ${DEADLINE_MS / 1000} s — the pass is not linear`));
    }, DEADLINE_MS);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`${name} at ${n}: child exited ${code}\n${err}`));
      resolve(JSON.parse(out) as Reading);
    });
  });
}

/** [case, run length, what the extractor must still return] */
const HOSTILE: [keyof typeof CASES, number, string][] = [
  ["spaces", 200_000, "x"],
  // "x", the paragraph's newline, and the brackets as text, less the last blank.
  ["unclosedTags", 200_000, "600001 chars"],
  ["notesLineBreaks", 200_000, "200020 chars"],
  ["slideRels", 200_000, "Slide 1\nx"],
  ["presentationRels", 200_000, "Slide 1\nx"],
  ["slideListOpen", 200_000, "Slide 1\nx"],
  ["slideListEntries", 200_000, "Slide 1\nx"],
  ["longPartName", 60_000, "Slide 1\nx"],
];

for (const [name, n, expected] of HOSTILE) {
  test(`${name}: a run of ${n.toLocaleString("en")} is read inside ${BUDGET_MS} ms`, async () => {
    const { ms, text } = await readInChild(name, n);
    assert.equal(text, expected, "the archive still reads as what it says");
    assert.ok(ms < BUDGET_MS, `extraction took ${ms.toFixed(0)} ms; the budget is ${BUDGET_MS} ms`);
  });
}

/* ---------------------------------------------------------------- oracle */

// The patterns as they stood in lib/office-text.ts. Do not tidy them: they are
// the definition of "unchanged".
const oracle = {
  stripBlanksBeforeNewlines: (s: string) => s.replace(/[ \t]+\n/g, "\n"),
  stripTags: (s: string) => s.replace(/<[^>]+>/g, ""),
  dropNumberOnlyLines: (s: string) => s.replace(/^\s*\d+\s*$/gm, ""),
  relationshipTags: (s: string) => [...s.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => tag),
  slideIdList: (s: string) => /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(s)?.[1],
  slideRelIds: (s: string) => [...s.matchAll(/<p:sldId\b[^>]*\sr:id="([^"]*)"/g)].map(([, id]) => id),
  relsPartOf: (s: string) => s.replace(/([^/]+)$/, "_rels/$1.rels"),
};

const scan = {
  stripBlanksBeforeNewlines,
  stripTags,
  dropNumberOnlyLines,
  relationshipTags,
  slideIdList,
  slideRelIds,
  relsPartOf,
};

type Name = keyof typeof oracle;

function same(name: Name, input: string) {
  assert.deepEqual(
    scan[name](input),
    oracle[name](input),
    `${name} differs from its pattern on ${JSON.stringify(input.length > 300 ? `${input.slice(0, 300)}…` : input)}`,
  );
}

/** Deterministic, so a failure names the same string on every machine. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TABLE: Record<Name, string[]> = {
  stripBlanksBeforeNewlines: [
    "", "a", "a \n", "a\t \nb", " \n \n \n", "a  ", "\n\n\n\n", "\n", " \n", "  ", "a \r\n", "a \tb\n", "\t\n\t\n\t",
    "a \n", " a \n b \n", "a \n\n \nb ", `${" ".repeat(5000)}x`, `${" ".repeat(5000)}\nx`,
  ],
  stripTags: [
    "", "a", "<a>", "<>", "<>>", "<<>", "<<a>>", "a<b>c<d", "<", ">", "<a", "a>", "<a\n>b", "<<<<", "<><a>", "<a><>", "<>a>",
    "<a>b</a>", "x<w:t xml:space=\"preserve\">y</w:t>z", `x>${"<".repeat(5000)}`,
  ],
  dropNumberOnlyLines: [
    "", "7", " 7 ", "7\n", "\n7", "a\n7\nb", "a\n 12 \nb", "1\n\n2\nx", "1\n\n\nx", "\n\n1", "a 7", "7 a", "7\na", "a\n7",
    "7\r\n8\r\nx", "\r\r7\r\rx", "7 x", "7  ", " 7 ", "7 \n \n x", "1 2", "1\n2\n3", "x\n\n\n\n", " \n \n1x",
    "12ab\n34", "\t7\t\nNotes for slide 7\n7", `a${"\r".repeat(5000)}b`, `a\n${"\n".repeat(5000)}7`,
  ],
  relationshipTags: [
    "", "<Relationship>", "<Relationship/>", "<Relationships>", "<Relationship", "<Relationship ", "<Relationship_>", "<Relationship9>",
    "<Relationships><Relationship Id=\"a\"/><Relationship Id=\"b\"/></Relationships>", "<Relationship <Relationship >",
    "<Relationship\n Id=\"a\"\n/>", "<Relationship-x>", "x<Relationship>y<Relationship>", "<Relationships <Relationship>",
    "<Relationship ".repeat(500),
  ],
  slideIdList: [
    "", "<p:sldIdLst></p:sldIdLst>", "<p:sldIdLst>a</p:sldIdLst>", "<p:sldIdLst a=\"b\">a</p:sldIdLst>b</p:sldIdLst>", "<p:sldIdLst>",
    "<p:sldIdLst", "<p:sldIdLstX>a</p:sldIdLst>", "<p:sldIdLstX><p:sldIdLst>a</p:sldIdLst>", "<p:sldIdLst><p:sldIdLst>a</p:sldIdLst>",
    "</p:sldIdLst><p:sldIdLst>a\nb</p:sldIdLst>", "<p:sldIdLst </p:sldIdLst>", "<p:sldIdLst </p:sldIdLst>x</p:sldIdLst>", "<p:sldIdLst>".repeat(500),
  ],
  slideRelIds: [
    "", `<p:sldId id="256" r:id="rId1"/>`, `<p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/>`, `<p:sldId r:id="a" r:id="b"/>`,
    `<p:sldIdr:id="a"/>`, `<p:sldId r:id="a`, `<p:sldId r:id="a" r:id="b`, `<p:sldId xr:id="a"/>`, `<p:sldId x r:id="a>b"/>`,
    `<p:sldId><p:sldId r:id="a"/>`, `<p:sldId <p:sldId r:id="a"/>`, `<p:sldIdLst r:id="a"/>`, `<p:sldId\nr:id=""/>`, `<p:sldId\tr:id="a" <p:sldId r:id="b"`,
    `<p:sldId r:id="a" <p:sldId x r:id="`, `<p:sldId`, `<p:sldId `, `<p:sldId r:id="a"<p:sldId r:id="b">`, "<p:sldId ".repeat(500),
  ],
  relsPartOf: ["", "a", "a/b", "a/", "/", "/a", "ppt/slides/slide1.xml", "a//b", "a/b\n", "a\n/b", "//", `${"a".repeat(5000)}/s.xml`],
};

for (const name of Object.keys(TABLE) as Name[]) {
  test(`${name}: the scan and the pattern it replaced agree on the edge cases`, () => {
    for (const input of TABLE[name]) same(name, input);
  });
}

const TOKENS: Record<Name, string[]> = {
  stripBlanksBeforeNewlines: [" ", " ", "\t", "\n", "\n", "a", "\r"],
  stripTags: ["<", "<", ">", ">", "a", "/", " ", "\n"],
  dropNumberOnlyLines: [" ", "\n", "\n", "\r", " ", "1", "2", "a", "\t", " "],
  relationshipTags: ["<Relationship", "<Relationship", "<Relationships", ">", ">", " ", "s", "_", "/", "x", "\n", "<"],
  slideIdList: ["<p:sldIdLst", "<p:sldIdLst", "</p:sldIdLst>", "</p:sldIdLst>", ">", ">", "X", " ", "<p:sldId", "/", "\n"],
  slideRelIds: ["<p:sldId", "<p:sldId", 'r:id="', 'r:id="', '"', ">", " ", "\n", "x", "Lst", "r:id=", "\t", "_"],
  relsPartOf: ["/", "a", ".", "\n", "bc"],
};

for (const name of Object.keys(TOKENS) as Name[]) {
  test(`${name}: the scan and the pattern agree on 40,000 generated strings`, () => {
    const rand = mulberry32(0x5eed + name.length * 7919);
    const tokens = TOKENS[name];
    for (let i = 0; i < 40_000; i++) {
      const parts: string[] = [];
      for (let k = Math.floor(rand() * 13); k > 0; k--) parts.push(tokens[Math.floor(rand() * tokens.length)]);
      same(name, parts.join(""));
    }
  });
}

/**
 * The character classes are written out by hand in the scans — `\s`, `\d`,
 * `\w`, and what the `m` flag treats as a line end — so each is checked
 * against the engine's own idea of it for every code unit there is.
 */
test("every code unit is classed the way the patterns class it", () => {
  for (let c = 0; c <= 0xffff; c++) {
    const ch = String.fromCharCode(c);
    same("dropNumberOnlyLines", `${ch}7${ch}`); // \s on both sides of the digits
    same("dropNumberOnlyLines", `a${ch}7${ch}b`); // a line start and a line end
    same("dropNumberOnlyLines", `a\n${ch}\nb`); // \d
    same("relationshipTags", `<Relationship${ch}>`); // \b
    same("slideIdList", `<p:sldIdLst${ch}>x</p:sldIdLst>`);
    same("slideRelIds", `<p:sldId${ch}r:id="x"`); // \b, then \s
    same("stripBlanksBeforeNewlines", `a${ch}\nb`);
  }
});

/* ---------------------------------------------------- through the readers */

test("a .docx reads to the same text it did, blanks and stray brackets included", () => {
  const body = [
    `<w:p><w:r><w:t xml:space="preserve">Trailing blanks   </w:t></w:r><w:r><w:tab/></w:r></w:p>`,
    `<w:p><w:r><w:t xml:space="preserve">   </w:t></w:r></w:p>`,
    `<w:p/><w:p/><w:p/>`,
    `<w:p><w:r><w:t>kept  inside   a line</w:t></w:r><w:r><w:br/></w:r><w:r><w:t>x &lt; y &amp;&amp; y &gt; z</w:t></w:r></w:p>`,
    `<w:p><w:r><w:t xml:space="preserve">ends in blanks   </w:t></w:r></w:p>`,
  ].join("");

  assert.equal(extractDocx(docx(body)), "Trailing blanks\n\nkept  inside   a line\nx < y && y > z\nends in blanks");
});

test("a deck still loses the slide-number placeholder from its notes, and only that", () => {
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const notes = ["Mitosis has 4 phases.", " 7 ", "2019 was the review year", "12"].map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("");
  const text = extractPptx(
    zip([
      { name: "ppt/slides/slide1.xml", data: slide("Mitosis") },
      {
        name: "ppt/slides/_rels/slide1.xml.rels",
        data: Buffer.from(`<Relationships><Relationship Id="r1" Type="${rel}/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`),
      },
      { name: "ppt/notesSlides/notesSlide1.xml", data: Buffer.from(`<p:notes>${notes}</p:notes>`) },
    ]),
  );

  assert.match(text, /Mitosis has 4 phases\./, "a number inside a sentence is not a slide number");
  assert.match(text, /2019 was the review year/);
  assert.ok(!/^\s*(7|12)\s*$/m.test(text), "a line that is only a number is the placeholder, and goes");
});
