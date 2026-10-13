/**
 * The explanation a student reads after a wrong quiz answer.
 *
 * What it read like, from a real quiz, quoted by the owner:
 *
 *     Your cards show that minoxidil works by stimulating hair growth with
 *     **consistent use**—just like retinol requires ongoing application…
 *
 * Three separate things are wrong with that and each has its own guard here.
 * The asterisks and the dash reached the screen because the quiz draws the
 * reply as text and nothing took them off (`plainProse`, and the route using
 * it). The voice came from a prompt that asked for a "study tutor" and banned
 * none of it (lib/explain-prompt.ts). And the panel it sat in was one grey
 * paragraph in a red box, with the right answer said only by a colour two
 * hundred pixels above it (components/study-fx/ExplainPanel.tsx).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { plainProse } from "../lib/model-json";
import { EXPLAIN_ASK, explainSystemPrompt } from "../lib/explain-prompt";
import { languageInstruction } from "../lib/i18n/content-language";
import { withoutComments } from "./strip-comments";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

const OWNERS_SAMPLE =
  "Your cards show that minoxidil works by stimulating hair growth with **consistent use**—just like retinol requires ongoing application to maintain results. When you stop using minoxidil, that stimulus disappears, so hair growth plateaus and gradually reverses rather than strengthens during the break. Think of it like how your skin improvements fade if you stop your skincare routine—the medication has to keep working to maintain the effect.";

test("the owner's sample reaches the screen without its asterisks or its dashes", () => {
  const shown = plainProse(OWNERS_SAMPLE);
  assert.doesNotMatch(shown, /\*/);
  assert.doesNotMatch(shown, /—/);
  assert.match(shown, /hair growth with consistent use, just like retinol/);
  assert.match(shown, /your skincare routine, the medication has to keep working/);
  // Nothing else moved: the same words, in the same order.
  assert.equal(shown.replace(/[,\s]/g, ""), OWNERS_SAMPLE.replace(/\*\*|—/g, "").replace(/[,\s]/g, ""));
});

test("markdown that cannot be content in a sentence comes off", () => {
  assert.equal(plainProse("## Why\nIt is *only* the `matrix`."), "Why\nIt is only the matrix.");
  assert.equal(plainProse("- First point\n• Second point\n* Third point"), "First point\nSecond point\nThird point");
  assert.equal(plainProse("Close — but no."), "Close, but no.");
  assert.equal(plainProse("Close -- but no."), "Close, but no.");
  assert.equal(plainProse("It trails off —"), "It trails off");
  assert.equal(plainProse("One.\n\n\n\nTwo."), "One.\n\nTwo.");
});

test("a bolded term with a particle straight after it comes off too", () => {
  // Korean and Japanese: the word is never followed by a space.
  assert.equal(plainProse("**전자전달계**를 빠뜨렸어요."), "전자전달계를 빠뜨렸어요.");
  assert.equal(plainProse("답은 **미토콘드리아 내막**이에요."), "답은 미토콘드리아 내막이에요.");
  assert.equal(plainProse("**電子伝達系**が正解です。"), "電子伝達系が正解です。");
  // And powers are still powers.
  assert.equal(plainProse("2**3 and 4**5"), "2**3 and 4**5");
  assert.equal(plainProse("x**2 is x squared"), "x**2 is x squared");
});

test("what is content stays: operators, ranges, minus signs, hyphenated words", () => {
  for (const kept of [
    "Area = 1/2 * b * h, so 3 * 4 = 12.",
    "About 26–28 ATP, not 2.",
    "5 - 2 = 3 and x_1 - x_2 is negative.",
    "A well-known, long-term effect.",
    "전자전달계에서 약 26~28 ATP가 나와요.",
  ]) {
    assert.equal(plainProse(kept), kept);
  }
});

