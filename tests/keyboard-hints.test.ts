/**
 * Every field a student can type into, and what it tells a phone's keyboard.
 *
 * Before `lib/field-keyboard.ts` existed, a grep for `inputMode`,
 * `autoCapitalize`, `autoCorrect`, `enterKeyHint` and `spellCheck` across the
 * whole app returned nothing. On a desktop that costs nothing. On a phone —
 * where most of this app is used — the default keyboard capitalises the first
 * letter of every field and autocorrects what follows, so the sign-in box
 * offered "Brandon@gmail.com", the username boxes offered a capital that one
 * screen went on to store, and pressing "Show" on a password turned it into a
 * text field the keyboard then autocorrected while the student watched.
 *
 * The constants are the fix. This is the part that keeps it: a census, not a
 * spot check. Every `<input>` and `<textarea>` in the app is named below with
 * what its value IS, and the test derives the attributes from that. A field
 * added tomorrow is not in the census, and the census test fails until somebody
 * decides — which is the whole point, because none of these defects announced
 * itself. They all looked like a student typing the right thing and being told
 * it was wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * What the value in a field is, which is the only thing that decides the rest.
 *
 * - `identifier` — an email, a username, a URL, a password. Case is part of it
 *   or is folded by us; either way the keyboard must not invent one.
 * - `shouted`    — the /settings box that must contain the literal "DELETE".
 * - `lookup`     — matched against text we already hold. Case doesn't matter,
 *   but autocorrect turns "mitos" into "mitts" and empties the screen.
 * - `prose`      — a sentence. The default behaviour is correct; a field that
 *   opts out of capitalising the start of a note is a field making it worse.
 * - `untyped`    — a file picker, a radio, a date. There is no soft keyboard.
 */
type Kind = "identifier" | "shouted" | "lookup" | "prose" | "untyped";

/**
 * Keyed by `id` where a field has one, and by the i18n key of its label or
 * placeholder where it doesn't — both stable across the line-number churn that
 * would make a file:line census fail on every unrelated edit.
 *
 * Several keys name two fields: the tutor is rendered once for the desktop
 * sidebar and once for the mobile sheet, and the inline editors appear on both
 * /upload and /pack. Sharing a key is deliberate — the two copies are the same
 * field to a student, and this makes them prove they agree.
 */
