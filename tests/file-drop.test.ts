/**
 * A file let go beside the box, and a screenshot on the clipboard.
 *
 * /upload and /solve each took a dropped file on one dashed label and nowhere
 * else. A lecture PDF dragged from a folder onto the notes box, the heading or
 * the margin was the browser's to handle, and a browser opens a dropped file in
 * the tab: the app was replaced by a PDF viewer and the draft by nothing.
 * /solve also had no paste listener at all, on the one screen whose laptop
 * input is a screenshot.
 *
 * lib/file-drop.ts holds the decisions (what is a file drag, which pasted item
 * is the picture, what is left alone) and the listeners themselves, written
 * against the shape of `window` so they run here with no DOM. The last tests
 * read the two pages, because the rule there is that each one is listening.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isFileDrag, listenForFiles, pastedImage, pasteHasText, takesPagePhoto, type Listenable } from "../lib/file-drop";
import { canTryAnother, solveWall, solveWallOnArrival, type SolveWallKind } from "../lib/solve-wall";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

interface FakeFile { name: string; type: string }
const png: FakeFile = { name: "shot.png", type: "image/png" };
const pdf: FakeFile = { name: "sheet.pdf", type: "application/pdf" };
const fileItem = (f: FakeFile | null, type = f?.type ?? "") => ({ kind: "file", type, getAsFile: () => f });
const textItem = (type = "text/plain") => ({ kind: "string", type, getAsFile: () => null });

/** Something that takes listeners the way `window` does, and can fire them. */
function fakeWindow() {
  const held = new Map<string, Set<(event: Event) => void>>();
  const target: Listenable = {
    addEventListener(type, listener) {
      if (!held.has(type)) held.set(type, new Set());
      held.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      held.get(type)?.delete(listener);
    },
  };
  return {
    target,
    count: (type: string) => held.get(type)?.size ?? 0,
    fire(type: string, event: object) {
      for (const listener of held.get(type) ?? []) listener(event as Event);
    },
  };
}

/** An event that remembers whether its default was prevented. */
function fakeEvent<T extends object>(extra: T, alreadyPrevented = false) {
  const event = {
    defaultPrevented: alreadyPrevented,
    preventDefault() { event.defaultPrevented = true; },
    ...extra,
  };
  return event;
}

test("a drag is a file drag only when the browser says Files", () => {
  assert.equal(isFileDrag(["Files"]), true);
  assert.equal(isFileDrag(["text/uri-list", "Files"]), true);
  assert.equal(isFileDrag(["text/plain"]), false);
  assert.equal(isFileDrag(["text/plain", "text/html"]), false);
  assert.equal(isFileDrag([]), false);
  assert.equal(isFileDrag(null), false);
  assert.equal(isFileDrag(undefined), false);
  // A DOMStringList is array-like, not an array.
  assert.equal(isFileDrag({ length: 1, 0: "Files" }), true);
});

test("the first picture in a paste is the one taken", () => {
  const second = { name: "second.jpg", type: "image/jpeg" };
  assert.equal(pastedImage({ items: [textItem(), fileItem(png), fileItem(second)] }), png);
  assert.equal(pastedImage({ items: [fileItem(pdf), fileItem(second)] }), second);
});

test("a paste with no picture gives nothing", () => {
  assert.equal(pastedImage({ items: [textItem(), textItem("text/html")] }), null);
  assert.equal(pastedImage({ items: [fileItem(pdf)] }), null);
  assert.equal(pastedImage({ items: [] }), null);
  assert.equal(pastedImage({}), null);
  assert.equal(pastedImage(null), null);
  // An image item the browser could not turn into a file.
  assert.equal(pastedImage({ items: [fileItem(null, "image/png")] }), null);
});

test("a picture copied from a folder is found in files when items has none", () => {
  assert.equal(pastedImage({ items: [], files: [pdf, png] }), png);
  assert.equal(pastedImage({ files: [pdf] }), null);
});

test("a paste carries words only when it has a plain-text item", () => {
  assert.equal(pasteHasText({ items: [textItem(), fileItem(png)] }), true);
  assert.equal(pasteHasText({ items: [fileItem(png)] }), false);
  assert.equal(pasteHasText({ items: [textItem("text/html")] }), false);
  assert.equal(pasteHasText(null), false);
});

