/**
 * The red line that outlives what it was about.
 *
 * Two ways a message can stop being true while it is still on the screen, and
 * this app had one of each.
 *
 * On /try, a signed-in visitor pressed "Save to my library", the insert was
 * refused, and a red alert said so. They gave up on saving, edited their notes,
 * and pressed Generate again. `setCards([])` takes the whole panel off screen
 * while the new pack streams, which is why nobody caught this by reading: the
 * notice goes away, and it comes back. The new pack lands, the panel remounts,
 * and there is the same red alert about a pack that has never been saved and
 * was never asked to be. So: **a new attempt starts with nothing on screen
 * about the last one.**
 *
 * On /friends, `actionError` held the output of `t(...)` rather than a code, so
 * the sentence was frozen in whatever language was loaded when the button
 * failed. app/language-provider.tsx settles the locale in two stages — the
 * browser's guess, then `profiles.language` — so a student whose phone boots in
 * English and whose profile says Sinhala could press Accept, watch it fail, and
 * then watch every string on the page redraw in Sinhala except the one red line
 * telling them something went wrong. So: **no state on that page holds a
 * finished sentence.**
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TRY = withoutComments(src("app/try/page.tsx"));
const FRIENDS = withoutComments(src("app/friends/page.tsx"));

// ── /try: a new run says nothing about the last one ────────────────────────

/**
 * State that holds something gone wrong, by name — the same signal
 * tests/status-announced.test.ts reads, and for the same reason: there is no
 * DOM, and the naming on these screens is consistent enough to be one.
 *
 * `copied` is deliberately not in here. It says something worked, it clears
 * itself two seconds later, and it is drawn as the label on the button that
 * set it rather than as a notice about an attempt.
 */
const NOTICE = /const \[(\w*(?:[Ee]rror|[Ff]ail\w*|[Bb]locked|[Oo]ffer\w*|[Mm]sg|[Mm]essage|[Nn]otice|[Ww]arning)\w*), (set\w+)\]/g;

/**
 * The JSX regions this page announces, innermost first — every `role="alert"`
 * walked back to the `{…}` that decides whether it is on the screen at all.
 *
 * Found rather than listed, so a notice added tomorrow is in scope tomorrow.
 */
function alertRegions(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/role="alert"/g)) {
    for (let i = m.index; i >= 0; i--) {
      if (code[i] !== "{") continue;
      // The nearest `{` still open where the attribute is — a style object
      // that closed before it is not what put this on the screen.
      const end = blockEnd(code, i);
      if (end <= m.index) continue;
      out.push(code.slice(i, end));
      break;
    }
  }
  assert.notEqual(out.length, 0, "no announced region found — did the scan stop matching?");
  return out;
}

/**
 * Notices the visitor can actually be shown: the ones whose name gates an
 * announced region, or a region nested inside one. `offerAccount` is the second
 * kind — it draws the signup button *inside* the error alert, and it is as much
 * a statement about the last attempt as the sentence above it.
 */
function noticesShown(code: string): { name: string; setter: string }[] {
  const declared = [...code.matchAll(NOTICE)].map((m) => ({ name: m[1], setter: m[2] }));
  const regions = alertRegions(code);
  return declared.filter(({ name }) =>
    regions.some((r) => new RegExp(`[{&|(]\\s*!?\\s*${name}\\s*(?:&&|\\?)`).test(r)),
  );
}