const FIELDS: Record<string, Kind> = {
  // ── identifiers ─────────────────────────────────────────────────────────
  "email": "identifier",                    // /auth
  "password": "identifier",                 // /auth — reveals as type="text"
  "new-password": "identifier",             // /reset-password, reveals
  "confirm-password": "identifier",         // /reset-password, reveals
  "settings-username": "identifier",
  "settings-email": "identifier",
  "settings-current-password": "identifier",
  "settings-new-password": "identifier",
  "settings-confirm-password": "identifier",
  "onboarding-username": "identifier",
  "profile-username": "identifier",
  "upload-youtube-url": "identifier",
  "feedback.emailLabel": "identifier",
  "friends.searchPlaceholder": "identifier", // searches usernames, not prose

  // ── the one that shouts ─────────────────────────────────────────────────
  "settings.typeDeletePlaceholder": "shouted",

  // ── matched against what we already store ───────────────────────────────
  "dashboard.searchPlaceholder": "lookup",

  // ── sentences ───────────────────────────────────────────────────────────
  "tutor.askAnything": "prose",             // sidebar and sheet
  "feedback.messageLabel": "prose",
  "settings.leaveReasonPlaceholder": "prose",
  "try-notes": "prose",
  // The same paste box, on the five use-case pages — components/UseCaseDemo.tsx.
  "usecase-demo-notes": "prose",
  "upload-notes": "prose",
  // What a student with no notes is studying — "The causes of World War I".
  // A title-like phrase in their own words, so the keyboard's capital and its
  // spelling help are both right; Enter builds the pack.
  "upload-topic": "prose",
  // The same question asked one screen earlier, on onboarding's second step,
  // for the same phrase; Enter sends it to /upload, which builds the pack.
  "onboarding-topic": "prose",
  // And once more where the sample's session ends, for the student who owns
  // no pack yet — components/TopicStart.tsx; Enter sends it to /upload.
  "summary-topic": "prose",
  // The same question on /try, for a visitor with no notes and no account.
  "try-topic": "prose",
  "notes-transcript": "prose",
  "pack.recallAnswerLabel": "prose",
  "common.packTitle": "prose",              // /upload and /pack
  "common.stepHeading": "prose",
  "common.stepContent": "prose",
  "common.conceptTerm": "prose",
  "common.conceptDefinition": "prose",
  "upload.question": "prose",
  "upload.answer": "prose",
  "pack.question": "prose",
  "pack.answer": "prose",

  // ── nothing to type into ────────────────────────────────────────────────
  "profile-avatar": "untyped",
  "settings-avatar": "untyped",
  "solve-photo": "untyped",
  "upload-file": "untyped",
  "common.examDate": "untyped",             // /dashboard and /pack
  // The same date, asked where a student is more likely to answer it: once at
  // onboarding, where there is no pack to hang it on yet, and once in the
  // banner the first pack saves into, where there is.
  "onboarding-exam": "untyped",
  "upload-exam": "untyped",
  "feedback-type": "untyped",               // the radio group, by its name
  // The payment link on /upgrade, shown only when the clipboard refused it.
  // `untyped` in the strictest sense of the word: the field is `readOnly`, so
  // there is nothing to type and no keyboard raised to be told anything.
  "checkout-link": "untyped",
  "solve-camera": "untyped",
  // The demo's photo button on /try. Nothing is typed into it, and the
  // keyboard it would raise is a picker.
  "try-photo": "untyped",
  // The share and invite links on /pack/[id], for the same reason as
  // `checkout-link`: both are `readOnly` fields that exist to be selected and
  // copied by hand when the clipboard refuses, so no keyboard is raised and
  // there is nothing for a hint to say.
  "pack-share-link": "untyped",
  "pack-invite-link": "untyped",
  // The same again for the "Invite a classmate" link on /friends and
  // /leaderboard — components/InviteClassmate.tsx.
  "friend-invite-link": "untyped",
  // And for the streak milestone dialog's Share, once the clipboard refused
  // it — app/dashboard/page.tsx.
  "streak-share-link": "untyped",
};

/** The values `enterKeyHint` actually accepts. A typo here is silently ignored. */
const HINTS = new Set(["enter", "done", "go", "next", "previous", "search", "send"]);

type Field = {
  key: string;
  where: string;
  tag: string;
  input: boolean;
  /** Inside a `<form onSubmit>`, where Enter submits without any handler. */
  inForm: boolean;
};

/**
 * Every field in the app, with the span of every `<form>` in its file so a
 * field can say whether Enter already does something without a `onKeyDown`.
 *
 * Comments come out first: the constants' own doc comments name the attributes
 * these rules forbid elsewhere, and so does the note beside the dashboard
 * search explaining why it is a `lookup`.
 */
function fields(): Field[] {
  const out: Field[] = [];
  for (const [rel, raw] of sources()) {
    const s = withoutComments(raw);

    // Forms don't nest here, so open-to-next-close is the span.
    const forms: [number, number][] = [];
    for (let i = s.indexOf("<form"); i >= 0; i = s.indexOf("<form", i + 1)) {
      const end = s.indexOf("</form>", i);
      forms.push([i, end < 0 ? s.length : end]);
    }

    for (const kind of ["<input", "<textarea"] as const) {
      for (let i = s.indexOf(kind); i >= 0; i = s.indexOf(kind, i + 1)) {
        const t = tag(s, i);
        // `name` covers the radio group, which needs one anyway to be a group.
        const key = t.match(/\bid="([^"]+)"/)?.[1]
          ?? t.match(/\bname="([^"]+)"/)?.[1]
          ?? t.match(/t\("([\w.]+)"\)/)?.[1];
        const line = s.slice(0, i).split("\n").length;
        assert.ok(key, `${rel}:${line} has no id and no translated label to name it by`);
        out.push({
          key,
          where: `${rel}:${line}`,
          tag: t,
          input: kind === "<input",
          inForm: forms.some(([a, b]) => i > a && i < b),
        });
      }
    }
  }
  return out;
}

