/**
 * A reply without the sentence it opens on and the one it signs off with, when
 * those say nothing: "Great question!" in front and "I hope this helps!"
 * behind.
 *
 * Every prompt asks the model not to write them (NO_OPENERS in
 * lib/voice-rules.ts), and a prompt is a request. When it was not honoured the
 * tutor bubble opened on "Great question!" and the quiz's explanation ended on
 * "I hope this helps!", which is how a student tells a machine wrote it. This
 * is the second line of defence, and it is drawing only: nothing stored is
 * rewritten.
 *
 * Both lists are short and closed, and a phrase is cut only when it is the
 * WHOLE sentence:
 *
 *   - "Sure enough, the enzyme binds." and "Of course the cell needs ATP."
 *     are sentences that begin with the same words, and stay;
 *   - "Good try", "Actually" and "I think" are not on the list at all: they
 *     begin real sentences;
 *   - "I hope this helps you see why." goes on after the phrase, and stays.
 *
 * And only when something else is left. A reply that is nothing but "Sure!"
 * or "Great question!" is the answer, and comes back as it was sent.
 *
 * Each of the ten languages the app is written in has its own forms. A
 * sentence ends on `!` or `.` with a space or the end of the text after it,
 * or on `。`, `！` or the danda, which need no space.
 */

/** A sentence's end: `!` or `.` before a space or the end, or a mark that needs no space. */
const END = "(?:[ \\u00A0\\u202F]?(?:!+|\\.)(?=[*_]{0,3}(?:\\s|$))|[\\u3002\\uFF01\\u0964])";

/** An apostrophe, straight or curly. */
const AP = "[\\u0027\\u2019]";

/** The whole of an opening sentence that says nothing, in each language. */
const OPENERS = [
  // en
  `(?:(?:that${AP}s|that is|what)\\s+an?\\s+)?(?:really\\s+|very\\s+)?(?:great|good|excellent)\\s+question`,
  "sure(?:\\s+thing)?",
  "certainly",
  "of\\s+course",
  "absolutely",
  // es
  "(?:(?:muy\\s+)?buena|gran|excelente)\\s+pregunta",
  "claro(?:\\s+que\\s+s[ií])?",
  "por\\s+supuesto",
  "desde\\s+luego",
  // fr
  "(?:(?:tr[eè]s\\s+)?bonne|excellente)\\s+question",
  "bien\\s+s[uû]r",
  "certainement",
  "absolument",
  // pt
  "(?:(?:muito\\s+)?boa|[oó]tima|excelente)\\s+pergunta",
  "com\\s+certeza",
  "certamente",
  // de
  "(?:(?:sehr\\s+)?gute|tolle|super|ausgezeichnete)\\s+frage",
  "(?:na\\s+)?klar",
  "nat[uü]rlich",
  "selbstverst[aä]ndlich",
  "gerne?",
  // hi
  "(?:\\u092C\\u0939\\u0941\\u0924\\s+)?(?:\\u0905\\u091A\\u094D\\u091B\\u093E|\\u092C\\u0922\\u093C\\u093F\\u092F\\u093E|\\u092C\\u095D\\u093F\\u092F\\u093E)\\s+(?:\\u0938\\u0935\\u093E\\u0932|\\u092A\\u094D\\u0930\\u0936\\u094D\\u0928)(?:\\s+\\u0939\\u0948)?",
  "\\u092C\\u093F\\u0932\\u094D\\u0915\\u0941\\u0932",
  "(?:\\u091C\\u093C|\\u095B|\\u091C)\\u0930\\u0942\\u0930",
  // zh
  "(?:\\u8FD9\\u662F(?:\\u4E00)?\\u4E2A)?(?:\\u5F88)?\\u597D(?:\\u7684)?\\u95EE\\u9898",
  "\\u95EE\\u5F97\\u597D",
  "\\u5F53\\u7136(?:\\u53EF\\u4EE5)?",
  // ja
  "(?:\\u3068\\u3066\\u3082)?(?:\\u3044\\u3044|\\u826F\\u3044|\\u3088\\u3044|\\u7D20\\u6674\\u3089\\u3057\\u3044)\\u8CEA\\u554F\\u3067\\u3059\\u306D?",
  "\\u3082\\u3061\\u308D\\u3093(?:\\u3067\\u3059)?",
  // ko
  "(?:\\uC544\\uC8FC\\s+|\\uC815\\uB9D0\\s+)?(?:\\uC88B\\uC740|\\uD6CC\\uB96D\\uD55C)\\s+\\uC9C8\\uBB38(?:\\uC774\\uC5D0\\uC694|\\uC785\\uB2C8\\uB2E4|\\uC774\\uB124\\uC694)",
  "\\uBB3C\\uB860(?:\\uC774\\uC8E0|\\uC785\\uB2C8\\uB2E4|\\uC774\\uC5D0\\uC694)",
  "\\uADF8\\uB7FC\\uC694",
  // si: the conjunct is written with or without its joiner
  "(?:\\u0D89\\u0DAD\\u0DCF\\s+)?(?:\\u0DC4\\u0DDC\\u0DB3|\\u0DB1\\u0DD2\\u0DBA\\u0DB8)\\s+\\u0DB4\\u0DCA\\u200D?\\u0DBB\\u0DC1\\u0DCA\\u0DB1\\u0DBA\\u0D9A\\u0DCA",
  "\\u0D85\\u0DB1\\u0DD2\\u0DC0\\u0DCF\\u0DBB\\u0DCA\\u0DBA\\u0DBA\\u0DD9\\u0DB1\\u0DCA\\u0DB8?",
];

