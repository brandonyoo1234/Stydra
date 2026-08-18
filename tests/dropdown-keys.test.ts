/**
 * The three dropdowns that said they were listboxes.
 *
 * The language selector, the theme picker and the voice tutor's pack picker
 * all render `aria-haspopup="listbox"` on their trigger and `role="option"` on
 * each choice. To a screen reader that is a promise: arrow keys move through
 * the choices, Home and End jump to the ends, Escape backs out. None of the
 * three listened for an arrow key. The only way through was Tab, one option at
 * a time, and the language selector's Escape dropped focus on the body — so
 * leaving the menu meant tabbing from the top of the document again.
 *
 * The language selector is the worst of the three to be locked out of: it is
 * the control a visitor who doesn't read English reaches for first.
 *
 * There is no DOM in this suite, so the key contract is tested where it lives
 * — `dropdownKeyAction` is a pure function of (key, where focus is, how many
 * options) — and the wiring is checked by reading the three files.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { dropdownKeyAction, triggerKeyOpens } from "../lib/use-dropdown-keys";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── Moving through the options ─────────────────────────────────────────────

test("down and up step one option at a time", () => {
  assert.deepEqual(dropdownKeyAction("ArrowDown", 0, 5), { type: "focus", index: 1 });
  assert.deepEqual(dropdownKeyAction("ArrowUp", 3, 5), { type: "focus", index: 2 });
});

test("the ends wrap round instead of doing nothing", () => {
  // Nine languages, and the one you want is as likely to be at the bottom as
  // the top. A key that stops dead at the end reads as a broken menu.
  assert.deepEqual(dropdownKeyAction("ArrowDown", 8, 9), { type: "focus", index: 0 });
  assert.deepEqual(dropdownKeyAction("ArrowUp", 0, 9), { type: "focus", index: 8 });
});

test("from nowhere in particular, down starts at the top and up at the bottom", () => {
  // -1 is "focus isn't on an option" — the trigger still has it, or the menu
  // opened with nothing focusable in it yet.
  assert.deepEqual(dropdownKeyAction("ArrowDown", -1, 5), { type: "focus", index: 0 });
  assert.deepEqual(dropdownKeyAction("ArrowUp", -1, 5), { type: "focus", index: 4 });
});

test("home and end go to the ends", () => {
  assert.deepEqual(dropdownKeyAction("Home", 3, 5), { type: "focus", index: 0 });
  assert.deepEqual(dropdownKeyAction("End", 3, 5), { type: "focus", index: 4 });
});

test("a single option is a fixed point, not a divide by zero", () => {
  for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
    assert.deepEqual(dropdownKeyAction(key, 0, 1), { type: "focus", index: 0 }, key);
  }
});

// ── Leaving ────────────────────────────────────────────────────────────────

test("escape closes the menu and hands focus back", () => {
  assert.deepEqual(dropdownKeyAction("Escape", 2, 5), { type: "close", restoreFocus: true });
});

test("tab closes the menu without dragging focus backwards", () => {
  // Not trapped, and deliberately not restored: a keyboard user pressing Tab
  // is on their way somewhere, and pulling focus back to the trigger first
  // would send them through the whole menu again.
  assert.deepEqual(dropdownKeyAction("Tab", 2, 5), { type: "close", restoreFocus: false });
});

test("escape works on an empty menu too", () => {
  // The pack picker starts empty for a new account. Being unable to shut it is
  // worse than having nothing in it.
  assert.deepEqual(dropdownKeyAction("Escape", -1, 0), { type: "close", restoreFocus: true });
  assert.deepEqual(dropdownKeyAction("ArrowDown", -1, 0), null);
});

// ── Everything else is left alone ──────────────────────────────────────────

test("enter and space are not ours to take", () => {
  // The options are real buttons, so the browser already activates them. A
  // hook that claimed these keys — and the handler calls preventDefault on
  // anything it claims — would make the menu impossible to choose from.
  assert.equal(dropdownKeyAction("Enter", 1, 5), null);
  assert.equal(dropdownKeyAction(" ", 1, 5), null);
});

test("ordinary typing passes straight through", () => {
  for (const key of ["a", "A", "Shift", "ArrowLeft", "ArrowRight", "PageDown", "Escapee"]) {
    assert.equal(dropdownKeyAction(key, 1, 5), null, key);
  }
});

// ── Opening from the trigger ───────────────────────────────────────────────

test("an arrow key opens a closed menu", () => {
  assert.equal(triggerKeyOpens("ArrowDown", false), true);
  assert.equal(triggerKeyOpens("ArrowUp", false), true);
});

test("an arrow key on an open menu belongs to the list, not the trigger", () => {
  // Both handlers are live at once while the menu is open. If the trigger also
  // claimed the key, opening and then pressing Down would fight the list.
  assert.equal(triggerKeyOpens("ArrowDown", true), false);
  assert.equal(triggerKeyOpens("ArrowUp", true), false);
});

test("the trigger doesn't swallow anything else", () => {
  for (const key of ["Enter", " ", "Escape", "Tab", "Home", "End", "a"]) {
    assert.equal(triggerKeyOpens(key, false), false, key);
  }
});

// ── The three menus are actually wired to it ───────────────────────────────

/** file, and the names it destructured out of the hook. */
const DROPDOWNS: { file: string; trigger: string; list: string; close: string; triggerKey: string }[] = [
  { file: "components/LanguageSelector.tsx", trigger: "triggerRef", list: "listRef", close: "close", triggerKey: "onTriggerKeyDown" },
  { file: "components/ThemePicker.tsx", trigger: "triggerRef", list: "listRef", close: "close", triggerKey: "onTriggerKeyDown" },
  { file: "app/voice-tutor/page.tsx", trigger: "packMenuTriggerRef", list: "packMenuListRef", close: "closePackMenu", triggerKey: "onPackMenuTriggerKeyDown" },
];

