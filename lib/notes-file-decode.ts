import type { Locale } from "@/lib/i18n/config";

/**
 * The bytes of a picked .txt or .md, as the text the student wrote.
 *
 * /upload used to ask the browser for `file.text()`, and that reads UTF-8 and
 * nothing else. A file saved by Korean Notepad as "ANSI" (CP949), by Hangul's
 * "save as text", by a Japanese editor as Shift-JIS, by a Chinese one as GBK or
 * by an old Windows program in windows-1252 came back as a box full of U+FFFD
 * with no error and Generate enabled: one press spent a pack on nothing.
 *
 * Nothing in a text file says what it is encoded in, so this works it out, in
 * the order of how sure each answer can be:
 *
 *  1. A byte-order mark is the file saying so itself.
 *  2. Bytes that are valid UTF-8 are UTF-8. Text in any older encoding is
 *     almost never also valid UTF-8, which is why this is tried strictly and
 *     first. The read is a bounded slice of the file (NOTES_FILE_READ_BYTES),
 *     so the last character may have been cut in half: an unfinished sequence
 *     at the very end is dropped rather than counted against the whole file.
 *  3. UTF-8 with a stray byte in it is still UTF-8. One bad byte must not send
 *     a French file to the decoders below, which would make hanzi of every
 *     accent in it; it is shown as it was before this file existed, with one
 *     U+FFFD where the byte is.
 *  4. Western text is ASCII with single accented letters scattered through it.
 *     That shape is checked on the bytes before any East Asian decoder is
 *     asked, because those decoders accept nearly any pair of bytes — "für" is
 *     a valid GBK character followed by an r.
 *  5. Then the double-byte encodings. Decoding without errors is not the test:
 *     Korean bytes decode without a single error as Chinese, and so do
 *     Japanese ones. So each result is scored by how ordinary its writing is
 *     — the syllables Korean is mostly made of, the characters Chinese is
 *     mostly made of, kana and kanji — and only the highest scorer is asked
 *     whether it reads as its language. If it does not, the file is refused:
 *     the runner-up is never taken in its place.
 *
 * When nothing fits — a binary renamed .txt, an encoding not listed here —
 * the answer is `{ ok: false }` and the page says it could not read the file,
 * which is true, instead of filling the notes box with what it guessed.
 */
export type DecodedNotes = { ok: true; text: string } | { ok: false };

/** The double-byte encodings tried. */
const EAST_ASIAN = ["euc-kr", "shift_jis", "gbk"] as const;
type EastAsian = (typeof EAST_ASIAN)[number];

/** The encoding a reader's own files are most likely to be in. */
const OWN: Partial<Record<Locale, EastAsian>> = { ko: "euc-kr", ja: "shift_jis", zh: "gbk" };

/** Above this share of unreadable characters the text is not what was written. */
const MAX_BAD = 0.05;
/** An East Asian decoder is only believed when it left next to nothing unread. */
const MAX_BAD_GUESSED = 0.01;
/**
 * Damaged UTF-8 has this many characters past ASCII that decoded for each one
 * that did not. A legacy file read as UTF-8 is the other way round — under one
 * for every three — because only the odd pair of its bytes happens to be a
 * UTF-8 sequence.
 */
const UTF8_GOOD_PER_BAD = 3;
/** The least of a file's Hangul that is in COMMON_HANGUL when the file is Korean. */
const MIN_COMMON_HANGUL = 0.5;

/**
 * The syllables most Korean is written in. Hangul alone does not say a file is
 * Korean: Chinese bytes read as EUC-KR come out as a little over half Hangul
 * and the rest hanja, which is also what a page of 사자성어 with their readings
 * looks like. What Chinese bytes rarely do is land on these — 线粒体是细胞的
 * 发电站 comes out with 젓, 곽, 돨 and 랙 in it — while most syllables of real
 * Korean are in this list, the Sino-Korean readings of a hanja glossary included.
 */