test("a dash that is a minus, a range or a bond is not an aside", () => {
  // Each of these came out with a comma where the dash was: 1914, 1918;
  // ΔG = ΔH, TΔS; fell to, 40 °C. A false statement, in the explanation.
  for (const kept of [
    "The war ran 1914—1918",
    "pH 7.35 – 7.45 is normal.",
    "ΔG = ΔH – TΔS",
    "ΔG = ΔH — TΔS",
    "5 -- 3 = 2",
    // Any operator sign makes the clause a line of working, not only `=`.
    "The area a × b – c is what is left.",
    "x ≥ y — z holds here.",
    "Acid + base ⇌ salt — water is wrong.",
    "Glucose → pyruvate – lactate under no oxygen.",
    "CH3—CH2—OH",
    "The C—H bond is polar, and so is O—H.",
    "Temperature fell to — 40 °C.",
    // An en dash or a double hyphen with no space round it joins two names.
    "The Michaelis–Menten curve flattens.",
    "The acid--base pair is conjugate.",
    "전쟁은 1914 – 1918년에 있었어요.",
    "전쟁은 1914–1918년에 있었어요.",
    // After a number, one letter is a variable and a symbol is a bond.
    "Take 5 — x of them.",
    "T2 — T1 is the gap.",
    "CH3 — OH is methanol.",
  ]) {
    assert.equal(plainProse(kept), kept);
  }
});

test("an aside that opens after a number closes the same way it opened", () => {
  // Each dash was judged on its own neighbours, so the opening one (a digit
  // before it) stayed and the closing one became a comma: "CO2 — carbon
  // dioxide, is a gas." One of each is neither punctuation.
  for (const [said, shown] of [
    ["CO2 — carbon dioxide — is a gas.", "CO2, carbon dioxide, is a gas."],
    ["CO2—carbon dioxide—is a gas.", "CO2, carbon dioxide, is a gas."],
    ["In 1914 — the year the war began — Europe changed.", "In 1914, the year the war began, Europe changed."],
    ["Vitamin B12 — cobalamin — is needed.", "Vitamin B12, cobalamin, is needed."],
    ["World War 2 — the deadliest war — ended in 1945.", "World War 2, the deadliest war, ended in 1945."],
    ["In 1914 — \"the great war\" — Europe changed.", "In 1914, \"the great war\", Europe changed."],
    ["About 50% — half — is lost.", "About 50%, half, is lost."],
    ["Ca²⁺ — the calcium ion — binds here.", "Ca²⁺, the calcium ion, binds here."],
    ["CO₂ — carbon dioxide — is a gas.", "CO₂, carbon dioxide, is a gas."],
    // In Korean the pair still matches, both dashes kept as typed.
    ["1914 — 전쟁이 시작된 해 — 유럽이 바뀌었어요.", "1914 — 전쟁이 시작된 해 — 유럽이 바뀌었어요."],
    ["The answer is 12 — you added instead.", "The answer is 12, you added instead."],
    // A range or a minus beside an aside: the fact keeps its dash, the aside
    // gets its commas. Mixed, and right.
    ["The war ran 1914—1918 — four years — and ended.", "The war ran 1914—1918, four years, and ended."],
    ["It fell to — 40 °C — colder than Mars.", "It fell to — 40 °C, colder than Mars."],
  ]) {
    assert.equal(plainProse(said), shown);
  }
  // A run of unspaced dashes that holds a bond is kept whole.
  for (const kept of ["DNA—RNA—protein is the central dogma.", "CH3—CH2—OH is ethanol.", "The O—H—O bridge is a hydrogen bond."]) {
    assert.equal(plainProse(kept), kept);
  }
  // No sentence leaves with a dash and a comma standing in for one pair.
  for (const said of ["CO2 — carbon dioxide — is a gas.", "DNA—RNA—protein is the central dogma."]) {
    const shown = plainProse(said);
    assert.ok(!(shown.includes("—") && shown.includes(",")), shown);
  }
});