test("a file dragged over the page and let go is prevented both times and handed over once", () => {
  const w = fakeWindow();
  const got: unknown[] = [];
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: (files) => got.push(files) });

  const over = fakeEvent({ dataTransfer: { types: ["Files"], files: [png], dropEffect: "none" } });
  w.fire("dragover", over);
  assert.equal(over.defaultPrevented, true, "without this the browser refuses the drop and opens the file");
  assert.equal(over.dataTransfer.dropEffect, "copy");
  assert.deepEqual(got, []);

  const drop = fakeEvent({ dataTransfer: { types: ["Files"], files: [png] } });
  w.fire("drop", drop);
  assert.equal(drop.defaultPrevented, true);
  assert.deepEqual(got, [[png]]);
});

test("a drop the page's own box already took is not handed over a second time", () => {
  const w = fakeWindow();
  let calls = 0;
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: () => { calls++; } });
  const drop = fakeEvent({ dataTransfer: { types: ["Files"], files: [png] } }, true);
  w.fire("drop", drop);
  assert.equal(calls, 0);
  assert.equal(drop.defaultPrevented, true);
});

test("dragged text is left to the browser, over the page and on it", () => {
  const w = fakeWindow();
  let calls = 0;
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: () => { calls++; } });
  for (const type of ["dragover", "drop"]) {
    const event = fakeEvent({ dataTransfer: { types: ["text/plain"], files: [] } });
    w.fire(type, event);
    assert.equal(event.defaultPrevented, false, `${type} of selected text must keep its default`);
  }
  const bare = fakeEvent({ dataTransfer: null });
  w.fire("drop", bare);
  assert.equal(bare.defaultPrevented, false);
  assert.equal(calls, 0);
});

test("a pasted picture is taken and a pasted sentence is not touched", () => {
  const w = fakeWindow();
  const got: FakeFile[] = [];
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: () => {}, onPasteImage: (f) => got.push(f) });

  const words = fakeEvent({ clipboardData: { items: [textItem()] }, target: { tagName: "BODY" } });
  w.fire("paste", words);
  assert.equal(words.defaultPrevented, false);
  assert.deepEqual(got, []);

  const shot = fakeEvent({ clipboardData: { items: [fileItem(png)] }, target: { tagName: "BODY" } });
  w.fire("paste", shot);
  assert.equal(shot.defaultPrevented, true);
  assert.deepEqual(got, [png]);
});

test("in a text field, a paste that is words and a picture of them stays words", () => {
  const w = fakeWindow();
  const got: FakeFile[] = [];
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: () => {}, onPasteImage: (f) => got.push(f) });

  const cell = fakeEvent({ clipboardData: { items: [textItem(), fileItem(png)] }, target: { tagName: "TEXTAREA" } });
  w.fire("paste", cell);
  assert.equal(cell.defaultPrevented, false);
  assert.deepEqual(got, []);

  // A screenshot has no words in it, so a focused field does not keep it out.
  const shot = fakeEvent({ clipboardData: { items: [fileItem(png)] }, target: { tagName: "INPUT" } });
  w.fire("paste", shot);
  assert.deepEqual(got, [png]);
});

test("a page that takes no pasted picture does not listen for pastes", () => {
  const w = fakeWindow();
  listenForFiles<FakeFile[], FakeFile>(w.target, { onDrop: () => {} });
  assert.equal(w.count("paste"), 0);
  assert.equal(w.count("drop"), 1);
  assert.equal(w.count("dragover"), 1);
});

test("the function handed back stops every listener", () => {
  const w = fakeWindow();
  let calls = 0;
  const stop = listenForFiles<FakeFile[], FakeFile>(w.target, {
    onDrop: () => { calls++; },
    onPasteImage: () => { calls++; },
  });
  assert.deepEqual(["dragover", "drop", "paste"].map(w.count), [1, 1, 1]);
  stop();
  assert.deepEqual(["dragover", "drop", "paste"].map(w.count), [0, 0, 0]);
  w.fire("drop", fakeEvent({ dataTransfer: { types: ["Files"], files: [png] } }));
  assert.equal(calls, 0);
});

