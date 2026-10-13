/**
 * Three dashes the cleaner still rewrote into something false.
 *
 * `plainProse` (lib/model-json.ts) cleans every quiz explanation, every grade,
 * the tutor's spoken replies and, through the study plan and the recap, those
 * too. w45 taught its dash rule formulas with an operator sign, ranges and
 * unspaced bonds. These were left, and each one told a student something
 * untrue in the one place the app says what was right:
 *
 *   `ΔH – TΔS`           came out `ΔH, TΔS`            (a subtraction)
 *   `a 10—fold increase` came out `a 10, fold increase` (a compound)
 *   `the C — H bond`     came out `the C, H bond`       (a bond)
 *
 * The other half of the file is what must not move: an aside is still a pair
 * of commas when only one side of its dash is a symbol, in every language but
 * Chinese, Japanese and Korean, whose dashes are their own and stay.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainProse } from "../lib/model-json";

test("a dash between two symbols is a minus, with no operator sign needed", () => {
  for (const kept of [
    "ΔH – TΔS",
    "The term ΔH – TΔS decides the sign.",
    "ΔH — TΔS",
    "ΔH -- TΔS",
    "ΔH—TΔS",
    "μ₀ – ε₀ is not the product.",
    "Here x – y is the gap.",
    "The gap (x – y) matters.",
    "Work is PV – nRT here.",
    "Then kT – E is small.",
    "Here f(x) – g(x) is the gap.",
    "Here x1 – ΔH is negative.",
    "The E – V curve bends.",
    "The I – V curve is a line.",
  ]) {
    assert.equal(plainProse(kept), kept);
  }
});

test("a spaced dash between two element symbols is a bond", () => {
  for (const kept of [
    "C — H bond",
    "The C — H bond is polar.",
    "the O — H group",
    "O – H",
    "N — N",
    "Na — Cl is ionic.",
    "The CH3 — Cl bond breaks first.",
    "The H — I bond is weak.",
    "The Na⁺ — K⁺ pump moves both.",
    "The C — H, O — H and N — H bonds differ.",
  ]) {
    assert.equal(plainProse(kept), kept);
  }
});

test("a symbol on one side only is still an aside", () => {
  for (const [said, shown] of [
    ["The cell – the unit of life – divides.", "The cell, the unit of life, divides."],
    ["The cell — the unit of life — divides.", "The cell, the unit of life, divides."],
    ["Paris – the capital – is large.", "Paris, the capital, is large."],
    ["λ — the wavelength — is long.", "λ, the wavelength, is long."],
    ["The entropy term — scaled by T — decides it.", "The entropy term, scaled by T, decides it."],
    // The minus stays and the aside after it gets its commas.
    ["The term ΔH – TΔS – the free energy – decides.", "The term ΔH – TΔS, the free energy, decides."],
    ["The C — H bond — the first to break — is polar.", "The C — H bond, the first to break, is polar."],
    // `a` is the article, not a variable.
    ["Vitamin A — a fat-soluble vitamin — is stored.", "Vitamin A, a fat-soluble vitamin, is stored."],
    ["Hepatitis B — a viral infection — spreads.", "Hepatitis B, a viral infection, spreads."],
    // `It` has the shape of an element symbol and is not one.
    ["ATP — It is the energy currency.", "ATP, It is the energy currency."],
    ["Vitamin C — It helps.", "Vitamin C, It helps."],
    // An element symbol that is also a word, with the sentence going on.
    ["Type O — No antigens are present.", "Type O, No antigens are present."],
    ["Vitamin K — In newborns it is low.", "Vitamin K, In newborns it is low."],
    ["I — He said so.", "I, He said so."],
    ["Yes — I agree.", "Yes, I agree."],
    ["Plan A – Plan B", "Plan A, Plan B"],
    // A word in Greek is not a Greek symbol, and a one-letter word in Spanish
    // meets the article.
    ["το κύτταρο — η μονάδα της ζωής — διαιρείται", "το κύτταρο, η μονάδα της ζωής, διαιρείται"],
    ["la célula y — a veces — el núcleo", "la célula y, a veces, el núcleo"],
    // Korean and Japanese keep the dash they were typed with (lib/prose-dashes.ts:
    // `, ` is not their comma, and the Korean particle after it was cut off).
    ["세포는 — 생명의 단위 — 분열해요.", "세포는 — 생명의 단위 — 분열해요."],
    ["細胞 — 生命の単位 — は分裂します。", "細胞 — 生命の単位 — は分裂します。"],
    // A number, a spaced en dash and a word: an aside, as before.
    ["pH 7 – neutral – is the middle.", "pH 7, neutral, is the middle."],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
});

test("a number joined to fold, year or carbon by an em dash is a compound, never a comma", () => {
  for (const [said, shown] of [
    ["a 10—fold increase", "a 10-fold increase"],
    ["That is a 10—fold increase in rate.", "That is a 10-fold increase in rate."],
    ["a 1.5—fold rise", "a 1.5-fold rise"],
    ["A 5—year plan.", "A 5-year plan."],
    ["Glucose is a 6—carbon sugar.", "Glucose is a 6-carbon sugar."],
    ["A 4—step pathway.", "A 4-step pathway."],
    ["A 5—year-old child.", "A 5-year-old child."],
    ["That is a 10—fold increase — far more than expected.", "That is a 10-fold increase, far more than expected."],
  ] as const) {
    assert.equal(plainProse(said), shown);
    assert.ok(!shown.includes(", fold") && !shown.includes(", year"));
  }
});

test("the compound is unspaced, after a bare number, and before a word a number counts", () => {
  for (const [said, shown] of [
    // Spaced, it is the aside it was.
    ["a 10 — fold increase", "a 10, fold increase"],
    // The 2 of CO2 is not a number standing on its own.
    ["CO2—carbon dioxide—is a gas.", "CO2, carbon dioxide, is a gas."],
    ["CO2 — carbon dioxide — is a gas.", "CO2, carbon dioxide, is a gas."],
    // Not every word after a number makes a compound with it.
    ["The answer is 12—you added instead.", "The answer is 12, you added instead."],
    ["In 1914—the year the war began—Europe changed.", "In 1914, the year the war began, Europe changed."],
    // And the word has to end where the compound does.
    ["The answer is 12—folding it gives 6.", "The answer is 12, folding it gives 6."],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
});

test("an aside that opens on a thing a lesson talks about is an aside, whatever number came before", () => {
  // Each of these read `46-cell division`, `2-bond order`, `7-level with
  // water` while the list of compound words held every countable noun.
  for (const [said, shown] of [
    ["The count was 46—cell division doubled it.", "The count was 46, cell division doubled it."],
    ["Chapter 3—cell division comes next.", "Chapter 3, cell division comes next."],
    ["Step 3—base pairing follows.", "Step 3, base pairing follows."],
    ["Day 1—unit 3 review", "Day 1, unit 3 review"],
    ["The answer is 2—bond order falls.", "The answer is 2, bond order falls."],
    ["pH is 7—level with water.", "pH is 7, level with water."],
    ["You wrote 12—point taken, but check the sign.", "You wrote 12, point taken, but check the sign."],
    ["It takes 5—second only to light.", "It takes 5, second only to light."],
    ["Carbon has 6—electron count matters.", "Carbon has 6, electron count matters."],
    ["There are 4—base pairs differ.", "There are 4, base pairs differ."],
  ] as const) {
    assert.equal(plainProse(said), shown);
    assert.equal(plainProse(shown), shown);
  }
});

test("a compound word that goes on as the subject of a clause is an aside too", () => {
  for (const [said, shown] of [
    ["Glucose has 6—carbon is tetravalent.", "Glucose has 6, carbon is tetravalent."],
    ["In 1914—year one—Europe went to war.", "In 1914, year one, Europe went to war."],
    ["The answer is 3—step two was wrong.", "The answer is 3, step two was wrong."],
    ["It was 1918—year after year of war ended.", "It was 1918, year after year of war ended."],
    ["You got 4—step by step, check the sign.", "You got 4, step by step, check the sign."],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
  // And the same words still close a compound when a noun follows.
  for (const [said, shown] of [
    ["a 30—day course", "a 30-day course"],
    ["a 24—hour cycle", "a 24-hour cycle"],
    ["a 6—membered ring", "a 6-membered ring"],
    ["a 2—digit number", "a 2-digit number"],
    ["a 3—dimensional shape", "a 3-dimensional shape"],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
});

test("what w45 kept is kept, and a cleaned line is clean", () => {
  for (const kept of ["ΔG = ΔH − TΔS", "The war ran 1914—1918", "DNA—RNA—protein", "Take 5 — x of them.", "CH3 — OH is methanol."]) {
    assert.equal(plainProse(kept), kept);
  }
  for (const said of [
    "The term ΔH – TΔS – the free energy – decides.",
    "The C — H bond — the first to break — is polar.",
    "That is a 10—fold increase — far more than expected.",
    "the O — H group",
    "A 5—year plan.",
    "Vitamin A — a fat-soluble vitamin — is stored.",
  ]) {
    const shown = plainProse(said);
    assert.equal(plainProse(shown), shown);
  }
});

/**
 * A long line is read once, not once per dash.
 *
 * A reply cut at its ceiling can be one line, and Japanese or Chinese makes
 * that line one token. Until w47 each dash re-read the text before it, the
 * token it sat in and its clause: 90 kB with 40 dashes took over a minute, and
 * a line of `a—` pairs took minutes. The bound here is loose on purpose (the
 * suite runs beside fifteen builds); what it separates is milliseconds from
 * minutes. Each line is tried up to three times and the best run is judged.
 */