const COMMON_HANGUL = new Set(
  "이다는에의을가한고하지로은를사기서어리도대나아자시인수있것그정부해과으전라제일주들장구소보상스여원만조성니국게화적동공와진계신무내면요러세우위문미경치선음비었마방생유영간안관모오재히학교개발며연터분저명실호차단중르려거행금야반민양합물때말회바속임통건당식약본산현등포데타될두표술년후석결권운법용른날입능품외최심강달근력체났든되된했였않없같많받알살작직처초추파판평필형환활종준증질집창책청출태토특편각감격견곳광군급남노누더독돌따또락란람래량련령례록론료류률름림립막망매머메목못밀박배백버변별병복볼북불삼색설섬손송순습승써쓰씨악암앞애액언업역열염예온올왕울월율응익잘잡절점접족존좋죽줄째쪽찾채천철첫총축충취층친침카코크큰키탄탈택테투트틀티팀팔패퍼페폭풍프피할함항향허험혁협혼홍확황획효훈흥희힘먹밥벌됐겠까네께걸뭐왜너좀꼭참끝뒤밖길눈몸빛값땅꽃떤럼렇런몇및덕둘뜻듯싶얼엄읽즉짜착칙핵혈루맞맥몰밝밤벽봄빠뿐삶숙숨쉽슬앉옥옷완욕웅읍랑링녹릴닌님답덜떻떠떨뜨랐럽렀롱룡갈갑객걱검겁겉겨겪겼곡곤골곧곱괴굉굴굳굽궁귀규균극글긴김깊깨꺼꾸끄끌끼낙난낮낳냈냐냥넓넘넣녀녁념농높놓뇌눌뉴느늘늦닫담닿댁덮델뎅돈돕돼둔뒷듣딸땀떡뚜뛰띄",
);

/**
 * The characters most Chinese is written in and the ones a student's notes
 * add to them (酸, 细胞, 函数), simplified and then the traditional forms of
 * the same ones. Korean and Japanese bytes read as GBK
 * are Han characters from end to end, so "it is all hanzi" proves nothing;
 * but they are hanzi nobody writes — 茄惫荤, 巐帤弉 — and next to none of
 * them are here.
 */
const COMMON_HANZI = new Set(
  "的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日军者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应战向头文体政美相见被利什二等产或新己制身果加西斯月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平系气题活尔更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指克许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元英士证近失转夫令准布始怎呢存未远叫台单影具罗字爱击流备兵连调深商算质团集百需价花党华城石级整府离况亚请技际约示复病息究线似官火断精满支视消越器容照须九增研写称企八功吗包片史委乎查轻易早曾除农找装广显吧阿李标谈吃图念六引历首医局突专费号尽另周较注语仅考落青随选列习响双酸碱盐糖蛋核细胞膜素酶脂氧氢碳氮钠钾钙铁磷硫氯遗染裂植菌毒血液肝肾肺脑肌肉骨皮温压密速率波磁阻热键溶浓催剂函角圆积微概朝帝革章节练答案词句读译课班校堂笔诗散络网端态稳激抗疫免营养呼吸循环排泄殖育演族群境源材料属固晶幅频振射折透镜浮杠杆焦耳伏欧培" +
    "這個們來為國時說會對過發後裡種經麼學現沒動還進樣實軍無與長機開從問並業將兩間應戰頭體見產關點義幾電數報結總場計資許統區隊決馬書則聽卻達強權設記類張該規萬覺術領確傳師觀讓識帶導爭運飛風幹話聯組濟車親極辦議證轉備連調級離況亞請際約復線斷滿視須寫稱歷醫費號盡隨選習響雙當條氣題爾別變神東聲員論處認內給兒單遠愛擊質團價黨華標談圖專較語僅輕農裝廣顯鹼鹽細氫鈉鉀鈣鐵遺腦溫壓積練詞讀譯課筆詩網絡態穩養環屬頻鏡",
);

function decode(label: string, bytes: Uint8Array, fatal = false): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(bytes);
  } catch {
    // Invalid bytes under `fatal`, or a runtime without this decoder.
    return null;
  }
}

