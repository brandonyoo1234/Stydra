/**
 * A number with one home in the code, typed out again in ten translations.
 *
 * `nudge.body` is the sentence a free account reads on the home screen once it
 * has built enough packs to be worth asking — the highest-intent moment in the
 * funnel — and it sells Pro by naming what Pro builds: "25 flashcards per
 * pack". That 25 was a literal, in the dictionary, in all ten languages.
 * `PLAN_CARDS.pro` is 25 as well, and lib/plan.ts is the only place that number
 * is allowed to live: app/api/generate/route.ts reads it to decide how many
 * cards to ask the model for. So the sentence and the product agreed by
 * coincidence, in ten files, with nothing relating them.
 *
 * That is not a hypothetical drift. tests/plan-cards.test.ts exists because
 * this exact number had already drifted once — the pricing table promised 25
 * for a year while the generator asked for 15-24 for everybody, so a free
 * account got more than one of the things Pro was sold on. The fix gave the
 * number a home. What it did not do was stop the copies: raise PLAN_CARDS.pro
 * to 40 and the generator obeys immediately while ten dictionaries carry on
 * promising 25, on the one panel in the app whose whole job is to be believed.
 *
 * Nothing in the suite could see it, and not for want of looking:
 *
 *  - the key-parity and placeholder checks in tests/i18n.test.ts compare the
 *    locales with each other, and all ten agreed. A hardcoded literal is a
 *    grammatically valid sentence carrying exactly the holes English carries —
 *    which here was none — so parity is silent by construction.
 *  - tests/i18n-vars.test.ts reads the call, and the call sent nothing.
 *  - tests/plan-cards.test.ts read the sentence and asserted it *said* 25.
 *    That is the copy checked against the original: true until the original
 *    moves, at which point it fails in ten languages at once and the only way
 *    past it is ten translations.
 *
 * So the rule rather than the instance, in two tests and a proof of life.
 * Wherever a screen sends a number into a sentence from a named constant, the
 * sentence takes it through a hole and no locale spells it out. The first test
 * names the sentences that sell a plan and asks the question of each directly.
 * The second asks it of every `t()` call in `app/`, `components/` and `lib/`
 * with nothing named: a sentence that receives a number and also states one is
 * carrying a copy of it, whichever sentence it is and whoever wrote it.
 *
 * What this deliberately does not say is that a dictionary may never write a
 * number down. `proF2` — "25 flashcards per pack" on the pricing card — is a
 * column in a table, has no sentence to interpolate into, and is held to
 * PLAN_CARDS.pro by tests/plan-cards.test.ts instead. The rule here is about
 * the number arriving twice: once through the hole and once in the prose.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join, normalize } from "node:path";

import { PLAN_CARDS } from "../lib/plan";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { block, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

type Node = { [key: string]: unknown };

const DICTS: Record<Locale, Node> = {
  de: de as Node, en: en as Node, es: es as Node, fr: fr as Node, hi: hi as Node,
  ja: ja as Node, ko: ko as Node, pt: pt as Node, si: si as Node, zh: zh as Node,
};

/** Every (dotted key, string) leaf in a dictionary. */
function leaves(node: Node, path = ""): [string, string][] {
  const out: [string, string][] = [];
  for (const [key, value] of Object.entries(node)) {
    const here = path ? `${path}.${key}` : key;
    if (typeof value === "string") out.push([here, value]);
    else if (value && typeof value === "object") out.push(...leaves(value as Node, here));
  }
  return out;
}

/**
 * The forms of one key: the sentence itself, or the plural forms under it.
 *
 * `t("dashboard.dayUnit", { count })` names a node holding `one` and `other`,
 * not a string, and both forms are shown to somebody — reading only the leaf
 * whose path matches exactly would check the singular of nothing.
 */
const formsOf = (locale: Locale, key: string): [string, string][] =>
  leaves(DICTS[locale]).filter(([k]) => k === key || k.startsWith(`${key}.`));

/**
 * Whether a sentence states the number `n`, as a number.
 *
 * The 25 in "25 flashcards" and not the 25 inside 125, 2025 or 2.50 — a
 * substring search for "25" flags the year in a copyright line and the "$25"
 * of a price that is not this number. Digits, a decimal point and a thousands
 * comma all count as more of the same numeral on either side, so the match is
 * a whole number written on its own.
 *
 * Written as a string rather than a literal because `n` comes from the table
 * below, and a rule that only knows how to look for 25 is the instance again.
 */
