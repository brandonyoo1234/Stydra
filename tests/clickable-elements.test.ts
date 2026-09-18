/**
 * Things you can click but cannot press.
 *
 * The toolkit grid on the signed-in home renders seven cards. Six are `<Link>`s.
 * The seventh — the AI tutor, the one card only a paying student sees — was a
 * `<div onClick>`, because it opens a panel that is already on the page rather
 * than navigating anywhere. A div takes no focus and answers no key, so there
 * was no keystroke that reached it: Tab went straight past the feature the
 * subscription is for. WCAG 2.1.1 is Level A.
 *
 * `tests/file-picker.test.ts` checks the same rule for one specific handler
 * (`ref.current?.click()`). This checks it for `onClick` generally, which is
 * where the next one of these will appear.
 *
 * Two things are deliberately allowed, both on a signature the code has to
 * actually carry rather than on a list of blessed line numbers:
 *
 *  - A full-screen click-away backdrop (`fixed inset-0`). Clicking outside an
 *    open menu to close it is a mouse idiom with no keyboard equivalent to
 *    break — Escape is the keyboard's way out, and the file has to show that it
 *    handles one. Adding a tabIndex here would put an empty tab stop in front of
 *    every overlay in the app.
 *  - A handler that only calls `stopPropagation`. That cancels somebody else's
 *    click; it starts nothing, so there is nothing for a keyboard to reach.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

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

/**
 * The opening tag that `at` sits inside: its name and its attribute list.
 *
 * The tag ends at the first `>` outside any braces — scanning for a bare `>`
 * finds the arrow in `onClick={() => …}` instead, which is most of what is
 * being read here.
 */
function openingTag(source: string, at: number): { name: string; attrs: string } {
  const start = source.lastIndexOf("<", at);
  const name = source.slice(start + 1).match(/^[A-Za-z][\w.]*/)?.[0] ?? "";
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return { name, attrs: source.slice(start, i) };
  }
  return { name, attrs: source.slice(start) };
}

/** The contents of the `{…}` that begins at or after `at`. */
function braced(source: string, at: number): string {
  const open = source.indexOf("{", at);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  return "";
}

/** Elements the browser already makes focusable and key-operable. */
const NATIVE = new Set(["button", "a", "label", "input", "select", "textarea", "summary"]);

/**
 * A hook or handler that gives the overlay a keyboard way out.
 *
 * Matched as a call — `useDropdownKeys<…>(` or `(` — because an import that
 * nothing calls, or a comment promising the hook is there, is exactly the state
 * this is meant to catch.
 */
const HANDLES_A_KEY = /"Escape"|useDropdownKeys\s*[<(]|useFullscreenDialog\s*[<(]/;

test("everything with a click handler can also be reached from a keyboard", () => {
  let checked = 0;
  const components = new Set<string>();

  for (const [path, source] of FILES) {
    for (const m of source.matchAll(/onClick=/g)) {
      checked++;
      const { name, attrs } = openingTag(source, m.index);
      const handler = braced(source, m.index + "onClick=".length);
      const where = `${path}: <${name} onClick={${handler.trim().slice(0, 60)}}>`;

      // next/link is the one component that takes an onClick and is defined
      // outside this repo, so the walk below cannot read what it renders. It
      // renders an `<a href>` — but only when it is given an href, which is
      // the half worth checking rather than assuming: an href is what makes it
      // land in the tab order and fire this handler from Enter, and a <Link>
      // without one is the mouse-only control this whole scan is about.
      if (name === "Link") {
        assert.match(
          attrs, /\bhref=/,
          `${where} — <Link> renders an anchor, and an anchor with no href takes ` +
          `no focus and answers no key. Give it an href, or use a <button type="button">.`,
        );
        continue;
      }

      // A custom component — the tag says nothing about what it renders, so
      // check the thing it renders instead (below, once).
      if (/^[A-Z]/.test(name)) {
        components.add(name);
        continue;
      }
      if (NATIVE.has(name)) continue;

      // Cancelling a click is not an action of its own.
      if (/^\(?\w*\)?\s*=>\s*\w+\.stopPropagation\(\);?$/.test(handler.trim())) continue;

      // A click-away backdrop, if the file shows a keyboard can dismiss it too.
      if (/fixed inset-0/.test(attrs)) {
        assert.match(
          withoutComments(source), HANDLES_A_KEY,
          `${where} is a click-away backdrop, but nothing in this file closes it ` +
          `from the keyboard — a mouse user can dismiss the overlay and nobody else can.`,
        );
        continue;
      }

      // Otherwise it has to have been given the behaviour a button has for free.
      assert.ok(
        /role="button"/.test(attrs) && /tabIndex/.test(attrs) && /onKeyDown/.test(attrs),
        `${where} — a <${name}> takes no focus and answers no key, so this is a ` +
        `mouse-only control. Use a <button type="button">; it gets Enter, Space and ` +
        `the focus ring in globals.css without any of this.`,
      );
    }
  }

  // Every custom component that takes an onClick has to bottom out in a real
  // control, or the tag name is just hiding the same div.
  for (const name of components) {
    const defined = FILES.find(([, s]) => new RegExp(`(?:function|const)\\s+${name}\\b`).test(s));
    assert.ok(defined, `<${name} onClick> is imported from outside app/ and components/ — check it by hand`);
    const from = defined[1].search(new RegExp(`(?:function|const)\\s+${name}\\b`));
    // A <button>, or an anchor with somewhere to go: both take focus in
    // sequence and both fire their onClick from Enter, which is the whole
    // property this scan is defending. A bare <a> with no href does neither,
    // and still fails here.
    assert.match(
      defined[1].slice(from, from + 1500), /<button|<a href=/,
      `<${name}> is handed an onClick but renders neither a <button> nor an <a href> — ` +
      `same mouse-only control, one indirection further away`,
    );
  }

  assert.ok(checked >= 150, `only ${checked} click handlers found — the scan is missing files`);
});

/** The tutor card's opening tag, wherever in the file it has moved to. */
function tutorCard(): { name: string; attrs: string } {
  const home = FILES.find(([p]) => p === "app/signed-in-home.tsx")![1];
  const at = home.indexOf('"open-ai-tutor"');
  assert.ok(at > 0, "nothing opens the AI tutor from the toolkit any more");
  return openingTag(home, at);
}

test("the card that opens the AI tutor is a real button", () => {
  // It is the only card in the toolkit that isn't a destination, and that is
  // exactly why it went wrong: the loop returns a <Link> for every href, and
  // this one needed a branch. The branch reached for a div.
  const { name, attrs } = tutorCard();
  assert.equal(name, "button", "the AI tutor card is not a button");
  assert.match(attrs, /type="button"/, "a <button> without a type submits the form it lands in");
});

test("the tutor card still looks like the six cards beside it", () => {
  // A button shrinks to its text and centres it; the <Link> cards don't. This
  // is the cost of the fix, and leaving it unpaid means the grid has one card
  // narrower than the rest with its heading in the middle.
  const { attrs } = tutorCard();
  assert.match(attrs, /w-full/, "the tutor card won't fill its grid cell");
  assert.match(attrs, /text-left/, "the tutor card's text will be centred, unlike every card beside it");
});
