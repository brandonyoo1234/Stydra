/**
 * The Cancel button that could not cancel anything.
 *
 * /settings' Danger Zone opens a confirmation: a leaving-reason box, a box you
 * type DELETE into, a Delete button and a Cancel button. Pressing Delete sets
 * `deletingAccount`, which disables the Delete button, and then sends the
 * request — a feedback insert, a session read, and a POST to
 * /api/delete-account that walks a dozen tables. Seconds, on a phone.
 *
 * Cancel was the one control that stayed live across those seconds, and by then
 * it could not call anything off. `runDeleteAccount` is past its first await,
 * nothing aborts it, and there is no endpoint that un-deletes an account. All
 * Cancel could still do was `setShowDeleteConfirm(false)`, which takes the
 * confirmation off the screen. So both endings were wrong:
 *
 *   - The request succeeds. The student who panicked and pressed Cancel is
 *     signed out and dropped on "/" with their account gone, having pressed
 *     the control the screen offered them for exactly that panic.
 *   - The request fails. `runDeleteAccount` writes `deleteMsg` — and the
 *     paragraph that renders `deleteMsg` lives *inside* the block Cancel just
 *     unmounted. "We couldn't delete your account" is rendered nowhere, the
 *     Danger Zone is back to its resting state, and the account that is still
 *     there looks deleted.
 *
 * The leaving-reason box and the DELETE box were live too, for the smaller
 * version of the same untruth: the reason is read and sent before the first
 * await, so a box still taking words after that is taking the last thing a
 * leaving student says to us and dropping it.
 *
 * THE RULE this file encodes is not "Cancel has a disabled attribute". It is a
 * rule over states, driven from the page's own compiled `disabled` expressions:
 *
 *   1. While the deletion is in flight, no control in the confirmation is
 *      pressable. Nothing in there can affect the request any more, so nothing
 *      in there may offer to.
 *   2. At rest with the word typed, every control in the confirmation is
 *      pressable. (Without this, "disable everything, always" would satisfy
 *      rule 1, and the screen would be dead instead of honest.)
 *   3. At rest, the destructive button alone is gated on the typed word, and it
 *      is gated on the word being exactly DELETE — the near misses the corpus
 *      is full of are refusals, not confirmations.
 *
 * Every control in the block is enumerated out of the JSX rather than listed
 * here, so a fifth control added later is covered by the rule the day it lands.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, block, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/* ------------------------------------------- the confirmation, out of the JSX */

/** The whole `{!showDeleteConfirm ? (…) : (…)}` expression, braces balanced. */
function dangerZone(): string {
  const at = SETTINGS.indexOf("{!showDeleteConfirm ? (");
  assert.notEqual(at, -1, "the Danger Zone's confirmation branch moved or vanished");
  return block(SETTINGS, at);
}

/** The arm drawn once the student has asked to delete: the confirmation. */
function confirmation(): string {
  const zone = dangerZone();
  const split = zone.indexOf(") : (");
  assert.notEqual(split, -1, "the confirmation is no longer the second arm of that branch");
  return zone.slice(split);
}

const CONFIRM = confirmation();

type Control = {
  /** `button`, `input`, `textarea`, … — for the failure messages. */
  kind: string;
  /** The opening tag, `>` inside braces stepped over. */
  tag: string;
  /** The `disabled` expression as written, or "false" when there is none. */
  disabled: string;
  /** Whether pressing it ends the confirmation without answering it. */
  backsOut: boolean;
  /** Whether pressing it is what starts the deletion. */
  starts: boolean;
};

/**
 * Every control the confirmation renders.
 *
 * `tag` rather than `/<button[^>]*>/`: these tags hold arrow bodies and object
 * literals with `>` inside them, and a regex that stops at the first one reads
 * every attribute after the first handler as absent — a scan that passes by not
 * looking. See tests/source-scan.ts.
 */
function controls(): Control[] {
  const found: Control[] = [];
  for (const m of CONFIRM.matchAll(/<(button|input|textarea|select)\b/g)) {
    const open = tag(CONFIRM, m.index);
    const at = open.indexOf("disabled");
    let disabled = "false";
    if (at !== -1) {
      const brace = open.indexOf("{", at);
      // `disabled` with no value at all is the constant true.
      disabled = brace === -1 || brace > at + "disabled=".length
        ? "true"
        : block(open, brace).slice(1, -1).trim();
    }
    const handler = open.indexOf("onClick={");
    const onClick = handler === -1 ? "" : block(open, open.indexOf("{", handler));
    found.push({
      kind: m[1],
      tag: open,
      disabled,
      backsOut: onClick.includes("setShowDeleteConfirm(false)"),
      starts: /\bdeleteAccount\b/.test(onClick),
    });
  }
  return found;
}