const spells = (text: string, n: number) => new RegExp(`(?<![\\d.,])${n}(?![\\d.,]*\\d)`).test(text);

// ── the sentences that sell a plan, named ───────────────────────────────────

/**
 * Each entry is a sentence, the number it quotes, and where that number lives.
 *
 * Both ends are read out of the tree — the constant from lib/plan.ts, the call
 * from the screen that makes it — so renaming either fails here rather than
 * quietly emptying the check.
 */
const SOLD: { key: string; hole: string; constant: string; value: number; file: string; what: string }[] = [
  {
    key: "nudge.body", hole: "cards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "components/UpgradeNudge.tsx", what: "the upgrade nudge on the home screen",
  },
  {
    key: "upgrade.anchor", hole: "cards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/upgrade/page.tsx", what: "the anchor line on /upgrade",
  },
  {
    key: "upgrade.freeStrip", hole: "cards", constant: "PLAN_CARDS.free", value: PLAN_CARDS.free,
    file: "app/upgrade/page.tsx", what: "the Free strip on /upgrade",
  },
  {
    key: "upload.proWouldMake", hole: "count", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/upload/page.tsx", what: "the upsell under a finished pack",
  },
  {
    key: "growth.try.planNote", hole: "proCards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/try/page.tsx", what: "the plan note on the page the adverts buy",
  },
  {
    key: "pack.offer.body", hole: "cards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/pack/[id]/page.tsx", what: "the offer under the cards of a free pack",
  },
  {
    key: "pack.offer.capTitle", hole: "free", constant: "PLAN_CARDS.free", value: PLAN_CARDS.free,
    file: "app/pack/[id]/page.tsx", what: "the heading over the locked tiles of a capped pack",
  },
  {
    key: "pack.offer.capCta", hole: "cards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/pack/[id]/page.tsx", what: "the button under a capped pack that sells Pro's cards per pack",
  },
  {
    key: "pack.offer.proSizeLine", hole: "free", constant: "PLAN_CARDS.free", value: PLAN_CARDS.free,
    file: "app/pack/[id]/page.tsx", what: "the line telling a first pack it was built at Pro size",
  },
  {
    key: "pack.offer.firstPackFree", hole: "cards", constant: "PLAN_CARDS.pro", value: PLAN_CARDS.pro,
    file: "app/pack/[id]/page.tsx", what: "the line telling a claimed demo its first full pack is Pro size, free",
  },
];

test("the card counts a plan is sold on are sent to the sentence, not written into it", () => {
  for (const sale of SOLD) {
    // The premise, asserted rather than assumed. A value of 0, Infinity or a
    // fraction is not a number a translator could have typed out, and against
    // one of those every assertion below would pass by having nothing to find.
    assert.ok(
      Number.isInteger(sale.value) && sale.value >= 2,
      `${sale.constant} is ${sale.value}, which is not a number a sentence could state`,
    );

    // And the call: this screen still sends this number for this hole. Read
    // from the source, so `cards:` becoming `count:` fails here instead of
    // leaving the loop below checking a hole nothing fills.
    const code = withoutComments(src(sale.file));
    const call = new RegExp(
      `t\\(\\s*"${sale.key.replace(/\./g, "\\.")}"\\s*,\\s*\\{[^}]*\\b${sale.hole}:\\s*${sale.constant.replace(/\./g, "\\.")}\\b`,
    );
    assert.match(code, call, `${sale.file} no longer sends ${sale.constant} as {${sale.hole}} to ${sale.key}`);

    for (const locale of LOCALES) {
      const forms = formsOf(locale, sale.key);
      assert.ok(forms.length > 0, `${locale} has no ${sale.key} — ${sale.what} is untranslated`);
      for (const [key, text] of forms) {
        assert.ok(
          text.includes(`{${sale.hole}}`),
          `${locale} ${key} lost the hole the number arrives through, so ${sale.what} states whatever it was translated with`,
        );
        assert.ok(
          !spells(text, sale.value),
          `${locale} ${key} writes ${sale.value} as well as receiving it — ${sale.what} now promises a number ` +
          `that stops being true the moment ${sale.constant} moves: ${text}`,
        );
        // The matcher proved on this very sentence: put the number where the
        // hole is and it must be found. Without this, a `spells` that had
        // stopped matching anything would report ten clean languages.
        assert.ok(
          spells(text.replace(`{${sale.hole}}`, String(sale.value)), sale.value),
          `the number cannot be seen in ${locale} ${key} even when it is written there — the matcher has stopped working`,
        );
      }
    }
  }
});

