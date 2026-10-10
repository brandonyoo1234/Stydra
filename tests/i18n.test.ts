/**
 * The translation checks TypeScript can't do.
 *
 * `Dictionary = typeof en` already makes a missing key a compile error, so
 * these cover the four ways a translation still breaks silently:
 *
 *  1. `t("a.b.c")` takes a plain string, so a typo in the key type-checks fine
 *     and renders the raw key to the user.
 *  2. A translated string can lose or invent a {placeholder}, which reads as
 *     literal braces in the middle of a sentence.
 *  3. CODE_KEYS maps server error codes to keys as data, not as t() literals,
 *     so nothing checks those resolve either.
 *  4. A counted sentence can be written in one form only, which reads correctly
 *     for every number but the one a new student always has.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bcp47, LOCALES, translate, type Locale } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const ROOT = join(import.meta.dirname, "..");
const TRANSLATIONS = { si, es, fr, pt, de, hi, zh, ja, ko };

type Nested = { [k: string]: string | Nested };

/** The CLDR plural categories, which are the only keys a plural node may have. */
const CATEGORIES = ["zero", "one", "two", "few", "many", "other"] as const;

/**
 * A set of plural forms rather than a nested namespace.
 *
 * Both are objects of strings, so the shape alone can't tell them apart — but a
 * namespace whose every key is a CLDR category and which has an `other` is a
 * namespace nobody would write by accident, and the dictionaries have none.
 */
function isPlural(v: unknown): v is Record<string, string> {
  if (!v || typeof v !== "object") return false;
  const keys = Object.keys(v);
  return (
    typeof (v as Record<string, unknown>).other === "string" &&
    keys.every((k) => (CATEGORIES as readonly string[]).includes(k))
  );
}

/**
 * Every leaf as "a.b.c" → value, with a plural node counting as one leaf.
 *
 * `other` stands for the key: it is the form every language has, so the
 * key-parity and placeholder checks compare like with like across nine
 * dictionaries that don't all declare the same forms. The forms themselves are
 * checked below, where the rule is per-language rather than shared.
 */
function flatten(obj: Nested, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]): [string, string][] =>
    isPlural(v)
      ? [[`${prefix}${k}`, v.other]]
      : typeof v === "object" && v !== null
        ? flatten(v, `${prefix}${k}.`)
        : [[`${prefix}${k}`, String(v)]]
  );
}

/** Every plural node in a dictionary, as "a.b.c" → its forms. */
function plurals(obj: Nested, prefix = ""): [string, Record<string, string>][] {
  return Object.entries(obj).flatMap(([k, v]): [string, Record<string, string>][] =>
    isPlural(v)
      ? [[`${prefix}${k}`, v]]
      : typeof v === "object" && v !== null
        ? plurals(v, `${prefix}${k}.`)
        : []
  );
}

function lookup(dict: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
}