test("a line that opens on a minus or on the hash sign itself keeps it", () => {
  assert.equal(plainProse("- 5 is the answer"), "- 5 is the answer");
  assert.equal(plainProse("- .5 is the answer"), "- .5 is the answer");
  // One `#` before a lowercase word is the sign being talked about.
  assert.equal(plainProse("# is the hash symbol"), "# is the hash symbol");
  // A heading opens on a capital, a digit or a script without case; two or
  // more hashes are a heading whatever follows.
  assert.equal(plainProse("# Why it works\nBecause."), "Why it works\nBecause.");
  assert.equal(plainProse("# Why"), "Why");
  assert.equal(plainProse("# 1. The matrix"), "1. The matrix");
  assert.equal(plainProse("# 왜 그런가요"), "왜 그런가요");
  assert.equal(plainProse("## why"), "why");
  assert.equal(plainProse("- 3rd point"), "- 3rd point");
  // A hyphen is a list marker where the text holds a list (lib/list-marker.ts):
  // one line is never one, and `- Three ATP` alone may be a quantity with a sign.
  assert.equal(plainProse("- Three ATP\n- Two NADH"), "Three ATP\nTwo NADH");
  assert.equal(plainProse("- Three ATP"), "- Three ATP");
});

test("a dash between two thoughts is still a comma, in every language that has no dash of its own", () => {
  for (const [said, shown] of [
    ["the mitochondria — the powerhouse", "the mitochondria, the powerhouse"],
    ["It is the matrix (not the membrane) — \"inside\", not on it.", "It is the matrix (not the membrane), \"inside\", not on it."],
    // Korean, Japanese and Chinese keep theirs: `, ` is not their comma
    // (lib/prose-dashes.ts, pinned in tests/prose-dashes.test.ts).
    ["세포 — 생명의 단위", "세포 — 생명의 단위"],
    ["**정답**은 미토콘드리아 — 세포의 발전소예요.", "정답은 미토콘드리아 — 세포의 발전소예요."],
    ["細胞 — 生命の単位です。", "細胞 — 生命の単位です。"],
    ["細胞——生命の単位です。", "細胞——生命の単位です。"],
    ["La célula —la unidad de la vida— es pequeña.", "La célula, la unidad de la vida, es pequeña."],
    ["La mitochondrie – la centrale de la cellule – produit l'ATP.", "La mitochondrie, la centrale de la cellule, produit l'ATP."],
    // The formula's clause ends at its full stop; the aside after it is prose.
    ["ΔG = ΔH – TΔS. The entropy term — scaled by T — decides it.", "ΔG = ΔH – TΔS. The entropy term, scaled by T, decides it."],
    // A capitalised word is not a chemical symbol.
    ["Use it daily—Stop and it reverses.", "Use it daily, Stop and it reverses."],
    ["That was Mendel—He bred peas.", "That was Mendel, He bred peas."],
  ] as const) {
    assert.equal(plainProse(said), shown);
  }
});

test("plain sentences in every script pass through untouched", () => {
  for (const line of [
    "Growth plateaus because the drug only works while you use it.",
    "1948 පෙබරවාරි 4 වන දින ශ්‍රී ලංකාව නිදහස ලැබුවා.",
    "解糖系では2ATPしかできません。",
  ]) {
    assert.equal(plainProse(line), line);
  }
});

test("the route cleans what it sends, with the prompt this file tests", () => {
  const route = withoutComments(src("app/api/quiz-explain/route.ts"));
  assert.match(route, /system: explainSystemPrompt\(langNote\)/);
  assert.match(route, /\$\{EXPLAIN_ASK\}/);
  assert.match(route, /const explanation = plainProse\(prose\.text\)/);
  // The empty check and the reply both read the cleaned text, not the raw one.
  assert.match(route, /if \(!explanation\)/);
  assert.match(route, /NextResponse\.json\(\{ explanation, truncated \}\)/);
  assert.doesNotMatch(route, /You are a study tutor/);
});

test("the prompt asks for a friend's voice and names the habits it bans", () => {
  const prompt = explainSystemPrompt("");
  assert.match(prompt, /friend who knows the subject/);
  assert.match(prompt, /two or three short sentences/i);
  assert.match(prompt, /Plain text only/);
  for (const banned of ["markdown", "asterisks", "headings", "lists", "dashes"]) {
    assert.ok(prompt.includes(banned), `the prompt does not ban ${banned}`);
  }
  for (const opener of ['"Your cards show"', '"According to"', '"Great question"', '"I"']) {
    assert.ok(prompt.includes(opener), `the prompt does not ban opening with ${opener}`);
  }
  // Both halves of the answer, in order: why right, then why the pick tempts.
  assert.ok(prompt.indexOf("why it is right") < prompt.indexOf("tempting"));
  assert.match(prompt, /At most one comparison/);
  assert.match(EXPLAIN_ASK, /why the correct answer is right/);
  assert.match(EXPLAIN_ASK, /tempting but wrong/);
});

