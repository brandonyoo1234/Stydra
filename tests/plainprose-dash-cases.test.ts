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
 * of commas, in every language, when only one side of its dash is a symbol.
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
    ["세포는 — 생명의 단위 — 분열해요.", "세포는, 생명의 단위, 분열해요."],
    ["細胞 — 生命の単位 — は分裂します。", "細胞, 生命の単位, は分裂します。"],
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