const LINEAR_MS = 500;
function bestRunMs(line: string): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const from = performance.now();
    plainProse(line);
    best = Math.min(best, performance.now() - from);
    if (best < LINEAR_MS || best > 10 * LINEAR_MS) break;
  }
  return best;
}
/**
 * Each shape is first read at a tenth of its size, and the 90 kB reading is
 * taken only when that passes.
 *
 * A rule that goes back to re-reading per dash is quadratic, and at 90 kB one
 * reading of the a— pairs then takes minutes: bestRunMs cannot stop a call it
 * is inside, so the suite hung instead of failing. At 9 kB the same mistake is
 * two seconds against ten milliseconds, on a Mac with fifteen builds beside
 * it, and the bound sits between them. A slow reading is tried again only
 * while the tries so far add up to under two seconds, so a broken rule is
 * named by every test that depends on it within seconds. (Two of the shapes
 * are 81 and 85.5 kB, so their tenth is a little under 9 kB.)
 */
const SMALL_MS = 250;
const SMALL_TRIES_MS = 2000;
const LONG_SHAPES: [string, (tenths: number) => string][] = [
  ["one 90 kB token with 40 dashes", (tenths) => ("a".repeat(225 * tenths) + "—").repeat(40)],
  ["90 kB of a— pairs", (tenths) => "a—".repeat(4500 * tenths)],
  ["a 90 kB run of bonds", (tenths) => "CH3—".repeat(2250 * tenths)],
  ["90 kB of compounds", (tenths) => "a 10—fold rise. ".repeat(Math.round(562.5 * tenths))],
  ["90 kB of asides after a quantity", (tenths) => "CO2—carbon dioxide ".repeat(450 * tenths)],
  ["90 kB of spaced asides", (tenths) => "the cell — a unit ".repeat(450 * tenths)],
  ["a dash and 90 kB of full stops", (tenths) => "x — y" + ".".repeat(9000 * tenths)],
];
const smallReadings = new Map<string, number>();
function smallRunMs(name: string, line: string): number {
  let best = smallReadings.get(name);
  if (best !== undefined) return best;
  best = Infinity;
  let spent = 0;
  for (let i = 0; i < 3 && best >= SMALL_MS && spent < SMALL_TRIES_MS; i++) {
    const from = performance.now();
    plainProse(line);
    const ms = performance.now() - from;
    best = Math.min(best, ms);
    spent += ms;
  }
  smallReadings.set(name, best);
  return best;
}
/** Fails, naming the shape, when its 9 kB form is already too slow to be linear. */
function assertSmallFormIsQuick(name: string, small: string): void {
  const ms = smallRunMs(name, small);
  assert.ok(
    ms < SMALL_MS,
    `${name}: a tenth of it took ${Math.round(ms)} ms (limit ${SMALL_MS}), so the 90 kB line was not read`,
  );
}
for (const [name, build] of LONG_SHAPES) {
  test(`plainProse reads a tenth of ${name} in milliseconds`, () => {
    assertSmallFormIsQuick(name, build(1));
  });
  test(`plainProse reads ${name} in linear time`, () => {
    assertSmallFormIsQuick(name, build(1));
    const ms = bestRunMs(build(10));
    assert.ok(ms < LINEAR_MS, `${name}: ${Math.round(ms)} ms`);
  });
}