const CONTROLS = controls();

/* ------------------------------------------------------ the state they read */

/** The only state the confirmation's `disabled` expressions may consult. */
const STATE = ["deleteInput", "deletingAccount"] as const;
type State = { deleteInput: string; deletingAccount: boolean };

const WORDS = /"[^"]*"|'[^']*'|`[^`]*`/g;
/** `.trim`, `.length` — a property is not a second thing being read. */
const MEMBERS = /\.\s*[A-Za-z_$][\w$]*/g;
const KEYWORDS = new Set(["true", "false", "null", "undefined", "typeof"]);

function identifiers(expr: string): string[] {
  return [...expr.replace(WORDS, '""').replace(MEMBERS, "").matchAll(/\b[A-Za-z_$][\w$]*\b/g)]
    .map((m) => m[0])
    .filter((id) => !KEYWORDS.has(id));
}

function compile(expr: string): (s: State) => boolean {
  const fn = new Function(...STATE, `return !!(${expr});`) as (
    deleteInput: string,
    deletingAccount: boolean,
  ) => boolean;
  return (s) => fn(s.deleteInput, s.deletingAccount);
}

/* ------------------------------------------------------------- the corpus */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * What lands in the confirm box.
 *
 * Mostly near misses, on purpose. "delete", " DELETE" and "DELETE " are what a
 * phone keyboard, an autocorrect and a paste actually produce, and each one is
 * a refusal rather than a confirmation — a guard that trimmed or folded case
 * would turn a slip into a deleted account. The corpus asserts below that it
 * really is full of them.
 */
const TYPED = [
  "DELETE",
  "DELETE",
  "delete",
  "Delete",
  "DELETE ",
  " DELETE",
  "DELET",
  "DELETEE",
  "DEL ETE",
  "DELETE\n",
  "DELETE\t",
  "delete my account",
  "ＤＥＬＥＴＥ",
  "",
  "  ",
  "0",
];

function corpus(): State[] {
  const next = rng(20260819);
  const out: State[] = [];
  for (let i = 0; i < 96; i++) {
    const pick = next();
    const deleteInput =
      pick < 0.75
        ? TYPED[Math.floor(next() * TYPED.length)]
        : Array.from({ length: Math.floor(next() * 9) }, () =>
            "ABDEELLT etx".charAt(Math.floor(next() * 12)),
          ).join("");
    out.push({ deleteInput, deletingAccount: next() < 0.5 });
  }
  return out;
}

const CASES = corpus();
const inFlight = CASES.filter((c) => c.deletingAccount);
const atRest = CASES.filter((c) => !c.deletingAccount);
const confirmed = (c: State) => c.deleteInput === "DELETE";

/* ------------------------------------------------- what the corpus exercises */

test("the confirmation is the four controls, and each is found whole", () => {
  assert.ok(CONTROLS.length >= 4, `only ${CONTROLS.length} controls found in the confirmation`);
  assert.deepEqual(
    CONTROLS.map((c) => c.kind).sort(),
    ["button", "button", "input", "textarea"],
    "the confirmation's controls are not the ones this rule was measured over",
  );
  for (const c of CONTROLS) {
    // A tag cut short at a `>` inside a handler would drop the attribute this
    // whole file is about and read as a control with no `disabled`.
    assert.ok(c.tag.trimEnd().endsWith(">"), `${c.kind}: the opening tag was not read whole`);
  }
});

test("exactly one control backs out and exactly one starts the deletion", () => {
  const back = CONTROLS.filter((c) => c.backsOut);
  const start = CONTROLS.filter((c) => c.starts);
  assert.equal(back.length, 1, "the control that ends the confirmation is no longer findable");
  assert.equal(start.length, 1, "the control that starts the deletion is no longer findable");
  assert.notEqual(back[0], start[0], "one control both starts and backs out of the deletion");
});

test("nothing in the confirmation is disabled by anything but this page's state", () => {
  for (const c of CONTROLS) {
    for (const id of identifiers(c.disabled)) {
      assert.ok(
        (STATE as readonly string[]).includes(id),
        `${c.kind}: \`disabled\` reads ${id}, which this rule never varies`,
      );
    }
  }
});

