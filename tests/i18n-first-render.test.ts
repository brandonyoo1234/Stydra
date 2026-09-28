/**
 * What a page's first render costs in Intl, and that the answers it gets for
 * free are the answers Intl would have given.
 *
 * The first Intl object a page constructs pays for the runtime's locale data.
 * On the landing page that was `new Intl.NumberFormat("en-US")`, built to print
 * the "25" in the pricing note (Pro's count, `PLAN_CARDS.pro`): 90–94 ms of a 4×-throttled phone's main thread,
 * measured inside the render that hydrates the page. lib/i18n/format.ts now
 * answers small whole numbers and English plural forms without building
 * anything, which is only allowed because it is exact — so this file holds it to
 * every locale's own Intl output rather than to what the digits look like.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, bcp47 } from "../lib/i18n/config";
import { formatNumber, pluralCategory } from "../lib/i18n/format";
import { translate } from "../lib/i18n";
import { PLAN_CARDS } from "../lib/plan";

/**
 * Count what gets built while `run` runs. Construction is the cost being kept
 * off the render, and it is also what a cache can hide: a formatter left over
 * from an earlier call would make "nothing was built" pass for the wrong
 * reason. So this also counts `.format` / `.select` on anything that exists —
 * the fast path calls neither.
 *
 * The locale-sensitive methods on the built-ins are counted too. They build
 * their formatter inside the engine, never through the global `Intl`, so a
 * shortcut that answered with `value.toLocaleString(...)` would pay for the
 * same locale data while the two proxies above saw nothing.
 */
function countIntl(run: () => void): { built: string[]; used: string[] } {
  const built: string[] = [];
  const used: string[] = [];
  const RealNF = Intl.NumberFormat;
  const RealPR = Intl.PluralRules;
  const nfFormat = Object.getOwnPropertyDescriptor(RealNF.prototype, "format")!;
  const prSelect = Object.getOwnPropertyDescriptor(RealPR.prototype, "select")!;
  const watch = <C extends object>(Real: C, name: string) =>
    new Proxy(Real, {
      construct(target, args, nt) {
        built.push(`${name}(${String((args as unknown[])[0])})`);
        return Reflect.construct(target as never, args, nt);
      },
    });
  Object.defineProperty(RealNF.prototype, "format", {
    ...nfFormat,
    get() {
      used.push("NumberFormat.format");
      return nfFormat.get!.call(this);
    },
  });
  Object.defineProperty(RealPR.prototype, "select", {
    ...prSelect,
    value(this: Intl.PluralRules, n: number) {
      used.push("PluralRules.select");
      return (prSelect.value as (n: number) => string).call(this, n);
    },
  });
  const localeMethods: [object, string, string][] = [
    [Number.prototype, "toLocaleString", "Number.toLocaleString"],
    [BigInt.prototype, "toLocaleString", "BigInt.toLocaleString"],
    [Array.prototype, "toLocaleString", "Array.toLocaleString"],
    [Date.prototype, "toLocaleString", "Date.toLocaleString"],
    [Date.prototype, "toLocaleDateString", "Date.toLocaleDateString"],
    [Date.prototype, "toLocaleTimeString", "Date.toLocaleTimeString"],
    [String.prototype, "localeCompare", "String.localeCompare"],
  ];
  const saved = localeMethods.map(([proto, key]) => Object.getOwnPropertyDescriptor(proto, key)!);
  localeMethods.forEach(([proto, key, name], i) => {
    const real = saved[i].value as (...a: unknown[]) => unknown;
    Object.defineProperty(proto, key, {
      ...saved[i],
      value(this: unknown, ...args: unknown[]) {
        built.push(name);
        return real.apply(this, args);
      },
    });
  });
  (Intl as { NumberFormat: unknown }).NumberFormat = watch(RealNF, "NumberFormat");
  (Intl as { PluralRules: unknown }).PluralRules = watch(RealPR, "PluralRules");
  try {
    run();
  } finally {
    (Intl as { NumberFormat: unknown }).NumberFormat = RealNF;
    (Intl as { PluralRules: unknown }).PluralRules = RealPR;
    Object.defineProperty(RealNF.prototype, "format", nfFormat);
    Object.defineProperty(RealPR.prototype, "select", prSelect);
    localeMethods.forEach(([proto, key], i) => Object.defineProperty(proto, key, saved[i]));
  }
  return { built, used };
}