/**
 * The effect that listens: `useEffect(() => listenForFiles(window, {...}), [])`.
 * The arrow returns the call, so React is handed the function that stops it,
 * and the empty list means it is put up once and taken down on the way out.
 */
function listeningEffect(file: string): string {
  const source = readFileSync(join(ROOT, file), "utf8");
  const found = source.match(/useEffect\(\s*\(\) => listenForFiles<FileList, File>\(window, \{([\s\S]*?)\}\),\s*\[\],\s*\);/);
  assert.ok(found, `${file} must listen on window in an effect that returns listenForFiles' stop function`);
  return found[1];
}

test("/upload listens on the whole window for a dropped file and hands it to acceptFiles", () => {
  const body = listeningEffect("app/upload/page.tsx");
  assert.match(body, /onDrop:/);
  assert.doesNotMatch(body, /onPasteImage/, "a paste on /upload belongs to the notes box");
  const source = readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8");
  const drop = source.match(/pageDrop\.current = \(files\) => \{([\s\S]*?)\n    \};/);
  assert.ok(drop, "the page's drop handler");
  assert.match(drop[1], /if \(!pickerDrawn\.current \|\| streaming \|\| extracting \|\| files\.length === 0\) return;/);
  assert.match(drop[1], /setMode\("pdf"\)/);
  assert.match(drop[1], /void acceptFiles\(files, /);
});

/**
 * /upload's picker is one of two screens: it is drawn under
 * `!hasContent && !streaming`, and a pack that has been written takes its
 * place. A file let go over that pack went into the picker all the same —
 * read on the build before this: the pack stayed up, and "New pack" then
 * opened the file tab instead of the notes box, with "Unsupported file" under
 * it when the file had been a .zip.
 */
test("/upload takes a page drop only while its picker is drawn", () => {
  const source = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
  // The gate is the picker's own condition, read after every render.
  assert.match(source, /const pickerDrawn = useRef\(true\);/);
  assert.match(source, /useEffect\(\(\) => \{ pickerDrawn\.current = !hasContent && !streaming; \}\);/);
  assert.equal([...source.matchAll(/pickerDrawn\.current = /g)].length, 1, "one place says whether the picker is drawn");
  assert.ok(source.includes("{!hasContent && !streaming && ("), "the picker is drawn under some other condition now");
  // And it is asked before anything else the handler does.
  const drop = source.match(/pageDrop\.current = \(files\) => \{([\s\S]*?)\n    \};/);
  assert.ok(drop, "the page's drop handler");
  const gate = drop[1].indexOf("if (!pickerDrawn.current ||");
  assert.ok(gate >= 0, "a file dropped over a finished pack is taken");
  for (const act of ["acceptFiles(", "setMode("]) {
    assert.ok(drop[1].indexOf(act) > gate, `${act} runs before the page asks whether the picker is drawn`);
  }
});

/**
 * The file tab is where a taken file is listed. Opened before the file was
 * looked at, it was also where a refused one left the student: a .zip let go
 * on the notes box put an empty dashed box over the draft, with the sentence
 * that it could not be used.
 */
test("/upload opens the file tab for a dropped file only once it has been taken", () => {
  const source = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
  const drop = source.match(/pageDrop\.current = \(files\) => \{([\s\S]*?)\n    \};/);
  assert.ok(drop, "the page's drop handler");
  // The handler hands the opening over and does none of its own: `acceptFiles`
  // is the one that knows when the selection has been looked at.
  assert.match(drop[1], /void acceptFiles\(files, \(\) => setMode\("pdf"\)\);/);
  assert.equal([...drop[1].matchAll(/setMode\(/g)].length, 1, "the tab is switched somewhere else in the handler too");
  assert.doesNotMatch(drop[1], /\.then\(/, "the tab waits for the whole of acceptFiles again, redraw included");

  // What `acceptFiles` answers: yes on the one path that lists the files, no
  // on every path that refused them, lost the race, or filled the notes box.
  const from = source.indexOf("async function acceptFiles(list: FileList | null, shown?: () => void): Promise<boolean> {");
  const to = source.indexOf("const pickerDrawn = useRef(true);");
  assert.ok(from > 0 && to > from, "acceptFiles no longer says whether it took the files");
  const fn = source.slice(from, to);
  // Nothing before the sort opens it: that is every refusal of a file type,
  // and the notes file, which opens the notes box instead.
  const sortedOk = fn.indexOf("const { chosen: picked0, ignored } = sorted;");
  assert.ok(sortedOk > 0, "the line a selection reaches once it has been sorted and not refused");
  assert.ok(!fn.slice(0, sortedOk).includes("shown?.("), "the file tab is opened for a selection nobody has sorted yet");
  assert.equal([...fn.matchAll(/shown\?\.\(\)/g)].length, 2, "the tab is opened once for photos and once for everything else");
  assert.doesNotMatch(fn, /\breturn;/, "a path out of acceptFiles gives no answer");
  assert.equal([...fn.matchAll(/return true;/g)].length, 1);
  assert.match(fn, /setDocFiles\(chosen\);[^}]*return true;\s*\}/, "yes is said before the files are listed");
  for (const refusal of [
    /setError\(t\("uploads\.failed"\)\);\s*return false;/,
    /setMode\("text"\);\s*setTopicOpen\(false\);\s*return false;/,
    /if \(sorted === null\) return false;/,
    /t\("uploads\.unsupported", \{ formats: imageFormats\(locale\) \}\),\s*\);\s*return false;/,
    /\{ size: tooBig\.size, limit: tooBig\.limit \}\)\);\s*return false;/,
  ]) assert.match(fn, refusal);
  assert.equal([...fn.matchAll(/if \(seq !== pickSeq\.current\) return false;/g)].length, 2, "a superseded pick opens no tab");
});