// ── the same rule with nothing named ────────────────────────────────────────

type Sent = { file: string; key: string; hole: string; constant: string; value: number };

/**
 * The names an object literal gives values to, and the source of each.
 *
 * Top level only. `{ count: cards.length }` sends one value, not two, and a
 * walk that took every identifier before a `}` would read `length` as a second
 * hole. A shorthand (`{ email }`) or a spread names nothing this can resolve
 * and is simply not returned — those are runtime values, and a runtime value
 * is not a number a dictionary could have been written against.
 */
function fieldsOf(literal: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0;
  let name = "";
  let from = -1;
  const flush = (to: number) => {
    if (from >= 0) out.push([name, literal.slice(from, to).trim()]);
    from = -1;
  };
  for (let i = 0; i < literal.length; i++) {
    const c = literal[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(literal, i); continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; if (depth === 0) flush(i); continue; }
    if (depth === 1 && c === ",") { flush(i); continue; }
    if (depth !== 1 || from >= 0) continue;
    const m = /^([A-Za-z_$][\w$]*)\s*:\s*/.exec(literal.slice(i));
    if (!m || /[\w$]/.test(literal[i - 1] ?? "")) continue;
    name = m[1];
    from = i + m[0].length;
    i += m[0].length - 1;
  }
  return out;
}

/** Which module each named import in a file came from. */
function importsOf(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of code.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
    for (const part of m[1].split(",")) {
      const local = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (local) out.set(local, m[2]);
    }
  }
  return out;
}

/**
 * A module specifier as a repo-relative path, or null when it isn't ours.
 *
 * Only `lib/` — that is where this app keeps the numbers it is held to, and it
 * is the half of the tree a test can import without rendering anything.
 */
function libPath(spec: string, file: string): string | null {
  const rel = spec.startsWith("@/") ? spec.slice(2)
    : spec.startsWith(".") ? normalize(join(dirname(file), spec))
    : null;
  return rel && rel.startsWith("lib/") ? rel : null;
}

const MODULES = new Map<string, Node | null>();

/** The value a `NAME` or `NAME.field` expression holds, when it is a number. */
async function numberBehind(expr: string, imports: Map<string, string>, file: string): Promise<number | null> {
  const parts = /^([A-Za-z_$][\w$]*)(?:\.(\w+))?$/.exec(expr);
  if (!parts) return null;
  const spec = imports.get(parts[1]);
  const rel = spec ? libPath(spec, file) : null;
  if (!rel) return null;
  if (!MODULES.has(rel)) {
    // A module that will not load is skipped rather than failing: this walk
    // reaches whatever a screen happens to import, and a server-only leaf
    // appearing in that set is not this rule being broken. The proof of life
    // below is what keeps "skipped" from quietly becoming "all of them".
    try {
      MODULES.set(rel, ((await import(`../${rel}`)) as Node));
    } catch {
      MODULES.set(rel, null);
    }
  }
  const mod = MODULES.get(rel);
  if (!mod) return null;
  const root = mod[parts[1]];
  const value = parts[2] ? (root as Node | undefined)?.[parts[2]] : root;
  // Infinity is "unlimited" and no locale writes it as a digit; 0 and 1 match
  // half the numerals in the dictionary and mean nothing when they do.
  return typeof value === "number" && Number.isInteger(value) && value >= 2 ? value : null;
}

