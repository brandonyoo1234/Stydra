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

/**
 * Real study cards that say "this card", "out of scope", "this pack" or
 * "should not appear" about their subject. Every one of these was deleted
 * before the student saw it while the filter matched the noun alone.
 */
const MUST_KEEP: [string, string, string][] = [
  ["en this card, answer", "What does a network interface card do?", "This card connects a computer to a network and holds its MAC address."],
  ["en this card, question", "Why does this card need a PCIe x16 slot?", "A graphics card needs the bandwidth of sixteen lanes."],
  ["en this card game", "In this card game, what is a trick?", "One round in which each player plays a card."],
  ["en this flashcard", "What is this flashcard memory format called?", "CompactFlash."],
  ["en out of scope, answer", "What happens to a change request the sponsor rejects?", "It is marked out of scope and logged in the change register."],
  ["en out of scope, question", "What does 'out of scope' mean in a project charter?", "Work the project will not deliver."],
  ["en should not appear", "What does a clear filtrate tell you?", "The precipitate is gone: cloudiness should not appear when more reagent is added."],
  ["en should not be in the deck", "Which cards are removed before a game of bridge?", "The jokers should not be in the deck."],
  ["en should not be included in this pack, answer", "What do you do with a swollen cell?", "A swollen cell should not be included in this pack."],
  ["en should not be included in this pack, question", "Which item should not be included in this pack?", "A tourniquet."],
  ["en should not be included, plural", "What stays out of a dry bag?", "Wet items should not be included in this pack."],
  ["en should not be in this pack", "Why is a dented cell set aside?", "A dented cell should not be in this pack: it can short the others."],
  ["en should not appear in this pack", "What does corrosion on a terminal mean?", "Corrosion should not appear in this pack before 500 cycles."],
  ["en should not appear on this flashcard", "What is wrong with a CompactFlash card that shows bad sectors?", "Bad sectors should not appear on this flashcard when it is new."],
  ["en the study pack", "What is left out of a submission to the ethics board?", "Opinion should not be included in the study pack sent to the ethics board."],
  ["en your study pack", "What may you carry into the exam hall?", "Liquids should not be in your study pack."],
  ["en the flashcard deck", "What does the examiner say about notes?", "Worked answers should not appear in the flashcard deck you bring."],
  ["en valid pack", "When may a work package start under PRINCE2?", "Only as part of a valid pack of approved work, and this valid pack is signed by the board."],
  ["en self question, real answer", "What does this card cover?", "Emergency treatment in any EU state, at the local rate."],
  ["en self question with its subject", "Is this card valid? 4539 1488 0343 6467", "No."],
  ["en empty answer, real question", "What does a noble gas react with at room temperature?", "Nothing."],
  ["es esta tarjeta", "¿Qué interés cobra esta tarjeta de crédito?", "El 24 % anual sobre el saldo pendiente."],
  ["pt este cartão, question", "O que acontece se este cartão de crédito não for pago?", "Cobram-se juros sobre o saldo."],
  ["pt este cartão, answer", "O que é um cartão de débito?", "Este cartão retira o dinheiro diretamente da conta."],
  ["pt fora do escopo", "O que é o desvio de escopo?", "Trabalho fora do escopo aprovado que entra sem controlo."],
  ["fr cette fiche", "À quoi sert cette fiche de paie ?", "À prouver le salaire versé et les cotisations retenues."],
  ["fr ne devrait pas apparaître", "Que montre un filtrat limpide ?", "Un précipité ne devrait pas apparaître si la solution est insaturée."],
  ["de sollte nicht erscheinen", "Was zeigt ein klares Filtrat?", "Ein Niederschlag sollte nicht erscheinen, wenn die Lösung ungesättigt ist."],
  ["hi यह कार्ड, answer", "डेबिट कार्ड क्या है?", "यह कार्ड सीधे बैंक खाते से पैसा काटता है।"],
  ["hi इस कार्ड, question", "इस कार्ड पर ब्याज कब लगता है?", "जब बकाया समय पर नहीं चुकाया जाता।"],
  ["si මෙම කාඩ්පත", "මෙම කාඩ්පත භාවිතා කරන්නේ කුමකටද?", "බැංකු ගිණුමෙන් මුදල් ගෙවීමට."],
  ["ko 이 카드, answer", "신용카드의 연회비란 무엇인가?", "이 카드를 쓰는 대가로 해마다 내는 돈이다."],
  ["ko 이 카드, question", "이 카드의 한도는 누가 정하는가?", "카드사가 소득과 신용도를 보고 정한다."],
  ["ko 이 카드뮴", "이 카드뮴 화합물의 색은 무엇인가?", "황화 카드뮴은 노란색이다."],
  ["ko 이 팩토리", "이 팩토리 패턴은 어떤 문제를 푸는가?", "객체 생성을 한곳에 모은다."],
  ["ja このカード, question", "このカードの暗証番号は何桁か？", "4桁。"],
  ["ja このカード, answer", "ICカードとは何か？", "このカードは集積回路を内蔵している。"],
  ["ja このパック", "このパックに入っている気体は何か？", "窒素。"],
  ["zh 这张卡, question", "这张卡的信用额度由什么决定？", "由发卡行根据收入和信用记录决定。"],
  ["zh 这张卡, answer", "什么是借记卡？", "这张卡直接从银行账户扣款。"],
  ["zh 此卡片 / 本卡片", "此卡片上的芯片有什么作用？", "本卡片的芯片存储加密密钥。"],
];

