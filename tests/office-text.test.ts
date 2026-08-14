/**
 * .docx / .pptx text extraction, including the decompression bound.
 *
 * The archives are built here rather than checked in: one of them is a zip
 * bomb, and a 2 GB expansion is not something to leave lying in a repo. Both go
 * through the same minimal ZIP writer, so the tests exercise the real central
 * directory parsing rather than a fixture someone's Word install produced once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, crc32 } from "node:zlib";
import { extractDocx, extractPptx, officeKind, ArchiveTooLargeError, DOCX_MIME, PPTX_MIME } from "../lib/office-text";

type Entry = { name: string; data: Buffer; stored?: boolean };

/** A ZIP with a real central directory — what readZip actually parses. */
function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const { name, data, stored } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = stored ? data : deflateRawSync(data);
    const sum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(stored ? 0 : 8, 8); // method
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4); // version made by
    cen.writeUInt16LE(20, 6); // version needed
    cen.writeUInt16LE(stored ? 0 : 8, 10);
    cen.writeUInt32LE(sum, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, cd, eocd]);
}

const xml = (s: string) => Buffer.from(s, "utf8");

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>Cell Respiration &amp; ATP</w:t></w:r></w:p>
<w:p><w:r><w:t>Glycolysis happens in the cytoplasm.</w:t></w:r><w:r><w:t xml:space="preserve"> Net yield: 2 ATP.</w:t></w:r></w:p>
<w:p><w:r><w:t>Krebs cycle &lt;mitochondria&gt;</w:t></w:r><w:r><w:br/></w:r><w:r><w:t>Produces NADH.</w:t></w:r></w:p>
<w:p/>
<w:p><w:r><w:tab/><w:t>Caf&#233; test &#x2192; ok</w:t></w:r></w:p>
</w:body></w:document>`;

function slide(lines: string[]): Buffer {
  const paras = lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("");
  return xml(
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${paras}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  );
}

test("a .docx reads back as plain text", () => {
  const text = extractDocx(
    zip([
      { name: "[Content_Types].xml", data: xml("<Types/>") },
      { name: "word/document.xml", data: xml(DOCUMENT) },
      // A stored entry, to exercise compression method 0.
      { name: "docProps/app.xml", data: xml("<Properties/>"), stored: true },
    ])
  );

  assert.match(text, /Cell Respiration & ATP/, "&amp; should decode");
  assert.match(text, /Krebs cycle <mitochondria>/, "&lt;/&gt; should decode");
  assert.match(text, /Café test → ok/, "numeric and hex entities should decode");
  assert.match(text, /cytoplasm\. Net yield: 2 ATP\./, "runs in one paragraph stay on one line");
  assert.match(text, /<w:br\/>|Krebs cycle <mitochondria>\nProduces NADH/, "a line break becomes a newline");
  assert.ok(!text.includes("<w:"), "no markup should survive");
  assert.ok(!/\n{3,}/.test(text), "empty paragraphs shouldn't stack up blank lines");
});

/**
 * An entity naming no character costs the character, not the upload.
 *
 * `String.fromCodePoint` throws a RangeError past 0x10FFFF, and `&#99999999;`
 * is four keystrokes in a converter whose arithmetic went wrong. Uncaught, the
 * throw unwound the whole extraction — and /api/extract-doc turns any parse
 * throw into one message, so a student whose handout came out of that converter
 * is told their .docx is a renamed .doc and loses the upload, over a single
 * character every other reader on their machine draws as nothing.
 *
 * Left as written rather than dropped or replaced, which is what Word does with
 * it too: the document still says what it said, with `&#99999999;` sitting
 * where the character would have been.
 */