test("the long lines come out as the short ones do", () => {
  // These are the 90 kB lines again, so none is read until every 9 kB form has passed.
  for (const [name, build] of LONG_SHAPES) assertSmallFormIsQuick(name, build(1));
  assert.equal(plainProse("a—".repeat(45000)), "a, ".repeat(44999) + "a");
  assert.equal(plainProse("CH3—".repeat(22500)), "CH3—".repeat(22499) + "CH3");
  assert.equal(plainProse("a 10—fold rise. ".repeat(5625)), "a 10-fold rise. ".repeat(5625).trim());
  assert.equal(plainProse("CO2—carbon dioxide ".repeat(4500)), "CO2, carbon dioxide ".repeat(4500).trim());
  assert.equal(plainProse("the cell — a unit ".repeat(4500)), "the cell, a unit ".repeat(4500).trim());
  // A script written without spaces is one token. Thai has no dash of its own
  // and gets the comma; kana keeps the dash it was typed with.
  const tokens = ("ก".repeat(300) + "—").repeat(40);
  assert.equal(plainProse(tokens), ("ก".repeat(300) + ", ").repeat(39) + "ก".repeat(300));
  const kana = ("あ".repeat(300) + "—").repeat(40);
  assert.equal(plainProse(kana), kana.slice(0, -1));
});

