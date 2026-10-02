/**
 * One question per card, on the way out of the generator.
 *
 * A flashcard is rated once. "What was the blank cheque, and why did it
 * matter?" asks two things, and a student who knows the first half and not the
 * second has no honest rating to give it: "Good" overstates what they know,
 * "Again" throws away what they do. Across the 11 packs of the w32 A arm, 34 of
 * 284 cards did that by regex count and 45 by a reviewer's blind read. Asking
 * the model not to (a guidance line, four stream orders) moved the count in
 * every direction but down far enough, so the fix is here, deterministic,
 * applied to each card after the model wrote it.
 *
 * **Trim, never split.** The first ask stays as the question and the answer is
 * left exactly as the model wrote it. A fuller answer on the back of a card is
 * fine — it reads as context — while a second question on the front is the
 * defect. Splitting would need an answer for each half, and this file has no
 * way to write one that is right.
 *
 * **Drop the META card.** Now and then the model writes a card about the pack
 * rather than the subject — its answer says the card "should not appear", or
 * that the topic is "out of scope" of the notes. That is not something to
 * study, and it is dropped whole.
 *
 * Deliberately narrow: every pattern below came from a two-part card a
 * reviewer found in the development packs, and each has a leave-alone case
 * beside it in tests/card-repair.test.ts. A question this file does not
 * recognise is passed through untouched — a missed trim costs one awkward
 * card, a wrong trim costs a card whose question no longer matches its answer.
 *
 * The route runs every card through `createCardRepairStream` before the
 * student's screen sees it and before anything saves it, so the streamed pack
 * and the saved pack are the same cards by construction.
 */
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { coerceCard, type Flashcard } from "@/lib/pack-shape";
import { isKeptItem } from "@/lib/pack-stream";

/** A blank to fill in is one ask, however many clauses surround it. */
const BLANK = /_{2,}|＿{2,}/;

