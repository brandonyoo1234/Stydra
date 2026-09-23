/**
 * A panel a phone can use, behind a control a phone cannot see.
 *
 * `/pack/[id]`'s invite panel is the roster, the invite link, and the two
 * buttons that mint and revoke it — the whole of the referral loop, drawn
 * full-width and thumb-sized because it is meant to be used on a phone. The
 * only thing in the file that sets `showInvite` was a header button classed
 * `hidden sm:flex`. Under 640px, therefore, the flag could not become true and
 * the panel could not be opened: not hard to find, not awkward — absent, on the
 * device class the advertising buys. The Share button that brings `shareUrl`,
 * and with it the share panel, into existence was the same shape one state
 * variable over.
 *
 * Neither is a rendering bug and neither shows up in a type check: every line
 * is valid, the panel is written correctly, and the screen looks finished at
 * every width. What is missing is a door, and the way to see a missing door is
 * to ask each panel which controls open it and whether any of them is on screen
 * at the width the panel was built for.
 *
 * Two tests, because there are two ways for this to come back. The first names
 * the panels and asks the question directly. The second is the same rule with
 * nothing named: anywhere in the app, a control that a phone cannot see must
 * not be the only one that flips a piece of state.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { block, sources, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * A `hidden` that no breakpoint takes back.
 *
 * `hidden sm:flex` is display:none until 640px, which is every phone in
 * portrait. Its opposite, `sm:hidden`, is preceded by a colon and is exactly
 * the class that means "phones only" — flagging that would be the rule upside
 * down. `overflow-hidden` and `aria-hidden` are neither, and are ruled out by
 * the same character class.
 */
const invisibleOnAPhone = (openingTag: string) => /(?<![\w:-])hidden(?![\w-])/.test(openingTag);

type Control = { at: number; tag: string };

/**
 * Every control in a stretch of source, as its opening tag and where it starts.
 *
 * `<Link>` and `<a>` alongside `<button>`, so that answering this rule by
 * changing an element's name is not a way past it. The tag is walked rather
 * than matched with `[^>]*`, because the `>` in `onClick={() => …}` arrives
 * before the className on most of these.
 */
function controls(code: string): Control[] {
  const out: Control[] = [];
  for (const m of code.matchAll(/<(?:button|Link|a)\b/g)) out.push({ at: m.index ?? 0, tag: tag(code, m.index ?? 0) });
  return out;
}

/** A tag as one line, for a failure that says which control it means. */
const oneLine = (openingTag: string) => openingTag.replace(/\s+/g, " ").slice(0, 120);

// ── The panels, and the controls that open them ─────────────────────────────

/**
 * Each panel is named by the condition it is drawn under and by the call that
 * makes that condition true. Both are read out of the source, so a rename
 * fails here rather than quietly emptying the check.
 */
const PANELS: { file: string; name: string; gate: string; opens: string }[] = [
  {
    file: "app/pack/[id]/page.tsx",
    name: "the invite panel",
    gate: "isOwner && showInvite && !editMode",
    opens: "setShowInvite(",
  },
  {
    file: "app/pack/[id]/page.tsx",
    name: "the share panel",
    gate: "shareUrl && !editMode",
    // `sharePack`, not `generateShareLink`. The header control that brings
    // this panel into existence now mints *and* opens the phone's sheet, and
    // it does that by calling `sharePack`, whose first line is
    // `shareUrl ?? await generateShareLink()` — so the panel still appears and
    // the way in is still one press, it is just no longer the only thing the
    // press does. Reading the wrapper rather than the mint is what keeps this
    // entry describing the control a person actually presses.
    opens: "sharePack",
  },
];

