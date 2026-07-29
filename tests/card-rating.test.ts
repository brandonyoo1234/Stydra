/**
 * What a card rating is, and that only one part of the app decides it.
 *
 * `card_progress.ease` is a text column with no constraint on it — grep `db/`
 * for "ease" and nothing comes back — so a read hands back a `string` however
 * carefully the write path is typed. Both screens that read it took that string
 * at its word, and they disagreed about what an unreadable one meant: the pack
 * screen's grid built its label with `t(`pack.${progress.ease}`)`, and
 * `translate` answers a key it can't find with the key itself, so the card would
 * have said "pack.whatever" where the word "Medium" belongs; the same screen's
 * fullscreen session fell off the end of a ternary and called it "Hard".
 *
 * Nothing writes such a row today. These rules are what keeps that from being
 * the only thing standing between a student and a rating printed as a key.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { EASES, toEase, type Ease } from "../lib/spaced-repetition";
import { ratingKey } from "../lib/keyboard";
import en from "../lib/i18n/dictionaries/en";

test("the three ratings are three, and each has a word", () => {
  assert.deepEqual([...EASES].sort(), ["easy", "hard", "medium"]);
  const pack = en.pack as Record<string, unknown>;
  for (const ease of EASES) {
    assert.equal(typeof pack[ease], "string", `pack.${ease}`);
  }
});

test("toEase passes the three through", () => {
  for (const ease of EASES) assert.equal(toEase(ease), ease);
});

test("toEase turns everything else into null", () => {
  // "" is what the pack screen's remapProgress used to invent for a card with
  // no row at all, and it went into the same label as a real rating.
  const notRatings: unknown[] = [
    "", " ", "easy ", "Easy", "EASY", "e", "hardest", "null", "undefined",
    null, undefined, 0, 1, NaN, true, false, {}, [], ["easy"], { ease: "easy" },
  ];
  for (const value of notRatings) {
    assert.equal(toEase(value), null, JSON.stringify(value) ?? String(value));
  }
});

test("the digit printed on each rating button is the rating it gives", () => {
  // The label, the shortcut and the scheduler are three files apart. `EASES` is
  // the order all three follow: the nth button is `EASES[n - 1]`.
  EASES.forEach((ease, i) => {
    const code = `Digit${i + 1}`;
    assert.equal(ratingKey({ code } as KeyboardEvent), ease, code);
    assert.equal(ratingKey({ code: `Numpad${i + 1}` } as KeyboardEvent), ease);
  });
  assert.equal(ratingKey({ code: "Digit4" } as KeyboardEvent), null);
});

test("the buttons on the pack screen are in that order too", () => {
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  const buttons = [...code.matchAll(/handleRate\("(\w+)"\)\} aria-keyshortcuts="(\d)"/g)]
    .map(([, ease, digit]) => `${digit}:${ease}`);
  assert.deepEqual(buttons, EASES.map((ease, i) => `${i + 1}:${ease}`));
});

/** Every file the app is built from, comments gone. */
const CODE = sources().map(([file, source]) => [file, withoutComments(source)] as const);

test("the union has one home", () => {
  // `Ease` is read off `EASES`, so the three spelled out as a union anywhere is
  // a second copy by definition — whatever order it is written in.
  const union = /"(easy|medium|hard)"\s*\|\s*"(easy|medium|hard)"/;
  const copies = CODE.filter(([, code]) => union.test(code)).map(([file]) => file);
  assert.deepEqual(copies, [], "these spell out the three instead of importing Ease");
});

test("every screen that reads a rating back narrows it", () => {
  // lib/account-export.ts also selects the column and is deliberately not here:
  // an export is the student's own row, and rewriting a value on the way out
  // would make the file disagree with the database it came from.
  const readers = CODE.filter(
    ([, code]) => code.includes("card_progress") && /\.select\("[^"]*\bease\b[^"]*"\)/.test(code),
  );
  // Two screens read it. A rule about no files is not a rule.
  assert.ok(readers.length >= 2, `only ${readers.length} screens select ease`);

  const raw = readers.filter(([, code]) => !code.includes("toEase(")).map(([file]) => file);
  assert.deepEqual(raw, [], "these take the column at its word");
});

test("nothing types a rating as a bare string once it is in hand", () => {
  // The one exception is the read itself: the dashboard names the raw row shape
  // at `fetchAllRows` so the generic stays a description of what PostgREST sends
  // rather than an assertion about it, and maps it through `toEase` on the next
  // line. Anywhere else, `ease: string` is a value nobody narrowed.
  const declared = /\bease\??: *string\b/;
  const offenders = CODE
    .filter(([, code]) => declared.test(code) && !code.includes("toEase("))
    .map(([file]) => file);
  assert.deepEqual(offenders, []);
});

test("a rating that isn't one counts as unrated, not as hard", () => {
  // The pack screen's "cards left" numbers used to be `flashcards.length -
  // cardProgress.length` — a row's existence, not a readable rating in it.
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.ok(
    !/flashcards\.length - cardProgress\.length/.test(code),
    "a row with no readable rating is being counted as studied",
  );
});

test("the pack screen says the same thing in both places", () => {
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  // One table, and both "last rated" lines read it. The colour ternary that
  // used to stand in for it is what let the two answers drift apart.
  assert.equal((code.match(/EASE_STYLE(?!\[)/g) ?? []).length, 1, "declaration");
  assert.equal((code.match(/EASE_STYLE\[/g) ?? []).length, 2, "lookups");
  // Counted at the render and not at the lookup: a line can read the table and
  // then paint itself a colour of its own, which is exactly the drift.
  assert.equal((code.match(/lastRated\.color/g) ?? []).length, 2, "colours");
  assert.equal((code.match(/lastRated\.key/g) ?? []).length, 2, "labels");
  assert.ok(!/progress\.ease === "/.test(code), "a rating is being compared by hand again");
});

test("a rating is written down as a rating, not built into a key", () => {
  // `t(`pack.${ease}`)` is why an unreadable value reached the screen as text.
  // tests/dictionary-keys.test.ts no longer exempts the `pack.` namespace from
  // its orphan rule, and five dead keys fell out of all nine dictionaries when
  // it stopped — so this template coming back would cost more than this test.
  const templates = CODE.filter(([, code]) => /`pack\.\$\{/.test(code)).map(([file]) => file);
  assert.deepEqual(templates, []);
});

test("Ease is what the app imports, everywhere it needs one", () => {
  // Not a count, a floor: the point is that the type travels rather than being
  // re-declared, and a new screen that rates a card should raise this number.
  const importers = CODE.filter(([, code]) => /\btype Ease\b|\bEase\b *[,}]/.test(code));
  assert.ok(importers.length >= 5, `only ${importers.length} files know about Ease`);
});

test("the rating type has one declaration", () => {
  const declarations = CODE
    .filter(([, code]) => /^export type Ease\b/m.test(code))
    .map(([file]) => file);
  assert.deepEqual(declarations, ["lib/spaced-repetition.ts"]);
});

// A compile-time echo of the first test: if `Ease` ever stops being read off
// `EASES`, one of these two lines stops assigning.
const _covers: Ease = EASES[0];
const _covered: (typeof EASES)[number] = "easy" as Ease;
void _covers;
void _covered;
