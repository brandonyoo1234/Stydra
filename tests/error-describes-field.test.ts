/**
 * The sentence next to a field, and whether the field knows about it.
 *
 * Every screen that saves one value already showed a coloured sentence beside
 * the box, and #159 put those sentences in a live region so they were spoken
 * once as they appeared. None of them were attached to anything. Tab away and
 * back and a screen reader read the label and the value and stopped — the
 * refusal existed on screen and nowhere in the field. Not one input in the app
 * carried `aria-invalid`, and exactly one carried `aria-describedby`.
 *
 * The change-password form was the worst of it: three boxes, one sentence,
 * naming none of them. "Your passwords don't match" is about the confirm box,
 * "that's too short" is about the new one, and "that's not your current
 * password" is about the first — and all three read identically to anyone who
 * couldn't see which sentence sat under which box.
 *
 * Two rules, and they pull against each other, which is why both are checked:
 *
 *   - The message has to reach the field. An id nobody points at, or a pointer
 *     to an id nobody renders, is the same as not having done it.
 *   - `aria-invalid` has to stay a claim about the value. A dropped connection
 *     is not a wrong password, and this codebase has already shipped that
 *     mistake once — /settings read every sign-in failure as "wrong password",
 *     including the rate limit, and sent people off to reset a password that
 *     was fine.
 *
 * Both rules are data, not types, so nothing catches a drifted string except
 * this. An id typo'd at either end fails in silence: the attribute still
 * renders, it just points at nothing, and the screen looks exactly the same.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { sources, skipString } from "./source-scan";
import { AUTH_CODE_KEYS, REJECTED_BY_CODE, rejectedValues, rejects } from "../lib/auth-errors";
import { soleFieldError, groupFieldError, type FieldMsg } from "../lib/field-error";

/** `soleFieldError(msg, "field-id", "message-id")` and its group twin. */
const WIRED = /\b(?:sole|group)FieldError\([^,)]+,\s*"([^"]+)",\s*"([^"]+)"\)/g;

/**
 * The ids an `invalid:` names, reading its value and nothing past it.
 *
 * The value is rarely a bare literal. Most sites are a ternary — the field is
 * only blamed when the failure was a verdict on it — and the condition often
 * contains strings of its own: `rejects(error, "email") ? "settings-email" : …`
 * names *settings-email*, and "email" there is an argument, not an id. So only
 * literals at the top level of the value count, and the walk stops at the end
 * of the property rather than running on into the rest of the line.
 */
function blamedIds(code: string, from: number): string[] {
  const ids: string[] = [];
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(code, i);
      if (depth === 0 && c === '"') ids.push(code.slice(i + 1, end));
      i = end;
    } else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) break; // the object this property belongs to, closing
      depth--;
    } else if ((c === "," || c === ";") && depth === 0) break;
  }
  return ids;
}

type Site = { rel: string; line: number; id: string };

/** Every field an `invalid:` names, every field wired to a helper, every id. */
const NAMES: Site[] = [];
const FIELDS: Site[] = [];
const MESSAGES: Site[] = [];
const IDS = new Map<string, Set<string>>();

for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  const at = (i: number) => code.slice(0, i).split("\n").length;

  const ids = new Set<string>();
  for (const m of code.matchAll(/\bid="([^"]+)"/g)) ids.add(m[1]);
  IDS.set(rel, ids);

  for (const m of code.matchAll(WIRED)) {
    FIELDS.push({ rel, line: at(m.index), id: m[1] });
    MESSAGES.push({ rel, line: at(m.index), id: m[2] });
  }
  for (const m of code.matchAll(/\binvalid:/g)) {
    const start = m.index + m[0].length;
    for (const id of blamedIds(code, start)) NAMES.push({ rel, line: at(m.index), id });
  }
}

// ── the wiring reaches both ends ──────────────────────────────────────────
test("an error points at a field the screen actually renders", () => {
  const dangling = FIELDS.filter((f) => !IDS.get(f.rel)?.has(f.id))
    .map((f) => `${f.rel}:${f.line} marks "${f.id}", which is not an id on this screen`);
  assert.deepEqual(dangling, [],
    "aria-invalid and aria-describedby are attached by id — a name nothing renders is a no-op that looks done");
});