const APP_FILES = (() => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".tsx")) out.push(rel);
    }
  };
  walk("app");
  walk("components");
  return out;
})();

test("every listbox in the app uses the shared hook", () => {
  // The point of the hook is that a fourth dropdown can't quietly ship without
  // arrow keys. Anything claiming role="listbox" has to be on the list above.
  const listboxes = APP_FILES.filter((f) => src(f).includes('role="listbox"')).sort();
  assert.deepEqual(listboxes, DROPDOWNS.map((d) => d.file).sort());
  for (const { file } of DROPDOWNS) {
    assert.match(src(file), /from "@\/lib\/use-dropdown-keys"/, `${file} doesn't import the hook`);
  }
});

test("each menu hands the hook its trigger and its list", () => {
  // Without both refs the hook has nothing to read: no list means no options
  // to move between, no trigger means Escape drops focus on the body — which
  // is the exact bug this replaced.
  for (const { file, trigger, list } of DROPDOWNS) {
    const code = src(file);
    assert.ok(code.includes(`ref={${trigger}}`), `${file}: the trigger isn't given to the hook`);
    assert.ok(code.includes(`ref={${list}}`), `${file}: the option list isn't given to the hook`);
  }
});

test("each trigger opens on an arrow key", () => {
  for (const { file, triggerKey } of DROPDOWNS) {
    assert.ok(src(file).includes(`onKeyDown={${triggerKey}}`), `${file}: the trigger ignores arrow keys`);
  }
});

test("choosing an option puts focus back on the trigger", () => {
  // Every option's onClick has to go through close(). Setting the open state
  // directly closes the menu and leaves focus on an element that has just been
  // removed from the document, which drops it to the body.
  for (const { file, close } of DROPDOWNS) {
    const code = src(file);
    const optionClicks = [...code.matchAll(/role="option"[\s\S]{0,400}?onClick=\{([\s\S]{0,200}?)\}\n/g)];
    assert.ok(optionClicks.length > 0, `${file}: no option onClick found`);
    for (const [, handler] of optionClicks) {
      assert.ok(handler.includes(`${close}(`), `${file}: an option closes the menu without restoring focus: ${handler.trim()}`);
    }
  }
});

test("no menu keeps a key handler of its own any more", () => {
  // Three near-copies of an Escape handler is how they drifted apart in the
  // first place: two restored focus, one didn't, and a comment in each claimed
  // it matched the others.
  for (const { file } of DROPDOWNS) {
    assert.doesNotMatch(
      src(file),
      /addEventListener\("keydown"/,
      `${file}: a second key handler is fighting the hook`,
    );
  }
});

// ── What the trigger is called ─────────────────────────────────────────────

test("every trigger says which choice is already active", () => {
  // aria-label replaces the button's visible text rather than adding to it, so
  // a bare "Switch theme" is all a screen reader gets — the current theme, the
  // current language, the chosen pack are all invisible without this.
  const named: [file: string, currentValue: string][] = [
    ["components/LanguageSelector.tsx", "LOCALE_NAMES[locale]"],
    // `shown`, not `theme`: the theme the provider has actually been told the
    // page is wearing. See tests/theme-claim.test.ts — before the mount read
    // lands, `theme` is the server's default and naming it here put "Switch
    // theme: Forest" on an ocean page.
    ["components/ThemePicker.tsx", "t(`themes.${shown}`)"],
    // `subjectLabel`, not the pack title: the tutor's subject is only a pack
    // once the read that resolves `?pack=` has landed, and naming the title
    // here meant the button announced "General" for a pack it had not read.
    // See lib/tutor-subject.ts.
    ["app/voice-tutor/page.tsx", "subjectLabel"],
  ];
  for (const [file, value] of named) {
    // To end of line, not to the closing backtick: ThemePicker's label nests a
    // template literal inside a template literal.
    const label = src(file).match(/aria-label=\{.*/g) ?? [];
    assert.ok(
      label.some((l) => l.includes(value)),
      `${file}: the trigger's name never mentions the current choice`,
    );
  }
});

test("an open menu is pointed at by its trigger", () => {
  for (const { file } of DROPDOWNS) {
    assert.match(src(file), /aria-controls=\{/, `${file}: the trigger doesn't say what it opens`);
  }
});

// ── The language list's structure ──────────────────────────────────────────

test("the language options are owned directly by the listbox", () => {
  // The options sit in <li> elements for layout. A listbox owns its options
  // directly, and an unexpected role in between is enough for a screen reader
  // to stop presenting them as the choices at all.
  const code = src("components/LanguageSelector.tsx");
  assert.match(code, /<li key=\{l\} role="none">/);
});

test("each language name is tagged with its own language", () => {
  // Nine names in nine scripts. Without lang= each is read in the voice of
  // whatever language the page is currently in, which is how "සිංහල" comes out
  // as a string of letter names.
  assert.match(src("components/LanguageSelector.tsx"), /role="option"[\s\S]{0,400}?lang=\{l\}/);
});
