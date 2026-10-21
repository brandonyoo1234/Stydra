/**
 * The translation that is still English.
 *
 * `Dictionary = typeof en` catches a locale that is missing a key, and
 * tests/i18n.test.ts catches one whose placeholders drifted. Neither can see
 * the failure that is easiest to commit: adding a key means adding it to every
 * dictionary, and the quickest way to make the rest of them typecheck is to
 * paste the English in. The key is there, the placeholders match, and the
 * reader gets a sentence in a language they may not have.
 *
 * That is how `home.cardsLabel`, `dashboard.flashcardsCount` and
 * `pack.cardsCount` came to say "{count} cards" in Portuguese — on the home
 * screen, the dashboard and the pack screen, while the same file said
 * "{count} cartões" in eight other places.
 *
 * So: a value byte-identical to English is a defect unless it is listed below.
 * Plenty are fine — "Stydra" is "Stydra" everywhere, "{date}" has nothing in
 * it to translate, and French for "Question" is "Question" — and each of those
 * is written down once, with why. The list is also checked the other way: an
 * entry whose value is no longer English has to go, so the list can only
 * shrink.
 *
 * Byte-identical is only the half of it that is easy to see. Those three keys
 * turned out to be the tip of thirty-seven: "{count} cards prontos para
 * revisar" is not English, so nothing above notices, and it still hands a
 * Brazilian reader an English noun in a Portuguese sentence. The second rule
 * below is for that — a word a locale has its own word for, which it has to
 * prove it uses.
 *
 * The second rule needs a word named in advance, though, and the third does
 * not. Hindi, Japanese, Korean, Sinhala and Chinese write in scripts with no
 * Latin letters in them, so every Latin word in one of their strings is either
 * something that stays Latin in that language or something nobody translated.
 * Both are worth seeing; only one is a defect. That is a scan rather than a
 * list of suspects, which is what it took to catch si's voice tutor telling a
 * Sinhala student to say 'next' in the middle of a Sinhala sentence — while
 * every other locale translated the word.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";
import { bcp47, LOCALE_ENGLISH_NAMES } from "../lib/i18n/config";

const OTHERS: Record<string, unknown> = { de, es, fr, hi, ja, ko, pt, si, zh };

/** Every string in a dictionary, by dotted path — plurals included, as
 *  `.one` and `.other`, because one half can be translated without the other. */
function leaves(dict: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(dict as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else if (value && typeof value === "object") leaves(value, path, out);
  }
  return out;
}

/**
 * Paths allowed to read exactly like English, and where. `"*"` is every locale
 * but the source — no count written here, because a count is right on the day
 * it is written and silently short from the next language onwards.
 *
 * Adding a line here is a claim that a reader of that language would write the
 * same thing — not that nobody has got round to it yet.
 */