/**
 * The bytes without a UTF-8 character the read cut in half at the end.
 *
 * A sequence is a lead byte and up to three continuation bytes (10xxxxxx), so
 * the last lead byte is at most four from the end; if it promises more bytes
 * than are left, it and what follows it go. Anything else is returned whole —
 * including bytes that are simply not UTF-8, which the strict decode refuses.
 */
function withoutCutUtf8Tail(bytes: Uint8Array): Uint8Array {
  for (let back = 1; back <= 4 && back <= bytes.length; back++) {
    const b = bytes[bytes.length - back];
    if ((b & 0xc0) === 0x80) continue;
    const needs = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1;
    return needs > back ? bytes.subarray(0, bytes.length - back) : bytes;
  }
  return bytes;
}

type Shape = {
  total: number;
  /** U+FFFD, private-use and control characters: bytes the decoder had no letter for. */
  bad: number;
  /** Characters past ASCII that are letters of some script, punctuation set aside. */
  letters: number;
  hangul: number;
  kana: number;
  han: number;
  /** Of the Hangul, the syllables in COMMON_HANGUL; of the Han, those in COMMON_HANZI. */
  commonHangul: number;
  commonHanzi: number;
};

function shapeOf(text: string): Shape {
  const s: Shape = { total: 0, bad: 0, letters: 0, hangul: 0, kana: 0, han: 0, commonHangul: 0, commonHanzi: 0 };
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    s.total++;
    if (c < 0x80) {
      if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c) s.bad++;
      continue;
    }
    if (c === 0xfffd || c <= 0x9f || (c >= 0xe000 && c <= 0xf8ff)) {
      s.bad++;
      continue;
    }
    // Punctuation and full-width forms are in every East Asian text alike and
    // say nothing about which one this is.
    if ((c >= 0x2000 && c <= 0x206f) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xff60) || c === 0xb7) continue;
    s.letters++;
    if (c >= 0xac00 && c <= 0xd7a3) {
      s.hangul++;
      if (COMMON_HANGUL.has(ch)) s.commonHangul++;
    } else if (c >= 0x3040 && c <= 0x30ff) s.kana++;
    else if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)) {
      s.han++;
      if (COMMON_HANZI.has(ch)) s.commonHanzi++;
    }
  }
  return s;
}

/**
 * How much of text decoded as `label` is ordinary writing in the language
 * that encoding is for, from 0 to 1. Not yet a verdict: the wrong decoder
 * scores above zero too, only lower than the right one.
 */
function ordinary(label: EastAsian, s: Shape): number {
  if (s.letters === 0 || s.bad > s.total * MAX_BAD_GUESSED) return 0;
  if (label === "euc-kr") return s.commonHangul / s.letters;
  if (label === "shift_jis") return (s.kana + s.han) / s.letters;
  return s.commonHanzi / s.letters;
}

/** Whether text decoded as `label` is written the way that language is. */
function reads(label: EastAsian, s: Shape, bytes: Uint8Array): boolean {
  if (s.letters === 0 || s.bad > s.total * MAX_BAD_GUESSED) return false;
  // Hanja is allowed for — 고려(高麗), a glossary of 사자성어 — and so are
  // the ■ ① → of a student's outline. The Hangul has to be Korean's own.
  if (label === "euc-kr") return s.hangul + s.han >= s.letters * 0.5 && s.commonHangul >= s.hangul * MIN_COMMON_HANGUL;
  // Kana is what no other encoding's bytes produce here. A list of kanji
  // compounds has none, and then it is where the bytes sit that says
  // Shift-JIS: its everyday kanji begin with a byte from 0x88 to 0x9F, which
  // EUC-KR never uses and GBK keeps for characters nobody writes.
  if (label === "shift_jis") return s.kana + s.han >= s.letters * 0.8 && (s.kana >= s.letters * 0.15 || kanjiInShiftJisRows(bytes));
  return s.han >= s.letters * 0.9;
}

