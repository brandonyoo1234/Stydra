/**
 * One question per card: lib/card-repair's trims, its leave-alones, and its
 * META drops, per locale.
 *
 * Every trim case below is a real card from the development packs (w31 A/E,
 * w32 A/R), and so is every English and Korean leave-alone that sits next to
 * one — they are the near misses the patterns were calibrated against. The
 * other locales had no development packs, so their cases hold the one rule
 * that is script-blind (two question marks) and the leave-alone beside it.
 *
 * The property under all of it: the kept question is the FIRST ask, never the
 * second, and the answer is never touched.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createCardRepairStream,
  isMetaCard,
  oneAsk,
  repairCard,
  repairCards,
} from "../lib/card-repair";
import { demoPack } from "../lib/demo-pack";
import { LOCALES } from "../lib/i18n/config";
import { createJsonObjectStream } from "../lib/jsonl-stream";

function trims(cases: [string, string][]) {
  for (const [before, after] of cases) assert.equal(oneAsk(before), after, before);
}
function keeps(cases: string[]) {
  for (const q of cases) assert.equal(oneAsk(q), q, q);
}

test("en: ', and why/how/what…' keeps the first ask", () => {
  trims([
    ["What was the Schlieffen Plan, and why did it reduce diplomatic flexibility in 1914?", "What was the Schlieffen Plan?"],
    ["What was the 'blank cheque,' and why did it matter for the July Crisis?", "What was the 'blank cheque'?"],
    ["A reaction has Q < K. In which direction does the reaction shift, and why?", "A reaction has Q < K. In which direction does the reaction shift?"],
    ["Is Kc greater than or less than Kp, and why?", "Is Kc greater than or less than Kp?"],
    ["Who was assassinated on 28 June 1914, and by whom?", "Who was assassinated on 28 June 1914?"],
    ["The Gallipoli campaign (1915–16) had two strategic goals. What were they, and did it achieve either?", "The Gallipoli campaign (1915–16) had two strategic goals. What were they?"],
    ["What is the difference between the Triple Alliance and the Triple Entente, and which powers belonged to each?", "What is the difference between the Triple Alliance and the Triple Entente?"],
  ]);
});

test("en: a list of asks goes with the 'and', not just the last of them", () => {
  trims([
    ["Who shot Archduke Franz Ferdinand, where, and on what date?", "Who shot Archduke Franz Ferdinand?"],
    ["Who assassinated Archduke Franz Ferdinand, on what date, and in which city?", "Who assassinated Archduke Franz Ferdinand?"],
  ]);
});

test("en: a statement-shaped ask with its question word in place", () => {
  trims([
    ["Germany's Naval Laws from 1898 onward triggered a naval arms race with which country, and why did that country feel threatened?", "Germany's Naval Laws from 1898 onward triggered a naval arms race with which country?"],
    ["For the reaction 2 SO₂(g) + O₂(g) ⇌ 2 SO₃(g), increasing the total pressure shifts the equilibrium in which direction, and why?", "For the reaction 2 SO₂(g) + O₂(g) ⇌ 2 SO₃(g), increasing the total pressure shifts the equilibrium in which direction?"],
  ]);
});

test("en: a bare ' and how/what/which…' after a clause that already asks", () => {
  trims([
    ["What are the two main stages of photosynthesis and where in the chloroplast does each occur?", "What are the two main stages of photosynthesis?"],
    ["Kp = Kc(RT)^Δn. If a reaction produces 3 moles of gas from 1 mole of gas, what is Δn and how does Kp compare to Kc at 298 K?", "Kp = Kc(RT)^Δn. If a reaction produces 3 moles of gas from 1 mole of gas, what is Δn?"],
    ["For the equilibrium Kp = Kc(RT)^Δn, what does Δn represent and what are its units?", "For the equilibrium Kp = Kc(RT)^Δn, what does Δn represent?"],
    ["Predict: if some product is removed from a system at equilibrium, what happens to Q and which direction does the reaction shift?", "Predict: if some product is removed from a system at equilibrium, what happens to Q?"],
    ["If Q < K for a reaction, in which direction does the net reaction proceed and why?", "If Q < K for a reaction, in which direction does the net reaction proceed?"],
    ["Russia mobilized its army in support of Serbia in late July 1914. Who made that decision and on what grounds?", "Russia mobilized its army in support of Serbia in late July 1914. Who made that decision?"],
  ]);
});

test("en: 'Name X and explain Y' keeps the instruction it opened with", () => {
  trims([
    ["Name the enzyme that fixes CO₂ and explain why it is slow.", "Name the enzyme that fixes CO₂."],
    ["What is photolysis, and describe where it happens.", "What is photolysis?"],
  ]);
});

test("en: two question marks keep the first", () => {
  trims([
    ["Adding an inert gas at constant volume to a gas-phase equilibrium — does the system shift? Why?", "Adding an inert gas at constant volume to a gas-phase equilibrium — does the system shift?"],
    ["How did the MAIN framework's long-term causes relate to the short-term decisions of July 1914? Why is it wrong to say MAIN 'caused' the war?", "How did the MAIN framework's long-term causes relate to the short-term decisions of July 1914?"],
  ]);
});

test("en: one ask is left alone — a blank, a comparison, a list, a condition", () => {
  keeps([
    "How does an action spectrum differ from an absorption spectrum?",
    "How does X differ from Y?",
    "Compare the Triple Alliance and the Triple Entente.",
    "What are the three phases of the Calvin cycle?",
    "What is the relationship between Ka, Kb, and Kw for a conjugate acid-base pair?",
    "What does this indicate about the value of K and the equilibrium position?",
    "How did Article 231 of the Treaty of Versailles function both legally and politically?",
    "A catalyst is added to a reaction not yet at equilibrium. How does this affect the time to reach equilibrium and the value of K?",
    "If reaction 1 has K₁ and reaction 2 has K₂, and the two reactions are added to give reaction 3, what is the net equilibrium constant?",
    "Gavrilo Princip shot Archduke Franz Ferdinand in ___, a city Austria-Hungary had annexed in 1908 and whose Serbian population resented Habsburg rule.",
    "The ___ of 1908, in which Austria-Hungary formally absorbed a formerly Ottoman territory, humiliated Russia, and why it mattered is still argued.",
    "What is the difference between what the Treaty says and what historians conclude?",
    "Why does the rate of photosynthesis plateau at high light intensity?",
    "A student says 'Is K constant?' — what should you answer?",
  ]);
});

test("ko: 그리고, and a connective ending before a second ask", () => {
  trims([
    ["전자 흐름의 순서는 PSII → PSI인가, PSI → PSII인가? 그리고 그 이유는 무엇인가?", "전자 흐름의 순서는 PSII → PSI인가, PSI → PSII인가?"],
    ["전자 흐름은 PSII에서 시작하는가 그리고 그 이유는 무엇인가?", "전자 흐름은 PSII에서 시작하는가?"],
    ["캘빈 회로에서 CO₂를 최초로 유기물에 붙이는 효소는 무엇이며, 이 효소가 CO₂를 붙이는 기질은 무엇인가?", "캘빈 회로에서 CO₂를 최초로 유기물에 붙이는 효소는 무엇인가?"],
    ["캘빈 회로가 일어나는 장소는 어디이며, 이 장소에는 어떤 주요 효소가 있는가?", "캘빈 회로가 일어나는 장소는 어디인가?"],
    ["빛의 세기를 계속 높여도 광합성 속도가 더 이상 증가하지 않는 현상을 무엇이라 하고, 그 이유는 무엇인가?", "빛의 세기를 계속 높여도 광합성 속도가 더 이상 증가하지 않는 현상을 무엇이라 하는가?"],
    ["광호흡은 어떤 조건에서 증가하며, 광합성 효율에 어떤 영향을 미치는가?", "광호흡은 어떤 조건에서 증가하는가?"],
    ["엽록소가 주로 흡수하는 빛의 파장 범위는 어느 색이며, 잘 흡수하지 않는 파장은 무엇인가?", "엽록소가 주로 흡수하는 빛의 파장 범위는 어느 색인가?"],
    ["광합성에서 O₂는 물과 CO₂ 중 어느 분자에서 유래하는가? 그 이유는?", "광합성에서 O₂는 물과 CO₂ 중 어느 분자에서 유래하는가?"],
  ]);
});

test("ko: one ask is left alone", () => {
  keeps([
    "PSI만 단독으로 작동할 때 일어나는 광인산화 방식과 그 산물을 설명하시오.",
    "엽록소가 녹색 빛을 흡수하지 않고 반사하는 이유와, 그 결과 잎이 어떤 색으로 보이는지 설명하시오.",
    "광계 II의 반응 중심 색소가 흡수하는 빛의 파장과 그 명칭은 무엇인가?",
    "캘빈 회로에서 G3P의 일부가 포도당 합성에 쓰이고 나머지는 어떤 용도로 쓰이는가?",
    "CAM 식물이 밤에 기공을 열고 낮에 닫는 이유는 무엇인가?",
    "그라나를 둘러싸고 있는 엽록체 내부의 액체 기질을 ___ 라 하며, 여기서 캘빈 회로가 일어난다.",
  ]);
});

test("ja: two ？ and '、また' keep the first ask", () => {
  trims([
    ["光合成で放出される酸素はどこから来るのか？その証拠は何か？", "光合成で放出される酸素はどこから来るのか？"],
    ["カルビン回路でCO₂を固定する酵素は何か、また、その基質は何か？", "カルビン回路でCO₂を固定する酵素は何か？"],
  ]);
  keeps([
    "光化学系IとIIの違いは何か？",
    "チラコイド膜で起こる反応を二つ挙げよ。",
    "可視光の範囲外の光は光合成に使われるか？",
  ]);
});

test("zh: two ？ and '，并且/以及 + 为什么' keep the first ask", () => {
  trims([
    ["光合作用释放的氧气来自哪里？为什么？", "光合作用释放的氧气来自哪里？"],
    ["卡尔文循环中固定CO₂的酶是什么，并且为什么它效率低？", "卡尔文循环中固定CO₂的酶是什么？"],
    ["光反应的产物是什么，以及如何被卡尔文循环利用？", "光反应的产物是什么？"],
  ]);
  keeps([
    "光系统I和光系统II有什么区别？",
    "比较C3植物和C4植物。",
    "光合作用的两个阶段分别是什么？",
  ]);
});

test("es, pt, fr, de, hi, si: two question marks keep the first; one ask stays", () => {
  trims([
    ["¿Qué fue el cheque en blanco? ¿Por qué importó?", "¿Qué fue el cheque en blanco?"],
    ["O que foi o cheque em branco? Por que importou?", "O que foi o cheque em branco?"],
    ["Qu'était le chèque en blanc ? Pourquoi a-t-il compté ?", "Qu'était le chèque en blanc ?"],
    ["Was war der Blankoscheck? Warum war er wichtig?", "Was war der Blankoscheck?"],
    ["प्रकाश संश्लेषण के दो चरण कौन से हैं? वे कहाँ होते हैं?", "प्रकाश संश्लेषण के दो चरण कौन से हैं?"],
    ["ප්‍රභාසංශ්ලේෂණයේ අදියර දෙක මොනවාද? ඒවා සිදුවන්නේ කොහේද?", "ප්‍රභාසංශ්ලේෂණයේ අදියර දෙක මොනවාද?"],
  ]);
  keeps([
    "¿En qué se diferencia la fase luminosa de la fase oscura?",
    "Qual é a diferença entre Kp e Kc?",
    "Comparez la Triple Alliance et la Triple Entente.",
    "Worin unterscheidet sich Kp von Kc?",
    "प्रकाश अभिक्रिया और अंधकार अभिक्रिया में क्या अंतर है?",
    "ප්‍රභාසංශ්ලේෂණයේ අදියර දෙක මොනවාද?",
  ]);
});

test("a first question mark inside a quote, or a lone 'True or false?', is not an ask to trim at", () => {
  keeps([
    "A student asks 'Is K constant?' What should you tell them?",
    "True or false? The Treaty of Versailles blamed Germany alone.",
  ]);
});

test("META cards are dropped, in every locale that has a word for it", () => {
  const meta: [string, string][] = [
    ["What does this card cover?", "Nothing — it should not appear in a valid pack."],
    ["Is the Treaty of Brest-Litovsk in the notes?", "It is out of scope for these notes."],
    ["Why is the Marne missing?", "It is not covered in the notes."],
    ["¿Qué cubre esta tarjeta?", "Nada."],
    ["O que cobre este cartão?", "Nada."],
    ["Que couvre cette fiche ?", "Rien."],
    ["Was deckt diese Lernkarte ab?", "Nichts, sie sollte nicht erscheinen."],
    ["यह कार्ड किस बारे में है?", "कुछ नहीं।"],
    ["මෙම කාඩ්පත කුමක් ගැනද?", "කිසිවක් නැත."],
    ["이 카드는 무엇을 다루는가?", "노트에서 다루지 않는 내용이다."],
    ["このカードは何を扱うか？", "ノートには含まれていない。"],
    ["这张卡讲什么？", "笔记中没有涉及。"],
  ];
  for (const [question, answer] of meta) {
    assert.equal(isMetaCard({ question, answer }), true, question);
    assert.equal(repairCard({ question, answer }), null, question);
  }
});

test("subject words that look like META are not dropped", () => {
  const study: [string, string][] = [
    ["Why does Newtonian mechanics fail near light speed?", "Relativistic speeds are outside the scope of Newtonian mechanics."],
    ["Sur cette carte, quel pays borde la Serbie ?", "L'Autriche-Hongrie."],
    ["Was zeigt diese Karte?", "Die Bündnisse von 1914."],
    ["可視光の範囲外の光は何か？", "紫外線と赤外線。"],
    ["엽록소 a와 엽록소 b의 차이점은 무엇인가?", "흡수 파장 범위가 약간 다르다."],
    ["What wild card did Italy play in 1915?", "It joined the Entente after the Treaty of London."],
  ];
  for (const [question, answer] of study) assert.equal(isMetaCard({ question, answer }), false, question);
});

test("the answer is never touched, and an untouched card comes back as itself", () => {
  const card = { question: "What was the Black Hand, and what was its aim?", answer: "A Serbian secret society, and it aimed to unite South Slavs." };
  const out = repairCard(card);
  assert.deepEqual(out, { question: "What was the Black Hand?", answer: card.answer });
  const plain = { question: "What was the Black Hand?", answer: "A Serbian secret society." };
  assert.equal(repairCard(plain), plain);
});

test("repairCards keeps order and drops only META", () => {
  const cards = [
    { question: "What is RuBisCO, and why is it slow?", answer: "The CO₂-fixing enzyme." },
    { question: "What does this card cover?", answer: "It should not appear." },
    { question: "How does C4 differ from C3?", answer: "C4 concentrates CO₂." },
  ];
  assert.deepEqual(repairCards(cards), [
    { question: "What is RuBisCO?", answer: "The CO₂-fixing enzyme." },
    { question: "How does C4 differ from C3?", answer: "C4 concentrates CO₂." },
  ]);
});

/** Stream `chunks` through the repair and read what went out the way the screens read it. */
function stream(chunks: string[], cutOff = false) {
  const lines: string[] = [];
  const r = createCardRepairStream((line) => lines.push(line));
  for (const c of chunks) r.push(c);
  r.flush({ cutOff });
  const items: unknown[] = [];
  const read = createJsonObjectStream((o) => items.push(o));
  read.push(lines.join(""));
  read.flush();
  return { r, lines, items };
}