const SAME_AS_ENGLISH: Record<string, string> = {
  // ── Names. Ours and other people's. ──
  "landing.pricing.maxName": "*", // "Max"
  "landing.pricing.proName": "*", // "Pro"
  "profile.max": "*", // "⚡ Max"
  "profile.pro": "*", // "Pro"
  "upload.tabYoutube": "*", // "▶️ YouTube"

  // ── Nothing in them to translate: placeholders, a URL, a formula. ──
  "auth.emailPlaceholder": "ja ko si zh", // "you@email.com"
  "common.heatmapDay": "*", // "{date}"
  "dashboard.greetingName": "de es fr hi pt si", // "{greeting}, {name} 👋"
  "dashboard.greetingPlain": "*", // "{greeting} 👋"
  "landing.scrollStory.c3a": "*", // "ATP + NADPH"

  // ── A price, written the way that language writes one. ──
  // The amount is lib/plan.ts's PRICE_USD and never a translator's to change;
  // the notation is entirely theirs. These five write it exactly as English
  // does — "$" in front, "." before the cents — so the string coming out
  // byte-identical is the translation, not the absence of one. de, es and fr
  // write "19,99 $" and pt "US$ 19,99", which is why they are not on this line.
  // tests/price-truth.test.ts holds all ten to the amount either way.
  "landing.pricing.priceFree": "hi ja ko si zh", // "$0"
  "landing.pricing.priceMax": "hi ja ko si zh", // "$39.99"
  "landing.pricing.pricePro": "hi ja ko si zh", // "$19.99"
  "onboarding.usernamePlaceholder": "ja ko si zh", // "yourusername" — usernames are ASCII
  "podcast.minRange": "es fr pt", // "~2-3 min"
  "upload.youtubeLabel": "hi ja si", // "YouTube URL"
  "upload.youtubePlaceholder": "*", // a youtube.com link

  // ── English words these languages have taken as their own. ──
  "dashboard.statPacks": "es fr", // "Packs"
  "feedback.typeBug": "de fr pt zh", // "🐞 Bug"
  "landing.faq.eyebrow": "de fr", // "FAQ"
  "landing.footer.feedback": "de pt", // "Feedback"
  "landing.nav.faq": "de fr", // "FAQ"
  "landing.preview.flashcards": "pt", // "Flashcards" — the heading; the counts say "cartões"
  "leaderboard.levelPacks.one": "es fr", // "{level} · {count} pack"
  "leaderboard.levelPacks.other": "es fr", // "{level} · {count} packs"
  "nav.quiz": "de fr pt", // "Quiz"
  "nav.tutor": "de es pt", // "Tutor"
  "nav.upgrade": "de", // "Upgrade" — das Upgrade; "Hochstufen" is nobody's button
  // The bottom bar's words repeat the three above wherever they fit the bar,
  // which is all of these (tests/nav-labels.test.ts).
  "navShort.quiz": "de fr pt", // "Quiz"
  "navShort.tutor": "de es pt", // "Tutor"
  "navShort.upgrade": "de", // "Upgrade"
  "notes.flashcards": "pt", // "🃏 Flashcards ({count})"
  "pack.flashcards": "pt", // "Flashcards"
  "pack.quiz": "de fr pt", // "Quiz"
  "podcast.pause": "fr", // "Pause"
  "podcast.scriptLabel": "fr", // "Script"
  "review.dashboardNav": "de", // "← Dashboard"
  "themes.label": "de", // "Themes" — and de's aria label says "Theme wechseln"
  "upload.flashcardsHeading": "pt", // "🃏 Flashcards"

  // ── Words that are simply spelled this way in that language. ──
  "achievements.streak_100.title": "fr", // "Centurion"
  "dashboard.statBadges": "fr", // "Badges"
  "deepdive.conceptsCount.one": "fr", // "{count} concept"
  "deepdive.conceptsCount.other": "fr", // "{count} concepts"
  "feedback.typeIdea": "es", // "💡 Idea"
  "landing.comparison.lacks": "es", // "No" — Spanish spells it the same way.
  "knowledge.conceptsCount.one": "fr", // "{count} concept"
  "knowledge.conceptsCount.other": "fr", // "{count} concepts"
  "landing.scrollStory.rev3": "fr", // "Enzymes"
  "nav.sections": "fr", // "Sections"
  "pack.correct": "fr", // "Correct"
  "pack.question": "fr", // "Question"
  "profile.lvlExpert": "fr", // "Expert"
  "quiz.answerCorrect": "fr", // "Correct"
  "quiz.answerWrong": "fr", // "Incorrect"
  "quiz.percentCorrect": "fr", // "{percent}% correct"
  "quiz.questionN": "fr", // "Question {n}"
  "review.question": "fr", // "Question"
  "settings.notifications": "fr", // "Notifications"
  "settings.optional": "de", // "(optional)"
  "upload.question": "fr", // "Question"
  "voiceTutor.conversation": "fr", // "Conversation"
};

/** Whether a `"de fr"`-style allowance covers `locale`. `"*"` covers every locale. */
function covers(where: string | undefined, locale: string): boolean {
  return where === "*" || (where !== undefined && where.split(" ").includes(locale));
}

/** Whether `locale` is allowed to leave `path` in English. */
function allowed(path: string, locale: string): boolean {
  return covers(SAME_AS_ENGLISH[path], locale);
}

const ENGLISH = leaves(en);

test("no locale ships an English string that nobody decided to leave", () => {
  const untranslated: string[] = [];
  for (const [locale, dict] of Object.entries(OTHERS)) {
    const theirs = leaves(dict);
    for (const [path, english] of Object.entries(ENGLISH)) {
      if (theirs[path] === english && !allowed(path, locale)) {
        untranslated.push(`${locale}: ${path} = ${JSON.stringify(english)}`);
      }
    }
  }
  assert.deepEqual(
    untranslated,
    [],
    "these read the same as English — translate them, or say here why they shouldn't be",
  );
});

