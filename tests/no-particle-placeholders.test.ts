/**
 * No sentence prints both spellings of a word and leaves the reader to pick.
 *
 * Korean chooses a particle by the last sound of the word before it: 은 after
 * a consonant, 는 after a vowel, and so on for 이/가, 을/를, 으로/로, 과/와.
 * A sentence built around a variable does not know that sound, and the
 * translator's shorthand for "whichever fits" is to write both: `{name}은(는)`.
 * That shorthand is a note to a typesetter. Printed, it reads as a form letter,
 * and five lines shipped it: the language download that failed, a file over
 * the size limit, the password-reset confirmation, the empty weak-spots list
 * and a photo too large to read. Four of the five are failure or account
 * screens. The w48 paywall headline dropped its 은(는) the same way these do:
 * the sentence is reworded so a fixed noun (파일, 주소, 언어, 버튼) stands
 * between the variable and the particle, and the particle follows the noun.
 *
 * The same shorthand exists in every language with number or gender marked on
 * the word: "card(s)", "Karte(n)", "tarjeta(s)". A counted sentence here is a
 * plural node with one form per category (tests/i18n.test.ts holds that), so
 * none of those is ever needed, and none is allowed.
 *
 * A slash is not this. "Compañero/a" is how Spanish writes a word for a
 * reader of either gender, and it stays.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

type Nested = { [k: string]: string | Nested };

const DICTIONARIES: Record<Locale, Nested> = { en, si, es, fr, pt, de, hi, zh, ja, ko };

/** Every string in a dictionary with the dotted key that reaches it. */
function leaves(node: Nested, prefix = ""): [string, string][] {
  return Object.entries(node).flatMap(([k, v]) =>
    typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v, `${prefix}${k}.`),
  );
}

/** The string at a dotted key, or a failure that names the key. */
function at(dict: Nested, key: string): string {
  let node: string | Nested | undefined = dict;
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  assert.equal(typeof node, "string", `${key} is not a string in this dictionary`);
  return node as string;
}

/**
 * Both forms written out. The Korean pairs are matched in either order and
 * wherever they stand, because the word before them is as often a `{variable}`
 * or a closing quote as it is Hangul. `(이)` counts only against a following
 * syllable — (이)라고, (이)나, (이)에요 — which is the only way it is ever
 * written. The Latin ones must be glued to a letter on the left: "(s)" after a
 * space is a list marker or an option letter, not half of a plural.
 */
const BOTH_FORMS: readonly RegExp[] = [
  /은\(는\)|는\(은\)/u,
  /이\(가\)|가\(이\)/u,
  /을\(를\)|를\(을\)/u,
  /\(으\)로/u,
  /와\(과\)|과\(와\)/u,
  /\(이\)(?=[가-힣])/u,
  /\p{L}\((?:s|es|e|n|en)\)/u,
  /\p{L}\(e\)s(?!\p{L})/u,
];

function bothForms(s: string): string | null {
  for (const re of BOTH_FORMS) {
    const hit = re.exec(s);
    if (hit) return hit[0];
  }
  return null;
}

test("no string in any of the ten dictionaries prints both forms of a particle or an ending", () => {
  assert.deepEqual(Object.keys(DICTIONARIES).sort(), [...LOCALES].sort(), "a locale was added — walk it here too");
  const found: string[] = [];
  let walked = 0;
  for (const locale of LOCALES) {
    for (const [key, value] of leaves(DICTIONARIES[locale])) {
      walked += 1;
      const hit = bothForms(value);
      if (hit) found.push(`${locale} ${key}: "${hit}" in ${JSON.stringify(value)}`);
    }
  }
  assert.ok(walked > 10_000, `only ${walked} strings walked — the dictionaries did not load`);
  assert.deepEqual(found, []);
});

/** The five lines, each with the fixed noun that now carries the particle. */
const KOREAN_LINES: readonly [string, RegExp][] = [
  ["common.languageLoadFailed", /\{language\} 언어를 /u],
  ["errors.fileTooLarge", /\{name\}” 파일이 /u],
  ["settings.resetEmailSent", /\{email\} 주소로 /u],
  ["weakSpots.noWeakSpotsSub", /\{hard\} 버튼을 /u],
  ["uploads.photoTooBig", /\{name\} 파일은 \{size\}/u],
];

for (const [key, noun] of KOREAN_LINES) {
  test(`ko ${key} puts a noun between the variable and the particle`, () => {
    const value = at(ko, key);
    assert.match(value, noun, `the fixed noun is gone from: ${value}`);
    // {size}이고 is the copula, which is 이 after any size a file can have
    // ("3.2MB", "12 MB"): a unit, never a vowel-final word.
    assert.doesNotMatch(
      value.replace("{size}이고", ""),
      /\}[”"]?(?:은|는|이|가|을|를|와|과|로|으로)(?![가-힣])/u,
      `a particle is glued to a variable in: ${value}`,
    );
  });
}

test("the Hindi cleared line quotes the rating's label and says not once", () => {
  // {hard} is the Forgot button's label, which in Hindi ends in "नहीं" (not).
  // Bare, "कोई भी अभी {hard} पर नहीं है" printed "none is on not-remembered not".
  const line = at(hi, "weakSpots.clearedSub");
  assert.equal(line.split("{hard}").length - 1, 2, "the label is named twice, as in English");
  assert.equal(line.split('"{hard}"').length - 1, 2, `the label stands unquoted in: ${line}`);
  const first = line.split("।")[0];
  assert.equal(first.split("नहीं").length - 1, 1, `the first sentence carries more than its own negative: ${first}`);
  assert.doesNotMatch(first, /कोई भी/u, "कोई भी … नहीं beside a label ending in नहीं is the double negative");
});

test("the matcher catches what shipped and passes what is ordinary writing", () => {
  const shipped = [
    "{language}을(를) 불러오지 못했습니다.",
    "“{name}”이(가) 너무 큽니다.",
    "{email}(으)로 비밀번호 재설정 메일을 보냈습니다.",
    "공부하면서 {hard}(으)로 평가한 카드는",
    "{name}은(는) {size}이고,",
    "{feature}은(는) Pro 전용",
    "{a}와(과) {b}",
    "{name}(이)라고 합니다",
    "{count} card(s) due",
    "{count} Karte(n) fällig",
    "{count} tarjeta(s)",
    "{count} box(es)",
    "{count} Tag(e)",
    "{count} Frau(en)",
    "{count} Kurs(e)s",
  ];
  for (const s of shipped) assert.ok(bothForms(s), `should be caught: ${s}`);
  const ordinary = [
    "Compañero/a",
    "{language} 언어를 불러오지 못했습니다.",
    "“{name}” 파일이 너무 큽니다.",
    "{name} 파일은 {size}이고, 사진 한 장은 {limit} 미만이어야 합니다.",
    "Pick (a), (b) or (s) and move on.",
    "Unlimited packs (Pro)",
    "심층 해설 (Pro 전용)",
    "이 (가장 어려운) 카드",
  ];
  for (const s of ordinary) assert.equal(bothForms(s), null, `should pass: ${s}`);
});