/** What a sentence may hold once it has begun: anything that does not end one. */
const REST = "[^.!?\\n\\u3002\\uFF01\\uFF1F\\u0964]*";

/** The whole of a closing sentence that says nothing, in each language. */
const CLOSERS = [
  // en
  "(?:i\\s+)?hope\\s+(?:this|that|it)\\s+helps",
  `let\\s+me\\s+know\\s+if${REST}`,
  "happy\\s+studying",
  // es
  "espero\\s+que\\s+(?:(?:esto|eso)\\s+)?(?:(?:te|le)\\s+)?(?:ayude|sirva)",
  `av[ií]same\\s+si${REST}`,
  "feliz\\s+estudio",
  // fr
  `j${AP}esp[eè]re\\s+que\\s+(?:cela|[cç]a|ceci)\\s+(?:(?:vous|t${AP}|te)\\s*)?aide(?:ra)?`,
  `n${AP}h[eé]site(?:z)?\\s+pas\\s+(?:[aà]|si)${REST}`,
  "bonnes\\s+r[eé]visions",
  // pt
  "espero\\s+que\\s+(?:(?:isso|isto)\\s+)?(?:(?:te|lhe)\\s+)?ajude",
  "espero\\s+ter\\s+ajudado",
  `(?:me\\s+avise|avise-me)\\s+se${REST}`,
  "bons\\s+estudos",
  // de
  "ich\\s+hoffe,?\\s+das\\s+hilft(?:\\s+(?:dir|ihnen))?(?:\\s+weiter)?",
  `(?:sag\\s+(?:mir\\s+)?bescheid|lass\\s+(?:es\\s+)?mich\\s+wissen),?\\s+(?:wenn|falls|ob)${REST}`,
  "viel\\s+(?:erfolg|spa[sß]{1,2})\\s+beim\\s+lernen",
  // hi
  "(?:\\u0909\\u092E\\u094D\\u092E\\u0940\\u0926|\\u0906\\u0936\\u093E)\\s+\\u0939\\u0948(?:\\s+\\u0915\\u093F)?\\s+(?:\\u092F\\u0939|\\u0907\\u0938\\u0938\\u0947)\\s+(?:\\u0906\\u092A\\u0915\\u094B\\s+|\\u0906\\u092A\\u0915\\u0940\\s+)?\\u092E\\u0926\\u0926\\s+(?:\\u092E\\u093F\\u0932\\u0947\\u0917\\u0940|\\u0915\\u0930\\u0947\\u0917\\u093E|\\u092E\\u093F\\u0932\\u0940\\s+\\u0939\\u094B\\u0917\\u0940)",
  // zh
  "\\u5E0C\\u671B\\u8FD9(?:\\u4E9B)?(?:\\u80FD|\\u53EF\\u4EE5)?(?:\\u5BF9\\u4F60\\u6709(?:\\u6240)?\\u5E2E\\u52A9|\\u5E2E\\u5230\\u4F60|\\u5E2E\\u52A9\\u5230\\u4F60|\\u6709(?:\\u6240)?\\u5E2E\\u52A9)",
  "(?:\\u795D(?:\\u4F60)?)?\\u5B66\\u4E60(?:\\u6109\\u5FEB|\\u987A\\u5229)",
  // ja
  "(?:\\u304A\\u5F79\\u306B\\u7ACB\\u3066\\u308C\\u3070|\\u53C2\\u8003\\u306B\\u306A\\u308C\\u3070)\\u5E78\\u3044\\u3067\\u3059",
  "\\u52C9\\u5F37(?:\\u3092)?\\u9811\\u5F35\\u3063\\u3066\\u304F\\u3060\\u3055\\u3044\\u306D?",
  // ko
  "\\uB3C4\\uC6C0\\uC774\\s+(?:\\uB418\\uC5C8\\uAE30\\uB97C|\\uB418\\uC168\\uAE30\\uB97C|\\uB418\\uC5C8\\uAE38|\\uB418\\uAE30\\uB97C|\\uB418\\uAE38|\\uB410\\uAE30\\uB97C|\\uB410\\uAE38)\\s+(?:\\uBC14\\uB78D\\uB2C8\\uB2E4|\\uBC14\\uB77C\\uC694|\\uBC14\\uB798\\uC694)",
  "\\uB3C4\\uC6C0\\uC774\\s+\\uB410\\uC73C\\uBA74\\s+\\uC88B\\uACA0\\uC5B4\\uC694",
  "(?:\\uC990\\uAC70\\uC6B4\\s+)?\\uACF5\\uBD80\\s+(?:\\uB418\\uC138\\uC694|\\uD654\\uC774\\uD305)",
];