test("and the list can only shrink", () => {
  // An entry that is no longer true is an entry nobody will question again.
  const expired: string[] = [];
  for (const [path, where] of Object.entries(SAME_AS_ENGLISH)) {
    const locales = where === "*" ? Object.keys(OTHERS) : where.split(" ");
    for (const locale of locales) {
      const dict = OTHERS[locale];
      assert.ok(dict, `${path} is allowed in ${locale}, which is not a language we have`);
      const theirs = leaves(dict)[path];
      if (theirs !== ENGLISH[path]) expired.push(`${locale}: ${path} — now ${JSON.stringify(theirs)}`);
    }
  }
  assert.deepEqual(expired, [], "translated since, or renamed: take them off the list");
});

test("every path on the list is a string a reader can see", () => {
  // A typo'd path is an exemption for nothing, and hides the key it meant.
  const unknown = Object.keys(SAME_AS_ENGLISH).filter((path) => typeof ENGLISH[path] !== "string");
  assert.deepEqual(unknown, [], "not keys in en.ts");
});

/**
 * An English word a locale kept in some strings and translated in others.
 *
 * Each entry proves itself: `english` has to be gone from that dictionary, and
 * `theirs` — the word the locale actually uses — has to still be in it. So an
 * entry cannot quietly become a rule about a word nobody uses.
 */
const OWN_WORD = [
  // Portuguese said "{count} cards" on the home screen, the dashboard, the
  // pack screen and thirty-four other places, and "cartões" in forty.
  { locale: "pt", english: /\b[Cc]ards?\b/, theirs: "cartõe" },
];

test("no locale uses an English word it has its own word for", () => {
  for (const { locale, english, theirs } of OWN_WORD) {
    const dict = leaves(OTHERS[locale]);
    const leaked = Object.entries(dict)
      // `{cards}` is the name of a number being substituted in, not a word.
      .filter(([, value]) => english.test(value.replace(/\{[^}]*\}/g, " ")))
      .map(([path, value]) => `${locale}: ${path} = ${JSON.stringify(value)}`);
    assert.deepEqual(leaked, [], `${locale} says "${theirs}…" everywhere else`);
    assert.ok(
      Object.values(dict).some((value) => value.includes(theirs)),
      `${locale} no longer uses "${theirs}…", so this rule is about nothing`,
    );
  }
});

test("Portuguese counts cards the way the rest of the file does", () => {
  // The three that started this: the home screen, the dashboard and the pack
  // screen, each saying "{count} cards" while pt.ts said "cartões" elsewhere.
  // The pack screen's was `pack.cardsCount`, which turned out to be a key no
  // screen rendered — it went with the other four the `pack.${…}` exemption in
  // tests/dictionary-keys.test.ts had been keeping alive. Two left to hold.
  const theirs = leaves(pt);
  for (const path of ["home.cardsLabel", "dashboard.flashcardsCount"]) {
    assert.equal(theirs[`${path}.one`], "{count} cartão", path);
    assert.equal(theirs[`${path}.other`], "{count} cartões", path);
  }
});

/**
 * The European Portuguese a Brazilian reader does not say.
 *
 * lib/i18n/config.ts serves `pt` as pt-BR — the Intl region, the speech
 * language, and "Brazilian Portuguese" as the language every pack is generated
 * in — and most of pt.ts is written that way: "você", "salvar", "celular". A
 * hundred and fifteen leaves were not. The upload screen said "A ler o teu
 * material…" while it built a pack that would come back in Brazilian; the
 * free-pack cap said "Já usaste os {quota} pacotes gratuitos"; the photo cap
 * named a "foto normal de telemóvel". Most of them were on the error and quota
 * screens, which is to say the ones read when something has gone wrong or is
 * about to cost money.
 *
 * Each alternative is a form Brazil does not use: the "tu" verbs and
 * possessives, the tu imperatives ("tenta de novo", "verifica a ligação") where
 * Brazil says "tente", the "estar a" + infinitive progressive, and the European
 * vocabulary. What the two share — "tem", "pode", "registro", "contato",
 * "guardar", "o porquê" — is not on it. An imperative that doubles as a
 * Brazilian third person is only here capitalised, because "você só faz
 * upgrade" is Brazilian and "Faz upgrade para a desbloquear" is not. The edges
 * are letter lookarounds, since `\b` is ASCII-only here and would split
 * "telemóvel"; the one in front also keeps "compartilhar" from reading as
 * "partilhar".
 */
