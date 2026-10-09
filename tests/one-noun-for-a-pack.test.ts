/**
 * A pack is called one thing on every screen of a language.
 *
 * The dictionaries were translated a namespace at a time, so the noun for a
 * pack drifted by screen: a Spanish reader's dashboard said "Mis packs", the
 * pack page said "Borrar paquete" and the shared-pack page said "Guardar en
 * mis mazos"; a Portuguese reader was sold "3 packs de estudo por mês" and
 * then told "Você usou os 3 pacotes grátis". Three names for one thing reads
 * as three things, and it reads as machine translation on the two screens
 * that ask for trust: a shared pack and the Free limit.
 *
 * Nothing in the type system or the parity checks can see this: every one of
 * those lines has the right keys and the right placeholders. So each language
 * here has the nouns it does NOT use for a pack, and a line whose English
 * says "pack" may not contain one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";

type Nested = { [k: string]: string | Nested };

/**
 * Every string as "a.b.c" → value. A plural node is walked like a namespace,
 * so each of its forms is a line of its own ("x.count.one", "x.count.other"):
 * the singular is where "1 mazo" would hide behind a clean `other`.
 */
function flatten(node: Nested, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else flatten(v, key, out);
  }
  return out;
}

/** The English line names a pack. */
const SAYS_PACK = /\bpacks?\b/i;

/**
 * A line without its {placeholders}. "{pack}" is a variable's name, the same
 * bytes in every language, and not a word the reader ever sees.
 */
const prose = (s: string) => s.replace(/\{[^{}]*\}/g, " ");

/**
 * Per language: the noun the app uses for a pack, and the ones it must not.
 *
 * `uses` is not checked line by line (a translation may say "it" where
 * English repeats the noun); it is checked once, below, so that a banned list
 * cannot be satisfied by renaming every pack to a third thing.
 */
const NOUNS = {
  es: { uses: /\bpacks?\b/i, banned: [/\bmazos?\b/i, /\bpaquetes?\b/i] },
  fr: { uses: /\bpacks?\b/i, banned: [/\bpaquets?\b/i] },
  pt: { uses: /\bpacotes?\b/i, banned: [/\bpacks?\b/i, /\bbaralhos?\b/i] },
  // Case matters in German: "Set" the noun, not a syllable of another word.
  // "Pack" is the English word left untranslated, one letter short of the
  // noun, which is how a line survives a sweep for Set: "damit deine Packs da
  // sind" beside "Meine Pakete". Stapel and Deck are the flashcard-app words.
  de: {
    uses: /(?:Lern)?[Pp]akete?n?s?\b/,
    banned: [/(?:\b|Lern|Karten)[Ss]ets?\b/, /(?:\b|Lern|Karten)[Pp]acks?\b/, /[Ss]tapel[ns]?\b/, /(?:\b|Lern|Karten)[Dd]ecks?\b/],
  },
  zh: { uses: /学习包/, banned: [/卡包/, /卡组/, /资料包/] },
  // Not the セット inside リセット ("resets on the 1st").
  ja: { uses: /パック/, banned: [/デッキ/, /(?<!リ)セット/] },
} as const;

type Checked = keyof typeof NOUNS;

const DICTS: Record<Checked, Nested> = { es, fr, pt, de, zh, ja };

/**
 * Lines that may keep a banned noun, each with the reason.
 *
 * Keep this short. A line belongs here only when the banned word is not
 * naming a pack at all.
 */
const ALLOWED: Partial<Record<Checked, Record<string, string>>> = {};

const EN = flatten(en as unknown as Nested);

/** Keys whose English names a pack, with the banned noun each one uses. */
function offenders(locale: Checked): string[] {
  const { banned } = NOUNS[locale];
  const flat = flatten(DICTS[locale]);
  const out: string[] = [];
  for (const [key, value] of flat) {
    // A plural form English lacks ("few", "many") is judged by English's `other`.
    const source = EN.get(key) ?? EN.get(key.replace(/\.[a-z]+$/, ".other"));
    if (!source || !SAYS_PACK.test(prose(source))) continue;
    if (ALLOWED[locale]?.[key]) continue;
    const hit = banned.find((re) => re.test(prose(value)));
    if (hit) out.push(`${locale}.${key}: ${JSON.stringify(value)} (${hit.source})`);
  }
  return out;
}

for (const locale of Object.keys(NOUNS) as Checked[]) {
  test(`${locale}: a line whose English says "pack" uses the one noun this language has for it`, () => {
    const found = offenders(locale);
    assert.deepEqual(
      found,
      [],
      `${found.length} ${locale} line(s) call a pack by a noun the rest of the app does not use:\n  ${found.join("\n  ")}`,
    );
  });

  test(`${locale}: the shared pack, the invite and the pack page name a pack the way the rest of the app does`, () => {
    const { uses } = NOUNS[locale];
    const flat = flatten(DICTS[locale]);
    // The three places a student meets the word before anything else.
    for (const key of ["share.saveToMyPacks", "share.sharedPack", "invite.joinPack", "pack.deletePack"]) {
      const value = flat.get(key);
      assert.ok(value, `${locale}.${key} is gone; pick another line that names a pack`);
      assert.match(value, uses, `${locale}.${key} does not name a pack with this language's noun`);
    }
    // And the banned list is not met by silence: most pack lines still say it.
    let says = 0;
    let total = 0;
    for (const [key, value] of flat) {
      const source = EN.get(key);
      if (!source || !SAYS_PACK.test(prose(source))) continue;
      total++;
      if (uses.test(prose(value))) says++;
    }
    assert.ok(total > 150, `${locale}: only ${total} lines whose English says "pack"; the walk is broken`);
    assert.ok(says / total > 0.85, `${locale}: ${says} of ${total} pack lines use the noun`);
  });
}

test("an allowed exception still exists and still needs allowing", () => {
  for (const [locale, keys] of Object.entries(ALLOWED) as [Checked, Record<string, string>][]) {
    const flat = flatten(DICTS[locale]);
    for (const [key, why] of Object.entries(keys)) {
      const value = flat.get(key);
      assert.ok(value, `${locale}.${key} is allowed but no longer exists`);
      assert.ok(why.length > 20, `${locale}.${key} is allowed without a reason`);
      assert.ok(
        NOUNS[locale].banned.some((re) => re.test(prose(value))),
        `${locale}.${key} no longer uses a banned noun; take it off the list`,
      );
    }
  }
});