test("an out-of-range character reference costs a character, not the document", () => {
  const lines = [
    "In range: &#65; &#x1F600; &#x10FFFF;",
    "Past the last code point: &#1114112; &#x110000;",
    "Overflowed outright: &#99999999; &#xFFFFFFFF;",
    "Zero: &#0; &#x0;",
  ];
  const body = lines.map((l) => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join("");

  // A throw here is the bug itself, not a broken test: it is what the route
  // above turns into "we couldn't read that file".
  const text = extractDocx(
    zip([{ name: "word/document.xml", data: xml(`<w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`) }])
  );

  assert.match(text, /In range: A \u{1F600} \u{10FFFF}/u, "a code point at the top of the range is still one");
  // 0x110000 is one past the last, written both ways, and the two overflows are
  // the shape a bad converter's output actually takes.
  for (const raw of ["&#1114112;", "&#x110000;", "&#99999999;", "&#xFFFFFFFF;"]) {
    assert.ok(text.includes(raw), `${raw} should survive as its own text, got: ${text}`);
  }
  // Zero is the one that doesn't throw: `fromCodePoint(0)` returns a NUL byte,
  // which XML has no character for and Postgres refuses in a text column. Same
  // answer as the rest, for a failure that would have landed further away.
  assert.ok(!text.includes("\0"), "a NUL byte reached the extracted text");
  assert.ok(text.includes("&#0;") && text.includes("&#x0;"), `zero decoded: ${text}`);
});

test("a .docx with no document body is rejected clearly", () => {
  assert.throws(
    () => extractDocx(zip([{ name: "[Content_Types].xml", data: xml("<Types/>") }])),
    /no document body/
  );
});

test("slides come out in slide order, not string order", () => {
  const text = extractPptx(
    zip([
      { name: "[Content_Types].xml", data: xml("<Types/>") },
      { name: "ppt/slides/slide10.xml", data: slide(["Slide ten title"]) },
      { name: "ppt/slides/slide2.xml", data: slide(["Second slide"]) },
      { name: "ppt/slides/slide1.xml", data: slide(["Intro to Photosynthesis"]) },
      // Layouts are boilerplate — "Click to edit Master title style" is not
      // study material.
      { name: "ppt/slideLayouts/slideLayout1.xml", data: slide(["Click to edit Master title style"]) },
    ])
  );

  const order = ["Intro to Photosynthesis", "Second slide", "Slide ten title"].map((s) => text.indexOf(s));
  assert.ok(order.every((i) => i >= 0), `a slide is missing from: ${text}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "slide10 must not sort before slide2");
  assert.ok(!text.includes("Master title style"), "layout boilerplate should be skipped");
});

/**
 * Whose notes are these?
 *
 * Speaker notes are the half of a deck that explains it — the slide says
 * "Krebs cycle", the notes say what happens in it — so they are the part a
 * generated card is most likely to be built out of. Which slide a notes part
 * belongs to is written down in exactly one place, `ppt/slides/_rels/
 * slideN.xml.rels`, and it was being guessed from the filename instead:
 * `notesSlide3.xml` for `slide3.xml`.
 *
 * PowerPoint does not number them that way. Slides are numbered in the order
 * they are added and notes parts in the order notes are first typed, so the two
 * only line up in a deck where every slide has notes and they were written
 * front to back. Type notes on slide 3 first and they are `notesSlide1.xml`.
 *
 * The guess is therefore not a missing note but a misfiled one: a real sentence
 * from the lecture, printed under a heading it does not belong to, handed to
 * the model as the explanation of the wrong slide. Nothing downstream can catch
 * it — every word came out of the student's own deck — and the slides that
 * owned those notes are left bare.
 *
 * The rule, then, is about the relationship and never about the number:
 *
 *   the Notes printed under slide N are the text of the part slide N's own
 *   rels name, resolved as a path; a slide whose rels name no notesSlide gets
 *   no Notes line; a notes part no slide names is not read at all.
 *
 * So this is checked over a generated corpus of decks rather than a deck
 * someone wrote out by hand — varying how many slides there are, which of them
 * were given notes, what order the notes were typed in, which of the spellings
 * OOXML allows the Target uses, and where in the rels file the notesSlide sits.
 *
 * The corpus is also asked to prove it can see the defect at all. Each deck is
 * scored a second time against a re-implementation of the filename guess, and
 * the test fails unless the corpus is one where the guess goes visibly wrong —
 * in all four of the ways it can: a note under the wrong slide, a note under a
 * slide that has none, a slide robbed of the note it owns, and a deleted
 * slide's leftovers read back in. A fixture builder that quietly stopped
 * writing relationships, or a deck whose numbering happened to line up, would
 * fail those counts instead of passing every assertion below vacuously.
 */
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

type Rel = { type: string; target: string; external?: boolean };

function relationships(items: Rel[]): Buffer {
  const rels = items
    .map(
      (r, i) =>
        `<Relationship Id="rId${i + 1}" Type="${OFFICE_REL}/${r.type}" Target="${r.target}"` +
        `${r.external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("");
  return xml(`<?xml version="1.0"?><Relationships xmlns="${REL_NS}">${rels}</Relationships>`);
}

/**
 * Every way a package is allowed to write the same Target.
 *
 * Relative to the folder the slide part lives in is what PowerPoint emits;
 * rooted at the package is legal and other producers use it; a `.` segment is
 * an ordinary relative reference; and an attribute value is XML text, so any
 * character in it may be written as a character reference.
 */
const SPELLINGS: ((part: string) => string)[] = [
  (part) => `../notesSlides/${part}`,
  (part) => `/ppt/notesSlides/${part}`,
  (part) => `../notesSlides/./${part}`,
  (part) => `../&#110;otesSlides/${part}`,
];

/** What slide `n` says, and what its notes say. Unique, so a swap is visible. */
const topic = (n: number) => `Topic of slide ${n}`;
const explains = (n: number) => `Why topic ${n} matters, in the lecturer's own words.`;

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Deck = {
  archive: Buffer;
  /** What must be printed under slide n, by position. */
  owned: (string | null)[];
  /** What the filename guess would have printed there instead. */
  guessed: (string | null)[];
  /** Notes text no slide owns, which must not appear anywhere at all. */
  unowned: string[];
};

function buildDeck(id: number, next: () => number): Deck {
  const slideCount = 1 + Math.floor(next() * 8);

  // Which slides were given notes, and — separately — the order the notes were
  // typed in, which is what numbers the parts.
  const typed: number[] = [];
  for (let n = 1; n <= slideCount; n++) if (next() < 0.65) typed.push(n);
  for (let i = typed.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [typed[i], typed[j]] = [typed[j], typed[i]];
  }
  const partOfSlide = new Map<number, number>();
  typed.forEach((slideNo, i) => partOfSlide.set(slideNo, i + 1));

  const entries: Entry[] = [{ name: "[Content_Types].xml", data: xml("<Types/>") }];
  // Part number to the text in it — which is all the filename guess ever knew.
  const textOfPart = new Map<number, string>();

  for (let n = 1; n <= slideCount; n++) {
    entries.push({ name: `ppt/slides/slide${n}.xml`, data: slide([topic(n)]) });

    const rels: Rel[] = [];
    const part = partOfSlide.get(n);
    if (part !== undefined) {
      const file = `notesSlide${part}.xml`;
      const spell = SPELLINGS[Math.floor(next() * SPELLINGS.length)];
      rels.push({ type: "notesSlide", target: spell(file) });
      entries.push({ name: `ppt/notesSlides/${file}`, data: slide([explains(n)]) });
      textOfPart.set(part, explains(n));
    }
    // Every slide names its layout whether or not it has notes — which is why
    // "this slide has no notesSlide relationship" is an answer and not a gap.
    // It is not always written first, so the notesSlide is not always the
    // relationship a reader reaches first either.
    rels.splice(next() < 0.5 ? 0 : rels.length, 0, {
      type: "slideLayout",
      target: "../slideLayouts/slideLayout1.xml",
    });
    entries.push({ name: `ppt/slides/_rels/slide${n}.xml.rels`, data: relationships(rels) });
  }

  // Deleting a slide leaves its notes part behind in the archive, numbered
  // where the filename guess can still reach it.
  const unowned: string[] = [];
  const orphans = Math.floor(next() * 3);
  for (let k = 1; k <= orphans; k++) {
    const num = typed.length + k;
    const text = `Deck ${id}: notes left behind by a slide that was deleted (${num})`;
    entries.push({ name: `ppt/notesSlides/notesSlide${num}.xml`, data: slide([text]) });
    textOfPart.set(num, text);
    unowned.push(text);
  }

  const owned: (string | null)[] = [];
  const guessed: (string | null)[] = [];
  for (let n = 1; n <= slideCount; n++) {
    owned.push(partOfSlide.has(n) ? explains(n) : null);
    // The defect, restated: slide N read ppt/notesSlides/notesSlideN.xml.
    guessed.push(textOfPart.get(n) ?? null);
  }

  return { archive: zip(entries), owned, guessed, unowned };
}

/** The extracted text from one slide's heading up to the next slide's. */
function sectionFor(text: string, position: number): string {
  const start = text.indexOf(`Slide ${position}\n`);
  assert.notEqual(start, -1, `slide ${position} is missing from:\n${text}`);
  const next = text.indexOf(`Slide ${position + 1}\n`, start);
  return next === -1 ? text.slice(start) : text.slice(start, next);
}

test("a slide's notes are the ones its relationships name, not the ones its number does", () => {
  const next = rng(20260814);
  const decks = Array.from({ length: 64 }, (_, i) => buildDeck(i + 1, next));

  // How the filename guess would have gone wrong on this corpus. If these stop
  // being reachable the corpus has stopped being able to see the defect, and
  // every assertion below would be passing for free.
  let discriminating = 0;
  let misfiled = 0;
  let invented = 0;
  let robbed = 0;
  let exhumed = 0;
  let notesOwed = 0;
  let notesSeen = 0;

  for (const deck of decks) {
    let wrongSomewhere = false;
    deck.owned.forEach((owned, i) => {
      const guessed = deck.guessed[i];
      if (guessed === owned) return;
      wrongSomewhere = true;
      if (owned !== null && guessed !== null) misfiled++;
      else if (owned === null) invented++;
      else robbed++;
      if (guessed !== null && deck.unowned.includes(guessed)) exhumed++;
    });
    if (wrongSomewhere) discriminating++;
  }

  assert.ok(
    discriminating >= decks.length * 0.75,
    `only ${discriminating}/${decks.length} decks would catch the filename guess — the corpus has gone blind`,
  );
  assert.ok(misfiled > 0, "no deck would hand a slide another slide's notes");
  assert.ok(invented > 0, "no deck would give notes to a slide that has none");
  assert.ok(robbed > 0, "no deck would leave a slide that owns notes bare");
  assert.ok(exhumed > 0, "no deck would read a deleted slide's leftovers back in");

  for (const deck of decks) {
    const text = extractPptx(deck.archive);

    deck.owned.forEach((owned, i) => {
      const position = i + 1;
      const section = sectionFor(text, position);
      assert.ok(section.includes(topic(position)), `slide ${position} lost its own body: ${section}`);

      const printed = /^Notes: (.+)$/m.exec(section)?.[1] ?? null;
      assert.equal(printed, owned, `slide ${position} is captioned with the wrong lecturer's note`);
      if (owned !== null) {
        notesOwed++;
        if (printed === owned) notesSeen++;
      }

      // The other half of the same claim: not only did it get its own, it got
      // nobody else's. A section carrying two notes would satisfy the check
      // above on the first match alone.
      deck.owned.forEach((_, j) => {
        if (j === i) return;
        assert.ok(
          !section.includes(explains(j + 1)),
          `slide ${position} carries slide ${j + 1}'s notes:\n${section}`,
        );
      });
    });

    // Nothing owns a deleted slide's notes, so nothing should be told them.
    for (const stray of deck.unowned) {
      assert.ok(!text.includes(stray), `an orphaned notes part was read in:\n${text}`);
    }
  }

  // And the scanner above can see a Notes line when there is one to see: if the
  // extraction stopped emitting them, or the regex stopped matching them, this
  // is the assertion that says so rather than a corpus of silent nulls.
  assert.ok(notesOwed > 0, "the corpus contains no notes at all");
  assert.equal(notesSeen, notesOwed, "a note that was owned was never read back");
});

/**
 * `TargetMode="External"` changes what the same string means.
 *
 * An external Target is a URI resolved against wherever the .pptx itself sits,
 * not a name inside the archive — so a deck can legally point at
 * `../notesSlides/notesSlide1.xml` on the lecturer's disk while an unrelated
 * part of the same name sits in the package. Reading the part would put words
 * in front of a student that their deck does not say on that slide, or on any.
 */
test("an external notes target names a file outside the package, not a part inside it", () => {
  const entries: Entry[] = [
    { name: "[Content_Types].xml", data: xml("<Types/>") },
    { name: "ppt/slides/slide1.xml", data: slide(["Mitosis"]) },
    {
      name: "ppt/slides/_rels/slide1.xml.rels",
      data: relationships([
        { type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" },
        { type: "notesSlide", target: "../notesSlides/notesSlide1.xml", external: true },
      ]),
    },
    { name: "ppt/notesSlides/notesSlide1.xml", data: slide(["Notes that belong to some other deck"]) },
  ];

  const text = extractPptx(zip(entries));
  assert.ok(text.includes("Mitosis"), `the slide itself is missing: ${text}`);
  assert.ok(!text.includes("some other deck"), `an external target was read as a part: ${text}`);
});

test("a zip bomb is refused instead of inflated", () => {
  // 512 MB of zeros in an archive of a few hundred KB.
  const bomb = zip([
    { name: "[Content_Types].xml", data: xml("<Types/>") },
    { name: "word/document.xml", data: Buffer.alloc(512 * 1024 * 1024) },
  ]);
  assert.ok(bomb.length < 2 * 1024 * 1024, `the bomb should be small on disk, was ${bomb.length}`);

  const before = process.memoryUsage().rss;
  assert.throws(() => extractDocx(bomb), ArchiveTooLargeError);
  const grew = (process.memoryUsage().rss - before) / 1024 / 1024;
  assert.ok(grew < 256, `inflated ${grew.toFixed(0)} MB before giving up`);
});

test("the budget is shared across entries, so splitting the bomb doesn't help", () => {
  // Eight slides of 16 MB each: every one is under the limit on its own.
  const chunk = Buffer.alloc(16 * 1024 * 1024);
  const entries: Entry[] = [{ name: "[Content_Types].xml", data: xml("<Types/>") }];
  for (let i = 1; i <= 8; i++) entries.push({ name: `ppt/slides/slide${i}.xml`, data: chunk });

  assert.throws(() => extractPptx(zip(entries)), ArchiveTooLargeError);
});

test("something that isn't a ZIP is rejected before anything is parsed", () => {
  assert.throws(() => extractDocx(Buffer.from("this is a plain text file, renamed")), /valid ZIP/);
});

test("the file kind comes from the MIME type, falling back to the extension", () => {
  assert.equal(officeKind(DOCX_MIME, "notes.docx"), "docx");
  assert.equal(officeKind(PPTX_MIME, "deck.pptx"), "pptx");
  // Browsers send an empty or generic type for these often enough to matter.
  assert.equal(officeKind("", "lecture-3.docx"), "docx");
  assert.equal(officeKind("application/octet-stream", "LECTURE.PPTX"), "pptx");
  assert.equal(officeKind("application/pdf", "paper.pdf"), null);
  assert.equal(officeKind("", "notes.txt"), null);
});
