/**
 * How long the free trial is, said twice on the one screen that asks for money.
 *
 * The pricing card carries a badge — "7-day free trial" — above a button
 * reading "Start free trial", and the button sends the buyer to Terms whose
 * section 5 states the same number. The Terms derive theirs: `BILLING_TERMS`
 * and each row's trial come from `TRIAL_DAYS` in lib/plan.ts through
 * `stateBilling`/`stateTrial`. The badge did not. It was twenty translated
 * literals — `proTrial` and `maxTrial` in each of the ten dictionaries — with
 * the number written into the sentence, in ten different places in ten
 * different word orders.
 *
 * They were held to the table only from outside, by a test reading the number
 * back out of each file. That check does its job and is still here (it is in
 * tests/trial-contract.test.ts, rewritten to read the rendering), but what it
 * bought was a red suite, not a screen that follows the table: moving
 * `TRIAL_DAYS.pro` to three meant editing twenty sentences in nine languages
 * nobody in the room reads, and the failure it raises names the dictionaries
 * rather than the claim. Miss one and that locale's card promises a week above
 * Terms that promise three days, with the checkout doing whichever the Lemon
 * Squeezy variant says.
 *
 * The number could not be sliced out of those sentences and glued back on: the
 * ten put it in different places ("7-day free trial", "දින 7 නොමිලේ
 * අත්හදාබැලීම", "7日間の無料トライアル") and four of them inflect the word after
 * it. So it is a hole in the sentence, filled through `t`, and the sentence is
 * a counted one — `{ one, other }` where the language has a singular — because
 * a table set to one day would otherwise print "1 Tage" and "1 días".
 *
 * This file holds four things:
 *
 *  1. No sentence in any locale under a key naming a trial writes a length
 *     into itself. Checked over every leaf of all ten, in any script's digits,
 *     rather than over the two keys that were wrong.
 *  2. Every locale's badge is a counted sentence with the hole in it, and
 *     filling it puts the number where that language puts it — measured by
 *     translating at swept lengths with the real `translate`, not by reading
 *     the strings.
 *  3. The pricing card's own expression, lifted out of app/landing-page.tsx
 *     and run, agrees with `stateTrial` over a seeded corpus of trial tables:
 *     same answer about whether there is a trial, same number when there is.
 *     Two screens compared, not one constant compared to itself.
 *
 * What is deliberately NOT claimed: that the number is the one Lemon Squeezy
 * will honour. The trial length lives on the variant, in their dashboard, and
 * nothing in this repo can read it. `TRIAL_DAYS` is now what every screen in
 * the app states, and it still has to be set to match the checkout by hand —
 * which is one number to keep in step instead of twenty-one.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";

import { PLANS, TRIAL_DAYS, stateTrial, trialDays } from "../lib/plan";
import { LOCALES, loadDictionary, getDictionary, translate, type Locale } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Any digit, in any script the app ships in.
 *
 * `\d` would pass a Devanagari or Sinhala numeral, and those are exactly the
 * dictionaries where a translator is most likely to write the number the way
 * their readers do.
 */
const DIGIT = /\p{Nd}/u;
/**
 * The digit runs in a rendered sentence, as numbers.
 *
 * Matched on `\p{Nd}` and parsed as Latin: none of the ten locales resolves to
 * a numbering system that is not Latin, and if one ever did this would rather
 * say so than quietly return nothing and let an agreement between two empty
 * lists pass for two screens agreeing.
 */
const numbersIn = (text: string): number[] =>
  [...text.matchAll(/\p{Nd}+/gu)].map((m) => {
    const n = Number(m[0]);
    assert.ok(Number.isFinite(n), `"${m[0]}" in "${text}" is not a numeral this test can read`);
    return n;
  });

type Node = { [k: string]: string | Node };

/** Every leaf of a dictionary, as a dotted key and the sentence at it. */
function leaves(node: Node, prefix = "", out: [string, string][] = []): [string, string][] {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.push([key, v]);
    else leaves(v, key, out);
  }
  return out;
}

const DICTS = new Map<Locale, [string, string][]>();

