/**
 * The keys the source names and the keys the dictionary defines, as one set.
 *
 * `t()` takes a `string`, and `translate` answers a key it can't find with the
 * key itself. So a key that resolves nowhere is not an error and not a blank —
 * it is `pack.medium` rendered on the screen where the word "Medium" belongs.
 *
 * tests/i18n.test.ts guards one direction and only partly: it reads
 * `t("literal")` out of the source, which is every call site where the key is
 * written at the call. It is blind to the forty-two that aren't — a key held in
 * a table (`labelKey: "nav.home"`), chosen by a ternary, returned by a helper,
 * or built from a template. #204 was one of those: `t(idleKey)`.
 *
 * Two rules here, one per direction.
 *
 * Every string in the app shaped like a key, whose first segment is a namespace
 * en actually has, has to resolve — wherever it is written. That covers the
 * tables, the unions and the ternaries in one pass, without a list of call
 * sites to keep up to date.
 *
 * And every leaf in `en` has to be named by something. That is the direction
 * nothing checked, and it had thirty-one: `auth.google` outlived the move to
 * `growth.auth.google`, `upload.tabPdf` outlived `uploads.tabFile`, and each
 * one was nine translated strings that no screen could ever render. Two were
 * worse than dead — /auth was writing `placeholder="you@example.com"` and
 * `placeholder="••••••••"` itself while `auth.emailPlaceholder` and
 * `auth.passwordPlaceholder` sat translated into all nine.
 *
 * The second rule has to understand a computed key or it would call most of the
 * dictionary dead, so the templates are declared below with what their hole can
 * hold. That table is also the answer to "which keys can this site produce" —
 * the question #204 had to be asked by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import { USERNAME_ERRORS } from "../lib/username";
import { LEVELS, levelKey } from "../lib/gamification";
import { CAPABILITIES, capabilityKey } from "../lib/comparison";
import { LANDING_FAQ } from "../lib/faq";
import { ACHIEVEMENTS } from "../lib/achievements";
import { bandKey, type Band } from "../lib/quiz-progress";
import { THEMES } from "../lib/themes";

/** Every file the app is built from, comments gone — minus the dictionaries,
 *  which define keys rather than ask for them. */
const CODE = sources()
  .filter(([file]) => !file.startsWith("lib/i18n/dictionaries/"))
  .map(([, source]) => withoutComments(source))
  .join("\n");

const NAMESPACES = new Set(Object.keys(en));

/** What `key` is worth in `en`: a sentence, a set of plural forms, or nothing. */
function resolve(key: string): unknown {
  return key.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], en);
}

const isLeaf = (value: unknown) =>
  typeof value === "string" || (!!value && typeof value === "object" && "other" in (value as object));

/** Every leaf in a dictionary, by dotted path. A plural is one leaf, not two —
 *  a call site asks for `home.cardsLabel`, never `home.cardsLabel.one`. */
function leaves(dict: unknown, prefix = "", out: string[] = []): string[] {
  for (const [key, value] of Object.entries(dict as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isLeaf(value)) out.push(path);
    else if (value && typeof value === "object") leaves(value, path, out);
  }
  return out;
}

/* ── Direction one: what the source names has to exist ─────────────── */