test("a field points at a message the screen actually renders", () => {
  const dangling = MESSAGES.filter((m) => !IDS.get(m.rel)?.has(m.id))
    .map((m) => `${m.rel}:${m.line} is described by "${m.id}", which is not an id on this screen`);
  assert.deepEqual(dangling, [],
    "aria-describedby pointing at a missing element reads as no description at all");
});

test("a message that blames a field is wired to that field", () => {
  const unreachable = NAMES.filter((n) => !FIELDS.some((f) => f.rel === n.rel && f.id === n.id))
    .map((n) => `${n.rel}:${n.line} blames "${n.id}", but no input on this screen reads that`);
  assert.deepEqual(unreachable, [],
    "the handler names the field and the field never asks — the verdict is computed and thrown away");
});

test("the fields the API can refuse are the fields on the sign-in screen", () => {
  // /auth is the one screen whose blame is computed rather than written out:
  // the failure carries a Supabase code, rejectedValues turns it into field
  // names, and those names are used verbatim as input ids. Nothing else ties
  // the two together. Rename either input and every aria-invalid on the screen
  // goes quiet — the code still runs, still returns the old name, and points
  // at an element that no longer exists.
  const rel = "app/auth/page.tsx";
  for (const value of new Set(Object.values(REJECTED_BY_CODE).flat())) {
    assert.ok(IDS.get(rel)?.has(value), `${rel} has no id="${value}" for rejectedValues to name`);
    assert.ok(FIELDS.some((f) => f.rel === rel && f.id === value),
      `${rel} never reads the verdict on "${value}"`);
  }
});

// ── aria-invalid stays a claim about the value ────────────────────────────
test("only a verdict on what was typed marks the box wrong", () => {
  // Codes about the account or about us. Every one of these is reachable from
  // a screen that now marks fields, and not one is a reason to tell somebody
  // their address or their password is wrong.
  for (const code of [
    "email_not_confirmed",      // the address is right; the account isn't ready
    "user_banned",              // nothing typed is the problem
    "over_request_rate_limit",  // usually a correct password, arriving too soon
    "over_email_send_rate_limit",
    "request_timeout",
    "signup_disabled",
    "email_provider_disabled",
    "provider_disabled",
    "reauthentication_needed",
    "session_expired",
    "session_not_found",
  ]) {
    assert.deepEqual(rejectedValues(Object.assign(new Error("x"), { code })), [],
      `${code} is not a verdict on a value, so it must not mark a field`);
  }

  // And a dropped connection, which arrives as a plain TypeError with no code.
  assert.deepEqual(rejectedValues(new TypeError("Failed to fetch")), []);
  assert.deepEqual(rejectedValues(null), []);
  assert.deepEqual(rejectedValues(undefined), []);
  assert.deepEqual(rejectedValues({}), []);
});

test("the codes that are a verdict name the right box", () => {
  const verdict = (code: string) => rejectedValues(Object.assign(new Error("x"), { code }));
  // Neither, deliberately: Supabase will not say which of the two was wrong,
  // because an error that distinguished them would tell anyone who asked which
  // addresses have accounts. So both boxes are marked and the student checks
  // both, rather than one being singled out on a guess.
  assert.deepEqual([...verdict("invalid_credentials")], ["email", "password"]);
  assert.deepEqual([...verdict("email_exists")], ["email"]);
  assert.deepEqual([...verdict("user_already_exists")], ["email"]);
  assert.deepEqual([...verdict("email_address_invalid")], ["email"]);
  assert.deepEqual([...verdict("weak_password")], ["password"]);
  assert.deepEqual([...verdict("same_password")], ["password"]);
  assert.ok(rejects(Object.assign(new Error("x"), { code: "weak_password" }), "password"));
  assert.ok(!rejects(Object.assign(new Error("x"), { code: "weak_password" }), "email"));
});

