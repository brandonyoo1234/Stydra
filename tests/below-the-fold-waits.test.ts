/**
 * `/`'s sections under the fold are laid out when they come near the screen,
 * not while the page is still arriving.
 *
 * `/` is thirteen thousand pixels tall on a phone and it streams in. Before
 * this, every stretch that arrived made the browser restyle and relay the whole
 * page again, on the thread the first button's script was waiting for, for
 * sections nobody could see yet. `content-visibility: auto` on each of them
 * leaves that work until the section nears the viewport, and the HTML keeps
 * every word, because it is only a class.
 *
 * Two things make that safe, and both are one keystroke from being lost:
 *
 * - The stand-in height. A skipped section is exactly as tall as its
 *   `contain-intrinsic-size`. With the `auto` keyword it is as tall as it last
 *   was once it has been drawn; without it, a section scrolled past and back
 *   shrinks to the stand-in again, and everything under it moves. And it needs
 *   one for the phone and one from `lg` up, or the desktop page spends its
 *   first scroll correcting phone-sized guesses.
 * - Which sections. The hero is the first screen, so skipping it would only
 *   delay the paint the visitor came for. `#how` holds the sticky scroll story,
 *   which measures its own box. Everything after it waits — the sections the
 *   header's `#toolkit`, `#pricing` and `#faq` links jump to included, since a
 *   skipped section still has a box to scroll to.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const page = withoutComments(src("app/landing-page.tsx"));

function laterTable(): Map<string, string> {
  const m = page.match(/const LATER = \{([\s\S]*?)\} as const;/);
  assert.ok(m, "app/landing-page.tsx declares the LATER table");
  const rows = new Map<string, string>();
  for (const r of m[1].matchAll(/(\w+):\s*"([^"]*)"/g)) rows.set(r[1], r[2]);
  assert.ok(rows.size > 0, "LATER has entries");
  return rows;
}

/** Every `<section …>` and `<footer …>` opening tag in the page, in order. */
function blocks(): { tag: string; attrs: string }[] {
  return [...page.matchAll(/<(section|footer)\b([^>]*)>/g)].map((m) => ({ tag: m[1], attrs: m[2] }));
}

test("each deferred section is skipped until it nears the screen and keeps a remembered stand-in at both widths", () => {
  for (const [name, cls] of laterTable()) {
    const parts = cls.split(/\s+/).filter(Boolean);
    assert.ok(parts.includes("[content-visibility:auto]"), `LATER.${name} carries content-visibility:auto`);
    const base = parts.filter((p) => p.startsWith("[contain-intrinsic-size:"));
    const wide = parts.filter((p) => p.startsWith("lg:[contain-intrinsic-size:"));
    assert.equal(base.length, 1, `LATER.${name} has one phone stand-in`);
    assert.equal(wide.length, 1, `LATER.${name} has one lg stand-in`);
    for (const p of [...base, ...wide]) {
      assert.match(p, /\[contain-intrinsic-size:auto_[1-9]\d*px\]$/, `LATER.${name}: ${p} must keep the "auto" keyword and a height`);
    }
    // Deferred is not hidden: nothing here may take the section's text away.
    assert.doesNotMatch(cls, /content-visibility:hidden|(^|\s)(lg:)?(hidden|invisible|sr-only)(\s|$)/, `LATER.${name} only defers`);
  }
});

test("the hero and #how are laid out at once; every section after #how, and the footer, waits", () => {
  const all = blocks();
  const table = laterTable();
  const how = all.findIndex((b) => /\bid="how"/.test(b.attrs));
  assert.equal(how, 1, "#how is the second section, straight after the hero");
  for (const b of all.slice(0, how + 1)) {
    assert.doesNotMatch(b.attrs, /LATER|content-visibility/, `the ${b.tag} before and at #how is not deferred: ${b.attrs.trim().slice(0, 80)}`);
  }
  const used: string[] = [];
  for (const b of all.slice(how + 1)) {
    const m = b.attrs.match(/\$\{LATER\.(\w+)\}/);
    assert.ok(m, `the ${b.tag} after #how is deferred: ${b.attrs.trim().slice(0, 80)}`);
    assert.ok(table.has(m[1]), `LATER.${m[1]} exists`);
    used.push(m[1]);
  }
  assert.equal(all.at(-1)?.tag, "footer", "the footer is the last block");
  assert.deepEqual([...used].sort(), [...table.keys()].sort(), "each LATER entry is used by exactly one block, and none is left over");
  assert.equal(new Set(used).size, used.length, "no two blocks share a stand-in");
});