/**
 * Photos are the one selection with a wait in the middle: each is redrawn
 * before it is weighed, one at a time (lib/photo-downscale.ts), and what the
 * screen says meanwhile, "5 photos selected / Loading", is drawn on the file
 * tab alone. With the tab opened only after `acceptFiles` had finished, five
 * photos let go on the notes box changed nothing on the screen for the whole
 * of the redraw, the notes' Generate button stayed live under them, and a
 * pack begun in that window had the photos listed behind it when they were
 * done: the file tab again for "New pack", by the other road.
 */
test("/upload opens the file tab for dropped photos before it redraws them, and lists none behind a pack begun meanwhile", () => {
  const source = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
  const from = source.indexOf("async function acceptFiles(list: FileList | null, shown?: () => void): Promise<boolean> {");
  const to = source.indexOf("const pickerDrawn = useRef(true);");
  assert.ok(from > 0 && to > from, "acceptFiles no longer takes the way to open the file tab");
  const fn = source.slice(from, to);

  // The wait is drawn in one place, and that place is the file tab.
  assert.equal([...source.matchAll(/\{preparing > 0 \? \(/g)].length, 1);
  const tab = source.indexOf('{mode === "pdf" && (\n              <div>');
  const spinner = source.indexOf("{preparing > 0 ? (");
  assert.ok(tab > 0 && spinner > tab, "the redraw is drawn somewhere other than the file tab; this test's premise has moved");

  // So the tab is open, and the count up, before the first photo is touched.
  const open = fn.indexOf("shown?.();");
  const count = fn.indexOf("setPreparing(chosen.length);");
  const wait = fn.indexOf("chosen = await downscalePhotos(chosen);");
  assert.ok(open > 0 && count > open && wait > count, "dropped photos are redrawn behind whatever tab they were dropped on");
  assert.match(fn, /const redrawn = uploadFileKind\(chosen\) === "photos";\s*if \(redrawn\) \{\s*shown\?\.\(\);\s*setPreparing\(chosen\.length\);\s*try \{/);
  // Once, though: a student who went to another tab during the redraw is not
  // pulled back when it ends.
  assert.match(fn, /setDocFiles\(chosen\);\s*if \(!redrawn\) shown\?\.\(\);\s*return true;/);

  // And after the wait the picker is asked for again, before anything is set.
  const after = fn.slice(wait);
  const gate = after.indexOf("if (!pickerDrawn.current) return false;");
  assert.ok(gate > 0, "photos redrawn while a pack was started are listed behind it");
  for (const act of ["overUploadLimit(", "setError(", "clearForNewInput(", "setIgnored(", "setDocFiles("]) {
    assert.ok(after.indexOf(act) > gate, `${act} runs before the page asks whether its picker is still drawn`);
  }
});

test("/solve listens on the whole window for a dropped file and a pasted picture, both through handleFile", () => {
  const body = listeningEffect("app/solve/page.tsx");
  assert.match(body, /onDrop: \(files\) => pageFile\.current\(files\[0\]\)/);
  assert.match(body, /onPasteImage: \(file\) => pageFile\.current\(file\)/);
  const source = readFileSync(join(ROOT, "app/solve/page.tsx"), "utf8");
  assert.match(
    source,
    /const closed = !takesPagePhoto\(\{ photo: image !== null, pickerReplaced: !!wall\?\.replacesPicker \}\);/,
  );
  assert.match(source, /pageFile\.current = \(file\) => \{\s*if \(file && !closed\) void handleFile\(file\);\s*\};/);
});

/**
 * What /solve hands `takesPagePhoto`, built the way the page builds it: the
 * wall from lib/solve-wall.ts, and a photo that is either held or not.
 */
function solveScreen(s: { refused: SolveWallKind | null; arrival: SolveWallKind | null; photo: boolean; answer: boolean }) {
  return { photo: s.photo, pickerReplaced: !!solveWall(s)?.replacesPicker };
}

test("the fifth of five answers, read with its photo still held, is not replaced by a paste or a drop", () => {
  const arrival = solveWallOnArrival({ used: 5, quota: 5 }, "free");
  assert.equal(arrival, "free");
  const screen = { refused: null, arrival, photo: true, answer: true };
  // No wall on this screen (it waits for the photo), which is why a gate that
  // asked only the wall let the paste through.
  assert.equal(solveWall(screen), null);
  assert.equal(canTryAnother(screen), false);
  assert.equal(takesPagePhoto(solveScreen(screen)), false);
});

test("the page takes a dropped or pasted picture exactly when the picker is drawn", () => {
  const kinds: (SolveWallKind | null)[] = [null, "free", "plan"];
  for (const refused of kinds) for (const arrival of kinds) for (const photo of [false, true]) for (const answer of [false, true]) {
    const screen = { refused, arrival, photo, answer };
    // The page's own condition for drawing the picker, pinned in
    // tests/solve-wall-on-arrival.test.ts: `!image && !wall?.replacesPicker`.
    const pickerDrawn = !photo && !solveWall(screen)?.replacesPicker;
    assert.equal(takesPagePhoto(solveScreen(screen)), pickerDrawn, JSON.stringify(screen));
    // A photo held is never replaced, whatever else is on the screen: an
    // analysis out for it, an answer under it, or a refusal about it.
    if (photo) assert.equal(takesPagePhoto(solveScreen(screen)), false, JSON.stringify(screen));
    // Once the count says the month is spent, "Try another problem" is
    // withheld to protect the answer, and no drop or paste gets to do what
    // that button would have, with the photo held or without it.
    if (answer && arrival !== null) assert.equal(takesPagePhoto(solveScreen(screen)), false, JSON.stringify(screen));
  }
});

test("with solves left and no photo, the picker's page still takes one, over a kept answer too", () => {
  assert.equal(takesPagePhoto(solveScreen({ refused: null, arrival: null, photo: false, answer: false })), true);
  assert.equal(takesPagePhoto(solveScreen({ refused: null, arrival: null, photo: false, answer: true })), true);
});

test("/solve's page handler runs handleFile from nowhere but behind that gate", () => {
  const source = readFileSync(join(ROOT, "app/solve/page.tsx"), "utf8");
  const picker = source.indexOf("{!image && !wall?.replacesPicker && (");
  const preview = source.indexOf("{image && !hint && (");
  assert.ok(picker > 0 && preview > picker, "the picker block, then the preview");
  const calls = [...source.matchAll(/void handleFile\(/g)].map((m) => m.index);
  assert.equal(calls.length, 4, "the page handler and the picker's three inputs");
  const outside = calls.filter((at) => at < picker || at > preview);
  assert.equal(outside.length, 1);
  assert.match(source.slice(outside[0] - 30, outside[0]), /if \(file && !closed\) $/);
});