const PT_PT = new RegExp(
  "(?<!\\p{L})(?:" +
    [
      "usaste|chegaste|copiaste|convidaste|[Ff]oste|saíste|[Tt]ens|[Pp]odes|precisares|entrares|[Ee]stás|Voltas|[Vv]ais|[Qq]ueres|[Ff]icas",
      "[Tt]eus?|[Tt]uas?",
      "Tenta|[Tt]enta (?:de novo|outra vez|mais uma vez|com|um|uma)|Verifica|[Vv]erifica a|Muda para|[Tt]oca (?:em|para)|Adiciona|[Ii]nicia sessão|[Dd]efine a|Escolhe|Experimenta|Faz upgrade|Cria uma",
      "\\p{L}+-(?:te|lhe)",
      "^A (?:ler|escrever|criar|pensar|extrair|entrar|carregar|gerar|preparar|enviar)",
      "(?:estás?|estão|estar|estou) (?:mesmo )?a \\p{L}{3,}[aei]r",
      "[Aa]pontamentos|[Tt]elemóve(?:l|is)|[Uu]tilizador(?:es)?|[Pp]artilh\\p{L}*|ecrã|registar|registad[oa]s?|registo|[Ff]icheiros?|aceder|contact\\p{L}*|ligação|connosco|secç\\p{L}*|\\p{L}+ámos",
    ].join("|") +
    ")(?!\\p{L})",
  "u",
);

test("Portuguese is Brazilian, as config.ts says", () => {
  // The premise first: if `pt` is ever re-declared as European Portuguese,
  // this is the test that has to go, not the file that has to change.
  assert.equal(bcp47("pt"), "pt-BR");
  assert.match(LOCALE_ENGLISH_NAMES.pt, /Brazilian/);
  const european = Object.entries(leaves(pt))
    .filter(([, value]) => PT_PT.test(value))
    .map(([path, value]) => `pt: ${path} = ${JSON.stringify(value)} (${value.match(PT_PT)?.[0]})`);
  assert.deepEqual(european, []);
});

/**
 * The locales that write in a script with no Latin letters in it.
 *
 * Which is what makes the scan below possible at all: in German or Portuguese a
 * stray English word is a needle in a haystack of Latin letters, and in Sinhala
 * it is the only Latin on the line.
 */
const NON_LATIN: Record<string, unknown> = { hi, ja, ko, si, zh };

/**
 * Latin words those locales are allowed to keep, and which of them may keep it.
 * `"*"` is every one of them.
 *
 * Adding a line here is a claim that a reader of that language would see this
 * word in Latin letters — a brand, a file extension, a key on their keyboard,
 * something the app needs typed character for character — and not that nobody
 * has got round to it. Checked the other way below, so a word that stops
 * appearing has to come off the list.
 */
const LATIN_OK: Record<string, string> = {
  // ── Names. Ours, and other people's products. ──
  AI: "*", Anki: "*", Apple: "*", Chrome: "*", Edge: "*", Google: "*", Max: "*",
  PowerPoint: "*", Pro: "*", Quizlet: "*", Safari: "*", Stydra: "*", Word: "*",
  XP: "*", YouTube: "*",
  Lemon: "*", Squeezy: "*", // Lemon Squeezy, the payment processor /upgrade's trust line names
  stydra: "*", // the pack filename in the landing preview

  // ── File types and units. Latin in every language. ──
  doc: "*", docx: "*", GIF: "*", JPG: "*", MB: "*", PDF: "*", PNG: "*",
  ppt: "*", pptx: "*", txt: "*", WebP: "*",
  md: "*", // uploads.browseHint / unsupported — .md notes go into the box (w40)
  CSV: "*", // landing.faq.a2 — the export downloads as a .csv (app/pack/[id])
  hwp: "*", HEIC: "*", // uploads.unsupportedHwp / unsupportedHeic — the refused file, named as its icon names it (w54)
  URL: "hi ja si", // zh writes 网址

  // ── The demo pack's own content: notation, and the notes file it opens. ──
  ATP: "*", bio: "*", DNA: "*", lecture: "*", NADPH: "*", SN: "*",
  chemiosmosis: "si", XVI: "hi",

  // ── Keys printed on the keyboard the reader is looking at. ──
  Ctrl: "*", Enter: "*", Space: "hi si",

  // ── Words the reader has to match on screen or type character for
  //    character. Translating these would make the instruction wrong. ──
  DELETE: "*", // settings.typeDeletePlaceholder — the confirmation word
  Add: "hi si", Home: "hi si", Screen: "hi si", to: "hi si", // iOS's “Add to Home Screen”
  Share: "si", // YouTube and iOS both ship no Sinhala UI, so the button says this
  aapkausername: "hi", yourusername: "ja ko si zh", // usernames are ASCII

  // ── Taken into the language. ──
  bug: "zh", Bug: "zh", // as ordinary in Chinese tech speech as it is in English
};