test("the stream sends every item as one JSON line, cards repaired, META gone", () => {
  const raw = [
    '{"t":"title","title":"WWI"}\n{"t":"step","step":1,"heading":"H","content":"C"}\n',
    '{"t":"card","question":"What was the Black Hand, and what was its aim?","answer":"A secret society."}\n{"t":"ca',
    'rd","question":"What does this card test?","answer":"It should not appear in a valid pack."}\n',
    'Some prose the model added.\n{"t":"concept","term":"Entente","definition":"An understanding."}\n',
  ];
  const { r, lines, items } = stream(raw);
  assert.ok(lines.every((l) => l.endsWith("\n") && !l.slice(0, -1).includes("\n")));
  assert.deepEqual(items, [
    { t: "title", title: "WWI" },
    { t: "step", step: 1, heading: "H", content: "C" },
    { t: "card", question: "What was the Black Hand?", answer: "A secret society." },
    { t: "concept", term: "Entente", definition: "An understanding." },
  ]);
  assert.equal(r.trimmed, 1);
  assert.equal(r.dropped, 1);
  assert.equal(r.kept, true);
});

test("a card goes out as soon as its closing brace arrives, not at the end", () => {
  const lines: string[] = [];
  const r = createCardRepairStream((line) => lines.push(line));
  r.push('{"t":"card","question":"Why?","answer":"Because."');
  assert.equal(lines.length, 0);
  r.push("}\n");
  assert.equal(lines.length, 1);
});

test("a pack whose only card was META is not kept, so the route refunds it", () => {
  const { r } = stream(['{"t":"title","title":"X"}\n{"t":"card","question":"Is this card valid?","answer":"No."}\n']);
  assert.equal(r.kept, false);
  assert.equal(r.dropped, 1);
});

test("an emit that throws reaches the caller, which is how the route learns its reader left", () => {
  const r = createCardRepairStream(() => {
    throw new Error("gone");
  });
  assert.throws(() => r.push('{"t":"title","title":"X"}\n'), /gone/);
});

test("every locale's sample pack passes through the repair unchanged", async () => {
  for (const locale of LOCALES) {
    const pack = await demoPack(locale);
    for (const card of pack.flashcards) assert.equal(repairCard(card), card, `${locale}: ${card.question}`);
  }
});