for (const [name, question, answer] of MUST_KEEP) {
  test(`a real card is kept: ${name}`, () => {
    const card = { question, answer };
    assert.equal(isMetaCard(card), false);
    assert.equal(repairCard(card), card);
  });
}

test("a pack of real cards about cards, scope and packs comes back whole", () => {
  const cards = MUST_KEEP.map(([, question, answer]) => ({ question, answer }));
  assert.equal(repairCards(cards).length, cards.length);
});

/**
 * Real exam cards that use the words a META card uses of the pack — "not
 * mentioned in the notes", "the notes do not include", "outside the scope
 * of", 자료에 없는, 資料に含まれない, 资料中没有提到 — about their subject.
 * The first fifteen are the auditor's probe: all fifteen were deleted while
 * the filter read those words anywhere in a question or an answer. The rest
 * hold each narrowing from the side the fifteen leave open.
 */
const NOTES_ARE_THE_SUBJECT: [string, string, string][] = [
  ["music, the notes do not include", "Why is C major the easiest key to read?", "The notes do not include any sharps or flats."],
  ["history, not mentioned in the source", "What is a limitation of Source B on the 1932 famine?", "Grain requisition quotas are not mentioned in the source."],
  ["audit, the notes did not mention", "Which disclosure was missing from the 2008 Lehman 10-Q?", "The notes did not mention Repo 105 transactions."],
  ["banknotes, the notes did not include", "Why were the 1923 Reichsbank notes redenominated?", "The notes did not include enough zeros to keep up with prices."],
  ["materials, not included in the material", "Which cost is excluded from a composite's fibre volume fraction?", "Voids are not included in the material."],
  ["audit, not mentioned in the notes, question", "What does an auditor do if a contingent liability is not mentioned in the notes?", "Qualify the opinion."],
  ["promissory notes, the notes do not say", "Promissory notes: when is interest not payable?", "When the notes do not say a rate, none is implied before maturity."],
  ["music, these notes do not include", "In a pentatonic scale, which degrees are missing?", "These notes do not include the 4th and 7th."],
  ["ko 자료에 없는, question", "주어진 자료에 없는 정보를 근거로 판단하는 오류는?", "성급한 일반화"],
  ["ko 자료에 포함되지 않은, question", "표본 자료에 포함되지 않은 값을 추정하는 방법은?", "외삽법"],
  ["ja 資料に含まれない, question", "資料に含まれない費目はどれか", "減価償却費"],
  ["zh 资料中没有提到, question", "史料解读：资料中没有提到的改革措施是什么？", "均田制"],
  ["de diese Lernkarte, Leitner", "Was ist der Leitner-Kasten?", "Ein System, bei dem diese Lernkarte nach jeder richtigen Antwort ein Fach weiterwandert."],
  ["logic, outside the scope of the material claim", "What makes an ad hominem argument fallacious?", "The attack is outside the scope of the material claim."],
  ["accounting, beyond the scope of the notes payable", "Which liability is beyond the scope of the notes payable account?", "Accrued wages"],
  // The statement opens the answer, but a subject sits where "it" would.
  ["subject opens the answer", "What is missing from the chord chart?", "Passing tones are not included in the notes."],
  ["the notes do not mention + a subject", "What did the examiner criticise in the 2019 accounts?", "The notes do not mention the going-concern doubt."],
  ["the notes do not include this + a noun", "Why can a natural trumpet not play a written F?", "The notes do not include this pitch: it falls between two harmonics."],
  // The question has made the notes its subject.
  ["question names the notes", "Why is the Repo 105 liability missing from the notes?", "It is not included in the notes because Lehman booked it as a sale."],
  ["question names the source", "Why can Source C not date the fire?", "It is not mentioned in the source material."],
  ["question names the notes, they do not say", "What do the notes to the accounts say about the lease?", "The notes do not say."],
  // A long answer went on to say something.
  ["long answer", "What stopped the German advance in 1914?", "Not covered in the notes above, but in short: the Marne, where the French and British counter-attacked in September and ended the hope of a quick win."],
  // Bookkeeping.
  ["notes payable, answer", "Where does accrued bond interest sit before it is capitalised?", "It is not included in the notes payable balance."],
  ["notes to the accounts, answer", "Where is an operating lease commitment shown?", "Not covered in the notes to the cash-flow statement; it is in the lease note."],
  ["out of scope for the notes payable", "Does the covenant test count trade creditors?", "Out of scope for the notes payable covenant."],
  // The scope of a thing that is not this pack.
  ["beyond the scope of the notes", "Why can a reader not judge going concern from the footnotes alone?", "It is beyond the scope of the notes."],
  ["outside the scope of the source", "Why does Source A say nothing of the peasantry?", "It is outside the scope of the source."],
  ["scope, in the question", "Which topics fall outside the scope of these notes on Basel III?", "Operational risk and liquidity."],
  ["scope, after a subject", "What is scope creep?", "Work that is out of scope for the deck of approved change requests."],
  ["scope, opening a question", "Outside the scope of this deck, which cards does a tarot reader set aside?", "The minor arcana."],
  // A source and a material are subjects even behind "it".
  ["it is not mentioned in the source", "Why can historians not date the fire of 1666 to the hour?", "It is not mentioned in the source."],
  ["it is not included in the material", "Why is porosity left out of a fibre volume fraction?", "It is not included in the material."],
  ["pt fora do escopo do material, opening the answer", "Por que a fluência não aparece no ensaio de tração?", "Está fora do escopo do material ensaiado."],
  ["de sie sollte nicht erscheinen, a real answer", "Was gilt für eine Fehlermeldung nach dem Fix?", "Sie sollte nicht erscheinen."],
  // es / pt / de
  ["es fuera del alcance, question", "¿Qué queda fuera del alcance de las notas de crédito?", "Las devoluciones en efectivo."],
  ["es fuera del alcance, after a subject", "¿Qué límite tiene un pagaré?", "El aval queda fuera del alcance de las notas."],
  ["pt fora do escopo do material", "O que limita um ensaio de tração?", "A fadiga está fora do escopo do material ensaiado."],
  ["pt fora do escopo das notas, question", "O que está fora do escopo das notas explicativas?", "As projeções de resultados."],
  ["de diese Lernkarte, question", "Wohin wandert diese Lernkarte nach einer falschen Antwort?", "Zurück ins erste Fach."],
  ["de diese Lernkarte, a real nothing", "Was kostet diese Lernkarte im Leitner-Kasten?", "Nichts."],
  // ko / ja / zh, in the answer
  ["ko 자료에 없는, answer", "성급한 일반화의 오류란 무엇인가?", "자료에 없는 정보를 근거로 판단하는 오류"],
  ["ko 자료에 포함되지 않은, answer", "외삽법이란 무엇인가?", "자료에 포함되지 않은 값을 추정하는 방법"],
  ["ko 자료를 묻는 문제", "이 자료에서 2020년 수치를 읽을 수 없는 이유는?", "자료에 없다."],
  ["ko 자료 범위를 벗어난, question", "자료 범위를 벗어난 값을 예측하는 것을 무엇이라 하는가?", "외삽"],
  ["ko 자료 범위를 벗어난, answer", "외삽이란 무엇인가?", "자료 범위를 벗어난 구간의 값을 추정하는 것"],
  ["ko 학습 범위를 벗어난", "분포 밖 입력이란 무엇인가?", "학습 범위를 벗어난 입력"],
  ["ja 資料に含まれていない, answer", "簿外資産とは何か？", "資料に含まれていない資産"],
  ["ja 資料を問う", "この資料から1930年の人口が読み取れないのはなぜか？", "資料には記載されていない。"],
  ["zh 资料中没有提到, answer", "这道史料题问的是什么？", "资料中没有提到的改革措施"],
  ["zh 超出资料范围, answer", "什么是外推？", "超出资料范围的推断"],
  ["zh 超出资料的范围, question", "超出资料的范围作出的推断叫什么？", "外推"],
  // Words the list never had before the narrowing: these cards were kept then and are kept now.
  ["a joker, it is not included in the deck", "Why is the probability of drawing a joker 0?", "It is not included in the deck."],
  ["a joker, not included in the deck", "What is P(joker) from a standard 52-card draw?", "Not included in the deck."],
  ["a discard, out of scope for these cards", "Why are jokers ignored?", "Out of scope for these cards."],
  ["ja 記載されていません, polite", "この史料の限界は何か？", "資料には記載されていません。"],
  ["zh 未提及", "为什么无法判断？", "资料中未提及"],
  ["zh 超出了资料范围", "什么是X？", "超出了资料范围"],
  ["de diese Karteikarte", "Was passiert mit einer aussortierten Karte?", "Diese Karteikarte sollte nicht erscheinen."],
  ["de diese Karteikarte, question and refusal", "Was deckt diese Karteikarte ab?", "Sie sollte nicht erscheinen."],
];

