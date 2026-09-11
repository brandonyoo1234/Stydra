/**
 * "See it work on sample notes" runs no model, and the copy has to say so.
 *
 * The sample button on /try imports `@/lib/demo-pack` and reveals six
 * hand-written flashcards through `pause()` calls whose constants are
 * documented as "the cadence of a sample reveal, about a fast model's". The
 * generation route is never called. The cards are authored prose sitting in
 * lib/demo-packs/<locale>.ts, not captured output.
 *
 * None of that is dishonest on its own — a demo of the shape of a pack is a
 * fair thing to show, and it is free. What was dishonest was the disclosure's
 * scope: `sampleBody` said "Those were sample notes, so nothing was saved",
 * which discloses the *input* and leaves the reader to assume the model wrote
 * the output they just watched appear one card at a time. A visitor who
 * noticed reads the timing as a trick; a visitor who doesn't carries a belief
 * about the model's output into a $7.99 decision.
 *
 * So the sentence names both halves now, and this file holds the pair
 * together: while /try replays a stored pack, every locale's `sampleBody` has
 * to say the cards were written ahead of time. The two mutate together — if
 * the sample ever does call the model, the first assertion fails and whoever
 * changed it has to come and delete a disclosure that is no longer true.
 *
 * Per-locale phrases, and a missing one is a failure rather than a skip: the
 * check is a substring, so a translator who rewords is told to update this
 * table rather than being waved through with the promise silently gone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

type Node = { [key: string]: unknown };

const DICTS: Record<Locale, Node> = {
  de: de as Node, en: en as Node, es: es as Node, fr: fr as Node, hi: hi as Node,
  ja: ja as Node, ko: ko as Node, pt: pt as Node, si: si as Node, zh: zh as Node,
};

/**
 * How each language says the cards were written before the visitor arrived.
 * Substrings, matched case-insensitively and with the apostrophe folded: French
 * writes `à l’avance` with a typographic apostrophe and this table writes it
 * with a straight one, and which glyph a locale file happens to use is not what
 * this test is asking about.
 */
const WRITTEN_AHEAD: Record<Locale, readonly string[]> = {
  en: ["written in advance"],
  de: ["vorab geschrieben"],
  es: ["escritas de antemano"],
  fr: ["écrites à l'avance"],
  pt: ["escritos com antecedência"],
  hi: ["पहले से लिखे"],
  ja: ["前もって書いて"],
  ko: ["미리 써 둔"],
  si: ["කලින්ම ලියා"],
  zh: ["预先写好"],
};

const folded = (s: string): string => s.toLowerCase().replace(/[‘’ʼ]/g, "'");

const sampleBody = (locale: Locale): string => {
  const growth = DICTS[locale].growth as Node | undefined;
  assert.ok(growth, `${locale}: growth is missing entirely`);
  const tryBlock = growth.try as Node | undefined;
  assert.ok(tryBlock, `${locale}: growth.try is missing entirely`);
  const text = tryBlock.sampleBody;
  assert.equal(typeof text, "string", `${locale}: growth.try.sampleBody is missing`);
  return text as string;
};

test("the sample really does replay a stored pack rather than generate one", () => {
  const page = withoutComments(src("app/try/page.tsx"));
  assert.match(
    page,
    /await import\("@\/lib\/demo-pack"\)/,
    "the sample no longer loads the stored demo pack. If it now calls the model, the " +
      "disclosure this file enforces — that the cards were written in advance — has become " +
      "false, and every locale's growth.try.sampleBody needs rewriting rather than this " +
      "assertion needs relaxing.",
  );
});

test("WRITTEN_AHEAD covers every locale", () => {
  for (const locale of LOCALES) {
    assert.ok(WRITTEN_AHEAD[locale]?.length, `WRITTEN_AHEAD is missing ${locale}`);
  }
  assert.equal(Object.keys(WRITTEN_AHEAD).length, LOCALES.length);
});

test("every language discloses that the sample cards were not generated", () => {
  let checked = 0;
  const silent: string[] = [];
  for (const locale of LOCALES) {
    const body = folded(sampleBody(locale));
    if (!WRITTEN_AHEAD[locale].some((w) => body.includes(folded(w)))) silent.push(locale);
    checked += 1;
  }
  assert.deepEqual(
    silent,
    [],
    `growth.try.sampleBody in ${silent.join(", ")} discloses that the notes were samples but ` +
      "not that the cards were written ahead of the visit, which is what a reveal on a " +
      "550ms timer looks like it is denying. Say it, or update WRITTEN_AHEAD if that " +
      "language now says it in different words.",
  );
  assert.equal(checked, LOCALES.length, "not every locale was checked");
});
