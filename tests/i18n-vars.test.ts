/**
 * The values that fill a sentence's holes, checked where the sentence is
 * printed.
 *
 * `interpolate` in lib/i18n/index.ts replaces `{name}` with `vars.name` and
 * leaves the braces alone when there is no `vars.name` to put there. So the
 * failure this file is about doesn't throw, doesn't fail a type check, and
 * doesn't fail a build — `t` is typed `(key: string, vars?: …)`, which is the
 * only thing it can be when the key is a plain string, so TypeScript has no
 * way to know that "dashboard.currentStreak" wants a `streak`. It renders as
 * `{streak}` in front of a student, in whichever language they picked.
 *
 * tests/i18n.test.ts already checks the two ends of the dictionary: that every
 * key a `t()` names resolves, and that the ten locales carry the same holes as
 * the English they were translated from. What neither of those looks at is the
 * call — and the call is where the value comes from. This file reads them: for
 * every place in app/, components/ and lib/ where a sentence is named, whether
 * the line naming it hands over everything that sentence is going to reach for.
 *
 * "Named" and "printed" are not always the same line. A screen that puts a
 * `{ key, vars }` away in state and renders it later is choosing the sentence
 * in one place and translating it in another, and the translating end —
 * `t(msg.key, msg.vars)` — names nothing this file can check. So the literal is
 * read where it is written, which is the only place the key and its values
 * appear together anyway.
 *
 * English only, and that is not a gap: the parity test has already made every
 * locale's copy of a key carry exactly the holes en's does, so a call judged
 * against en is judged against all ten.
 *
 * Four ways the two can disagree, and the last is the one that took a real
 * defect to notice:
 *
 *  1. A hole with nothing sent for it — literal braces on screen.
 *  2. A counted sentence with no `count` — `pickForm` reads the plural form
 *     from `vars.count` and nowhere else, so it silently answers `other`, and
 *     a student with one card due is told about their cards.
 *  3. A screen that splits a sentence on a hole the sentence no longer has —
 *     the Terms and Privacy links on the signup form are built that way, and
 *     renaming the placeholder in en makes them vanish rather than break.
 *  4. A value sent for a hole that isn't there. Harmless on screen, which is
 *     why it survives: it reads to the next person as a value the sentence may
 *     use, and the plan gate was sending the word "deepdive" that way.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import en from "../lib/i18n/dictionaries/en";
import { block, closeParen, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Nested = { [k: string]: string | Nested };

/** The CLDR plural categories: a node holding only these is one counted sentence. */
const CATEGORIES = ["zero", "one", "two", "few", "many", "other"];

/** Every key with a `{hole}` in it, and the holes, in dotted form. */
const HOLES = new Map<string, string[]>();
/** Every counted key — the ones `pickForm` chooses a form of. */
const COUNTED = new Set<string>();

const holesIn = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

(function walk(node: Nested, path: string) {
  const keys = Object.keys(node);
  // A plural node is one sentence in several forms, not several sentences: its
  // holes are the union, because which form is picked is the reader's number
  // and not the caller's choice.
  if (path && keys.length > 0 && keys.every((k) => CATEGORIES.includes(k))) {
    COUNTED.add(path);
    const holes = holesIn(Object.values(node).join(" "));
    if (holes.length) HOLES.set(path, holes);
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    const p = path ? `${path}.${k}` : k;
    if (typeof v !== "string") walk(v as Nested, p);
    else if (holesIn(v).length) HOLES.set(p, holesIn(v));
  }
})(en as unknown as Nested, "");

/** The first comma at the top level of an argument list, or -1. */
function topComma(source: string): number {
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) return i;
  }
  return -1;
}

/**
 * The names an object literal gives values to, or null when this isn't one.
 *
 * Null rather than empty, and the difference matters: a call handing over a
 * variable, or spreading one, is a call this file cannot read, and reading it
 * as "sends nothing" would turn every such site into a failure while reading it
 * as "sends everything" would turn the whole scan off. The callers below say
 * which they mean.
 *
 * Only names at the top of the literal. `{ count: cards.length }` sends one
 * value, not two, and a walk that took every identifier before a `}` would
 * think `length` was the second.
 */
