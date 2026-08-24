/**
 * The upload that said nothing and could be started again while it ran.
 *
 * /settings changes seven things about an account, and six of them behave the
 * same way: press the control, it goes grey and reads "Saving…", and it comes
 * back when the round trip does. The seventh was the photo. Picking one
 * re-encoded the image, pushed up to five megabytes, and wrote the profile row
 * with the screen in exactly the state it was in before the tap — same button,
 * same old picture, no message. On a phone that is several seconds of a screen
 * saying nothing happened.
 *
 * Silence is only half of it. Both ways into the picker stayed live — the
 * "Change photo" button, and the picture itself, which is a <label> for the
 * same file input — so the student who reasonably concluded it had not worked
 * picked a second photo. The second upload is not a repeat of the first:
 * `prepareAvatar` keys the object by what the file turns out to be, `<uid>.webp`
 * for anything it shrinks and `<uid>.png` / `<uid>.jpg` for what it leaves
 * alone, so two picks are two different objects and two independent writes of
 * `avatar_url` settling in whatever order the network hands them back. The
 * photo chosen second can lose to the photo chosen first — in the friends list
 * and on the leaderboard as well as here — with the loser left behind in a
 * public bucket.
 *
 * THE RULE this file encodes is the one the other six controls already kept,
 * stated over the page rather than over the avatar:
 *
 *   1. A control that can start a write cannot start a second one while the
 *      first is still running. Either the control is `disabled` by the flag
 *      that write raises, or the action behind it is `useSingleFlight`-wrapped
 *      — a ref, current at click time, where state is a render late.
 *   2. A flag that gates a control goes up before its function's first `await`,
 *      so nothing is left live for the part of the run the student is waiting
 *      through; and every `await` under that flag sits inside a `try` whose
 *      `finally` lowers it, so a throw cannot wedge the control shut. The one
 *      exemption is a function whose success path leaves the page, where
 *      handing the control back would be offering to do it again to an account
 *      that has gone.
 *   3. Whether rule 1 is kept by `disabled` is decided by running the
 *      expression, not by reading it: every `disabled` on the page is compiled
 *      and driven over a seeded corpus of this component's states.
 *
 * Which controls, which actions and which flags those are is worked out from
 * the source every time, including the two controls that reach the file picker
 * indirectly through the input's own `click()`. A control added to this page
 * later is covered the day it lands.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, block, tag, closeParen, typeArgsEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/* --------------------------------------------------------------- the actions */

type Fn = { name: string; body: string };

