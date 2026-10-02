/**
 * "Get the text" does not read the same files twice.
 *
 * The files stay selected after they are read, and the button stayed live
 * beside them: a second press sent the same files to a metered route and put
 * the same text in the notes box a second time. lib/picked-files.ts answers
 * "is this the batch already read" from name, size and modified time, since
 * the browser hands over a new File object on every pick.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sameBatch, alreadyRead, type BatchFile } from "../lib/picked-files";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

const f = (name: string, size = 1000, lastModified = 1_760_000_000_000): BatchFile => ({ name, size, lastModified });

test("the same files picked again are the same batch, whatever objects carry them", () => {
  assert.equal(sameBatch([f("week3.pdf")], [f("week3.pdf")]), true);
  // Five photos picked in another order are still the five pages already read.
  assert.equal(sameBatch([f("p1.jpg"), f("p2.jpg"), f("p3.jpg")], [f("p3.jpg"), f("p1.jpg"), f("p2.jpg")]), true);
});

test("a different name, size or modified time is a different batch", () => {
  assert.equal(sameBatch([f("week3.pdf")], [f("week4.pdf")]), false);
  assert.equal(sameBatch([f("week3.pdf", 1000)], [f("week3.pdf", 1001)]), false);
  // The same deck, edited and exported again under its old name.
  assert.equal(sameBatch([f("week3.pdf", 1000, 1)], [f("week3.pdf", 1000, 2)]), false);
});

test("more files, fewer files and no files are not the batch that was read", () => {
  assert.equal(sameBatch([f("p1.jpg")], [f("p1.jpg"), f("p2.jpg")]), false);
  assert.equal(sameBatch([f("p1.jpg"), f("p2.jpg")], [f("p1.jpg")]), false);
  // The same photo twice is not the same as two photos.
  assert.equal(sameBatch([f("p1.jpg"), f("p1.jpg")], [f("p1.jpg"), f("p2.jpg")]), false);
  assert.equal(sameBatch([f("p1.jpg"), f("p2.jpg")], [f("p1.jpg"), f("p1.jpg")]), false);
  assert.equal(sameBatch([], []), false);
  // Fields that hold the separator do not run into one another.
  assert.equal(sameBatch([f('a","1', 2, 3)], [f("a", 1, 3)]), false);
});

test("a batch is already read only while its text is still in the notes box", () => {
  const read = { files: [f("week3.pdf")], text: "  Enzymes lower activation energy.\n" };
  const notes = "My own line\n\nEnzymes lower activation energy.";
  assert.equal(alreadyRead(read, [f("week3.pdf")], notes), true);
  // Nothing has been read yet.
  assert.equal(alreadyRead(null, [f("week3.pdf")], notes), false);
  // A different selection is new material and is read.
  assert.equal(alreadyRead(read, [f("week4.pdf")], notes), false);
  // The student cleared the box, or took the text back out: they are asking for it again.
  assert.equal(alreadyRead(read, [f("week3.pdf")], ""), false);
  assert.equal(alreadyRead(read, [f("week3.pdf")], "My own line"), false);
  // A reading that came back empty is not one to hold the button on.
  assert.equal(alreadyRead({ files: [f("week3.pdf")], text: "  \n" }, [f("week3.pdf")], "anything"), false);
});

// ---- the page, by source ---------------------------------------------------

const page = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));

test("/upload remembers the batch it read, refuses to read it again and says so on the button", () => {
  const run = page.slice(page.indexOf("async function runExtractFromFiles()"));
  const body = run.slice(0, run.indexOf("async function runExtractFromYoutube()"));
  // Before any request, on the notes as they are now.
  const guard = body.indexOf("if (alreadyRead(readBatch, docFiles, notesRef.current)) return;");
  assert.notEqual(guard, -1, "a second press reads the same files again");
  assert.ok(guard < body.indexOf("fetchWithDeadline("), "the guard comes after the request it is there to stop");
  assert.match(body, /setReadBatch\(\{ files: docFiles, text: r\.data\.text \}\);/);
  assert.match(page, /const filesRead = alreadyRead\(readBatch, docFiles, notes\);/);
  assert.match(page, /disabled=\{extracting \|\| filesRead\}/);
  assert.match(page, /filesRead \? t\("uploads\.alreadyRead"\) : t\("upload\.extractText"\)/);
});