test("every code that marks a field is one Supabase sends", () => {
  // The same silent failure AUTH_CODE_KEYS is checked for: a misspelled code
  // never matches, so the box is never marked and nothing anywhere says so.
  // AUTH_CODE_KEYS is itself checked against the installed SDK's own union in
  // tests/auth-errors.test.ts, which is what makes it a usable yardstick here.
  const unknown = Object.keys(REJECTED_BY_CODE).filter((c) => !(c in AUTH_CODE_KEYS));
  assert.deepEqual(unknown, [], "not a code the app has a message for — check the spelling");
});

// ── the two helpers differ on purpose ─────────────────────────────────────
test("a field that owns its message is described by it however the save failed", () => {
  const network: FieldMsg = { type: "error", text: "Couldn't save that" };
  const sole = soleFieldError(network, "settings-username", "settings-username-msg");
  assert.equal(sole["aria-describedby"], "settings-username-msg",
    "the sentence is about this box whatever went wrong — someone tabbing back needs to hear it");
  assert.equal(sole["aria-invalid"], undefined,
    "a save that never reached the server is not a name that's wrong");

  const taken: FieldMsg = { type: "error", text: "Taken", invalid: "settings-username" };
  assert.equal(soleFieldError(taken, "settings-username", "m")["aria-invalid"], true);

  const saved: FieldMsg = { type: "success", text: "Saved" };
  assert.equal(soleFieldError(saved, "settings-username", "m")["aria-invalid"], undefined,
    "a success is not an invalid field");
  assert.equal(soleFieldError(null, "settings-username", "m")["aria-describedby"], undefined,
    "nothing on screen to describe it with");
});

test("a field that shares a message is described by it only when named", () => {
  const mismatch: FieldMsg = { type: "error", text: "They don't match", invalid: "settings-confirm-password" };
  const confirm = groupFieldError(mismatch, "settings-confirm-password", "settings-password-msg");
  assert.equal(confirm["aria-describedby"], "settings-password-msg");
  assert.equal(confirm["aria-invalid"], true);

  // The whole point of the group form: the other two boxes stay quiet rather
  // than all three announcing "your passwords don't match".
  for (const other of ["settings-current-password", "settings-new-password"]) {
    const props = groupFieldError(mismatch, other, "settings-password-msg");
    assert.equal(props["aria-describedby"], undefined, `${other} is not what the message is about`);
    assert.equal(props["aria-invalid"], undefined);
  }

  // A failure that names nobody belongs to the live region, not to a box.
  const network: FieldMsg = { type: "error", text: "Couldn't reach the server" };
  assert.equal(groupFieldError(network, "settings-new-password", "m")["aria-describedby"], undefined);

  // "Password updated" is attached to the box it is about and marks nothing
  // wrong. `invalid` is which field the message concerns; `type` is the
  // verdict, and only the two together are a claim that a value is bad.
  const saved: FieldMsg = { type: "success", text: "Password updated", invalid: "settings-new-password" };
  assert.equal(groupFieldError(saved, "settings-new-password", "m")["aria-describedby"], "m");
  assert.equal(groupFieldError(saved, "settings-new-password", "m")["aria-invalid"], undefined);

  // Both halves of a two-field verdict get marked.
  const credentials: FieldMsg = { type: "error", text: "Check both", invalid: ["email", "password"] };
  assert.equal(groupFieldError(credentials, "email", "auth-error")["aria-invalid"], true);
  assert.equal(groupFieldError(credentials, "password", "auth-error")["aria-invalid"], true);
});

// ── the scan still sees what it was written to see ────────────────────────
test("the fields are still there to be blamed", () => {
  // Measured, not aimed at. A scan that stops matching reports every rule
  // above as satisfied, which is the one way this file could pass while the
  // wiring rots.
  assert.ok(FIELDS.length >= 10, `only ${FIELDS.length} fields wired — did the scan stop matching?`);
  assert.ok(NAMES.length >= 18, `only ${NAMES.length} messages name a field`);
  const screens = new Set(FIELDS.map((f) => f.rel));
  assert.ok(screens.size >= 4, `only ${screens.size} screens wired: ${[...screens].join(", ")}`);
});