before(async () => {
  await Promise.all(LOCALES.map((locale) => loadDictionary(locale)));
  for (const locale of LOCALES) DICTS.set(locale, leaves(getDictionary(locale) as unknown as Node));
});

// ---- 1. no sentence about a trial states a length of its own --------

test("no sentence about a trial writes the length into itself", () => {
  // The key is English in all ten files even where the sentence is not, which
  // is what makes this checkable across scripts: a key naming a trial is a
  // sentence about the trial, whatever language it is written in.
  const wrote: string[] = [];
  let checked = 0;
  for (const locale of LOCALES) {
    for (const [key, sentence] of DICTS.get(locale)!) {
      if (!/trial/i.test(key)) continue;
      checked++;
      if (DIGIT.test(sentence)) wrote.push(`${locale} ${key}: "${sentence}"`);
    }
  }
  assert.deepEqual(wrote, []);
  // The rule is worth nothing if it is reading an empty set.
  assert.ok(checked >= 20, `only ${checked} trial sentences across ten locales`);
});

test("the rule would have caught the sentences that used to be there", () => {
  // The discrimination. Run the same predicate over what the ten dictionaries
  // actually said before this change, and it has to fire on every one of them
  // — otherwise "no sentence writes the length" is a statement about a regex
  // that never matches anything.
  const before = [
    "7-day free trial",
    "7 días de prueba gratis",
    "7 jours d'essai gratuit",
    "7 dias de teste grátis",
    "7 Tage kostenlos testen",
    "7 दिन का मुफ़्त ट्रायल",
    "7 天免费试用",
    "7日間の無料トライアル",
    "7일 무료 체험",
    "දින 7 නොමිලේ අත්හදාබැලීම",
    "७ दिन का मुफ़्त ट्रायल", // a Devanagari digit, which `\d` misses
  ];
  assert.equal(before.length, LOCALES.length + 1);
  for (const sentence of before) {
    assert.ok(DIGIT.test(sentence), `would have passed: "${sentence}"`);
  }
});

// ---- 2. the badge is a hole, and filling it reads right -------------

test("every locale's badge is a counted sentence with a hole for the number", () => {
  for (const locale of LOCALES) {
    for (const plan of ["pro", "max"]) {
      const forms = DICTS.get(locale)!.filter(([k]) =>
        k.startsWith(`landing.pricing.${plan}Trial.`),
      );
      // Counted rather than a plain hole: the dotted key has a form under it.
      // A flat string here would mean a table set to one day printing "1 Tage".
      assert.ok(forms.length >= 1, `${locale} ${plan}Trial is not a counted sentence`);
      for (const [key, sentence] of forms) {
        assert.ok(sentence.includes("{count}"), `${locale} ${key}: no hole for the number`);
      }
    }
  }
});

test("filling the hole puts the number where that language puts it", () => {
  const SWEEP = [1, 2, 3, 7, 14, 21, 30, 60, 90];
  for (const locale of LOCALES) {
    const seen = new Set<string>();
    for (const days of SWEEP) {
      for (const plan of ["pro", "max"]) {
        const badge = translate(locale, `landing.pricing.${plan}Trial`, { count: days });
        seen.add(badge);
        // The number reached the sentence, written the way this reader writes
        // it — `interpolate` formats through the locale, so a reader whose
        // digits are not Latin gets their own — and it is the only number in
        // it, so "the badge quotes the table" cannot be satisfied by a
        // sentence that also mentions some other figure.
        assert.deepEqual(
          numbersIn(badge),
          [days],
          `${locale} ${plan} at ${days}: "${badge}"`,
        );
        assert.ok(
          badge.includes(new Intl.NumberFormat(locale).format(days)),
          `${locale} ${plan} at ${days}: "${badge}" is not in this reader's notation`,
        );
        // And no hole was left behind for a student to read.
        assert.ok(!badge.includes("{"), `${locale} ${plan}: literal braces in "${badge}"`);
      }
    }
    // The sentence is a function of the number and not a constant that happens
    // to contain one: nine lengths have to produce nine badges.
    assert.equal(seen.size, SWEEP.length, `${locale}: ${seen.size} badges for ${SWEEP.length} lengths`);
  }
});

