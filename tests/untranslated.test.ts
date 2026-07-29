/**
 * The translation that is still English.
 *
 * `Dictionary = typeof en` catches a locale that is missing a key, and
 * tests/i18n.test.ts catches one whose placeholders drifted. Neither can see
 * the failure that is easiest to commit: adding a key means adding it to all
 * nine files, and the quickest way to make eight of them typecheck is to paste
 * the English in. The key is there, the placeholders match, and the reader gets
 * a sentence in a language they may not have.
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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const OTHERS: Record<string, unknown> = { de, es, fr, hi, ja, pt, si, zh };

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
 * Paths allowed to read exactly like English, and where. `"*"` is all eight.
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
  "auth.emailPlaceholder": "ja si zh", // "you@email.com"
  "common.heatmapDay": "*", // "{date}"
  "dashboard.greetingName": "de es fr hi pt si", // "{greeting}, {name} 👋"
  "dashboard.greetingPlain": "*", // "{greeting} 👋"
  "landing.scrollStory.c3a": "*", // "ATP + NADPH"
  "onboarding.usernamePlaceholder": "ja si zh", // "yourusername" — usernames are ASCII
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
  "notes.flashcards": "pt", // "🃏 Flashcards ({count})"
  "pack.flashcards": "pt", // "Flashcards"
  "pack.quiz": "de fr pt", // "Quiz"
  "podcast.pause": "fr", // "Pause"
  "podcast.scriptLabel": "fr", // "Script"
  "review.dashboardNav": "de", // "← Dashboard"
  "themes.label": "de", // "Themes" — and de's aria label says "Theme wechseln"
  "upload.flashcardsHeading": "pt", // "🃏 Flashcards"
  "voiceTutor.tutorLabel": "de es pt", // "Tutor"

  // ── Words that are simply spelled this way in that language. ──
  "achievements.streak_100.title": "fr", // "Centurion"
  "dashboard.statBadges": "fr", // "Badges"
  "deepdive.conceptsCount.one": "fr", // "{count} concept"
  "deepdive.conceptsCount.other": "fr", // "{count} concepts"
  "feedback.typeIdea": "es", // "💡 Idea"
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
};

/** Whether `locale` is allowed to leave `path` in English. */
function allowed(path: string, locale: string): boolean {
  const where = SAME_AS_ENGLISH[path];
  return where === "*" || (where !== undefined && where.split(" ").includes(locale));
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