test("the corpus reaches every quadrant, and is full of near misses", () => {
  assert.ok(inFlight.length >= 20, `only ${inFlight.length} in-flight states`);
  assert.ok(atRest.length >= 20, `only ${atRest.length} resting states`);
  assert.ok(inFlight.filter(confirmed).length >= 3, "no state has the word typed with the request away");
  assert.ok(atRest.filter(confirmed).length >= 3, "no state has the word typed at rest");
  assert.ok(atRest.filter((c) => !confirmed(c)).length >= 10, "no state has the word wrong at rest");

  // The refusals have to be the interesting ones. Case, leading and trailing
  // whitespace: the three slips a real confirm box gets, and the three a
  // forgiving comparison would wave through.
  const misses = new Set(
    CASES.map((c) => c.deleteInput).filter(
      (v) => v !== "DELETE" && v.trim().toUpperCase() === "DELETE",
    ),
  );
  assert.ok(misses.size >= 4, `only ${misses.size} distinct near misses of the word in the corpus`);
});

/* ------------------------------------------------------------- the rule */

test("a deletion already sent is offered no control that pretends to stop it", () => {
  for (const c of CONTROLS) {
    const disabled = compile(c.disabled);
    for (const state of inFlight) {
      assert.ok(
        disabled(state),
        `${c.kind}${c.backsOut ? " (the one that backs out)" : ""} is pressable while the ` +
          `deletion is in flight, with ${JSON.stringify(state.deleteInput)} in the confirm box`,
      );
    }
  }
});

test("at rest with the word typed, the confirmation offers everything", () => {
  for (const c of CONTROLS) {
    const disabled = compile(c.disabled);
    for (const state of atRest.filter(confirmed)) {
      assert.ok(!disabled(state), `${c.kind} is dead at rest — the screen is off, not honest`);
    }
  }
});

test("at rest, the typed word gates the destructive button and nothing else", () => {
  for (const c of CONTROLS) {
    const disabled = compile(c.disabled);
    for (const state of atRest) {
      const expected = c.starts ? !confirmed(state) : false;
      assert.equal(
        disabled(state),
        expected,
        `${c.kind}${c.starts ? " (the destructive one)" : ""} is ${disabled(state) ? "" : "not "}` +
          `disabled at rest with ${JSON.stringify(state.deleteInput)} in the confirm box`,
      );
    }
  }
});

/* --------------------------------------- why "disabled" is the honest answer */

test("the failure the collapse used to swallow is rendered inside the block", () => {
  // This is the whole reason rule 1 is about pressability rather than about
  // tidiness: taking the confirmation off the screen takes the deletion's own
  // answer with it, because that answer is drawn in here.
  assert.ok(
    CONFIRM.includes("{deleteMsg && ("),
    "the deletion's message no longer renders inside the confirmation",
  );
  const zone = dangerZone();
  assert.equal(
    zone.slice(0, zone.indexOf(") : (")).includes("deleteMsg"),
    false,
    "the deletion's message is also drawn in the resting arm, so this rule is measuring the wrong block",
  );
});

test("the flag comes back down only where the account is still there", () => {
  const at = SETTINGS.indexOf("async function runDeleteAccount(");
  assert.notEqual(at, -1, "runDeleteAccount moved or was renamed");
  const body = block(SETTINGS, SETTINGS.indexOf("{", at + "async function runDeleteAccount(".length));

  // Both failure endings re-enable, or the block stays inert forever with a
  // message the student cannot act on.
  const refused = body.indexOf("if (!res.ok) {");
  assert.notEqual(refused, -1, "the route's refusal is no longer handled here");
  const refusalOpen = body.indexOf("{", refused + "if (!res.ok)".length);
  const refusal = block(body, refusalOpen);
  assert.match(
    refusal,
    /setDeletingAccount\(false\)/,
    "a refused deletion leaves the confirmation inert",
  );
  const thrown = body.lastIndexOf("} catch (err) {");
  assert.notEqual(thrown, -1, "the deletion's own catch is no longer findable");
  assert.match(
    body.slice(thrown),
    /setDeletingAccount\(false\)/,
    "a deletion that never got an answer leaves the confirmation inert",
  );

  // And the success ending does not. The window is the whole stretch the route
  // has already answered in — from the close of the `!res.ok` arm to the catch
  // — not "from `forgetAccount` onwards": the account is gone the moment that
  // arm did not return, so a re-enable placed one line above the local sweep is
  // exactly as false as one placed below it, and a tail anchored on the sweep
  // reads the line above as absent.
  const deleted = refusalOpen + refusal.length;
  const tail = body.slice(deleted, thrown === -1 ? body.length : thrown);
  assert.ok(
    tail.includes("forgetAccount(userId)"),
    "the local sweep after a successful deletion moved out of the deleted-account window",
  );
  assert.doesNotMatch(
    tail,
    /setDeletingAccount\(false\)/,
    "the confirmation is handed back after the account has already been deleted",
  );
});