test("a one-day trial is not printed in the plural", () => {
  // The reason the sentence is counted rather than a plain hole. Checked in
  // the four locales whose rules select a singular and whose words change with
  // it; the six that never select one are held to that by tests/i18n.test.ts,
  // which fails a form a language can never reach.
  for (const locale of ["de", "es", "fr", "pt"] as const) {
    for (const plan of ["pro", "max"]) {
      const one = translate(locale, `landing.pricing.${plan}Trial`, { count: 1 });
      const many = translate(locale, `landing.pricing.${plan}Trial`, { count: 7 });
      assert.notEqual(
        one.replace(/\p{Nd}+/gu, "#"),
        many.replace(/\p{Nd}+/gu, "#"),
        `${locale} ${plan}: one day and seven days are the same words`,
      );
    }
  }
});

// ---- 3. the card and the Terms are one number ----------------------

/**
 * The pricing card's own trial expression, lifted out of the page and made
 * callable.
 *
 * Not restated here. The point of the rule is that the badge a visitor reads
 * follows the table the Terms are derived from, and a copy of that expression
 * written in this file would agree with itself while the page went on doing
 * something else.
 */
function liftBadge(): (trials: Record<string, number>, locale: Locale, plan: string) => string | null {
  const page = withoutComments(src("app/landing-page.tsx"));
  const at = page.indexOf("const buildPlans");
  assert.ok(at > 0, "no buildPlans in app/landing-page.tsx");
  const body = page.slice(at, page.indexOf("\n};", at));

  const decls = [...body.matchAll(/const (\w+)TrialDays = ([^;\n]+);/g)];
  assert.equal(decls.length, 2, `${decls.length} trial lengths declared on the pricing card`);

  const badges = new Map<string, string>();
  for (const m of body.matchAll(
    /trial:\s*(\w+TrialDays\s*[<>=!]+\s*\d+\s*\?\s*t\("landing\.pricing\.(\w+)Trial",\s*\{[^}]*\}\)\s*:\s*null)/g,
  )) {
    badges.set(m[2], m[1]);
  }
  assert.deepEqual([...badges.keys()].sort(), ["max", "pro"], "the pricing card's badges are not readable");

  const source =
    decls.map((m) => `const ${m[1]}TrialDays = ${m[2]};`).join("\n") +
    `\nreturn plan === "pro" ? (${badges.get("pro")}) : (${badges.get("max")});`;
  // Only the two names the lifted lines are allowed to reach: the helper and
  // the table. A lift that could see anything else would keep working after
  // the page stopped reading the table at all.
  const fn = new Function("trialDays", "TRIAL_DAYS", "t", "plan", source) as (
    d: typeof trialDays,
    table: Record<string, number>,
    t: (key: string, vars?: Record<string, string | number>) => string,
    plan: string,
  ) => string | null;

  return (trials, locale, plan) =>
    fn(trialDays, trials, (key, vars) => translate(locale, key, vars), plan);
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Table = { table: Record<string, number>; shape: string };

/**
 * Trial tables, generated rather than listed.
 *
 * The shipped one is in here, but so is every way a table stops being a plain
 * positive number of days — because `trialDays` already chose a direction for
 * those ("we do not sell this plan on a trial", the only safe guess, since a
 * trial the Terms invent is a free week we have to honour) and the card has to
 * make the same choice, or the two screens part company on exactly the input
 * nobody thought about.
 */
function tables(): Table[] {
  const next = rng(20260820);
  const out: Table[] = [{ table: { ...TRIAL_DAYS }, shape: "shipped" }];

  for (let i = 0; i < 40; i++) {
    const days = 1 + Math.floor(next() * 90);
    out.push({ table: { free: 0, pro: days, max: days }, shape: "same-length" });
  }
  for (let i = 0; i < 40; i++) {
    out.push({
      table: { free: 0, pro: 1 + Math.floor(next() * 30), max: 1 + Math.floor(next() * 90) },
      shape: "two-lengths",
    });
  }
  for (const bad of [0, -1, -7, NaN, Infinity, -Infinity]) {
    out.push({ table: { free: 0, pro: bad, max: 7 }, shape: "unusable" });
    out.push({ table: { free: 0, pro: 7, max: bad }, shape: "unusable" });
  }
  out.push({ table: { free: 0 }, shape: "absent" });
  out.push({ table: {}, shape: "absent" });

  return out;
}