const ALL = fields();

test("every field the app renders is in the census", () => {
  // The forward guard. A new text box is not in FIELDS, so this fails and
  // somebody has to say what its value is — rather than inheriting a phone
  // keyboard that capitalises and autocorrects it by default.
  for (const f of ALL) assert.ok(f.key in FIELDS, `${f.where}: "${f.key}" is not in FIELDS`);
});

test("the census has no entries for fields that no longer exist", () => {
  // Otherwise a deleted screen leaves a rule behind that reads as coverage.
  const live = new Set(ALL.map((f) => f.key));
  for (const key of Object.keys(FIELDS)) assert.ok(live.has(key), `"${key}" names no field`);
});

test("identifiers tell the keyboard not to capitalise or correct them", () => {
  // The defect this whole module is about, on the fields where it did damage:
  // an email offered with a capital, a username the phone shifted, and — until
  // /profile was fixed — a "Brandon" stored where every other screen writes
  // "brandon" and so cannot find it again.
  for (const f of ALL.filter((f) => FIELDS[f.key] === "identifier")) {
    assert.match(f.tag, /\{\.\.\.NOT_A_SENTENCE\}/, `${f.where} (${f.key})`);
  }
});

test("the password fields that reveal are covered too", () => {
  // `type="password"` suppresses all of this by itself, so these look safe.
  // But /auth and /reset-password swap to `type="text"` when the student
  // presses Show, and from that moment the keyboard is autocorrecting a
  // password in front of them.
  const reveals = ALL.filter((f) => /type=\{show\w*[Pp]assword \?/.test(f.tag));
  assert.equal(reveals.length, 3, "/auth and /reset-password's two");
  for (const f of reveals) assert.match(f.tag, /\{\.\.\.NOT_A_SENTENCE\}/, f.where);
});

test("the delete confirmation asks for the case it compares against", () => {
  const shouted = ALL.filter((f) => FIELDS[f.key] === "shouted");
  assert.equal(shouted.length, 1);
  assert.match(shouted[0].tag, /\{\.\.\.SHOUTED\}/, shouted[0].where);

  // SHOUTED is only right while the word is upper case. If the comparison ever
  // becomes translated or mixed-case, `autoCapitalize="characters"` starts
  // fighting the student instead of helping them.
  const word = withoutComments(sources().find(([r]) => r === "app/settings/page.tsx")![1])
    .match(/deleteInput !== "(\w+)"/)?.[1];
  assert.ok(word, "the /settings delete comparison moved");
  assert.equal(word, word.toUpperCase(), "SHOUTED assumes the word is all caps");
});

test("a lookup keeps its capitals and loses its autocorrect", () => {
  for (const f of ALL.filter((f) => FIELDS[f.key] === "lookup")) {
    assert.match(f.tag, /\{\.\.\.NOT_MISSPELLED\}/, `${f.where} (${f.key})`);
    assert.doesNotMatch(f.tag, /autoCapitalize/, `${f.where}: a pack title is capitalised`);
  }
});

test("prose is left alone", () => {
  // The failure this prevents is the opposite one: spreading the constant
  // everywhere because it is there. A student writing a note wants the first
  // letter capitalised and the spelling checked — turning that off across the
  // app would be a bigger regression than the one being fixed.
  for (const f of ALL.filter((f) => FIELDS[f.key] === "prose" || FIELDS[f.key] === "untyped")) {
    assert.doesNotMatch(f.tag, /NOT_A_SENTENCE|NOT_MISSPELLED|SHOUTED|autoCapitalize|autoCorrect/, `${f.where} (${f.key})`);
  }
});

// ── what the Enter key says it will do ──────────────────────────────────────

/** Enter alone does something here — a handler, or a form that submits. */
function entersOnPurpose(f: Field): boolean {
  // A radio submits its form on Enter too, but there is no soft keyboard in
  // front of it to label, so there is nothing for a hint to say.
  if (FIELDS[f.key] === "untyped") return false;
  // A ⌘/Ctrl+Enter handler is not this. The free-recall box has one, and its
  // plain Enter inserts a newline like any other textarea's.
  //
  // Both spellings of "this handler acts on Enter" count. `isSubmitEnter(e)`
  // is the one the app writes now — reading `e.key` directly cannot tell a
  // student's Enter from the one that closes an IME candidate list, and
  // `tests/ime-enter.test.ts` forbids it outside `lib/keyboard.ts`. The older
  // spelling stays here so this scan cannot go blind on its own: if a field
  // ever reverts, this test still sees a field where Enter acts.
  const plain =
    /\bisSubmitEnter\s*\(|e\.key === "Enter"/.test(f.tag) && !/metaKey|ctrlKey/.test(f.tag);
  // Enter submits a form from an input. In a textarea it inserts a newline.
  return plain || (f.input && f.inForm);
}

test("a field where Enter does something says what", () => {
  // Without the hint the key is labelled "return" on iOS and a bent arrow on
  // Android, which is what a keyboard shows when pressing it does nothing.
  for (const f of ALL) {
    if (!entersOnPurpose(f)) continue;
    assert.match(f.tag, /enterKeyHint="/, `${f.where} (${f.key}): Enter acts here`);
  }
});

test("a field where Enter does nothing does not promise otherwise", () => {
  // The dashboard search filters as you type, so "search" would be a button
  // that has already been pressed. "done" — close the keyboard — is the truth.
  for (const f of ALL) {
    if (entersOnPurpose(f)) continue;
    const hint = f.tag.match(/enterKeyHint="(\w+)"/)?.[1];
    if (hint) assert.equal(hint, "done", `${f.where} (${f.key}) claims Enter does something`);
  }
});

test("every enterKeyHint is a value the browser knows", () => {
  // An unrecognised one is dropped in silence, so a typo reads exactly like
  // the attribute never being written.
  for (const f of ALL) {
    const hint = f.tag.match(/enterKeyHint="(\w+)"/)?.[1];
    if (hint) assert.ok(HINTS.has(hint), `${f.where}: enterKeyHint="${hint}"`);
  }
});

test("the URL field asks for the URL keyboard", () => {
  // `inputMode="url"` is what puts "/" and ".com" on the keyboard instead of
  // making a student switch layouts twice to type a YouTube link.
  const url = ALL.find((f) => f.key === "upload-youtube-url")!;
  assert.match(url.tag, /inputMode="url"/, url.where);
});

test("the constants stay the shape the rules above assume", () => {
  // Every assertion here matches on the spread rather than the attributes, so
  // emptying a constant would leave the whole file green.
  const src = withoutComments(sources().find(([r]) => r === "lib/field-keyboard.ts")![1]);
  assert.match(src, /NOT_MISSPELLED = \{\s*autoCorrect: "off",\s*spellCheck: false,\s*\}/);
  assert.match(src, /NOT_A_SENTENCE = \{\s*\.\.\.NOT_MISSPELLED,\s*autoCapitalize: "none",\s*\}/);
  assert.match(src, /SHOUTED = \{\s*\.\.\.NOT_MISSPELLED,\s*autoCapitalize: "characters",\s*\}/);
});