/**
 * No rule reads a fixed window. The linear form reads back only as far as an
 * answer can depend on, and that is not a number of characters: a symbol run,
 * a number or a word of any length is read whole. A window of 64 characters
 * was tried first and changed four of these.
 */
test("a word, a number or a symbol run longer than any window is still read whole", () => {
  const kept = [
    // Element symbols on both sides, 75 characters of them before the dash.
    "The " + "CH3".repeat(25) + " — Cl bond",
    "The " + "CH3".repeat(25) + "—Cl bond",
    // A bond run whose first part is past 64 characters.
    "The " + "CH2".repeat(22) + "—CH3 chain",
    "The chain " + "CH2".repeat(30) + "—CH2—OH ends on an alcohol.",
    // Seventy brackets open on the left operand and are taken off it.
    "(".repeat(70) + "x — y here",
    "x — y" + ".".repeat(70),
    "x — y" + ")".repeat(70),
    "ΔH ".repeat(30) + "ΔH — TΔS",
  ];
  for (const line of kept) assert.equal(plainProse(line), line);

  const changed: [string, string, string][] = [
    // A letter runs into the symbols 76 characters back, so they are not symbols.
    ["The a" + "CH3".repeat(25) + " — Cl bond", " — Cl", ", Cl"],
    // A closing bracket 71 characters back keeps the opening ones on the operand.
    ["see )" + "(".repeat(70) + "x — y here", "x — y", "x, y"],
    // A number is bare however long it is, and not when a letter opens it.
    ["1,".repeat(40) + "1—fold", "—fold", "-fold"],
    ["a " + "9".repeat(70) + "—fold increase", "—fold", "-fold"],
    ["x" + "9".repeat(70) + "—fold increase", "—fold", ", fold"],
    // A 70-character left operand is a word, not a symbol.
    ["The " + "x".repeat(70) + " — y gap", " — y", ", y"],
    ["The chain " + "CH2".repeat(30) + "—the long one—ends on an alcohol.", "—the long one—", ", the long one, "],
  ];
  for (const [said, from, to] of changed) {
    assert.ok(said.includes(from));
    assert.equal(plainProse(said), said.replace(from, to));
  }
});