/** Source files that can contain t() calls. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (p.endsWith(".ts") || p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every t() key in the app resolves to a string in en", () => {
  const files = sourceFiles(join(ROOT, "app")).concat(sourceFiles(join(ROOT, "components")));
  const unresolved: string[] = [];
  let total = 0;

  for (const file of files) {
    const src = readFileSync(file, "utf8");
    // Only literal keys, and only the ones written at the call. The rest —
    // a key held in a table, chosen by a ternary, or built from a template —
    // are tests/dictionary-keys.test.ts, which checks both directions.
    for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z][\w.]*)"/g)) {
      total++;
      const found = lookup(en, m[1]);
      if (typeof found !== "string" && !isPlural(found)) {
        const line = src.slice(0, m.index).split("\n").length;
        unresolved.push(`${file.replace(ROOT + "/", "")}:${line} → "${m[1]}"`);
      }
    }
  }

  assert.ok(total > 900, `expected the app to be broadly translated, found only ${total} t() calls`);
  assert.deepEqual(unresolved, []);
});

test("every locale has every key English has", () => {
  const keys = flatten(en as unknown as Nested).map(([k]) => k);
  for (const [name, dict] of Object.entries(TRANSLATIONS)) {
    const have = new Set(flatten(dict as unknown as Nested).map(([k]) => k));
    assert.deepEqual(keys.filter((k) => !have.has(k)), [], `${name} is missing keys`);
  }
});

test("translations keep the placeholders their English original uses", () => {
  const enMap = new Map(flatten(en as unknown as Nested));
  const mismatches: string[] = [];
  for (const [name, dict] of Object.entries(TRANSLATIONS)) {
    for (const [key, value] of flatten(dict as unknown as Nested)) {
      const original = enMap.get(key);
      if (original === undefined) continue;
      const [a, b] = [placeholders(original).join(","), placeholders(value).join(",")];
      if (a !== b) mismatches.push(`${name} ${key}: en has {${a}}, translation has {${b}}`);
    }
  }
  assert.deepEqual(mismatches, []);
});

test("no screen spells out a sentence the dictionary already holds", () => {
  // The bug this is here for: the study screen rendered `>Step {step.step}<`,
  // directly above a heading it had translated, while `upload.stepLabel`
  // ("Step {n}") sat in all nine dictionaries and the upload screen rendered it
  // properly. Nothing objected — it type-checks, it renders, and it only looks
  // wrong to the student reading the other eight languages, which is the one
  // person who never files a bug about it.
  //
  // Every English string with a hole in it begins with some literal text before
  // that hole: "Step ", "Day ", "Question ". If that same text turns up in JSX
  // immediately before a hole of its own — `>Step {` — the screen is writing
  // out in English a sentence the dictionary is already saying in nine
  // languages. The needles come from the dictionary itself, so the rule covers
  // keys nobody has written yet.
  const prefixes = new Map<string, string>();
  for (const [key, value] of flatten(en as unknown as Nested)) {
    const hole = value.search(/\{\w+\}/);
    if (hole < 1) continue;
    const prefix = value.slice(0, hole);
    // Long enough to mean something and made of words, not punctuation: "(" or
    // " — " would match half the app and say nothing.
    if (prefix.trim().length < 3 || !/\p{L}/u.test(prefix)) continue;
    if (!prefixes.has(prefix)) prefixes.set(prefix, key);
  }
  assert.ok(prefixes.size > 30, `expected plenty of sentences to check against, built only ${prefixes.size}`);

  const hardcoded: string[] = [];
  for (const file of sourceFiles(join(ROOT, "app")).concat(sourceFiles(join(ROOT, "components")))) {
    if (!file.endsWith(".tsx")) continue;
    const src = readFileSync(file, "utf8");
    for (const [prefix, key] of prefixes) {
      for (let at = src.indexOf(`>${prefix}{`); at !== -1; at = src.indexOf(`>${prefix}{`, at + 1)) {
        const line = src.slice(0, at).split("\n").length;
        hardcoded.push(
          `${file.replace(ROOT + "/", "")}:${line} writes "${prefix}{…}" itself — t("${key}") says it in nine languages`,
        );
      }
    }
  }
  assert.deepEqual(hardcoded, []);
});

/** The forms `Intl.PluralRules` will actually select for a locale. */
const categoriesFor = (locale: Locale) =>
  new Set(new Intl.PluralRules(bcp47(locale)).resolvedOptions().pluralCategories as string[]);

