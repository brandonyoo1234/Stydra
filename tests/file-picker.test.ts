/**
 * A file picker you can only open with a mouse.
 *
 * Three screens hid the real `<input type="file">` behind `className="hidden"`
 * — display:none, which takes an element out of the tab order entirely — and
 * opened it from `onClick` on a plain `<div>`. A div is not focusable and has
 * no key handling, so there was no sequence of keystrokes that reached the
 * picker: /upload could not take a file, /solve could not take a photo of a
 * problem, /profile could not change an avatar. Not "awkward" — impossible.
 * WCAG 2.1.1 is Level A, and /upload is where the search landing pages now
 * send everyone.
 *
 * The fix has no JavaScript in it. `sr-only` hides the input visually while
 * leaving it focusable and announced, and a `<label htmlFor>` wrapping the drop
 * zone makes a click anywhere in the zone open the picker the way the browser
 * has always done it. These tests read the source, because the rule is about
 * which element carries the behaviour and there is no DOM here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** Every .tsx under app/ and components/, as [path, source]. */
function screens(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".tsx")) out.push([rel, readFileSync(join(ROOT, rel), "utf8")]);
    }
  };
  walk("app");
  walk("components");
  return out;
}

const FILES = screens();

/** The JSX tag whose attribute list contains `at`. */
function enclosingTag(source: string, at: number): string {
  const before = source.slice(0, at);
  return before.slice(before.lastIndexOf("<") + 1).match(/^[A-Za-z][\w.]*/)?.[0] ?? "";
}

test("nothing opens a file picker from an element a keyboard can't press", () => {
  let found = 0;
  for (const [path, source] of FILES) {
    for (const m of source.matchAll(/(\w+)\.current\?\.click\(\)/g)) {
      found++;
      const tag = enclosingTag(source, m.index);
      // PREMISE UPDATED 2026-10-02 (w37): /try's photo control is a
      // `<label htmlFor>` — what this file asks for — so that a tap opens the
      // picker before React has loaded. A label is not pressed by a key, so it
      // is made one a keyboard can press: `role="button"`, in the tab order,
      // and a key handler that forwards Enter and Space. That handler is the
      // one forwarding allowed outside a button, and only on a label that is
      // all three.
      if (tag === "label") {
        const open = source.slice(source.lastIndexOf("<label", m.index), m.index);
        assert.match(open, /htmlFor=/, `${path}: a label forwards a click without naming its input`);
        assert.match(open, /role="button"/, `${path}: a label forwards a click without being a button to a screen reader`);
        assert.match(open, /tabIndex=\{0\}/, `${path}: a label forwards a click from outside the tab order`);
        assert.match(open, /onKeyDown=\{[\s\S]*$/, `${path}: a label forwards a click from something other than a key`);
        continue;
      }
      assert.equal(
        tag, "button",
        `${path}: <${tag}> forwards a click to ${m[1]} — a div can't be tabbed to or pressed, ` +
        `so this is the only way in and it needs a mouse. Use a <label htmlFor> and an sr-only input.`,
      );
    }
  }
  // The rule checks nothing if the pattern has been renamed out from under it.
  assert.ok(found > 0, "no click-forwarding left to check — has the pattern changed?");
});

test("every file input is somewhere a Tab key can land", () => {
  const inputs = FILES.flatMap(([path, source]) =>
    [...source.matchAll(/<input[^>]*type="file"[\s\S]{0,3000}?\/>/g)].map((m) => ({
      path, source, tag: m[0],
    })),
  );
  // /upload, /solve (two: file and camera), /profile, /settings, and /try's
  // photo button — PREMISE UPDATED 2026-09-07: the demo reads a photograph now.
  //
  // The window on the tag body is generous on purpose. It was 900 characters,
  // and /upload's input — attributes, an onChange, and the comments explaining
  // it — was 949 with the picker list renamed, so a rename in another file
  // dropped an input out of this scan altogether. The count below is what says
  // so, but it says it as "added or removed", which is not what happened. A
  // bound that trips on ordinary editing is a scan that quietly stops looking.
  assert.equal(inputs.length, 6, "a file input was added or removed — check it the same way");

  for (const { path, source, tag } of inputs) {
    const id = tag.match(/id="([^"]+)"/)?.[1];
    const ref = tag.match(/ref=\{(\w+)\}/)?.[1];
    if (tag.includes("sr-only")) {
      // Visually hidden but focusable: it needs a label, or it is a control
      // announced as nothing at all.
      assert.ok(id, `${path}: an sr-only file input needs an id for its label to point at`);
      assert.match(source, new RegExp(`htmlFor="${id}"`), `${path}: nothing labels #${id}`);
      continue;
    }
    // Otherwise it may be display:none, but only behind a real button.
    assert.ok(
      ref && source.includes(`<button`) && source.includes(`${ref}.current?.click()`),
      `${path}: this file input is hidden from the tab order and no button opens it`,
    );
  }
});