/** Emphasis a model wraps a whole sentence in. */
const MARK = "[*_]{0,3}";

const OPENER = new RegExp(`^\\s*${MARK}[\\u00A1]?(?:${OPENERS.join("|")})${END}${MARK}\\s*`, "iu");
const CLOSER = new RegExp(`^[\\u00A1]?(?:${CLOSERS.join("|")})$`, "iu");
/** The marks a sentence ends on, with the emphasis that may close on them. */
const SENTENCE_END = /[.!?。！？।]/u;
const HAS_WORDS = /[\p{L}\p{N}]/u;
/** No opener or sign-off on either list is as long as this. */
const LONGEST = 160;
/** A reply never opens or signs off more than this many times. */
const MAX_SENTENCES = 3;

/** Where the last sentence of `text` starts, and its words without the mark it ends on. */
function lastSentence(text: string): { from: number; words: string } | null {
  let end = text.length;
  // Back over the emphasis and the marks the sentence ends on; it must end on one.
  let ended = false;
  while (end > 0) {
    const ch = text[end - 1];
    if (SENTENCE_END.test(ch)) ended = true;
    else if (ch !== "*" && ch !== "_" && ch !== " " && ch !== " " && ch !== " ") break;
    end--;
  }
  if (!ended) return null;
  let from = end;
  const floor = Math.max(0, end - LONGEST);
  while (from > floor) {
    const ch = text[from - 1];
    if (ch === "\n" || SENTENCE_END.test(ch)) break;
    from--;
  }
  // The sentence is longer than any on the list: it is not one of them.
  if (from === floor && floor > 0) return null;
  return { from, words: text.slice(from, end).replace(/^[\s*_]+/u, "") };
}

/**
 * `text` without an opening sentence and a closing sentence that are on the
 * lists above, when something else is left; otherwise `text` as it came.
 *
 * A screen that draws a reply while it streams calls this on every chunk. What
 * it sees: the opener as it is typed, alone, because a reply that is only an
 * opener is kept; then, from the first character of the sentence after it, the
 * reply without the opener, for good. So the opener is on screen once and
 * leaves once, and never comes back. A sign-off is cut only once the mark that
 * ends it has arrived, so "I hope this helps you see why" is never cut and put
 * back as it grows.
 */
export function withoutChatter(text: string): string {
  let out = text;
  for (let i = 0; i < MAX_SENTENCES; i++) {
    const opener = OPENER.exec(out.slice(0, LONGEST));
    if (!opener) break;
    out = out.slice(opener[0].length);
  }
  for (let i = 0; i < MAX_SENTENCES; i++) {
    const trimmed = out.trimEnd();
    const last = lastSentence(trimmed);
    if (!last || !CLOSER.test(last.words)) break;
    out = trimmed.slice(0, last.from).trimEnd();
  }
  // Nothing but an opener, a sign-off or the two together: that is the reply.
  return HAS_WORDS.test(out) ? out : text;
}