/** Whether most of the double-byte characters begin with 0x88–0x9F. */
function kanjiInShiftJisRows(bytes: Uint8Array): boolean {
  let pairs = 0;
  let low = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) continue;
    pairs++;
    if (b >= 0x88 && b <= 0x9f) low++;
    i++;
  }
  return low >= pairs * 0.5;
}

/**
 * Whether the bytes have the shape of Western single-byte text: mostly ASCII,
 * and the bytes that are not stand alone between ASCII ones (an é in a word).
 * Double-byte text has them in pairs and runs; so does Cyrillic or Greek in a
 * single-byte code page, which is not windows-1252 either.
 */
function looksWestern(bytes: Uint8Array): boolean {
  let high = 0;
  let alone = 0;
  let inked = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b > 0x20) inked++;
    if (b < 0x80) continue;
    high++;
    if ((i === 0 || bytes[i - 1] < 0x80) && (i === bytes.length - 1 || bytes[i + 1] < 0x80)) alone++;
  }
  return high > 0 && alone >= high * 0.5 && high <= inked * 0.5;
}

function accept(text: string | null): DecodedNotes {
  if (text === null) return { ok: false };
  const s = shapeOf(text);
  return s.bad > s.total * MAX_BAD ? { ok: false } : { ok: true, text };
}

export function decodeNotesBytes(bytes: Uint8Array, locale: Locale): DecodedNotes {
  if (bytes.length === 0) return { ok: true, text: "" };

  // 1. The file says so itself. TextDecoder takes the mark off.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return accept(utf16("utf-16le", bytes));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return accept(utf16("utf-16be", bytes));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return accept(decode("utf-8", withoutCutUtf8Tail(bytes)));

  // 2. Strictly UTF-8, or not UTF-8 at all.
  const utf8 = decode("utf-8", withoutCutUtf8Tail(bytes), true);
  if (utf8 !== null) return { ok: true, text: utf8 };

  // No text encoding below has a zero byte in it: this is a binary, or UTF-16
  // without its mark.
  if (bytes.includes(0)) return { ok: false };

  // 3. UTF-8 with a little damage. Checked on what decoded, not on what did
  //    not: a legacy file read as UTF-8 is nearly all U+FFFD.
  const loose = decode("utf-8", withoutCutUtf8Tail(bytes));
  if (loose !== null) {
    let good = 0;
    let bad = 0;
    for (const ch of loose) {
      if (ch === "\ufffd") bad++;
      else if ((ch.codePointAt(0) ?? 0) >= 0x80) good++;
    }
    if (good >= bad * UTF8_GOOD_PER_BAD) return accept(loose);
  }

  // 4. Western, before a double-byte decoder can mistake it for its own.
  if (looksWestern(bytes)) return accept(decode("windows-1252", bytes));

  // 5. Every double-byte decoder is asked, the reader's own first so that its
  //    language settles a tie. The one believed is the one whose text is the
  //    most ordinary of them all — and if that one does not read as its
  //    language, none is: Korean in syllables too unusual to pass as Korean
  //    is still not the Chinese that GBK would make of it.
  const own = OWN[locale];
  let best: { text: string; sure: number; reads: boolean } | null = null;
  for (const label of [...(own ? [own] : []), ...EAST_ASIAN.filter((l) => l !== own)]) {
    // A double-byte character cut by the bounded read is one U+FFFD at the end.
    const text = decode(label, bytes)?.replace(/\ufffd$/, "");
    if (text === undefined) continue;
    const shape = shapeOf(text);
    const sure = ordinary(label, shape);
    if (sure > 0 && (best === null || sure > best.sure)) best = { text, sure, reads: reads(label, shape, bytes) };
  }
  return best?.reads ? { ok: true, text: best.text } : { ok: false };
}

/** UTF-16 with its mark; a unit or a surrogate pair cut by the read is dropped. */
function utf16(label: "utf-16le" | "utf-16be", bytes: Uint8Array): string | null {
  const whole = bytes.length % 2 === 0 ? bytes : bytes.subarray(0, bytes.length - 1);
  return decode(label, whole)?.replace(/�$/, "") ?? null;
}