/** A question mark that ends an ask: not one quoted or bracketed inside it. */
const ASK_END = /[?？](?![\s]*['"’”」』)）])/g;

function words(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/** Enough of a question to stand on its own: three words, or six CJK/Hangul characters. */
function substantial(head: string): boolean {
  const bare = head.replace(/[\s?？¿.,:;!'"’”「」]/g, "");
  if (/^(true or false|t\/f)\b/i.test(head.trim())) return false;
  return words(head) >= 3 || bare.length >= 6;
}

/** Two question marks: the first ask, through its mark. */
function trimAtFirstMark(q: string): string | null {
  const marks = [...q.matchAll(ASK_END)].map((m) => m.index ?? 0);
  if (marks.length < 2) return null;
  const head = q.slice(0, marks[0] + 1).trim();
  return substantial(head) ? head : null;
}

// ---------------------------------------------------------------------------
// English

/**
 * What starts an ask. Checked against each comma-separated clause of the
 * head's last sentence, because a question often opens on its condition:
 * "If Q < K for a reaction, in which direction does it proceed and why?"
 */
const EN_ASK =
  /^(?:what|which|who|whom|whose|why|how|where|in which|in what|on what|at what|by what|to what|from what|under what|for what|according to|when\s+(?:did|does|do|is|are|was|were|will|would|can|could|should|has|have|had)|is|are|was|were|do|does|did|can|could|would|will|should|has|have|had|name|state|identify|list|give|define|describe|explain)\b/i;

/** "between X and what Y…" and "both X and how…" are one ask with a list in it. */
const EN_ONE_ASK_LIST = /\b(?:between|both)\b/i;

function isEnglishAsk(head: string): boolean {
  const sentence = head.split(/(?<=[.:!?])\s+/).pop() ?? head;
  return sentence
    .split(",")
    .some((clause) => EN_ASK.test(clause.trim().replace(/^['"“‘(]+/, "")));
}

/**
 * A statement-shaped ask with its question word in place: "…triggered a naval
 * race with which country, and why…?", "…shifts the equilibrium in which
 * direction, and why?". Only read before ", and …", where the comma closes it.
 */
function hasWhInPlace(head: string): boolean {
  const sentence = head.split(/(?<=[.:!?])\s+/).pop() ?? head;
  const clause = sentence.split(",").pop() ?? sentence;
  return /\s(?:which|what|whom)\s+\p{L}/iu.test(clause);
}

/** "Name X", "State Y": an instruction, which ends on a full stop. */
const EN_IMPERATIVE = /^(?:name|state|identify|list|give|define|describe|explain)\b/i;

function endEnglish(head: string): string {
  let h = head.replace(/[\s,;:]+$/, "");
  if (/[?.!]$/.test(h)) return h;
  const sentence = h.split(/(?<=[.:!?])\s+/).pop() ?? h;
  h += EN_IMPERATIVE.test(sentence.trim()) ? "." : "?";
  return h;
}

/**
 * A list of further asks left on the head once its "and …" is gone —
 * "Who shot Franz Ferdinand, where, and on what date?" keeps "Who shot Franz
 * Ferdinand". Only wh-led segments go; a list of nouns stays.
 */
const EN_WH_SEGMENT =
  /,\s*(?:(?:in|on|at|by|from|to|for|with|under)\s+)?(?:what|which|where|when|who|whom|why|how)\b[^,]*$/i;

function stripWhSegments(head: string): string {
  let h = head;
  for (let i = 0; i < 4 && EN_WH_SEGMENT.test(h); i++) {
    const cut = h.replace(EN_WH_SEGMENT, "");
    if (!isEnglishAsk(cut)) break;
    h = cut;
  }
  return h;
}

const PREP = "(?:(?:in|on|at|by|from|to|for|with|under)\\s+)?";
const WH = "(?:why|how|what|which|where|when|who|whom)";
const AUX = "(?:did|does|do|is|are|was|were|can|could|would|will|has|have|had|should)";

/** ", and why/how/what… ?" — also ", and on what date", ", and by whom", ", and did it…". */
const EN_COMMA_AND = new RegExp(`,(['’"”]?)\\s+and\\s+(?:${PREP}${WH}|${AUX})\\b`, "i");
/** " and why/how/what…" with no comma, after a clause that is already an ask. */
const EN_BARE_AND = new RegExp(`\\s+and\\s+${PREP}${WH}\\b`, "i");
/** "Name X and explain Y", "What is X, and describe…". */
const EN_AND_EXPLAIN = /,?\s+(?:and|then)\s+(?:explain|describe|justify|outline|discuss)\b/i;

function trimEnglish(q: string): string | null {
  for (const pattern of [EN_COMMA_AND, EN_AND_EXPLAIN, EN_BARE_AND]) {
    const m = pattern.exec(q);
    if (!m || m.index === undefined) continue;
    // A closing quote the comma sat inside belongs to the head: "the 'blank cheque,'"
    let head = q.slice(0, m.index) + (pattern === EN_COMMA_AND ? (m[1] ?? "") : "");
    if (!isEnglishAsk(head) && !(pattern === EN_COMMA_AND && hasWhInPlace(head))) continue;
    if (pattern === EN_BARE_AND) {
      const sentence = head.split(/(?<=[.:!?])\s+/).pop() ?? head;
      if (EN_ONE_ASK_LIST.test(sentence)) continue;
    }
    head = stripWhSegments(head);
    if (!substantial(head)) continue;
    return endEnglish(head);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Korean

const HANGUL = /[가-힣]/;
/** A Korean clause that asks: it carries an interrogative word. */
const KO_ASK = /무엇|어디|누구|언제|왜|어떻게|어떤|어느|몇|얼마|무슨/;

/**
 * A connective ending turned back into a question ending.
 * 무엇이며 → 무엇인가?, 증가하며 → 증가하는가?, 있으며 → 있는가?, 무엇이라 하고 → 무엇이라 하는가?
 */
function koAsk(head: string): string | null {
  const h = head.replace(/[\s,，]+$/, "");
  if (/[?？]$/.test(h)) return h;
  if (/(?:인가|는가|은가|나|까)$/.test(h)) return `${h}?`;
  if (/이[며고]$/.test(h)) return `${h.slice(0, -2)}인가?`;
  if (/으며$/.test(h)) return `${h.slice(0, -2)}는가?`;
  if (/[하되]고$/.test(h)) return `${h.slice(0, -1)}는가?`;
  if (/며$/.test(h)) return `${h.slice(0, -1)}는가?`;
  return null;
}

/** "…, 그리고 …" and "… 그리고 그 이유는 …": the ask before the join. */
const KO_AND = /[,，]?\s*그리고\s/;
/** "…무엇이며, …무엇인가?": a connective ending, a comma, and a second ask. */
const KO_CLAUSE_JOIN = /(?:이며|으며|며|하고|되고|이고)(?=[,，]\s)/;

function trimKorean(q: string): string | null {
  if (!/[?？]\s*$/.test(q) && !/(?:인가|는가|은가|까)\s*$/.test(q)) return null;
  const and = KO_AND.exec(q);
  if (and && and.index > 0) {
    const head = q.slice(0, and.index);
    const tail = q.slice(and.index);
    if (KO_ASK.test(head) || /그\s*이유/.test(tail)) {
      const asked = koAsk(head);
      if (asked && substantial(asked)) return asked;
    }
  }
  const join = KO_CLAUSE_JOIN.exec(q);
  if (join && join.index > 0) {
    const head = q.slice(0, join.index + join[0].length);
    if (KO_ASK.test(head)) {
      const asked = koAsk(head);
      if (asked && substantial(asked)) return asked;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Japanese and Chinese

const KANA = /[぀-ヿ]/;
const JA_ASK = /何|どこ|なぜ|どう|いつ|誰|どの|どれ|いくつ|どんな/;
/** "…は何か、また…か？" — the first ask, when it already ends on か. */
const JA_AND = /[、，,]\s*(?:また|そして|さらに)[、，,]?/;

function trimJapanese(q: string): string | null {
  const m = JA_AND.exec(q);
  if (!m || m.index === 0 || !/[?？]\s*$/.test(q)) return null;
  const head = q.slice(0, m.index);
  if (!JA_ASK.test(head) || !/か$/.test(head)) return null;
  return `${head}？`;
}

const HAN = /[一-鿿]/;
const ZH_ASK = /什么|哪|为什么|如何|怎样|怎么|谁|多少|几|何/;
/** "…是什么，并且为什么…？", "…，以及如何…", "…，并说明…". */
const ZH_AND =
  /[，,]\s*(?:并且|以及|同时|并)\s*(?=为什么|如何|怎样|怎么|是什么|什么|哪|说明|解释|指出|写出|举例)/;

function trimChinese(q: string): string | null {
  const m = ZH_AND.exec(q);
  if (!m || m.index === 0) return null;
  const head = q.slice(0, m.index);
  if (!ZH_ASK.test(head)) return null;
  return `${head}？`;
}

/**
 * The question with only its first ask kept, or the question unchanged.
 *
 * Returns the same string (`===`) when there is nothing to trim, so a caller
 * can tell a trim from a pass-through without comparing text.
 */
export function oneAsk(question: string): string {
  const q = question.trim();
  if (BLANK.test(q)) return question;
  const trimmed =
    trimAtFirstMark(q) ??
    (HANGUL.test(q) ? trimKorean(q) : null) ??
    (KANA.test(q) ? trimJapanese(q) : null) ??
    (HAN.test(q) && !KANA.test(q) ? trimChinese(q) : null) ??
    (/[A-Za-z]/.test(q) ? trimEnglish(q) : null);
  return trimmed && trimmed !== q ? trimmed : question;
}

// ---------------------------------------------------------------------------
// META

/**
 * What a card says when it talks about itself, the pack, or the notes it was
 * made from instead of the subject. A match in the question or in the answer
 * is enough, so every pattern here is a whole statement about the pack, never
 * a noun on its own: a student's notes are allowed to be about a network
 * card, a credit card, a card game, a battery pack, or a feature that is out
 * of scope, and a card dropped here is gone without a word to them. "This
 * card" counts only with something said about it that no real card has said
 * of it ("is out of scope", "should not appear"); "out of scope" only of the
 * notes or the pack; "should not appear" only "in a valid pack", the one
 * wording a model has been seen to use, because a precipitate, a symptom and
 * an error message also should not appear, and a swollen cell should not be
 * in, be included in, or appear in this pack, the pack or your study pack.
 * Missing a META card leaves one odd card on the screen; a false match
 * deletes a real one.
 */
const META: RegExp[] = [
  /\bshould(?: not|n['’]t) appear in a valid pack\b/i,
  /\bout[- ]of[- ]scope (?:of|for) (?:the|these|this|your) (?:notes?|pack|deck|material|source)\b/i,
  /\b(?:outside|beyond) (?:of )?the scope of (?:this|the|these|your) (?:pack|notes?|cards?|deck|material|source)\b/i,
  /\bnot (?:covered|mentioned|included|discussed) (?:in|by) (?:the|these|your) (?:notes|source|material|pack)\b/i,
  /\b(?:the|these|your) notes (?:do not|don['’]t|did not|didn['’]t) (?:cover|mention|include|discuss|say)\b/i,
  /\bthis (?:flash)?card (?:is|was) (?:out[- ]of[- ]scope|a placeholder|not applicable|intentionally)\b/i,
  /\bthis (?:flash)?card (?:should(?: not|n['’]t) (?:appear|be (?:here|included))|cannot be answered|can['’]t be answered)\b/i,
  // es / pt / de
  /\bfuera del alcance de (?:las|estas|tus) notas\b/i,
  /\bfora do escopo (?:das|destas|dessas) (?:suas )?(?:notas|anotações)\b|\bfora do escopo (?:do|deste) (?:pacote|material)\b/i,
  /\bdiese Lernkarte\b/i,
  // ko / ja / zh
  /(?:노트|자료|필기)(?:에서|에는|에)\s*(?:다루지|나오지|언급되지|포함되지|없)/,
  /(?:노트|자료|팩|카드|학습)\s*범위를\s*벗어/,
  /(?:ノート|資料)(?:に|では)は?(?:含まれ|扱われ|触れられ|記載され)(?:てい)?ない/,
  /(?:笔记|资料)(?:中|里)(?:没有|未)(?:涉及|提到|包含)/,
  /超出(?:笔记|资料|本卡组)的?范围/,
];

/** `core` as the whole of a field, give or take punctuation and space — a digit is content. */
const whole = (core: string): RegExp => new RegExp(`^[^\\p{L}\\p{N}]*(?:${core})[^\\p{L}\\p{N}]*$`, "iu");

/**
 * The other shape a META card takes: a question that asks about the card and
 * nothing else ("What does this card cover?"), answered with nothing
 * ("Nothing.", "No.", "It should not appear."). Neither half is META alone —
 * "What does this card cover?" is a fair question about an insurance card,
 * and "Nothing." is a fair answer to many — so both must hold, and each must
 * be the whole of its field: "Is this card valid? 4539 1488 0343 6467" with
 * the answer "No." is a Luhn exercise and stays.
 */
const SELF_QUESTION: RegExp[] = [
  "(?:what|which topic) (?:does|is) this (?:flash)?card (?:cover|test|about|for)",
  "is this (?:flash)?card (?:valid|needed|relevant)",
  "(?:qué cubre|de qué trata) esta tarjeta",
  "(?:o que cobre|de que trata|sobre o que é) este cart[aã]o",
  "(?:que couvre|de quoi parle) cette fiche",
  "यह कार्ड (?:किस बारे में है|क्या कवर करता है)",
  "මෙම කාඩ්පත කුමක් ගැනද",
  "이 카드는 (?:무엇을 다루는가|무엇을 다루나요|무엇에 관한 것인가)",
  "このカードは何(?:を扱うか|を扱いますか|についてか|についてですか)",
  "(?:这张卡|此卡片|本卡片)(?:讲|考|涵盖)(?:的是)?什么",
].map(whole);

const EMPTY_ANSWER: RegExp[] = [
  "nothing|none|no|n/a",
  "(?:it|this card) should(?: not|n['’]t) appear",
  "nada|ninguno|nenhum",
  "rien|elle ne devrait pas appara[iî]tre",
  "nichts",
  "कुछ नहीं",
  "කිසිවක් නැත",
  "없음|없다|아무것도 없다",
  "なし|何もない",
  "无|没有|什么都没有",
].map(whole);

/** A card about the card, the pack or the notes rather than the subject. */
export function isMetaCard(card: Flashcard): boolean {
  if (META.some((r) => r.test(card.question) || r.test(card.answer))) return true;
  return SELF_QUESTION.some((r) => r.test(card.question)) && EMPTY_ANSWER.some((r) => r.test(card.answer));
}

/**
 * The card as the student gets it: its question trimmed to one ask, or null
 * when it is a META card and should not reach them at all. The answer is never
 * touched.
 */
export function repairCard(card: Flashcard): Flashcard | null {
  if (isMetaCard(card)) return null;
  const question = oneAsk(card.question);
  return question === card.question ? card : { question, answer: card.answer };
}

/** Every card of a finished pack, repaired, META cards gone. Order kept. */
export function repairCards(cards: readonly Flashcard[]): Flashcard[] {
  return cards.map(repairCard).filter((c): c is Flashcard => c !== null);
}

export type CardRepairStream = {
  /** The next chunk of the model's JSONL, as it arrives. */
  push(chunk: string): void;
  /** No more text is coming. See lib/jsonl-stream for `cutOff`. */
  flush(opts?: { cutOff?: boolean }): void;
  /** Whether a step or a card went out — the route's billing rule, `isKeptItem`. */
  readonly kept: boolean;
  readonly trimmed: number;
  readonly dropped: number;
  readonly unreadable: number;
};

/**
 * The model's JSONL in, the pack's JSONL out: one object per line, each card
 * repaired, each META card gone, every other item passed on as the parser read
 * it.
 *
 * Re-serialised rather than forwarded as text, which is what makes the
 * repair possible at all — a card is only a card once its closing brace has
 * arrived, and that is also the moment the student's screen could first have
 * shown it, so nothing is held back that the screen would already have had.
 * Prose, fences and half-objects the model wrote between items are not sent;
 * the screens' parser discards them anyway. An exception thrown by `emit`
 * propagates out of `push`/`flush`, which is how the route learns its reader
 * has gone.
 */
export function createCardRepairStream(emit: (line: string) => void): CardRepairStream {
  let kept = false;
  let trimmed = 0;
  let dropped = 0;
  const scan = createJsonObjectStream((obj) => {
    let out: unknown = obj;
    const o = obj as { t?: unknown };
    if (o && typeof o === "object" && o.t === "card") {
      const card = coerceCard(o);
      if (card) {
        const repaired = repairCard(card);
        if (!repaired) {
          dropped++;
          return;
        }
        if (repaired !== card) trimmed++;
        out = { t: "card", question: repaired.question, answer: repaired.answer };
      }
    }
    if (!kept && isKeptItem(out)) kept = true;
    emit(`${JSON.stringify(out)}\n`);
  });
  return {
    push: (chunk) => scan.push(chunk),
    flush: (opts) => scan.flush(opts),
    get kept() {
      return kept;
    },
    get trimmed() {
      return trimmed;
    },
    get dropped() {
      return dropped;
    },
    get unreadable() {
      return scan.unreadable;
    },
  };
}