test("a pluralised key declares exactly the forms its language selects", () => {
  const wrong: string[] = [];
  for (const [name, dict] of Object.entries({ en, ...TRANSLATIONS })) {
    const cats = categoriesFor(name as Locale);
    for (const [key, forms] of plurals(dict as unknown as Nested)) {
      for (const form of Object.keys(forms)) {
        // A form outside the language's own set is a sentence nothing can ever
        // reach: Japanese selects "other" for every number there is, so a `one`
        // written there is dead text that reads as a translated key.
        if (!cats.has(form)) wrong.push(`${name} ${key}: has "${form}", which ${name} never selects`);
      }
      // The converse, for `one` only. It is the form the bug was about, and the
      // one a translator working from the English will otherwise skip because
      // they translated a sentence rather than a pair of them. The rarer
      // categories — French "many" for millions, Arabic "few" — are left
      // optional: no count in this app reaches them.
      if (cats.has("one") && !("one" in forms)) wrong.push(`${name} ${key}: no singular, and ${name} has one`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("every form of a pluralised key fills the same holes", () => {
  const wrong: string[] = [];
  for (const [name, dict] of Object.entries({ en, ...TRANSLATIONS })) {
    for (const [key, forms] of plurals(dict as unknown as Nested)) {
      // `count` is excluded: a singular is allowed to name the thing instead of
      // counting it — "the card you made on the demo" beats "1 flashcard you
      // made on the demo", and both are the same sentence. Every other hole is
      // a value a call site sends, and a form that drops one renders a sentence
      // with a fact missing from it.
      const holes = (s: string) => placeholders(s).filter((p) => p !== "count").join(",");
      const want = holes(forms.other);
      for (const [form, text] of Object.entries(forms)) {
        if (holes(text) !== want) wrong.push(`${name} ${key}.${form}: {${holes(text)}} vs other's {${want}}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("translate picks the singular, in every language that has one", () => {
  for (const locale of LOCALES) {
    const one = translate(locale, "exam.daysLeft", { count: 1 });
    const many = translate(locale, "exam.daysLeft", { count: 7 });
    assert.doesNotMatch(one, /\{count\}/, `${locale}: the hole survived interpolation`);
    if (categoriesFor(locale).has("one")) {
      assert.notEqual(
        one.replace(/\d|[^\P{N}]/gu, ""),
        many.replace(/\d|[^\P{N}]/gu, ""),
        `${locale}: "Exam in 1 day" and "Exam in 7 days" are the same sentence`,
      );
    }
  }
  // Without a count there is no question to answer, so `other` stands — the
  // form that is right for every number but one, rather than a crash.
  assert.equal(translate("en", "exam.daysLeft"), "Exam in {count} days");
});

/**
 * English strings that interpolate `{count}` and are deliberately written one
 * way.
 *
 * Everything not listed here has to be a plural node, so the next counted
 * sentence someone adds has to decide rather than default — which is how the
 * app came to say "Exam in 1 days" in nine languages.
 *
 * Three things earn a place on this list. A bare number after a label ("42
 * due", "Current streak: 42") has no noun to agree with. A parenthesised count
 * ("Flashcards (42)") is a counter, not a sentence. And a compound adjective
 * ("42-day streak") is already invariant in English. None of them read wrong at
 * one. A sentence that does read wrong at one does not belong here — pluralise
 * it instead.
 */
const NOT_COUNTED = new Set([
  "dashboard.milestoneTitle",
  // "a 7-day study streak": the same compound adjective, and a milestone is
  // never fewer than three days (STREAK_MILESTONES in lib/daily.ts).
  "dashboard.milestoneShareText",
  "dashboard.dailyReview",
  "dashboard.weakSpotsCta",
  "dashboard.currentStreak",
  "dashboard.dueTodayShort",
  "dashboard.totalPacks",
  "dashboard.dueBadge",
  "notes.flashcards",
  "deepdive.savedDives",
  "friends.tabFriends",
  "friends.tabRequestsCount",
  "profile.dayStreakBadge",
  "quiz.answered",
  // "3 in a row": no noun to agree with, and never shown below two
  // (showsRun in lib/study-fx.ts).
  "quiz.inARow",
  // The same badge on the daily review, counting cards known.
  "review.inARow",
  "quiz.streakSafe",
  "quiz.streakDayNotSaved",
  "pack.weakSpotsCount",
  "pack.hardStat",
  "pack.dueForReview",
  "pack.joinedCount",
]);

test("a counted sentence is written in every form its languages need", () => {
  const singular: string[] = [];
  for (const [key, value] of flatten(en as unknown as Nested)) {
    // flatten() gives a plural node its `other`, so a key that is already
    // pluralised reaches here too — `plurals` is what tells them apart.
    if (!value.includes("{count}")) continue;
    if (NOT_COUNTED.has(key)) continue;
    singular.push(key);
  }
  const pluralised = new Set(plurals(en as unknown as Nested).map(([k]) => k));
  assert.deepEqual(
    singular.filter((k) => !pluralised.has(k)),
    [],
    "these interpolate a count but have only one form — pluralise them, or add them to NOT_COUNTED and say why",
  );
});

/**
 * The home screen and the dashboard print the same number, so they have to call
 * it the same thing.
 *
 * Both take `buildReviewQueue(...).length` — everything scheduled for today,
 * plus up to twenty cards the student has never seen. The home screen calls
 * that "ready for review". The dashboard called it "due", directly above a list
 * of packs whose own badges count only the scheduled ones, so the same screen
 * said "29 cards due today" over badges adding up to nine.
 *
 * Fixing the English left eight translations free to drift back, and a wording
 * rule is not something a type can hold. So the rule is structural: the
 * dashboard's line is the home screen's sentence, plus what to do about it.
 * A translator who rewrites one now has to rewrite the other.
 */
test("the dashboard's hero line says what the home screen says", () => {
  const dicts: Record<string, unknown> = { en, ...TRANSLATIONS };
  assert.deepEqual(Object.keys(dicts).sort(), [...LOCALES].sort(), "every locale, not a list that drifted");
  assert.equal(
    new Set(Object.values(dicts)).size, LOCALES.length,
    "and nine different dictionaries — a locale pointed at English is a locale nothing checks",
  );

  for (const [name, dict] of Object.entries(dicts)) {
    const heading = lookup(dict, "home.dueHeading");
    const line = lookup(dict, "dashboard.dueLine");
    assert.ok(isPlural(heading), `${name}: home.dueHeading is pluralised`);
    assert.ok(isPlural(line), `${name}: dashboard.dueLine is pluralised`);
    assert.deepEqual(
      Object.keys(line).sort(), Object.keys(heading).sort(),
      `${name}: the two sentences select on the same forms`,
    );
    for (const [form, sentence] of Object.entries(line)) {
      assert.ok(
        sentence.startsWith(heading[form]),
        `${name}.${form}: "${sentence}" has to open with "${heading[form]}"`,
      );
      assert.ok(
        sentence.length > heading[form].length,
        `${name}.${form}: and then say what to do about it`,
      );
    }
  }
});

/**
 * The server error codes, and the interpolation values each route sends with
 * them. Kept by hand: it is the contract between the API routes and the
 * dictionaries, and writing it down is the only way a translation that reaches
 * for a value the route never sends becomes a test failure instead of a
 * literal "{quota}" in front of a student.
 *
 * Read in both directions by the two tests below, because a contract only
 * checked one way is a list of permissions. An entry no sentence uses reads to
 * whoever writes the next translation as a value they may have — and the ten
 * dictionaries are the one place in this app where the person adding a line has
 * nothing but this table to go on.
 */
const SENT_VARS: Record<string, string[]> = {
  quota_packs_free: ["quota"],
  // Two numbers: the free allowance that has just run out, and the Pro one
  // being sold. See enforceSolveQuota — the second used to be a literal 40 in
  // all ten dictionaries.
  quota_solve_free: ["quota", "pro"],
  quota_solve_plan: ["quota"],
  quota_chat_free: ["quota"],
  quota_podcast: ["quota"],
  pro_required: [],
  max_required: [],
  rate_burst: [],
  rate_month: [],
  usage_unavailable: [],
  file_too_large: ["name", "limit"],
  photo_too_large: ["limit"],
  too_many_photos: ["max"],
  unsupported_image: ["format"],
  unsupported_doc: [],
  photo_unreadable: [],
  pdf_too_large: ["size"],
  pdf_scan_too_large: ["limit"],
  pdf_no_text: [],
  pdf_unreadable: [],
  pdf_locked: [],
  pdf_invalid: [],
  doc_unreadable: [],
  doc_no_text: [],
  transcript_failed: [],
  bad_request: [],
  // lib/auth-api.ts, reached by every authenticated route.
  unauthenticated: [],
  // lib/input-limits.ts. The size cap names both numbers; nothing else does.
  text_missing: [],
  text_too_long: ["size", "limit"],
  // Also lib/input-limits.ts: /api/generate's topic, which has a floor as well
  // as a ceiling, and says both.
  topic_length: ["min", "max"],
  payload_too_large: [],
  // The extraction routes and /api/solve.
  no_file: [],
  no_image: [],
  bad_youtube_url: [],
  doc_too_complex: [],
  delete_failed: [],
  cancel_billing_first: [],
  // /api/pack/[id]/members — who is in a pack, and taking someone out of one.
  members_unavailable: [],
  member_remove_failed: [],
  not_pack_owner: [],
  pack_delete_failed: [],
  ai_busy: [],
  ai_unavailable: [],
  ai_empty: [],
  // /api/generate's non-streaming path, when the answer hit its ceiling before
  // one whole pack closed. Carries no numbers: the ceiling is in tokens and the
  // student's input is in characters, so a figure here would be a figure they
  // can't act on. "A chapter at a time" is the actionable version.
  pack_truncated: [],
  // /api/deepdive, for the same stop on a route whose answer is prose. No
  // numbers for the same reason.
  answer_truncated: [],
  ai_timeout: [],
  server_error: [],
  // /api/try — the public demo. No numbers: the per-visitor cap is exactly
  // one and every language says so in words, singular.
  demo_empty: [],
  demo_too_short: [],
  demo_ip_used: [],
  demo_day_global: [],
  demo_unavailable: [],
};

/** CODE_KEYS parsed out of the source — it isn't exported, by design. */
function codeKeys(): Record<string, string> {
  const src = readFileSync(join(ROOT, "lib/api-response.ts"), "utf8");
  const start = src.indexOf("const CODE_KEYS");
  const body = src.slice(start, src.indexOf("};", start));
  return Object.fromEntries([...body.matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

test("every error code a route sends is mapped, and vice versa", () => {
  const map = codeKeys();
  assert.deepEqual(Object.keys(map).filter((c) => !(c in SENT_VARS)), [], "mapped but no route sends it");
  assert.deepEqual(Object.keys(SENT_VARS).filter((c) => !(c in map)), [], "sent but not mapped");
});

test("every error code resolves in every locale, using only vars its route sends", () => {
  const map = codeKeys();
  const problems: string[] = [];
  for (const [name, dict] of Object.entries({ en, ...TRANSLATIONS })) {
    for (const [code, key] of Object.entries(map)) {
      const value = lookup(dict, key);
      if (typeof value !== "string") {
        problems.push(`${name}: ${code} → ${key} does not resolve`);
        continue;
      }
      const unsupplied = placeholders(value).filter((v) => !SENT_VARS[code].includes(v));
      if (unsupplied.length) {
        problems.push(`${name}: ${code} uses {${unsupplied.join("},{")}} which the route never sends`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test("and every var a route sends has a hole waiting for it", () => {
  // The other direction, which is the one that goes wrong quietly. Above, a
  // sentence reaching for a value nobody sends shows up as literal braces on
  // screen the first time anyone triggers it. A value sent for a sentence with
  // no hole shows up as nothing at all: it sits in the table above looking like
  // an offer, and the cost lands on a translator months later.
  //
  // English only, deliberately — the parity test has already made every locale
  // carry exactly en's placeholders for a given key, so the other nine would
  // report the same line ten times.
  const map = codeKeys();
  const unused = Object.entries(map).flatMap(([code, key]) => {
    const value = lookup(en, key);
    const holes = typeof value === "string" ? placeholders(value) : [];
    return SENT_VARS[code].filter((v) => !holes.includes(v)).map((v) => `${code} sends {${v}}, ${key} has no hole for it`);
  });
  assert.deepEqual(unused, []);
});

// ── French speaks to the reader in one voice ────────────────────────────────

/**
 * `fr` addressed the same reader two different ways, sometimes in the same
 * sentence written twice: `errors.loadFailed` was "Vérifiez votre connexion et
 * réessayez" and `errors.offline` was "Vérifie ta connexion et réessaie", and
 * both of the screens that ask for money disagreed the same way — `upgrade`
 * was vous, the Pro prompt on /solve was tu. Roughly seventy strings against
 * two hundred and forty, split by namespace rather than by surface, which is
 * what a file edited by more than one hand looks like. No other locale does
 * it: `de` is `du` throughout and `es` is `tú` throughout.
 *
 * Vous, and the file was rewritten to it rather than the other way, for three
 * reasons: it was already the register of every surface the advertising money
 * touches — the landing page, `growth`, the pricing table and /upgrade — so
 * the funnel needed no edits at all; it was seventy strings to change instead
 * of two hundred and forty, and every one of those is a chance to break a
 * placeholder; and vous is never *wrong* with a stranger, where tu can be.
 *
 * What this catches and what it doesn't, said plainly. The pronouns below are
 * the reliable half: a tu-register sentence in French almost always reaches
 * for `tu`, `ton`, `ta`, `tes`, `te` or `toi`. A bare imperative — "Réessaie"
 * for "Réessayez" — carries no pronoun at all, so the second list is the
 * verbs this file actually had, which catches a revert of this change exactly
 * and a brand-new verb not at all. Add to it when you meet one.
 */
const FR_TU_PRONOUNS = /(?<![\wÀ-ÿ'’-])(tu|ton|ta|tes|te|toi)(?![\wÀ-ÿ'’-])/i;

const FR_TU_IMPERATIVES = new RegExp(
  "(?<![\\wÀ-ÿ'’-])(" +
    [
      "[Rr]éessaie", "[Vv]érifie", "[Cc]olle", "[Cc]hoisis", "[Aa]ppuie", "[Aa]joute",
      "[Cc]rée[sz]?-", "[Dd]écoupe", "[Rr]eprends", "[Ee]ssaie", "[Aa]ctualise", "[Ii]ndique",
      "[Rr]elance", "[Ss]aisis", "[Aa]ttends", "[Ee]nvoie-", "[Éé]cris", "[Pp]ose-",
      "[Rr]éfléchis", "[Pp]rends", "[Dd]emandes-en", "[Cc]onnecte-toi", "[Rr]econnecte-toi",
      "[Rr]ejoins", "[Uu]tilise", "[Rr]éduis", "[Rr]approche-toi", "[Ss]alut",
    ].join("|") +
    ")(?![\\wÀ-ÿ'’-])",
);

/** Every string a French reader can be shown, plural forms included. */
function frenchStrings(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (node: Nested, prefix: string): void => {
    for (const [k, v] of Object.entries(node)) {
      const here = `${prefix}${k}`;
      if (typeof v === "string") out.push([here, v]);
      else if (isPlural(v)) for (const [form, text] of Object.entries(v)) out.push([`${here}.${form}`, text]);
      else walk(v as Nested, `${here}.`);
    }
  };
  walk(fr as unknown as Nested, "");
  return out;
}

test("French says vous to the reader, on every screen and in every string", () => {
  const flips = frenchStrings()
    .filter(([, text]) => FR_TU_PRONOUNS.test(text) || FR_TU_IMPERATIVES.test(text))
    .map(([key, text]) => `fr.${key}: ${text}`);
  assert.deepEqual(flips, [], "French flips between vous and tu — see the note above");
});

test("French does address the reader at all, so the check above is checking something", () => {
  // The other direction. A file with no second person in it would pass the tu
  // scan trivially, and the register would have gone missing rather than
  // become consistent.
  const vous = frenchStrings().filter(([, t]) =>
    /(?<![\wÀ-ÿ'’-])(vous|votre|vos)(?![\wÀ-ÿ'’-])/i.test(t),
  );
  assert.ok(vous.length > 100, `French addresses the reader in only ${vous.length} strings`);
});