test("picking the same file twice still does something", () => {
  // `change` fires on an <input type="file"> only when the committed selection
  // differs from the value already on it. Nothing clears that value on its own,
  // so re-picking the file you just picked queues no event, and every handler
  // downstream — the success path and the "that didn't load" path alike — is
  // never reached. The picker opens, closes, and the screen does not move.
  //
  // Which is a bug wherever a screen expects a second attempt, and /solve is
  // built entirely out of them: Try another problem returns to this input, and
  // the second page of a worksheet is the same file picked twice. /settings and
  // /profile had already met it — "pick a smaller one" did nothing when the
  // smaller one had the same name — and cleared theirs. /solve had not.
  const inputs = FILES.flatMap(([path, source]) =>
    [...source.matchAll(/<input[^>]*type="file"[\s\S]{0,3000}?\/>/g)].map((m) => ({ path, tag: m[0] })),
  );
  assert.equal(inputs.length, 6, "a file input was added or removed — check it the same way");

  for (const { path, tag } of inputs) {
    const id = tag.match(/id="([^"]+)"/)?.[1] ?? tag.match(/ref=\{(\w+)\}/)?.[1] ?? "?";
    assert.match(
      tag,
      /e\.target\.value = ""/,
      `${path}: #${id} never clears its value, so choosing the same file again is silently ignored`,
    );
  }
});

test("the drop zones are labels, so a click anywhere in them still opens the picker", () => {
  // The behaviour used to live in an onClick. Moving it to the label is what
  // makes the keyboard path work without a second implementation, so the zones
  // have to actually be labels — a div with role="button" would need its own
  // Enter and Space handling and would still leave the input unlabelled.
  for (const page of ["app/upload/page.tsx", "app/solve/page.tsx"]) {
    const source = FILES.find(([p]) => p === page)![1];
    const zone = source.match(/<label[^>]*htmlFor="[^"]*"[^>]*>/g) ?? [];
    assert.ok(
      zone.some((l) => l.includes("onDrop") || /cursor-pointer/.test(l)),
      `${page}: the drop zone is not a label`,
    );
    assert.match(source, /onDrop=/, `${page}: dropping a file onto the zone stopped working`);
  }
});

test("every label points at a control that exists", () => {
  // A label whose `htmlFor` names nothing is the same as no label: the click
  // stops going anywhere and the control loses its name. That is the failure
  // mode of this whole fix — the behaviour now lives in an attribute rather
  // than in a handler, and a typo in an attribute is silent. Checked across the
  // app, not just here, because it is true of every form on it.
  let checked = 0;
  for (const [path, source] of FILES) {
    for (const m of source.matchAll(/htmlFor="([^"]+)"/g)) {
      checked++;
      assert.ok(
        source.includes(`id="${m[1]}"`),
        `${path}: <label htmlFor="${m[1]}"> — nothing on this page has that id`,
      );
    }
  }
  assert.ok(checked >= 12, `only ${checked} labels found — the scan is missing files`);
});

test("a keyboard focus on the hidden input shows on the zone it belongs to", () => {
  // globals.css draws a ring on a, button and [role=button] — an sr-only input
  // is none of those, and it is 1px in a corner, so without this the focus is
  // simply invisible. `peer` is the input; the ring goes on its sibling.
  for (const [path, source] of FILES) {
    for (const m of source.matchAll(/<input[^>]*type="file"[\s\S]{0,3000}?\/>/g)) {
      if (!m[0].includes("sr-only")) continue;
      assert.match(m[0], /className="peer sr-only"/, `${path}: sr-only input isn't a peer`);
    }
    if (!source.includes("peer sr-only")) continue;
    assert.match(
      source, /peer-focus-visible:\[outline:2px_solid_var\(--primary\)\]/,
      `${path}: focus on the file input isn't drawn anywhere`,
    );
  }
});