/** Every `async function name(…) { … }` in the file, with its body. */
function asyncFunctions(): Fn[] {
  const out: Fn[] = [];
  for (const m of SETTINGS.matchAll(/\basync function (\w+)\s*\(/g)) {
    const open = SETTINGS.indexOf("{", closeParen(SETTINGS, m.index + m[0].length - 1));
    if (open === -1) continue;
    out.push({ name: m[1], body: block(SETTINGS, open) });
  }
  return out;
}

const FNS = asyncFunctions();
const byName = new Map(FNS.map((f) => [f.name, f]));

/** `const updateEmail = useSingleFlight(runUpdateEmail);` — wrapper -> action. */
const WRAPPED = new Map<string, string>(
  [...SETTINGS.matchAll(/const (\w+) = useSingleFlight\((\w+)\)/g)].map((m) => [m[1], m[2]]),
);

/** A name a handler can call, and what running it actually means. */
type Action = { called: string; fn: Fn; guardedByFlight: boolean };

function actionNamed(called: string): Action | null {
  const target = WRAPPED.get(called);
  const fn = byName.get(target ?? called);
  return fn ? { called, fn, guardedByFlight: target !== undefined } : null;
}

const CALLABLE = [...new Set([...byName.keys(), ...WRAPPED.keys()])];

/** Sending something over the network that changes the account. */
const WRITE = /\.insert\(|\.upload\(|saveProfile\(|auth\.updateUser\(|resetPasswordForEmail\(|fetchWithDeadline\(/;

/**
 * Does running this write?
 *
 * One level of call resolution, because the page deliberately splits a couple
 * of these: `runUpdatePassword` holds the flag and `changePassword` does the
 * two round trips, and a scan that only read the outer body would decide the
 * password form never writes anything and quietly stop covering it.
 */
function writes(fn: Fn): boolean {
  if (WRITE.test(fn.body)) return true;
  return FNS.some((other) => other !== fn && new RegExp(`\\b${other.name}\\b`).test(fn.body) && WRITE.test(other.body));
}

/** The flag this function raises on the way in, if it raises one. */
function flagOf(fn: Fn): string | null {
  const m = fn.body.match(/\bset([A-Z]\w*)\(true\)/);
  return m ? m[1][0].toLowerCase() + m[1].slice(1) : null;
}

/* -------------------------------------------------------------- the controls */

type Control = {
  kind: string;
  /** The opening tag, `>` inside braces stepped over. */
  tag: string;
  /** The `disabled` expression as written, or "false" when there is none. */
  disabled: string;
  /** Every handler body on the tag, concatenated. */
  handlers: string;
  /** `ref={fileRef}` — the name, when it has one. */
  ref: string | null;
  /** Where it is, for the failure messages. */
  line: number;
};

const HANDLER = /\bon(?:Click|Change|KeyDown|Submit|Input)=/g;

function controls(): Control[] {
  const out: Control[] = [];
  for (const m of SETTINGS.matchAll(/<(button|input|textarea|select)\b/g)) {
    // `tag` rather than /<button[^>]*>/: these tags hold arrow bodies and
    // object literals with `>` inside them, and a regex that stops at the first
    // one reads every attribute after the first handler as absent — a scan that
    // passes by not looking. See tests/source-scan.ts.
    const open = tag(SETTINGS, m.index);

    const at = open.indexOf("disabled");
    let disabled = "false";
    if (at !== -1) {
      const brace = open.indexOf("{", at);
      disabled = brace === -1 || brace > at + "disabled=".length
        ? "true"
        : block(open, brace).slice(1, -1).trim();
    }

    let handlers = "";
    for (const h of open.matchAll(HANDLER)) {
      const brace = open.indexOf("{", h.index);
      if (brace !== -1) handlers += block(open, brace);
    }

    const refAt = open.match(/\bref=\{(\w+)\}/);
    out.push({
      kind: m[1],
      tag: open,
      disabled,
      handlers,
      ref: refAt ? refAt[1] : null,
      line: SETTINGS.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

const CONTROLS = controls();

/**
 * The actions a control can start.
 *
 * Directly, by naming one; or through the file input, whose picker the button
 * beside the photo and the photo's own <label> both open with
 * `fileRef.current?.click()`. That indirection is the whole reason the button
 * had to be disabled too: it starts an upload without naming one.
 */
function starts(c: Control): { action: Action; viaRef: boolean }[] {
  const found: { action: Action; viaRef: boolean }[] = [];
  const direct = (text: string, viaRef: boolean) => {
    for (const name of CALLABLE) {
      if (!new RegExp(`\\b${name}\\b`).test(text)) continue;
      const action = actionNamed(name);
      if (action && !found.some((f) => f.action.fn.name === action.fn.name)) found.push({ action, viaRef });
    }
  };
  direct(c.handlers, false);
  for (const other of CONTROLS) {
    if (other === c || !other.ref) continue;
    if (new RegExp(`\\b${other.ref}\\.current\\??\\.click\\(`).test(c.handlers)) direct(other.handlers, true);
  }
  return found;
}

/** Every (control, write it can start) pair on the page. */
const PAIRS = CONTROLS.flatMap((control) =>
  starts(control)
    .filter(({ action }) => writes(action.fn))
    .map(({ action, viaRef }) => ({ control, action, viaRef })),
);

/* --------------------------------------------------------------- the states */

/** `const [x, setX] = useState…(init)` — every piece of state this page holds. */
type Slot = { name: string; typeArg: string | null; init: string };

function slots(): Slot[] {
  const out: Slot[] = [];
  for (const m of SETTINGS.matchAll(/const \[(\w+), set\w+\] = useState(<)?/g)) {
    const typeOpen = m[2] ? m.index + m[0].length - 1 : -1;
    const typeArg = typeOpen === -1 ? null : SETTINGS.slice(typeOpen + 1, typeArgsEnd(SETTINGS, typeOpen) - 1);
    const paren = SETTINGS.indexOf("(", typeOpen === -1 ? m.index + m[0].length : typeArgsEnd(SETTINGS, typeOpen));
    out.push({ name: m[1], typeArg, init: SETTINGS.slice(paren + 1, closeParen(SETTINGS, paren) - 1).trim() });
  }
  return out;
}

const SLOTS = new Map(slots().map((s) => [s.name, s]));

const WORDS = /"[^"]*"|'[^']*'|`[^`]*`/g;
/** `.trim`, `.length` — a property is not a second thing being read. */
const MEMBERS = /\.\s*[A-Za-z_$][\w$]*/g;
const KEYWORDS = new Set(["true", "false", "null", "undefined", "typeof"]);

function identifiers(expr: string): string[] {
  return [...new Set(
    [...expr.replace(WORDS, '""').replace(MEMBERS, "").matchAll(/\b[A-Za-z_$][\w$]*\b/g)]
      .map((m) => m[0])
      .filter((id) => !KEYWORDS.has(id)),
  )];
}

/** Every state name any `disabled` on this page consults. */
const READ = [...new Set(CONTROLS.flatMap((c) => identifiers(c.disabled)))].sort();

/**
 * The values a slot can hold, derived from how it was declared.
 *
 * Strings share one pool on purpose: `newUsername === username` and
 * `newEmail === email` are terms in two of these expressions, and a corpus that
 * drew each side from its own alphabet would never make them equal — the
 * resting case where the Save button is meant to be off.
 */
const NAMES = ["", "ada", "Ada", "ada ", "bob", "DELETE", "delete", "x"];

function pool(name: string): unknown[] {
  const slot = SLOTS.get(name);
  assert.ok(slot, `\`disabled\` reads ${name}, which is not this component's state`);
  if (slot.init === "true" || slot.init === "false") return [true, false];
  const union = slot.typeArg?.match(/"[^"]*"/g);
  if (union) return union.map((q) => q.slice(1, -1));
  if (/^["'`]/.test(slot.init)) return [...new Set([slot.init.slice(1, -1), ...NAMES])];
  return NAMES;
}

const POOLS = new Map(READ.map((name) => [name, pool(name)]));

type State = Record<string, unknown>;

function compile(expr: string): (s: State) => boolean {
  const fn = new Function(...READ, `return !!(${expr});`) as (...args: unknown[]) => boolean;
  return (s) => fn(...READ.map((name) => s[name]));
}

/* --------------------------------------------------------------- the corpus */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function corpus(): State[] {
  const next = rng(20260820);
  const out: State[] = [];
  for (let i = 0; i < 240; i++) {
    const state: State = {};
    for (const name of READ) {
      const values = POOLS.get(name)!;
      state[name] = values[Math.floor(next() * values.length)];
    }
    out.push(state);
  }
  return out;
}

const CASES = corpus();

/* ------------------------------------------- what the scan and corpus reached */

test("the scan finds this page's writes, and the ways into each of them", () => {
  assert.ok(FNS.length >= 6, `only ${FNS.length} async functions found in the page`);
  assert.ok(WRAPPED.size >= 4, `only ${WRAPPED.size} single-flight wrappers found`);
  assert.ok(PAIRS.length >= 6, `only ${PAIRS.length} (control, write) pairs found`);

  // The names a handler calls have to resolve, or the scan passes by finding
  // nothing rather than by finding everything guarded.
  for (const { action } of PAIRS) {
    assert.ok(byName.has(action.fn.name), `${action.called} resolves to no function on this page`);
  }

  // Every control was read whole: a tag cut short at a `>` inside a handler
  // would drop both the `disabled` and the handler this file is about.
  for (const c of CONTROLS) {
    assert.ok(c.tag.trimEnd().endsWith(">"), `${c.kind} on line ${c.line}: opening tag not read whole`);
  }

  // The file picker's two indirect openers. Without this the ref-following
  // above could quietly resolve nothing and every remaining pair still pass.
  const indirect = PAIRS.filter((p) => p.viaRef);
  assert.ok(indirect.length >= 1, "no control reaches a write through another control's ref");
  assert.ok(
    indirect.every((p) => p.control.kind === "button"),
    "the control reaching a write through a ref is not the button this rule was measured over",
  );
});

test("both halves of the rule are load-bearing", () => {
  // If every pair were single-flighted, `disabled` would never be tested; if
  // none were, the escape hatch would be dead code that nothing can fail on.
  const byFlight = PAIRS.filter((p) => p.action.guardedByFlight && p.control.disabled === "false");
  const byDisabled = PAIRS.filter((p) => !p.action.guardedByFlight);
  assert.ok(byFlight.length >= 1, "no write on this page is guarded only by single-flight");
  assert.ok(byDisabled.length >= 1, "no write on this page is guarded only by a disabled control");
  for (const p of byDisabled) {
    assert.notEqual(
      p.control.disabled,
      "false",
      `${p.control.kind} on line ${p.control.line} starts ${p.action.called}, which is neither ` +
        "single-flight-wrapped nor gated by anything: pressing it twice runs it twice",
    );
  }
});

test("the corpus varies every state the page's disabled expressions read", () => {
  assert.ok(READ.length >= 8, `only ${READ.length} states are read by a disabled expression`);
  for (const name of READ) {
    const seen = new Set(CASES.map((c) => JSON.stringify(c[name])));
    assert.ok(seen.size >= 2, `${name} never varies across the corpus`);
    for (const value of POOLS.get(name)!) {
      assert.ok(
        CASES.filter((c) => c[name] === value).length >= 5,
        `${name} = ${JSON.stringify(value)} appears fewer than 5 times`,
      );
    }
  }

  // The equality terms have to be reached from both sides, or "Save is off
  // because nothing changed" is a branch the corpus never enters.
  for (const [a, b] of [["newUsername", "username"], ["newEmail", "email"]] as const) {
    if (!READ.includes(a) || !READ.includes(b)) continue;
    assert.ok(CASES.filter((c) => c[a] === c[b]).length >= 5, `${a} is never equal to ${b}`);
    assert.ok(CASES.filter((c) => c[a] !== c[b]).length >= 5, `${a} is never different from ${b}`);
  }
});

/* ------------------------------------------------------------------ the rule */

test("a write in flight leaves no control that can start it again", () => {
  for (const { control, action, viaRef } of PAIRS) {
    if (action.guardedByFlight) continue;
    const flag = flagOf(action.fn);
    assert.ok(flag, `${action.called} raises no flag and is not single-flight-wrapped`);
    assert.ok(READ.includes(flag), `nothing on this page is disabled by ${flag}`);

    const disabled = compile(control.disabled);
    const running = CASES.filter((c) => c[flag] === true);
    assert.ok(running.length >= 20, `only ${running.length} corpus states have ${flag} up`);
    for (const state of running) {
      assert.ok(
        disabled(state),
        `${control.kind} on line ${control.line}${viaRef ? " (which opens the picker)" : ""} is ` +
          `pressable while ${action.called} is running`,
      );
    }
  }
});

test("no control is dead: with nothing running, each one can be pressed", () => {
  for (const { control, action } of PAIRS) {
    const flag = action.guardedByFlight ? null : flagOf(action.fn);
    const disabled = compile(control.disabled);
    // "Disable it always" would satisfy the rule above and leave the screen
    // off rather than honest, so every control has to be reachable in some
    // state where nothing it starts is in flight.
    const idle = CASES.filter((c) => (flag ? c[flag] === false : true));
    assert.ok(
      idle.some((state) => !disabled(state)),
      `${control.kind} on line ${control.line} cannot be pressed in any state where ` +
        `${action.called} is not already running`,
    );
  }
});

test("a flag is up for the whole run and cannot stay up after it", () => {
  const flags = new Set(
    PAIRS.filter((p) => !p.action.guardedByFlight)
      .map((p) => flagOf(p.action.fn))
      .filter((f): f is string => f !== null),
  );
  assert.ok(flags.size >= 2, `only ${flags.size} flags gate a control on this page`);

  for (const flag of flags) {
    const fn = FNS.find((f) => flagOf(f) === flag);
    assert.ok(fn, `nothing on this page raises ${flag}`);
    const up = fn.body.indexOf(`set${flag[0].toUpperCase()}${flag.slice(1)}(true)`);
    const firstAwait = fn.body.indexOf("await ");
    assert.notEqual(firstAwait, -1, `${fn.name} raises ${flag} and never awaits anything`);
    assert.ok(
      up < firstAwait,
      `${fn.name} raises ${flag} after its first await, so its controls stay live through the ` +
        "part of the run the student is waiting on",
    );

    // A function whose success ends elsewhere keeps the flag on purpose:
    // handing the control back would offer to redo something to an account
    // that has already gone. Everything else clears it in a finally, because a
    // flag that latches is a control shut for good.
    if (/signOutOfThisDevice\(|router\.(replace|push)\(/.test(fn.body)) continue;
    const tryAt = fn.body.indexOf("try {");
    assert.notEqual(tryAt, -1, `${fn.name} awaits under ${flag} with nothing to catch a throw`);
    assert.ok(tryAt < firstAwait, `${fn.name} awaits before opening the try that clears ${flag}`);
    const finallyAt = fn.body.indexOf("finally {", tryAt);
    assert.notEqual(finallyAt, -1, `${fn.name} has no finally, so a throw leaves ${flag} up for good`);
    assert.match(
      block(fn.body, fn.body.indexOf("{", finallyAt)),
      new RegExp(`set${flag[0].toUpperCase()}${flag.slice(1)}\\(false\\)`),
      `${fn.name}'s finally does not lower ${flag}`,
    );
  }
});

test("the photo's own label offers nothing while the input behind it is off", () => {
  // A <label> takes no `disabled`, and a label whose control is disabled
  // activates nothing — so the only thing left on that element that can still
  // claim otherwise is the cursor. It is the third way into this picker.
  const input = CONTROLS.find((c) => c.tag.includes('id="settings-avatar"'));
  assert.ok(input, "the avatar file input moved or was renamed");
  const flag = identifiers(input.disabled);
  assert.deepEqual(flag, ["savingAvatar"], "the avatar input is not gated on the upload's own flag");

  const labelAt = SETTINGS.indexOf('<label htmlFor="settings-avatar"');
  assert.notEqual(labelAt, -1, "the photo is no longer a label for the file input");
  const label = tag(SETTINGS, labelAt);
  assert.match(
    label,
    /cursor-pointer/,
    "the photo no longer offers itself as clickable at all",
  );
  assert.match(
    label.slice(label.indexOf("className")),
    new RegExp(`${flag[0]}[^\`]*\\?[^\`]*cursor-`),
    "the photo shows a hand cursor while the upload it opens is already running",
  );
});