/** The Latin words in `value`, ignoring what is not language. */
function latinWords(value: string): string[] {
  const text = value
    // A placeholder is the name of a value being substituted in, not a word —
    // and `{count}`, `{name}` and `{easy}` are what made the first pass of this
    // scan unreadable.
    .replace(/\{[^}]*\}/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\S+@\S+/g, " ");
  return [...text.matchAll(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)]
    .map((m) => m[0])
    // One letter is notation, not language: "B)" numbers a multiple-choice
    // option, "x²" is a variable and "H+" is an ion, all three in demo cards.
    .filter((word) => word.length > 1);
}

/** Whether `locale` has been allowed to keep the Latin word `word`. */
function keepsLatin(word: string, locale: string): boolean {
  return covers(LATIN_OK[word], locale);
}

/** Every Latin word in `dict` that `locale` was never allowed to keep. */
function latinLeaks(dict: unknown, locale: string): string[] {
  const found: string[] = [];
  for (const [path, value] of Object.entries(leaves(dict))) {
    for (const word of latinWords(value)) {
      if (!keepsLatin(word, locale)) found.push(`${path} — "${word}" in ${JSON.stringify(value)}`);
    }
  }
  return found;
}

test("the scan can tell an English word from a name", () => {
  // The rule below passes by finding nothing — which is also what a scan that
  // has quietly stopped looking returns. So: the same code, over a dictionary
  // whose answers are known.
  const sinhala = {
    name: "ආයුබෝවන්, Stydra",     // a name, and allowed everywhere
    notation: "පිළිතුර H+ සහ x²",  // a single letter is notation, not language
    placeholder: "{count} කාඩ්පත්", // a placeholder is the name of a value
    save: "නැවත Save ඔබන්න",       // this one
  };
  assert.deepEqual(latinLeaks(sinhala, "si"), ['save — "Save" in "නැවත Save ඔබන්න"']);

  // And an allowance belongs to a locale, not to the app: "Share" is Sinhala's
  // because YouTube ships no Sinhala UI to read the button off, and Hindi has
  // its own word because YouTube gave it one.
  assert.deepEqual(latinLeaks({ hint: "Share ඔබන්න" }, "si"), []);
  assert.equal(latinLeaks({ hint: "Share दबाएँ" }, "hi").length, 1);
});

test("no non-Latin locale carries an English word nobody decided to keep", () => {
  const leaked = Object.entries(NON_LATIN).flatMap(([locale, dict]) =>
    latinLeaks(dict, locale).map((leak) => `${locale}: ${leak}`),
  );
  assert.deepEqual(
    leaked,
    [],
    "these leave a Latin word in a script that has none — translate it, or say here why it stays",
  );
});

test("and that list can only shrink too", () => {
  const expired: string[] = [];
  for (const [word, where] of Object.entries(LATIN_OK)) {
    const locales = where === "*" ? Object.keys(NON_LATIN) : where.split(" ");
    for (const locale of locales) {
      const dict = NON_LATIN[locale];
      assert.ok(dict, `"${word}" is allowed in ${locale}, which is not a language we have`);
      const used = Object.values(leaves(dict)).some((value) => latinWords(value).includes(word));
      if (!used) expired.push(`${locale}: "${word}"`);
    }
  }
  assert.deepEqual(expired, [], "no longer anywhere in that dictionary: take them off the list");
});

test("the four are the ones with no Latin letters of their own", () => {
  // A locale added here that does write in Latin would exempt its whole
  // vocabulary on the first run, and the list would look like it was passing.
  for (const [locale, dict] of Object.entries(NON_LATIN)) {
    const values = Object.values(leaves(dict));
    const latin = values.filter((value) => latinWords(value).length > 0).length;
    assert.ok(
      latin / values.length < 0.2,
      `${locale}: ${latin} of ${values.length} strings carry Latin — is this a Latin-script language?`,
    );
  }
});