/** Whether an effect writes this notice — i.e. whether it re-derives itself. */
function writtenByEffect(code: string, setter: string): boolean {
  for (const m of code.matchAll(/useEffect\(/g)) {
    const body = code.slice(m.index, closeParen(code, m.index + "useEffect".length));
    if (body.includes(`${setter}(`)) return true;
  }
  return false;
}

/**
 * What `runGenerate` wipes before it streams — from the first line of the reset
 * to `setStreaming(true)`.
 *
 * Not the whole function: the short-notes branch above it *raises* an error on
 * purpose and returns, and a slice that swallowed it would read that as a
 * clear.
 */
function resetBlock(): string {
  const start = TRY.indexOf("async function runGenerate()");
  assert.ok(start > 0, "runGenerate moved");
  const from = TRY.indexOf("setError(null);", start);
  const to = TRY.indexOf("setStreaming(true);", start);
  assert.ok(from > start && to > from, "runGenerate's reset moved");
  return TRY.slice(from, to);
}

test("a new pack starts with nothing on screen about the last one", () => {
  const reset = resetBlock();
  // Effect-written notices are excluded because they answer the pack that is
  // on screen rather than an attempt that is over: `carryBlocked` is recomputed
  // from a fresh `savePendingPack` the moment the new pack lands, so clearing
  // it here would only blank a line that is about to be rewritten anyway.
  const carried = noticesShown(TRY).filter((n) => !writtenByEffect(TRY, n.setter));
  const stale = carried
    .filter(({ setter }) => !new RegExp(`${setter}\\((?:false|null)\\)`).test(reset))
    .map(({ name }) => `${name} survives into the next generate`);
  assert.deepEqual(stale, [],
    "the panel remounts with the new pack and this is still on it — a red alert about an attempt the visitor already abandoned");
});

test("the notices on the demo are still being found", () => {
  // Not a target to hit: these three are what was there when the rule was
  // written, so a scan that quietly stops matching the shape it looks for is
  // noticed rather than passing by looking at nothing.
  const names = noticesShown(TRY).map((n) => n.name).sort();
  for (const expected of ["error", "offerAccount", "saveFailed"]) {
    assert.ok(names.includes(expected), `${expected} stopped being scanned — found ${names.join(", ")}`);
  }
});

test("the save failure is the one this fix was about", () => {
  // Named on its own, because the other two were already cleared and this one
  // is the whole defect: a save that failed, and a pack that replaced it.
  assert.match(resetBlock(), /setSaveFailed\(false\)/,
    "we couldn't save that pack — about a pack that has never been saved");
});

// ── /friends: the sentence is chosen in the language on screen ─────────────

test("no state on the friends screen holds a finished sentence", () => {
  // The shape of the bug in general, not just the one instance of it: a `t(…)`
  // handed to a setter is a sentence that stops following the language the
  // moment the profile's own locale arrives and the app redraws.
  const frozen = [...FRIENDS.matchAll(/\bset([A-Z]\w*)\(\s*t\(/g)]
    .map((m) => `set${m[1]} stores a translated sentence instead of a code`);
  assert.deepEqual(frozen, [],
    "the locale settles in two stages, so this sentence is left in the language the student was done with");
});

test("actionError is a code, not a sentence", () => {
  const decl = /const \[actionError, setActionError\] = useState<([^>]+)>/.exec(FRIENDS);
  assert.ok(decl, "actionError's declaration moved");
  assert.doesNotMatch(decl[1], /\bstring\b/, "actionError is back to holding whatever sentence was current");
  // Both codes, so a fix that collapsed the two messages into one would show
  // "couldn't send that friend request" to somebody who pressed Remove.
  assert.match(decl[1], /"request"/);
  assert.match(decl[1], /"action"/);
  assert.match(FRIENDS, /setActionError\("request"\)/, "the failed request no longer raises its own message");
  assert.match(FRIENDS, /setActionError\("action"\)/, "accept and remove no longer raise their own message");
});

test("the friends alert is looked up at render, and still announced", () => {
  const start = FRIENDS.indexOf("{actionError && (");
  assert.ok(start > 0, "the actionError render moved");
  const region = FRIENDS.slice(start, blockEnd(FRIENDS, start));
  // role="alert" is what tests/status-announced.test.ts is about, and this
  // change must not have cost it: nothing here moves focus, so without it a
  // screen-reader user presses Accept and hears silence either way.
  assert.match(region, /role="alert"/);
  assert.match(
    region,
    /t\(actionError === "request" \? "friends\.requestFailed" : "friends\.actionFailed"\)/,
    "the sentence is no longer chosen in the language that is on the screen",
  );
});

test("pressing the button again clears what the last press said", () => {
  // The other half of the same rule, and it was already right — pinned so it
  // stays that way. Three handlers, three clears.
  assert.ok((FRIENDS.match(/setActionError\(null\)/g) ?? []).length >= 3,
    "a handler stopped clearing the last failure, so a retry that works still reads as broken");
  // Remove's clear sits *after* the bail that has no usable user id, which
  // raises a message and returns. Moving it above would wipe the message it
  // just set, and the button would go back to doing nothing and saying nothing.
  const remove = FRIENDS.slice(
    FRIENDS.indexOf("async function runRemoveFriend"),
    FRIENDS.indexOf("const sendRequest ="),
  );
  assert.notEqual(remove.length, 0, "runRemoveFriend moved");
  assert.ok(
    remove.indexOf('setActionError("action")') < remove.indexOf("setActionError(null)"),
    "the clear was hoisted above the bail, so a friend that can't be removed says nothing at all",
  );
});

test("both friends failures are translated, not left in English", () => {
  // Typed against en.ts, so a missing key is already a compile error for the
  // other nine. What nothing else catches is one copied across untranslated —
  // and these two are now the only strings this screen's alert can say.
  const keys = ["friends.requestFailed", "friends.actionFailed"];
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const key of keys) {
      const english = translate("en", key);
      assert.ok(english.trim().length > 0, `en ${key} is blank`);
      for (const locale of LOCALES) {
        const out = translate(locale, key);
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
        if (locale !== "en") assert.notEqual(out, english, `${locale} ${key} was left in English`);
      }
    }
  });
});