test("the tempting half is asked for in every language, not only in the English clause", () => {
  // Korean replies explained the right answer and never mentioned the pick.
  for (const lang of ["ko", "ja", "si", "hi", "de"] as const) {
    const note = languageInstruction(lang);
    assert.ok(note, `${lang} has a language instruction`);
    const prompt = explainSystemPrompt(note);
    const after = prompt.slice(prompt.indexOf(note));
    assert.match(after, /The shape does not change with the language/, `${lang}: the language block does not restate the shape`);
    assert.match(after, /the answer they picked, what made it tempting and the one thing wrong with it/);
    assert.ok(after.indexOf("why the correct answer is right") < after.indexOf("tempting"), "the order changed");
  }
  // With no language note the same promise is in the body, in one sentence.
  assert.match(explainSystemPrompt(""), /Both halves are owed every time, in whatever language you write/);
  assert.doesNotMatch(explainSystemPrompt(""), /The shape does not change with the language/);
  // And the ask, the last thing the model reads, makes the second half its own numbered part.
  assert.match(EXPLAIN_ASK, /\(1\) why the correct answer is right, and \(2\) why the one they chose is tempting but wrong/);
  assert.match(EXPLAIN_ASK, /Part \(2\) is required in every language/);
  assert.match(EXPLAIN_ASK, /no numbering/, "a numbered ask with no word against it gets a numbered reply");
});

test("the prompt follows its own rules and still says cards, never notes, as the source", () => {
  const prompt = explainSystemPrompt("");
  assert.doesNotMatch(prompt, /\*\*|—/, "a prompt written with the marks it bans teaches them");
  assert.match(prompt, /say "your cards", never "your notes"/);
  assert.match(prompt, /You have not seen their notes/);
  assert.match(prompt, /exactly as the question and the cards give it/);
});

test("the language note goes last, and only when there is one", () => {
  assert.doesNotMatch(explainSystemPrompt(""), /native speaker/);
  const si = languageInstruction("si");
  assert.ok(si, "Sinhala has a language instruction");
  const prompt = explainSystemPrompt(si);
  assert.ok(prompt.includes(si));
  assert.ok(prompt.indexOf(si) > prompt.indexOf("your cards"));
  assert.match(prompt.slice(prompt.indexOf(si)), /not the written textbook form/);
});

test("the panel says the right answer first, then why, and holds its height", () => {
  const panel = src("components/study-fx/ExplainPanel.tsx");
  const answer = panel.indexOf('t("quiz.theAnswer")');
  const why = panel.indexOf('t("quiz.why")');
  assert.ok(answer > 0 && why > answer, "the answer is stated before the why");
  // The room a three-sentence reply takes is there while it loads and after.
  const reserve = /<div className="[^"]*\bmin-h-\[[\d.]+rem\][^"]*"[^>]*>\s*<p className="label[\s\S]*?\{loading \? \(/.exec(panel);
  assert.ok(reserve, "the why block reserves its height around both the loading and the loaded state");
  // The visible answer is not announced twice: the live region already says it.
  assert.match(panel, /<div aria-hidden className="flex items-start gap-2\.5">/);

  const page = src("app/quiz/[id]/page.tsx");
  assert.match(
    page,
    /<ExplainPanel answer=\{plainAnswer\(questions\[current\]\.options\[questions\[current\]\.correct\]\)\} loading=\{loadingExplanation\} explanation=\{explanation\}\s*error=\{explainError\?\.text \?\? null\} onRetry=\{explainError\?\.retry \? retryExplain : undefined\}>\s*\{explanationTruncated && <PartialAnswer \/>\}\s*<\/ExplainPanel>/,
  );
  assert.doesNotMatch(withoutComments(page), /animate-spin rounded-full border-2 border-t-transparent shrink-0"\s*style=\{\{ borderColor: "#F87171"/);
});
