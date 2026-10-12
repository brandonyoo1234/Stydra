/**
 * "Great question!" in front of an answer and "I hope this helps!" behind it.
 *
 * Every prompt asks the model for neither, and a prompt is a request. When it
 * was not honoured, nothing in code took them off: the tutor bubble opened on
 * "Great question!" and the quiz's explanation signed off like a chatbot.
 * lib/prose-chatter.ts cuts a sentence from two short closed lists, and only
 * when it is the whole sentence and something else is left.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { articleBlocks } from "../lib/article-blocks";
import { plainProse } from "../lib/model-json";
import { proseLinesOf } from "../lib/model-prose";
import { withoutChatter } from "../lib/prose-chatter";
import { replyLines } from "../lib/reply-lines";
import { solveHintText } from "../lib/solve-hint-text";
import { plainPlan } from "../lib/study-plan-text";

const texts = (reply: string) => replyLines(reply).map((line) => (line.kind === "space" ? "" : line.text));

test("the quiz's explanation, a grade and the voice tutor lose the opener and the sign-off", () => {
  assert.equal(plainProse("Great question! X is right because Y. I hope this helps!"), "X is right because Y.");
  assert.equal(plainProse("**Great question!** X is right because Y.\n\nLet me know if you want more examples."), "X is right because Y.");
});

test("the tutor and /solve lose them too, markdown and all", () => {
  assert.deepEqual(texts("Great question! X is right because Y. I hope this helps!"), ["X is right because Y."]);
  assert.deepEqual(texts("**Great question!**\n\nX is right because Y.\n\nHappy studying!"), ["X is right because Y."]);
  assert.equal(solveHintText("Sure! Start by isolating x.\n\nLet me know if you get stuck."), "Start by isolating x.");
});

test("a reply that is only an opener or only a sign-off is the answer, and stays", () => {
  for (const whole of ["Great question!", "Sure.", "Of course!", "I hope this helps!", "Great question! I hope this helps!", "¡Claro!", "물론이죠!"]) {
    assert.equal(withoutChatter(whole), whole);
  }
  assert.equal(plainProse("Great question!"), "Great question!");
  assert.deepEqual(texts("Great question!"), ["Great question!"]);
});

test("a sentence that only begins like an opener is a sentence", () => {
  for (const kept of [
    "Sure enough, the enzyme binds its substrate.",
    "Of course the cell needs ATP.",
    "Certainly not. The reaction is endothermic.",
    "Sure, hexokinase adds a phosphate.",
    "Absolutely zero is 0 K. Nothing is colder.",
    "Good try. The sign is wrong.",
    "Good try! The sign is wrong.",
    "Actually, the answer is B. It has two bonds.",
    "I think the answer is B. It has two bonds.",
    "Great question for an exam. Here is how to answer it.",
    "Sure... the enzyme binds. Then it lets go.",
    "Claro que el ATP importa. Sin él no hay contracción.",
    "Natürlich vorkommende Isotope sind stabil. Das hier nicht.",
  ]) {
    assert.equal(withoutChatter(kept), kept);
    assert.equal(plainProse(kept), kept);
    assert.deepEqual(texts(kept), [kept]);
  }
});

test("a sentence that only ends like a sign-off is a sentence", () => {
  for (const kept of [
    "The rule is F = ma. I hope this helps you see why mass matters.",
    "The rule is F = ma, and I hope this helps!",
    "Mass matters. Tell your teacher and let me know if it worked.",
    "It is B. Happy studying students learn more.",
    "The steps are two.\n- Let me know if you want more.",
  ]) {
    assert.equal(withoutChatter(kept), kept);
  }
});

test("more than one opener and more than one sign-off all go", () => {
  assert.equal(
    withoutChatter("Sure! Great question. X is right because Y. I hope this helps! Let me know if you have any questions."),
    "X is right because Y.",
  );
  assert.equal(withoutChatter("That's a great question!\n\nX is right.\n\nHope that helps!\n"), "X is right.");
  assert.equal(withoutChatter("What an excellent question! X is right."), "X is right.");
});

test("the other nine languages have their own forms", () => {
  const pairs: [string, string][] = [
    // es
    ["¡Buena pregunta! La hexoquinasa atrapa la glucosa. ¡Espero que esto te ayude!", "La hexoquinasa atrapa la glucosa."],
    ["¡Claro que sí! La hexoquinasa atrapa la glucosa. Avísame si tienes más dudas.", "La hexoquinasa atrapa la glucosa."],
    ["Por supuesto. La hexoquinasa atrapa la glucosa.", "La hexoquinasa atrapa la glucosa."],
    // fr
    ["Bonne question ! L'hexokinase piège le glucose. J'espère que cela vous aide !", "L'hexokinase piège le glucose."],
    ["Bien sûr ! L'hexokinase piège le glucose. N'hésite pas à poser d'autres questions.", "L'hexokinase piège le glucose."],
    // pt
    ["Ótima pergunta! A hexoquinase prende a glicose. Espero ter ajudado!", "A hexoquinase prende a glicose."],
    ["Com certeza! A hexoquinase prende a glicose. Bons estudos!", "A hexoquinase prende a glicose."],
    // de
    ["Gute Frage! Hexokinase hält Glukose fest. Ich hoffe, das hilft dir weiter!", "Hexokinase hält Glukose fest."],
    ["Natürlich! Hexokinase hält Glukose fest. Viel Erfolg beim Lernen!", "Hexokinase hält Glukose fest."],
    // hi
    ["बहुत अच्छा सवाल! हेक्सोकाइनेज ग्लूकोज को रोकता है। उम्मीद है कि इससे आपको मदद मिलेगी।", "हेक्सोकाइनेज ग्लूकोज को रोकता है।"],
    ["बिल्कुल! हेक्सोकाइनेज ग्लूकोज को रोकता है।", "हेक्सोकाइनेज ग्लूकोज को रोकता है।"],
    // zh
    ["好问题！己糖激酶把葡萄糖留在细胞里。希望这对你有帮助！", "己糖激酶把葡萄糖留在细胞里。"],
    ["当然可以。己糖激酶把葡萄糖留在细胞里。祝你学习顺利！", "己糖激酶把葡萄糖留在细胞里。"],
    // ja
    ["いい質問ですね！ヘキソキナーゼはグルコースを細胞に閉じ込めます。お役に立てれば幸いです。", "ヘキソキナーゼはグルコースを細胞に閉じ込めます。"],
    ["もちろんです。ヘキソキナーゼはグルコースを細胞に閉じ込めます。勉強頑張ってください！", "ヘキソキナーゼはグルコースを細胞に閉じ込めます。"],
    // ko
    ["좋은 질문이에요! 헥소키나아제는 포도당을 세포 안에 가둡니다. 도움이 되었기를 바랍니다!", "헥소키나아제는 포도당을 세포 안에 가둡니다."],
    ["물론이죠! 헥소키나아제는 포도당을 세포 안에 가둡니다. 도움이 됐으면 좋겠어요.", "헥소키나아제는 포도당을 세포 안에 가둡니다."],
    // si
    ["හොඳ ප්‍රශ්නයක්! හෙක්සොකයිනේස් ග්ලූකෝස් සෛලය තුළ රඳවා ගනී.", "හෙක්සොකයිනේස් ග්ලූකෝස් සෛලය තුළ රඳවා ගනී."],
    ["අනිවාර්යයෙන්ම! හෙක්සොකයිනේස් ග්ලූකෝස් සෛලය තුළ රඳවා ගනී.", "හෙක්සොකයිනේස් ග්ලූකෝස් සෛලය තුළ රඳවා ගනී."],
  ];
  for (const [sent, read] of pairs) {
    assert.equal(withoutChatter(sent), read);
    assert.equal(plainProse(sent), read);
    assert.deepEqual(texts(sent), [read]);
  }
});

test("a reply drawn while it streams shows its opener once and never again", () => {
  const whole = "Great question! Hexokinase traps glucose — it adds a phosphate. I hope this helps you. Let me know if you want more.";
  // 1 while the drawn reply opens on the opener, 0 once it does not.
  const shown: number[] = [];
  let signOffCut = 0;
  let last = "";
  for (let end = 1; end <= whole.length; end++) {
    const drawn = texts(whole.slice(0, end)).join("\n");
    const opens = "Great question!".startsWith(drawn.slice(0, 15)) || drawn.startsWith("Great question!") ? 1 : 0;
    if (shown[shown.length - 1] !== opens) shown.push(opens);
    assert.ok(!drawn.includes("—"), `a dash was drawn at ${end}: ${drawn}`);
    if (drawn.length < last.length - 1) signOffCut++;
    last = drawn;
  }
  assert.deepEqual(shown, [1, 0]);
  // The opener leaving and the sign-off leaving: the only two times the text gets shorter.
  assert.equal(signOffCut, 2);
  assert.equal(last, "Hexokinase traps glucose, it adds a phosphate. I hope this helps you.");
});

test("a card, a summary, a deep dive and a study plan are not read for chatter", () => {
  const text = "Sure! The cell needs ATP. I hope this helps!";
  assert.deepEqual(proseLinesOf(text), [text]);
  assert.deepEqual(articleBlocks(text), [{ kind: "paragraph", text }]);
  assert.equal(plainPlan(text), text);
});

test("a long reply is read once", () => {
  const long = "Great question! " + "The cell needs ATP. ".repeat(5000) + "I hope this helps!";
  const from = performance.now();
  const out = withoutChatter(long);
  const ms = performance.now() - from;
  assert.ok(out.startsWith("The cell") && out.endsWith("needs ATP."));
  assert.ok(ms < 250, `${Math.round(ms)} ms`);
  const noEnd = "a ".repeat(50_000);
  const from2 = performance.now();
  assert.equal(withoutChatter(noEnd), noEnd);
  assert.ok(performance.now() - from2 < 250);
});