const TABLES = tables();
const SOLD = ["pro", "max"];

test("the corpus reaches every shape a trial table takes", () => {
  const count = (shape: string) => TABLES.filter((t) => t.shape === shape).length;
  assert.equal(count("shipped"), 1);
  assert.ok(count("same-length") >= 30, `${count("same-length")} tables sell both tiers one length`);
  assert.ok(count("two-lengths") >= 30, `${count("two-lengths")} tables sell two lengths`);
  assert.ok(count("unusable") >= 12, `${count("unusable")} tables hold something that is not a length`);
  assert.ok(count("absent") >= 2, `${count("absent")} tables leave a tier out`);

  // Both answers, or the agreement below is an agreement about one case.
  const answers = new Set(
    TABLES.flatMap(({ table }) => PLANS.map((p) => stateTrial(table, p) !== "")),
  );
  assert.deepEqual([...answers].sort(), [false, true], "every table answers the same way");
  // And the lengths vary, so "they agree" is not "they both say seven".
  const lengths = new Set(TABLES.flatMap(({ table }) => PLANS.map((p) => trialDays(table, p))));
  assert.ok(lengths.size > 20, `only ${lengths.size} distinct lengths in the corpus`);
});

test("the badge on the card and the trial in the Terms are one number", () => {
  const badgeFor = liftBadge();
  for (const { table, shape } of TABLES) {
    for (const plan of SOLD) {
      const said = stateTrial(table, plan);
      for (const locale of LOCALES) {
        const badge = badgeFor(table, locale, plan);
        // Whether there is a trial at all. A card with no badge above Terms
        // with no trial row is one screen saying nothing twice, which is fine;
        // one of each is the defect.
        assert.equal(
          badge !== null,
          said !== "",
          `${shape} ${plan} ${locale}: badge ${badge === null ? "absent" : `"${badge}"`}, Terms say ${JSON.stringify(said)}`,
        );
        if (badge === null) continue;
        // And how long it is, read back out of the sentence each screen
        // prints rather than out of the table, so this is two renderings
        // compared and not one number compared to itself.
        assert.deepEqual(
          numbersIn(badge),
          numbersIn(said),
          `${shape} ${plan} ${locale}: card reads "${badge}", Terms read "${said}"`,
        );
      }
    }
  }
});

test("the card takes its number from the table the Terms are derived from", () => {
  const page = withoutComments(src("app/landing-page.tsx"));
  for (const plan of SOLD) {
    assert.match(
      page,
      new RegExp(`const ${plan}TrialDays = trialDays\\(TRIAL_DAYS, "${plan}"\\)`),
      `the ${plan} badge does not read TRIAL_DAYS`,
    );
  }
  // And the sentence is named with the number beside it, in the dialect
  // tests/i18n-vars.test.ts reads, so a hole left unfilled fails there too.
  const calls = [...page.matchAll(/t\("landing\.pricing\.(\w+Trial)"([^)]*)\)/g)];
  assert.equal(calls.length, 2, `${calls.length} badge sentences named on the pricing card`);
  for (const call of calls) {
    assert.ok(!DIGIT.test(call[0]), `the badge writes a length by hand: ${call[0]}`);
    assert.match(call[2], /\{\s*count:/, `${call[1]} is translated with nothing to count: ${call[0]}`);
  }
  // The plan sold without one carries no badge rather than a badge of zero
  // days: a card that says nothing about a trial is a card that is not making
  // a claim, and "0-day free trial" is a claim.
  assert.match(page, /trial: null\b/, "the free card no longer withholds the badge");
});

test("nothing in this repo knows what the checkout will honour", () => {
  // The third statement of this number is the trial length on the Lemon
  // Squeezy variant, and it is not here. Said out loud so that the two above
  // agreeing is not read as all three agreeing — and so that whoever later
  // wires up an API able to read it finds this test asking them to.
  const checkout = withoutComments(src("lib/checkout.ts"));
  assert.ok(!/trial/i.test(checkout), "the checkout URL now says something about a trial");
});