function fields(source: string): string[] | null {
  const t = source.trim();
  if (!t) return [];
  if (t[0] !== "{") return null;
  const out: string[] = [];
  let depth = 0;
  let naming = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(t, i); continue; }
    if ("([{".includes(c)) { depth++; naming = depth === 1; continue; }
    if (")]}".includes(c)) { depth--; naming = false; continue; }
    if (depth === 1 && c === ",") { naming = true; continue; }
    if (!naming || /\s/.test(c)) continue;
    const m = /^([A-Za-z_$][\w$]*)\s*[:,}]/.exec(t.slice(i));
    if (!m) return null; // a spread, a computed name — not something to guess at
    out.push(m[1]);
    i += m[1].length - 1;
    naming = false;
  }
  return out;
}

type Call = {
  file: string;
  /** The keys this call can name, empty when the key is computed. */
  keys: string[];
  /** The values it sends, or null when the argument isn't a literal. */
  vars: string[] | null;
  /** Holes the screen splits the sentence on instead of filling. */
  split: string[];
  /** Named here, printed later — a `{ key, vars }` put away in state. */
  held: boolean;
};

/**
 * The source of one top-level field of an object literal, or undefined.
 *
 * `{ type: "error", key: "settings.usernameTaken", invalid: "settings-username" }`
 * asked for `key` gives back `"settings.usernameTaken"`, quotes included, and
 * asked for `vars` gives back nothing. Top-level only, for the same reason
 * `fields` is: the `vars: { email }` of one message must not be read as the
 * `email` of the message it is nested in.
 */
function topField(literal: string, name: string): string | undefined {
  let depth = 0;
  const at = new RegExp(`^${name}\\s*:\\s*`);
  for (let i = 0; i < literal.length; i++) {
    const c = literal[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(literal, i); continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 1 || /[\w$]/.test(literal[i - 1] ?? "")) continue;
    const m = at.exec(literal.slice(i));
    if (!m) continue;
    const rest = literal.slice(i + m[0].length);
    const cut = topComma(rest);
    return (cut < 0 ? rest.replace(/\}\s*$/, "") : rest.slice(0, cut)).trim();
  }
  return undefined;
}

/**
 * Sentences named in one place and printed in another.
 *
 * A screen that stores `{ type: "error", key, vars }` and renders it later with
 * `t(msg.key, msg.vars)` is filling the sentence at the line that chose it, not
 * at the line that prints it — the print reads as a computed key, and the walk
 * above would let the whole shape past without ever asking what fills it. The
 * check belongs where the two are written together, which is here.
 *
 * Found by the field rather than by the type holding it, so a screen that
 * invents its own `{ key, vars }` holder is read on the day it is written.
 * `key:` in the app is always an i18n key or a React list identity, and the
 * second sort has no dot in it — every key in the dictionary is namespaced.
 *
 * A key that isn't spelled out counts too, as long as it is stored with
 * something to fill it: `{ key: avatarProblemKey(problem, ns), vars: { mb } }`
 * is the stored form of a call this file has always had to take on trust, and
 * the last test below is the one that reads them. Without that, putting those
 * two refusals into state would have taken `{mb}` out of this file's sight
 * entirely — and quietly, since every test here would still have passed.
 */