test("a panel built for a phone has a way in a phone can see", () => {
  for (const panel of PANELS) {
    const code = withoutComments(src(panel.file));
    const gateAt = code.indexOf(panel.gate);
    assert.notEqual(gateAt, -1, `${panel.name} is no longer drawn under \`${panel.gate}\``);
    assert.equal(code.lastIndexOf(panel.gate), gateAt,
      `\`${panel.gate}\` is written twice now, so this is reading whichever came first`);

    // The panel itself, from the `{` opening its expression container.
    const open = code.lastIndexOf("{", gateAt);
    const end = open + block(code, open).length;
    const inside = controls(code.slice(open, end));

    // The premise, asserted rather than assumed: this panel's own controls are
    // on screen at every width, which is what makes "a phone is meant to use
    // it" a fact about the file instead of an opinion about the product. Hide
    // one deliberately and this fails — correctly, because the entry above has
    // then stopped describing a panel a phone is offered.
    assert.ok(inside.length > 0, `${panel.name} has no controls in it any more`);
    assert.deepEqual(
      inside.filter((c) => invisibleOnAPhone(c.tag)).map((c) => oneLine(c.tag)), [],
      `${panel.name} draws controls a phone cannot see, so it is no longer a panel this rule can ask about`,
    );

    // And the ways in: every control that makes the gate true, minus the ones
    // inside the panel. A toggle that only exists once the panel is open is not
    // a way in to it — that is the shape of the bug, not the fix for it.
    const ways = controls(code).filter((c) => c.tag.includes(panel.opens) && (c.at < open || c.at >= end));
    assert.ok(ways.length > 0, `nothing outside ${panel.name} calls \`${panel.opens}\`, so nothing opens it`);
    assert.ok(
      ways.some((c) => !invisibleOnAPhone(c.tag)),
      `every control that opens ${panel.name} is hidden below a breakpoint, so under 640px there is no way ` +
      `into a panel that is built to be used there: ${ways.map((c) => oneLine(c.tag)).join(" | ")}`,
    );
  }
});

// ── The same rule with nothing named ────────────────────────────────────────

test("no control a phone cannot see is the only one that sets a piece of state", () => {
  const offenders: string[] = [];
  for (const [file, source] of sources()) {
    const all = controls(withoutComments(source));
    for (const c of all) {
      if (!invisibleOnAPhone(c.tag)) continue;
      for (const m of c.tag.matchAll(/\bset[A-Z]\w*(?=\()/g)) {
        const setter = m[0];
        // Somewhere else in the same screen, on a control a phone can see. The
        // duplicate does not have to be the same button or say the same thing;
        // it only has to exist, because then the state has a road that does not
        // run through a breakpoint.
        const elsewhere = all.some((o) => o.at !== c.at && !invisibleOnAPhone(o.tag) && o.tag.includes(`${setter}(`));
        if (!elsewhere) offenders.push(`${file}: ${setter} — ${oneLine(c.tag)}`);
      }
    }
  }
  assert.deepEqual(offenders, [],
    "these are the only control that sets that state, and they are display:none under a breakpoint — " +
    "whatever the state draws, a phone cannot reach it");
});

test("both halves of that sweep actually catch something", () => {
  // Without this the sweep passes loudest when it has stopped working: a
  // controls() that finds nothing, or an invisibleOnAPhone() that matches
  // nothing, reports a clean tree forever.
  assert.ok(invisibleOnAPhone('<button className="rounded-full hidden sm:flex" />'),
    "`hidden sm:flex` — the defect this file was written for — reads as visible");
  assert.ok(invisibleOnAPhone('<button className="hidden" />'), "a plain `hidden` reads as visible");
  // The three near-misses, each of which would be the rule inverted or noise:
  // a control drawn only on phones, a box that clips, and a decoration.
  assert.ok(!invisibleOnAPhone('<button className="sm:hidden rounded-full" />'),
    "`sm:hidden` is the phone-only class, and reading it as phone-hidden turns this rule upside down");
  assert.ok(!invisibleOnAPhone('<button className="overflow-hidden" />'), "`overflow-hidden` is a clip, not a display");
  assert.ok(!invisibleOnAPhone('<button aria-hidden className="rounded-full" />'),
    "`aria-hidden` is a decoration marker, and every icon in the app carries one");

  // And the walk finds controls at all, on the file this rule was written for.
  const pack = controls(withoutComments(src("app/pack/[id]/page.tsx")));
  assert.ok(pack.length > 20, `only ${pack.length} controls found on the pack screen; the walk has stopped working`);
  assert.ok(pack.some((c) => c.tag.includes("setShowInvite(")), "the invite toggle is not being read as a control");
});