/** Strings shaped like `namespace.some.key`, wherever they are written. */
const KEY_SHAPED = /["']([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+)["']/g;

/** Only those whose first segment is a namespace en has, so a Supabase column
 *  path or a filename isn't read as a mistyped key. */
function namedKeys(): { key: string; file: string }[] {
  const out: { key: string; file: string }[] = [];
  for (const [file, source] of sources()) {
    if (file.startsWith("lib/i18n/dictionaries/")) continue;
    for (const [, key] of withoutComments(source).matchAll(KEY_SHAPED)) {
      if (NAMESPACES.has(key.split(".")[0])) out.push({ key, file });
    }
  }
  return out;
}

test("every key the app writes down is a key the dictionary has", () => {
  const named = namedKeys();
  // A regex that stopped matching would pass this file in silence, and the
  // app names well over a thousand keys.
  assert.ok(named.length > 1_000, `found only ${named.length} keys in the source`);
  const missing = named
    .filter(({ key }) => !isLeaf(resolve(key)))
    .map(({ key, file }) => `${file}: ${key}`);
  assert.deepEqual(missing, [], "these resolve nowhere, so they render as themselves");
});

/* ── Direction two: what exists has to be named ────────────────────── */

/**
 * The keys that are built rather than written, by shape, and what the hole can
 * hold. `"*"` means another test owns the exact set; the comment says which.
 *
 * A shape is the template with its `${…}` blanked, so renaming the variable
 * inside it doesn't churn this table. A shape the source has and this table
 * doesn't is a failure: it is a call site whose keys nobody has enumerated.
 */
const COMPUTED: Record<string, readonly string[] | "*"> = {
  "achievements.${}.desc": ACHIEVEMENTS.map((a) => a.id),
  "achievements.${}.title": ACHIEVEMENTS.map((a) => a.id),
  "dashboard.${}": ["loadIncomplete", "loadFailed"], // the union at app/dashboard/page.tsx
  "email.${}": "*", // a whole namespace behind a prefix — lib/reminders.ts's copyFor
  "invite.${}": ["perkAccess", "perkProgress", "perkQuiz", "perkSync"],
  "landing.comparison.${}": CAPABILITIES.map(capabilityKey),
  // Both surfaces of the landing FAQ build their keys off this one list —
  // tests/faq.test.ts is what says the list is the dictionary's whole run.
  "landing.faq.a${}": LANDING_FAQ.map((f) => String(f.n)),
  "landing.faq.q${}": LANDING_FAQ.map((f) => String(f.n)),
  "landing.scrollStory.step${}Desc": ["1", "2", "3"],
  "landing.scrollStory.step${}Title": ["1", "2", "3"],
  "landing.subjects.s${}": "*", // tests/landing-i18n.test.ts pins the count both ways
  "onboarding.${}": USERNAME_ERRORS,
  "profile.${}": [...LEVELS.map(levelKey), ...USERNAME_ERRORS],
  "quiz.${}": (["excellent", "good", "keep"] satisfies Band[]).map(bandKey),
  "settings.${}": USERNAME_ERRORS,
  "themes.${}": Object.keys(THEMES),
};

/** Every backtick template in the source that could be a key, with its hole
 *  blanked. `${a ? "x" : "y"}` nests braces, so the hole is matched greedily
 *  up to the last one before the backtick. */
function shapes(): string[] {
  const found = new Set<string>();
  for (const [, body] of CODE.matchAll(/`([a-z][\w]*\.[^`]*)`/g)) {
    if (!body.includes("${")) continue;
    const shape = body.replace(/\$\{.*\}/, "${}");
    if (NAMESPACES.has(shape.split(".")[0])) found.add(shape);
  }
  return [...found].sort();
}

test("every computed key is a key somebody enumerated", () => {
  // Not a subset check: a shape the table doesn't know makes the rule below
  // call its namespace dead, and a shape the table has that the source lost is
  // an exemption keeping a key alive that nothing renders.
  assert.deepEqual(shapes(), Object.keys(COMPUTED).sort());
});

test("and every key it can produce resolves", () => {
  const missing: string[] = [];
  for (const [shape, holes] of Object.entries(COMPUTED)) {
    if (holes === "*") continue;
    assert.ok(holes.length > 0, `${shape} can produce nothing`);
    for (const hole of holes) {
      const key = shape.replace("${}", hole);
      if (!isLeaf(resolve(key))) missing.push(key);
    }
  }
  assert.deepEqual(missing, [], "a call site can render these as themselves");
});

/** `shape` as a pattern: the hole matches one segment of a key. */
const pattern = (shape: string) =>
  new RegExp(
    "^" + shape.split("${}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\w]+") + "$",
  );

test("every string in the dictionary is one the app asks for", () => {
  const asked = (key: string) =>
    CODE.includes(`"${key}"`) ||
    CODE.includes(`'${key}'`) ||
    Object.keys(COMPUTED).some((shape) => pattern(shape).test(key));

  const orphans = leaves(en).filter((key) => !asked(key));
  assert.deepEqual(
    orphans,
    [],
    "nothing renders these — delete them from all ten, or find the screen that lost them",
  );
});

test("the step rail's three arrays are still three long", () => {
  // `landing.scrollStory.step${}Title` above says the rail has three steps, and
  // so does STEP_RANGES: StepItem reads `STEP_RANGES[index].at`, so a fourth
  // step is a TypeError that takes the whole landing page down with it.
  const code = withoutComments(src("components/ScrollStory.tsx"));
  const steps = code.match(/\{ n: "\d\d",/g);
  const ranges = code.match(/\{ at: \[/g);
  assert.equal(steps?.length, 3, "STEPS");
  assert.equal(ranges?.length, 3, "STEP_RANGES");
});