for (const [name, question, answer] of NOTES_ARE_THE_SUBJECT) {
  test(`a real card about notes, a source or 자료 is kept: ${name}`, () => {
    const card = { question, answer };
    assert.equal(isMetaCard(card), false);
    assert.equal(repairCard(card), card);
  });
}

test("the auditor's fifteen exam cards come back as fifteen", () => {
  const cards = NOTES_ARE_THE_SUBJECT.slice(0, 15).map(([, question, answer]) => ({ question, answer }));
  assert.equal(repairCards(cards).length, 15);
});

test("an answer that is the pack saying it has nothing on this is still dropped", () => {
  const meta: [string, string][] = [
    ["Why is the Marne missing?", "Not covered in the notes."],
    ["What was the Zimmermann telegram?", "This topic is not covered in the notes."],
    ["What was the Zimmermann telegram?", "It's not mentioned in your notes."],
    ["Who led the Arab Revolt?", "That is not discussed in the source material."],
    ["Who led the Arab Revolt?", "The notes do not cover this topic."],
    ["Who led the Arab Revolt?", "The notes don’t mention this."],
    ["Who led the Arab Revolt?", "Your notes do not say."],
    ["When did Italy join?", "It is beyond the scope of these notes."],
    ["When did Italy join?", "Outside the scope of this pack."],
    ["When did Italy join?", "Out-of-scope for this deck."],
    ["¿Cuándo entró Italia?", "Eso está fuera del alcance de las notas."],
    ["Quando entrou a Itália?", "Fora do escopo deste pacote."],
    ["Quando entrou a Itália?", "Isso está fora do escopo das suas anotações."],
    ["Wann trat Italien ein?", "Diese Lernkarte sollte nicht erscheinen."],
    ["Was deckt diese Lernkarte ab?", "Sie sollte nicht erscheinen."],
    ["이탈리아는 언제 참전했는가?", "노트에 없는 내용입니다."],
    ["이탈리아는 언제 참전했는가?", "자료에 없음."],
    ["이탈리아는 언제 참전했는가?", "이 내용은 필기에서 언급되지 않았다."],
    ["이탈리아는 언제 참전했는가?", "노트 범위를 벗어난 내용이다."],
    ["イタリアはいつ参戦したか？", "資料には記載されていない。"],
    ["イタリアはいつ参戦したか？", "この内容はノートでは扱われていない。"],
    ["意大利何时参战？", "资料中未提到。"],
    ["意大利何时参战？", "该内容超出笔记的范围。"],
  ];
  for (const [question, answer] of meta) {
    assert.equal(isMetaCard({ question, answer }), true, `${question} / ${answer}`);
    assert.equal(repairCard({ question, answer }), null, `${question} / ${answer}`);
  }
});

test("a card that says of itself that it does not belong is still dropped", () => {
  const meta: [string, string][] = [
    ["What does 'desirable difficulty' suggest about studying WWI?", "This card is out of scope — it is about study technique, not the topic."],
    ["What is the capital of Serbia?", "This flashcard should not appear."],
    ["Placeholder", "This card is a placeholder."],
    ["Who signed it?", "This card cannot be answered from the notes."],
    ["What is the Schlieffen Plan's weakness?", "Out of scope for the notes."],
    ["O Plano Schlieffen está nas notas?", "Está fora do escopo das notas."],
    ["What is this flashcard about?", "Nothing."],
    ["Is this card needed?", "No"],
    ["What does this card cover?", "N/A"],
    ["De quoi parle cette fiche ?", "Rien."],
    ["这张卡考什么？", "没有。"],
    ["このカードは何を扱うか？", "なし。"],
    ["이 카드는 무엇을 다루는가?", "없음."],
  ];
  for (const [question, answer] of meta) assert.equal(repairCard({ question, answer }), null, `${question} / ${answer}`);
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