/** Every `t("key", { hole: SOME_CONSTANT })` in the app, with the number it sends. */
async function numbersSent(): Promise<Sent[]> {
  const out: Sent[] = [];
  for (const [file, raw] of sources()) {
    if (file.startsWith("lib/i18n/")) continue; // translate() itself, and the dictionaries
    const code = withoutComments(raw);
    const imports = importsOf(code);
    for (const m of code.matchAll(/(?:(?<![\w$.])t|tRef\.current)\(\s*"([\w.]+)"\s*,\s*(?=\{)/g)) {
      const literal = block(code, m.index + m[0].length);
      for (const [hole, expr] of fieldsOf(literal)) {
        const value = await numberBehind(expr, imports, file);
        if (value !== null) out.push({ file, key: m[1], hole, constant: expr, value });
      }
    }
  }
  return out;
}

test("no sentence states a number it is also given", async () => {
  const wrong: string[] = [];
  for (const sent of await numbersSent()) {
    for (const locale of LOCALES) {
      for (const [key, text] of formsOf(locale, sent.key)) {
        if (!text.includes(`{${sent.hole}}`)) {
          wrong.push(`${locale} ${key} has no {${sent.hole}} for the ${sent.constant} ${sent.file} sends it`);
        }
        if (spells(text, sent.value)) {
          wrong.push(`${locale} ${key} writes ${sent.value} and is also sent it as {${sent.hole}} (${sent.constant}, from ${sent.file}): ${text}`);
        }
      }
    }
  }
  assert.deepEqual(
    wrong, [],
    "these sentences carry a second copy of a number the screen already hands them, so the copy goes stale " +
    "in whichever languages nobody remembers to edit",
  );
});

// ── the sweep proves it looked ──────────────────────────────────────────────

test("the walk finds the calls, and the matcher finds the numbers", async () => {
  // Every failure mode of this file is silence. A `t(` regex that matches
  // nothing, a `fieldsOf` that returns nothing, a `numberBehind` that resolves
  // nothing and a `spells` that matches nothing all report a clean tree.

  const sent = await numbersSent();
  assert.ok(sent.length >= 12, `only ${sent.length} sentences found that are sent a constant; the walk has stopped working`);
  assert.ok(
    new Set(sent.map((s) => s.file)).size >= 4,
    `every call found is in ${[...new Set(sent.map((s) => s.file))].join(", ")} — the walk is reading one screen`,
  );
  assert.ok(
    new Set(sent.map((s) => s.constant)).size >= 4,
    "every number found comes from one constant, so `numberBehind` is resolving next to nothing",
  );

  // The sentence this file was written for, found by the sweep rather than by
  // the table above — the two halves have to agree about what they can see.
  const nudge = sent.find((s) => s.key === "nudge.body" && s.hole === "cards");
  assert.ok(nudge, "the upgrade nudge is not among the sentences the sweep can see");
  assert.equal(nudge.value, PLAN_CARDS.pro, "the sweep reads a different card count than lib/plan.ts holds");
  for (const sale of SOLD) {
    assert.ok(
      sent.some((s) => s.key === sale.key && s.hole === sale.hole),
      `the sweep cannot see ${sale.key}'s {${sale.hole}}, which the table above says is sent — one of the two is wrong`,
    );
  }

  // And the matcher, on the shapes that made it what it is.
  assert.ok(spells("25 flashcards per pack", 25), "the plain case");
  assert.ok(spells("パックあたり 25 枚のフラッシュカード", 25), "a number between two scripts");
  assert.ok(spells("පැකේජයකට ෆ්ලෑෂ්කාඩ් 25ක්", 25), "a number a suffix runs straight on from");
  assert.ok(!spells("{cards} flashcards per pack", 25), "the fix itself reads as the defect");
  assert.ok(!spells("125 cards", 25), "the tail of a bigger number");
  assert.ok(!spells("© 2025 Stydra", 25), "the tail of a year");
  assert.ok(!spells("2.50", 25), "digits either side of a decimal point");
  assert.ok(!spells("25.5 MB", 25), "a number this one is only the head of");
  assert.ok(!spells("$7.99/mo", 7), "the whole part of a price");

  // The dictionaries themselves: ten of them, all different, all readable.
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "a language ships unchecked");
  assert.equal(new Set(Object.values(DICTS)).size, LOCALES.length, "two locales point at the same dictionary");
  for (const locale of LOCALES) {
    assert.ok(leaves(DICTS[locale]).length > 500, `${locale} reads as ${leaves(DICTS[locale]).length} strings`);
  }
});