function held(file: string, code: string): Call[] {
  const out: Call[] = [];
  const opens: number[] = [];
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "{") { opens.push(i); continue; }
    if (c === "}") { opens.pop(); continue; }
    if (c !== "k" || /[\w$.]/.test(code[i - 1] ?? "")) continue;
    if (!/^key\s*:/.test(code.slice(i))) continue;
    const open = opens[opens.length - 1];
    if (open === undefined) continue;
    const literal = block(code, open);
    const keyExpr = topField(literal, "key") ?? "";
    const varsExpr = topField(literal, "vars");
    const keys = [...keyExpr.matchAll(/(["'])((?:[^\\]|\\.)*?)\1/g)]
      .map((lit) => lit[2])
      .filter((k) => /^[a-z][\w.]*\.[\w.]+$/i.test(k));
    if (keys.length) out.push({ file, keys, vars: fields(varsExpr ?? ""), split: [], held: true });
    // A key this file cannot read, put away with what fills it. `key:` on its
    // own is a React list identity as often as a sentence, so it takes the
    // `vars` beside it to be worth reading — and with one there, this is the
    // stored twin of `t(someKey(x), { … })` and is read the same way.
    else if (varsExpr !== undefined) out.push({ file, keys: [], vars: fields(varsExpr), split: [], held: true });
  }
  return out;
}

/**
 * Every call that prints a sentence, in the app's two dialects.
 *
 * `t(…)` from the provider and `tRef.current(…)` on the screens that keep it in
 * a ref. lib/reminders.ts builds its own `t` by prefixing a namespace onto the
 * key, so the prefix is read off the file that does it rather than written down
 * here — the next file to adopt the idiom is covered by the same regex.
 */
function calls(): Call[] {
  const out: Call[] = [];
  for (const [file, raw] of sources()) {
    if (file.startsWith("lib/i18n/")) continue; // translate() itself, and the dictionaries
    const code = withoutComments(raw);
    const prefix = /translate\([^,]+,\s*`([\w.]+)\$\{/.exec(code)?.[1] ?? "";
    for (const m of code.matchAll(/(?:(?<![\w$.])t|tRef\.current)\(\s*/g)) {
      const open = m.index + m[0].length - 1;
      const end = closeParen(code, open);
      const inner = code.slice(open + 1, end - 1);
      const cut = topComma(inner);
      const keyExpr = (cut < 0 ? inner : inner.slice(0, cut)).trim();

      // A key spelled out, or chosen between two spelled out — `t(studied ?
      // "a" : "b", { date })` is one call that prints either of two sentences,
      // and both of them have to be filled. A key that comes out of a function
      // is left to the closure test at the bottom.
      const keys: string[] = [];
      let bare = keyExpr;
      for (let i = 0; i < bare.length; i++) {
        if (!"\"'`".includes(bare[i])) continue;
        const e = skipString(bare, i);
        bare = bare.slice(0, i) + " ".repeat(e - i + 1) + bare.slice(e + 1);
        i = e;
      }
      if (!bare.includes("(")) {
        for (const lit of keyExpr.matchAll(/(["'])((?:[^\\]|\\.)*?)\1/g)) {
          if (/^[a-z][\w.]*$/i.test(lit[2])) keys.push(prefix + lit[2]);
        }
      }

      const after = /^\s*\.split\(\s*(\/(?:[^/\\\n]|\\.)*\/)/.exec(code.slice(end));
      out.push({
        file,
        keys,
        vars: fields(cut < 0 ? "" : inner.slice(cut + 1)),
        split: after ? [...after[1].matchAll(/\\\{(\w+)\\\}/g)].map((h) => h[1]) : [],
        held: false,
      });
    }
    out.push(...held(file, code));
  }
  return out;
}

const CALLS = calls();
/** Calls whose key this file can name — the ones the first four tests judge. */
const NAMED = CALLS.filter((c) => c.keys.length > 0);

/** The keys CODE_KEYS maps error codes onto, parsed out — it isn't exported. */
function codeKeys(): Set<string> {
  const code = src("lib/api-response.ts");
  const start = code.indexOf("const CODE_KEYS");
  const body = code.slice(start, code.indexOf("};", start));
  return new Set([...body.matchAll(/\w+:\s*"([^"]+)"/g)].map((m) => m[1]));
}

test("there are call sites to read, in every dialect", () => {
  // The scan above is a walk over source text, and the way a walk like this
  // fails is by finding nothing and passing. Three numbers, because the three
  // dialects go wrong separately: renaming `tRef` breaks one, and the
  // namespaced `t` in lib/reminders.ts breaks another while the other two stay
  // green.
  assert.ok(NAMED.length > 1000, `only ${NAMED.length} sentences named`);
  assert.ok(CALLS.some((c) => c.file === "app/voice-tutor/page.tsx"), "tRef.current() unread");
  assert.ok(NAMED.some((c) => c.keys.some((k) => k.startsWith("email."))), "the email namespace unread");
  // And the sentences named where they are chosen rather than where they are
  // printed. These read as computed keys at the render — `t(msg.key, msg.vars)`
  // says nothing about either — so if the walk over the literals stops finding
  // them, they leave this file's sight without failing anything.
  assert.ok(CALLS.filter((c) => c.held).length > 10, "sentences put away in state unread");
  // And the two halves of what a call is judged against. A walk over `en` that
  // stopped finding holes, or stopped recognising a plural node, would leave
  // the tests below asserting nothing about anything.
  assert.ok(HOLES.size > 100 && COUNTED.size > 20, `${HOLES.size} with holes, ${COUNTED.size} counted`);
  // A value handed over whole has to read as unreadable rather than as empty,
  // or the rule that a sentence is filled where it is printed turns into a
  // rule that it is filled somewhere.
  assert.ok(CALLS.some((c) => c.vars === null), "an argument that isn't a literal reads as no argument");
});

test("every hole in a sentence is filled where the sentence is printed", () => {
  const unfilled = NAMED.flatMap((c) =>
    c.keys.flatMap((key) => {
      const holes = HOLES.get(key);
      if (!holes) return [];
      // A call that hands over a variable instead of a literal is not a call
      // that passes: the whole point of the rule is that the line printing the
      // sentence is the line you can check it against, and this one can't be.
      if (c.vars === null) return [`${c.file}: ${key} is filled from somewhere this line doesn't say`];
      const missing = holes.filter((h) => !c.vars!.includes(h) && !c.split.includes(h));
      return missing.length ? [`${c.file}: ${key} prints {${missing.join("},{")}} as it is written`] : [];
    }),
  );
  assert.deepEqual(unfilled, []);
});

test("every counted sentence is told the number it is counting", () => {
  // `pickForm` reads `vars.count`, and only `vars.count`. A counted sentence
  // asked without one isn't an error anywhere — it quietly answers `other`,
  // which is right for every number except the one a new account has.
  const uncounted = NAMED.flatMap((c) =>
    c.keys
      .filter((key) => COUNTED.has(key) && c.vars !== null && !c.vars.includes("count"))
      .map((key) => `${c.file}: ${key} is counted, and this call sends no count`),
  );
  assert.deepEqual(uncounted, []);
});

test("nothing is sent that the sentence has nowhere to put", () => {
  // The direction that goes wrong in silence. An unused value costs a reader
  // nothing, so it survives — and then it reads to whoever writes the next
  // translation as a value they're allowed to use. lib/rate-limit.ts sent the
  // word "deepdive" this way, an identifier from a lookup table, which the
  // first translator to accept the offer would have shipped into ten languages.
  const spare = NAMED.flatMap((c) =>
    c.keys.flatMap((key) => {
      if (c.vars === null) return [];
      const holes = new Set([...(HOLES.get(key) ?? []), ...(COUNTED.has(key) ? ["count"] : [])]);
      return c.vars
        .filter((v) => !holes.has(v))
        .map((v) => `${c.file}: ${key} has no {${v}} to fill`);
    }),
  );
  assert.deepEqual(spare, []);
});

test("every hole a screen splits a sentence on is a hole that sentence has", () => {
  // Nine places put a link or a bold word inside a translated sentence by
  // splitting it on its own placeholder and swapping the piece for an element:
  // the signup form's Terms and Privacy links, /upgrade's payment trust line
  // and components/CheckoutTrust.tsx's copy of that same split (the same two
  // each), /try's trust line under the notes box and its twin under the topic
  // box (the same {privacy} link each), /try's upload nudge and its topic-box
  // twin (the same {signup} link each), the settings page's confirmation word
  // and the weak-spots page's bold {hard}.
  // That is the only way to do it without shipping markup through the
  // dictionaries, and it is held together by a string on both sides: the
  // regex here and the `{terms}` in en. Rename one and the signup form loses
  // the link to the Terms it says the visitor is agreeing to — quietly, since
  // the sentence still reads.
  const split = CALLS.filter((c) => c.split.length);
  assert.equal(split.length, 9, "a screen started or stopped splitting a sentence");
  const wrong = split.flatMap((c) =>
    c.keys.flatMap((key) =>
      c.split
        .filter((h) => !(HOLES.get(key) ?? []).includes(h))
        .map((h) => `${c.file}: splits ${key} on {${h}}, which it hasn't got`),
    ),
  );
  assert.deepEqual(wrong, []);
});

test("no sentence with a hole in it is printed out of this file's sight", () => {
  // What keeps the four tests above from quietly becoming true of less and
  // less. A key reaches a screen one of three ways: spelled out at the call,
  // which is what they read; as the value CODE_KEYS maps a server error onto,
  // which tests/i18n.test.ts checks against the vars the route sends; or built
  // — `achievementDescKey(a)`, `avatarProblemKey(problem, namespace)`, the
  // reminder's subject picked at random from three.
  //
  // For that third kind the key isn't in the source to be read, so what's asked
  // is the next best thing and the thing that actually breaks: that some call
  // with a computed key is sending enough to fill this sentence. Add a hole to
  // an achievement's description and nothing here can prove it gets filled —
  // but nothing can pretend it was checked either.
  const named = new Set(NAMED.flatMap((c) => c.keys));
  const codes = codeKeys();
  const computed = CALLS.filter((c) => c.keys.length === 0 && c.vars !== null).map((c) => c.vars!);
  const unseen = [...HOLES]
    .filter(([key, holes]) =>
      !named.has(key) &&
      !codes.has(key) &&
      !computed.some((vars) => holes.every((h) => vars.includes(h))))
    .map(([key, holes]) => `${key} wants {${holes.join("},{")}} and nothing here fills it`);
  assert.deepEqual(unseen, []);
});
