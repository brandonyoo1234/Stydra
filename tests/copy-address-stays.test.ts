/**
 * The support address does not leave the screen to tell you about itself.
 *
 * /terms and /privacy hand a reader exactly one thing they can act on: an email
 * address, sitting inside a paragraph of legal text. It is the route to a
 * refund, to a data request and to closing an account, and it is a button
 * because clicking it copies it.
 *
 * Which is what made its failure state the wrong shape. `copyText` returns
 * false exactly where there is no clipboard to write to — a plain-http origin,
 * a school network that terminates TLS at a proxy, a Safari write outside a
 * user gesture — and the button answered that by replacing the address with the
 * words "Select and copy — press Ctrl/Cmd+C". An instruction printed in the
 * space where the thing it is an instruction about used to be, for two seconds,
 * to the one reader who has just been told the app cannot do it for them.
 *
 * So the rule is that whatever a copy ends in, the address is still there to be
 * read — checked over every state `CopyState` declares rather than the three
 * that exist today, and over the words themselves, which cannot reach a screen
 * except through the function that keeps the address beside them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { copyLabel } from "../components/CopyEmail";
import type { CopyState } from "../lib/clipboard";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The states a copy control can end in, read off the type that declares them. */
function copyStates(): CopyState[] {
  const code = withoutComments(src("lib/clipboard.ts"));
  const decl = /export type CopyState\s*=([^;]+);/.exec(code);
  assert.ok(decl, "lib/clipboard.ts no longer declares CopyState");
  const states = [...decl[1].matchAll(/"([^"]+)"/g)].map((m) => m[1] as CopyState);
  // A floor, so a union this stopped matching fails rather than passing over
  // an empty list.
  assert.ok(states.length >= 3, `expected the copy states, found [${states.join(", ")}]`);
  return states;
}

/** A stand-in for the address, so this checks the rule and not the spelling. */
const ADDRESS = "someone@example.test";

test("whatever a copy ends in, the address is still on the screen", () => {
  for (const state of copyStates()) {
    const label = copyLabel(ADDRESS, state);
    assert.ok(
      label.includes(ADDRESS),
      `"${state}" takes the address off the screen and leaves "${label}" — ` +
      `on /terms and /privacy that address is the whole of what the reader can act on`,
    );
  }
});

test("and the reader can still tell which state it is in", () => {
  // The other half of the same rule: keeping the address is not an excuse to
  // stop reporting, or a failed copy becomes a silent one.
  const states = copyStates();
  const labels = new Set(states.map((s) => copyLabel(ADDRESS, s)));
  assert.equal(labels.size, states.length, "two states read exactly the same");
});

test("the address is a destination and a copy, never only a destination", () => {
  // The control is an `<a href="mailto:…">` now, because "email us within 7
  // days for a full refund" asks the reader to send a message and a clipboard
  // write is only the first of four steps towards one.
  //
  // The copy stays, and that is the rule rather than a hedge. Most of this
  // product's paid traffic arrives inside Instagram's in-app browser, where
  // `mailto:` frequently does nothing at all and does it silently — so a bare
  // anchor hands that reader nothing, and a reader who has just been promised
  // a refund is the last one to hand nothing to. Both on one gesture, or the
  // failure mode is invisible to everyone who is not in a webview.
  const code = withoutComments(src("components/CopyEmail.tsx"));
  const at = code.indexOf("export function CopyEmail(");
  assert.ok(at > 0, "components/CopyEmail.tsx no longer exports CopyEmail");
  const rendered = code.slice(at);

  assert.match(rendered, /href=\{SUPPORT_MAILTO\}/, "the address stopped being a destination");
  assert.match(
    rendered,
    /onClick=\{[^}]*handleCopy\(\)/,
    "the address is a bare mailto: again — in an in-app browser that is a tap that does nothing",
  );
  assert.match(code, /copyText\(EMAIL\)/, "handleCopy no longer writes the address to the clipboard");
  // And no `preventDefault`, or the anchor is decoration and the composer
  // never opens for the readers whose mail client works.
  assert.doesNotMatch(rendered, /preventDefault/, "the click is cancelled, so only the copy ever happens");
});

test("the words about a copy cannot reach a screen without the address", () => {
  const code = withoutComments(src("components/CopyEmail.tsx"));
  const at = code.indexOf("export function copyLabel");
  assert.ok(at > 0, "components/CopyEmail.tsx no longer exports copyLabel");
  const body = block(code, code.indexOf("{", code.indexOf(")", at)));
  const from = code.indexOf(body);
  const to = from + body.length;

  for (const name of ["OK", "FAILED"]) {
    const uses = [...code.matchAll(new RegExp(`\\b${name}\\b`, "g"))]
      // Its own declaration, which is where the sentence is written down.
      .filter((m) => !/\bconst\s*$/.test(code.slice(Math.max(0, m.index - 10), m.index)))
      .map((m) => m.index);
    assert.ok(uses.length > 0, `${name} is declared and never used`);
    for (const use of uses) {
      assert.ok(
        use >= from && use < to,
        `${name} is read outside copyLabel, so it can be put on screen on its ` +
        `own — which is how the address came to be replaced by a sentence ` +
        `telling the reader to select the address`,
      );
    }
  }
});