test("the landing page's pricing note and an English count build no Intl object", () => {
  let note = "";
  let one = "";
  let many = "";
  const seen = countIntl(() => {
    // The exact call app/landing-page.tsx makes on its first render.
    note = translate("en", "landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro });
    one = translate("en", "home.dueHeading", { count: 1 });
    many = translate("en", "home.dueHeading", { count: 12 });
  });
  assert.deepEqual(seen, { built: [], used: [] });
  assert.ok(note.includes(String(PLAN_CARDS.pro)), note);
  assert.equal(one, "1 card ready for review");
  assert.equal(many, "12 cards ready for review");
});

test("the counter above is not vacuous: a number that needs Intl still reaches it", () => {
  // Without this, a broken stub that sees nothing would pass the test above.
  const seen = countIntl(() => {
    formatNumber("de", 1234567);
    pluralCategory("fr", 0);
  });
  assert.ok(seen.used.includes("NumberFormat.format"), JSON.stringify(seen));
  assert.ok(seen.used.includes("PluralRules.select"), JSON.stringify(seen));
  // And a built-in's own locale method, which never touches the global Intl.
  const direct = countIntl(() => {
    (7).toLocaleString("en-US");
    new Date(0).toLocaleDateString("en-US");
    "a".localeCompare("b", "en");
  });
  assert.deepEqual(
    direct.built,
    ["Number.toLocaleString", "Date.toLocaleDateString", "String.localeCompare"],
    JSON.stringify(direct),
  );
});

test("a small count in every locale builds nothing, however it would be formatted", () => {
  // The pricing note is English, but formatNumber's shortcut is for all ten.
  const seen = countIntl(() => {
    for (const l of LOCALES) for (const n of [0, 1, 25, 999]) formatNumber(l, n);
  });
  assert.deepEqual(seen, { built: [], used: [] });
});

test("every locale prints 0–999 exactly as its own Intl does", () => {
  for (const l of LOCALES) {
    const nf = new Intl.NumberFormat(bcp47(l));
    for (let n = 0; n < 1000; n++) {
      const want = nf.format(n);
      assert.equal(formatNumber(l, n), want, `${l} ${n}`);
    }
  }
});

test("what the shortcut leaves to Intl still goes to Intl", () => {
  for (const l of LOCALES) {
    const nf = new Intl.NumberFormat(bcp47(l));
    // The first grouped number, a fraction, a negative, negative zero and a
    // number with options — none of them is a small whole count.
    for (const n of [1000, 1234567, 0.5, 12.75, -1, -999, -0]) {
      assert.equal(formatNumber(l, n), nf.format(n), `${l} ${Object.is(n, -0) ? "-0" : n}`);
    }
    const pct = { style: "percent" } as const;
    assert.equal(formatNumber(l, 1, pct), new Intl.NumberFormat(bcp47(l), pct).format(1), `${l} percent`);
  }
});

test("English plural forms match Intl for every whole count, and fractions stay Intl's", () => {
  const pr = new Intl.PluralRules(bcp47("en"));
  const counts = [];
  for (let n = -1100; n <= 1100; n++) counts.push(n);
  counts.push(-0, 1e6, 2 ** 31, Number.MAX_SAFE_INTEGER, 1e21);
  for (const n of counts) assert.equal(pluralCategory("en", n), pr.select(n), String(n));
  // Intl rounds to three decimals before it chooses, so 1.0001 is "one" to it.
  for (const n of [0.5, 1.0001, 0.9999, 1.5, -1.0001]) assert.equal(pluralCategory("en", n), pr.select(n), String(n));
});

test("the other locales' plural forms are still Intl's", () => {
  for (const l of LOCALES) {
    if (l === "en") continue;
    const pr = new Intl.PluralRules(bcp47(l));
    for (const n of [0, 1, 2, 3, 5, 11, 21, 101, 1.5]) assert.equal(pluralCategory(l, n), pr.select(n), `${l} ${n}`);
  }
});
