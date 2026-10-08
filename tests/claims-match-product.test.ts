/**
 * What the site says the tutor, the quiz and Recall Mode read — held to what
 * the code hands them.
 *
 * For weeks the landing page, the FAQ, three /vs pages, the site description
 * and llms.txt told students, in ten languages, that "an AI tutor has read the
 * same notes", that a missed question is explained "pulled from your own
 * notes", and that Recall Mode "marks what you wrote against the source". None
 * of it was true on the day it was written:
 *
 *  - `/api/grade` is given `{ question, correctAnswer, userAnswer, language }`.
 *    A recall attempt is graded against the answer on the card. The notes are
 *    not in the request and never were.
 *  - `packs.source_text` does not exist in production (lib/pack-source.ts), so
 *    the tutor answers from the cards of the packs it is handed and the quiz
 *    from ten cards. The notes were thrown away when the pack was made.
 *  - `/api/quiz-explain` writes "why you got it wrong" from `EXPLAIN_CARDS`
 *    cards, column or no column.
 *  - `/podcast` writes the audio recap from the pack's guide, key terms and
 *    cards (`readPackNotes` in lib/pack-content.ts, named for the route's
 *    `notes` field and not for the notes). The toolkit still called it "your
 *    notes as a 2-minute audio recap", and /vs/turbolearn, llms.txt and three
 *    rivals' parity lines said the same.
 *
 * Each claim is only as false as the code under it, so each family of claim
 * is tied to the premise that makes it false, read from the source that holds
 * it. When the owner runs `db/pack-source-text.sql` and whoever restores "the
 * tutor knows your notes" changes the sentence in lib/pack-source.ts that says
 * the column is missing, the tutor family stops being checked and says why in
 * the skip, and the premises test names the one line here to delete with it.
 * Nothing else moves, because grading and the explanation do not read the notes
 * with the column either. A premise that goes missing turns its family off
 * rather than on — a guard that fails on a claim the code has since made true
 * is a guard somebody deletes — but never quietly.
 *
 * What is scanned is where a student or a crawler reads these claims: every
 * string in the English dictionary (the other nine are translations of it and
 * are held to it by tests/i18n), every /vs page, the pages carrying the site
 * description and the lecture landing page, the rivals' parity lines on
 * lib/comparison.ts (rendered under "What both tools do", so they are claims
 * about Stydra too), and llms.txt as served. Generation claims — flashcards
 * "written from your own material", a pack "from the same notes" — are true,
 * and the matchers below are built so they pass; the self-test at the bottom
 * holds both directions against the sentences that actually shipped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { RIVALS } from "../lib/comparison";
import { LOCALES } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import si from "../lib/i18n/dictionaries/si";
import { llmsTxt } from "../lib/llms-txt";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── The premises ────────────────────────────────────────────────────────────

/** The one sentence that says the notes are not kept. Changing it is the switch. */
const COLUMN_MISSING = src("lib/pack-source.ts").includes(
  "`packs.source_text` does not exist in production",
);

/**
 * Whether a route reads the notes. Comments out first: the routes explain in
 * prose why they don't, and that prose names the column.
 */
const readsNotes = (rel: string) => /\breadSourceText\b|\bsource_text\b/.test(withoutComments(src(rel)));

const GRADE_ROUTE = withoutComments(src("app/api/grade/route.ts"));
const GRADES_ON_CARD =
  /\bconst\s*\{[^}]*\bcorrectAnswer\b[^}]*\}\s*=\s*body\b/.test(GRADE_ROUTE) &&
  !readsNotes("app/api/grade/route.ts");

const EXPLAINS_FROM_CARDS =
  /\bEXPLAIN_CARDS\b/.test(withoutComments(src("app/api/quiz-explain/route.ts"))) &&
  !readsNotes("app/api/quiz-explain/route.ts");

/**
 * The recap's script is written from what /podcast sends: the pack's three
 * arrays, read by lib/pack-content.ts. None of the three files reads the notes.
 */
const RECAPS_FROM_PACK =
  /\bcontent\.flashcards\b/.test(withoutComments(src("app/podcast/page.tsx"))) &&
  !readsNotes("app/podcast/page.tsx") &&
  !readsNotes("app/api/podcast/route.ts") &&
  !readsNotes("lib/pack-content.ts");

/** Output follows the interface language and says so even over English notes. */
const LANGUAGE_IS_LOCALE = src("lib/i18n/content-language.ts").includes(
  "Even if the source material is in English",
);

// ── The matchers ────────────────────────────────────────────────────────────

/** What a student pasted, in the words the copy has used for it. */
const NOTES = String.raw`(?:notes|material|source|lecture|document|upload|pdf|slides)`;
/** Everything allowed between a verb and that noun: "the same", "your own study". */
const OWNER = String.raw`(?:all\s+)?(?:the\s+same\s+|your\s+|the\s+|their\s+|its\s+)?(?:own\s+)?(?:study\s+|source\s+|original\s+)?`;
/**
 * "the lecture's cards" is a thing made from the lecture, not the lecture. The
 * lookahead keeps the corrected /youtube-to-notes line from reading as the old one.
 */
const NOT_DERIVED = String.raw`(?!(?:'|’)s\s+(?:cards|deck|pack|flashcards))`;

type Family = "recall" | "tutor" | "explain" | "recap" | "language";

const RECALL: readonly RegExp[] = [
  // "marks what you wrote against the source", "graded against your material"
  new RegExp(String.raw`\b(?:grad|mark|check|compar|judg|scor)\w*\b[^.!?]{0,80}?\bagainst\s+${OWNER}${NOTES}\b`, "i"),
  // "an AI tutor has read the same notes, and Recall Mode grades … against them"
  new RegExp(String.raw`\b${NOTES}\b[^.!?]*?\b(?:grad|mark|check|judg|scor)\w*\b[^.!?]{0,60}?\bagainst\s+(?:them|it)\b`, "i"),
];

/** A verb that says the reader has the notes, followed by the notes. */
const HAS_THE_NOTES = new RegExp(
  String.raw`\b(?:knows?|knowing|has\s+read|have\s+read|reads?|answers?\s+from|answering\s+from|pull(?:s|ed|ing)?\s+from|drawn\s+from|draws?\s+(?:from|on)|drawing\s+(?:from|on)|written(?:\s+out)?\s+from|writes?\s+from|using|uses|over)\s+${OWNER}${NOTES}\b${NOT_DERIVED}`,
  "i",
);
/** "has the lecture in front of it" — and not "has the lecture's cards in front of it". */
const IN_FRONT_OF_IT = new RegExp(String.raw`\bhas\s+${OWNER}${NOTES}\s+in\s+front\s+of\b`, "i");
/** An explanation quoting the notes back: "your notes say the nucleus stores DNA". */
const NOTES_SAY = /\b(?:your|the)\s+(?:own\s+)?notes\s+(?:say|says|said)\b/i;

const TUTOR_SUBJECT = /\b(?:tutor|chat)\b/i;
const EXPLAIN_SUBJECT = /\b(?:explain\w*|explanation|why|misconception\w*)\b/i;

/**
 * "an audio recap of your notes", "your notes as a 2-minute audio recap". A
 * recap "of the pack" or "of what you're studying" is what it is, and a
 * summary of the notes is what a study guide is — hence the subject below.
 */
const RECAP: readonly RegExp[] = [
  new RegExp(String.raw`\b(?:recap|version|summary|podcast)\s+of\s+${OWNER}${NOTES}\b${NOT_DERIVED}`, "i"),
  new RegExp(String.raw`\b(?:your|the|their)\s+(?:own\s+)?(?:study\s+)?${NOTES}\s+as\s+an?\b[^.!?]{0,30}?\b(?:recap|podcast|audio)\b`, "i"),
];
const RECAP_SUBJECT = /\b(?:audio|podcast\w*|recaps?|listen\w*|spoken)\b/i;

const LANGUAGE: readonly RegExp[] = [
  new RegExp(String.raw`\blanguage\s+${OWNER}${NOTES}\s+(?:is|are)\s+(?:written\s+)?in\b`, "i"),
  new RegExp(String.raw`\bsame\s+language\s+as\s+${OWNER}${NOTES}\b`, "i"),
];

/**
 * Which false families a sentence claims. `where` is read for its subject only
 * — a dictionary key such as `toolkit.demoWhy` says what a fragment is part of
 * when the fragment itself does not.
 */
function claims(sentence: string, where = ""): Family[] {
  const out: Family[] = [];
  // camelCase apart, so `demoWhy` offers "Why" as a word.
  const about = `${where.replace(/([a-z])([A-Z])/g, "$1 $2")} ${sentence}`;
  if (RECALL.some((re) => re.test(sentence))) out.push("recall");
  const hasNotes = HAS_THE_NOTES.test(sentence) || IN_FRONT_OF_IT.test(sentence) || NOTES_SAY.test(sentence);
  if (hasNotes && TUTOR_SUBJECT.test(about)) out.push("tutor");
  if (hasNotes && EXPLAIN_SUBJECT.test(about)) out.push("explain");
  if (RECAP.some((re) => re.test(sentence)) && RECAP_SUBJECT.test(about)) out.push("recap");
  if (LANGUAGE.some((re) => re.test(sentence))) out.push("language");
  return out;
}

// ── What is read ────────────────────────────────────────────────────────────

type Sentence = { where: string; text: string };

/**
 * Sentences, not strings: "an AI tutor has read the same notes" and "your notes
 * become a study guide" sit in one FAQ answer, and only one of them is false.
 */
const sentencesOf = (text: string) =>
  text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);

function dictionarySentences(): Sentence[] {
  const out: Sentence[] = [];
  const walk = (value: unknown, path: string) => {
    if (typeof value === "string") {
      for (const text of sentencesOf(value)) out.push({ where: `en.ts ${path}`, text });
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(en, "");
  return out;
}

/**
 * A page's words, out of its source. Split on the characters that end a string
 * or a piece of JSX text as well as on sentence ends, so `p.text` and a tag's
 * attributes never run into the copy beside them.
 */
function pageSentences(rel: string): Sentence[] {
  return withoutComments(src(rel))
    .split(/[{}<>"`;]|(?<=[.!?])\s+/)
    .flatMap(sentencesOf)
    .map((text) => ({ where: rel, text }));
}

const ROOT = join(import.meta.dirname, "..");
/** Every .tsx under app/vs — the pages and the share images drawn beside them. */
const VS_PAGES = readdirSync(join(ROOT, "app", "vs"), { recursive: true })
  .map(String)
  .filter((rel) => rel.endsWith(".tsx"))
  .map((rel) => `app/vs/${rel.split("\\").join("/")}`)
  .sort();

/** Where the site description and the lecture pitch live, beside the /vs pages. */
const OTHER_PAGES = ["app/layout.tsx", "app/page.tsx", "app/youtube-to-notes/page.tsx"];

const SURFACES: Record<string, Sentence[]> = {
  "the English dictionary": dictionarySentences(),
  "the /vs pages": VS_PAGES.flatMap(pageSentences),
  "the site description and /youtube-to-notes": OTHER_PAGES.flatMap(pageSentences),
  "the rivals' parity lines": RIVALS.flatMap((r) =>
    r.parity.flatMap((p) => sentencesOf(p.text).map((text) => ({ where: `lib/comparison.ts ${r.name}`, text }))),
  ),
  "llms.txt": sentencesOf(llmsTxt()).map((text) => ({ where: "llms.txt", text })),
};

function offenders(family: Family): string[] {
  return Object.values(SURFACES)
    .flat()
    .filter((s) => claims(s.text, s.where).includes(family))
    .map((s) => `${s.where}: ${s.text}`);
}

// ── The guards ──────────────────────────────────────────────────────────────

test(
  "nothing says Recall Mode grades against the notes — /api/grade is handed the card's answer",
  { skip: GRADES_ON_CARD ? false : "app/api/grade/route.ts no longer reads only correctAnswer — re-read what it grades against before re-enabling" },
  () => {
    assert.deepEqual(
      offenders("recall"),
      [],
      "a recall attempt is graded against the answer on the card; say that, not 'against your notes'",
    );
  },
);

test(
  "nothing says the tutor has read the notes — packs.source_text does not exist in production",
  { skip: COLUMN_MISSING ? false : "lib/pack-source.ts no longer says the column is missing, so the tutor may read the notes of packs saved since" },
  () => {
    assert.deepEqual(
      offenders("tutor"),
      [],
      "the tutor answers from the cards of the packs it is handed (lib/card-context.ts); see OWNER-DO-THIS.md item 3b",
    );
  },
);

test(
  "nothing says a missed question is explained from the notes — /api/quiz-explain reads cards",
  { skip: EXPLAINS_FROM_CARDS ? false : "app/api/quiz-explain/route.ts no longer builds from EXPLAIN_CARDS alone" },
  () => {
    assert.deepEqual(offenders("explain"), [], "the explanation is written from the cards in the pack");
  },
);

test(
  "nothing says the audio recap is of the notes — /podcast writes it from the pack",
  { skip: RECAPS_FROM_PACK ? false : "app/podcast/page.tsx no longer builds the recap from the pack's guide, terms and cards" },
  () => {
    assert.deepEqual(
      offenders("recap"),
      [],
      "the recap is written from the pack's guide, key terms and cards; say 'of a pack' or 'of what you're studying'",
    );
  },
);

test(
  "nothing says the output follows the notes' language — it follows the one the student picked",
  { skip: LANGUAGE_IS_LOCALE ? false : "lib/i18n/content-language.ts no longer says the locale wins over English notes" },
  () => {
    assert.deepEqual(offenders("language"), [], "languageInstruction() takes the interface locale, not the notes' language");
  },
);

test("the empty dashboard promises the same number of seconds as the page that brought the student in", () => {
  // The landing eyebrow, the how-it-works step, the footer line and the
  // reminder mail all say a pack takes about 20 seconds. The first screen a
  // new account sees with no pack on it said about 8, in ten languages: a
  // promise two and a half times the one the student signed up on, read at the
  // moment before the first Generate. One number per sentence, and the same one.
  const seconds = (s: string) => s.match(/\d+/g) ?? [];
  const all = { en, es, fr, pt, de, hi, zh, ja, ko, si };
  assert.deepEqual(Object.keys(all).sort(), [...LOCALES].sort(), "a locale was added — hold its dashboard to its landing too");
  for (const locale of LOCALES) {
    const eyebrow = seconds(all[locale].landing.hero.eyebrow);
    const empty = seconds(all[locale].dashboard.emptyBody);
    assert.equal(eyebrow.length, 1, `${locale} landing.hero.eyebrow no longer quotes one number: ${all[locale].landing.hero.eyebrow}`);
    assert.deepEqual(empty, eyebrow, `${locale} dashboard.emptyBody: ${all[locale].dashboard.emptyBody}`);
    assert.deepEqual(empty, seconds(en.landing.hero.eyebrow), `${locale} quotes a different time from English`);
  }
});

test("the premises are the ones this file was written against", () => {
  // Each is what turns a family on. Asserted, so that the day one flips the
  // skip above is not the only line in the output that says so — and so that
  // a premise that was never true (a typo in the sentence it looks for) cannot
  // leave its family skipped from the first run.
  assert.equal(COLUMN_MISSING, true, "lib/pack-source.ts: if the column now exists, delete this line and let the tutor claims back");
  assert.equal(GRADES_ON_CARD, true, "app/api/grade/route.ts should destructure correctAnswer and read no notes");
  assert.equal(EXPLAINS_FROM_CARDS, true, "app/api/quiz-explain/route.ts should build from EXPLAIN_CARDS and read no notes");
  assert.equal(RECAPS_FROM_PACK, true, "app/podcast/page.tsx should build the recap from content.flashcards and read no notes");
  assert.equal(LANGUAGE_IS_LOCALE, true, "lib/i18n/content-language.ts should tell the model to teach in the picked language");
});

test("the scan reaches the copy it exists for", () => {
  // A guard of this shape passes on text it can no longer find. So each surface
  // must still be there, and must still talk about the tutor or about grading —
  // which is what makes an empty offender list mean something.
  assert.ok(SURFACES["the English dictionary"].length > 1000, "en.ts should yield well over a thousand sentences");
  assert.deepEqual(
    VS_PAGES.filter((rel) => rel.endsWith("/page.tsx")),
    ["app/vs/anki/page.tsx", "app/vs/quizlet/page.tsx", "app/vs/solvely/page.tsx", "app/vs/turbolearn/page.tsx"],
    "a /vs page was added or moved — it is scanned automatically, update this list",
  );
  assert.ok(RIVALS.length >= 4, "lib/comparison.ts lost its rivals");
  for (const [name, sentences] of Object.entries(SURFACES)) {
    if (name === "the rivals' parity lines") continue;
    assert.ok(
      sentences.some((s) => /\b(?:tutor|chat|grad\w*|marks?)\b/i.test(s.text)),
      `${name}: no sentence mentions the tutor or grading any more — is this still the right text to scan?`,
    );
  }
  assert.ok(
    SURFACES["the rivals' parity lines"].some((s) => /\bchat\b/i.test(s.text)),
    "no rival's parity line mentions the chat — the capability this surface is scanned for",
  );
  assert.ok(
    SURFACES["the rivals' parity lines"].some((s) => RECAP_SUBJECT.test(s.text)),
    "no rival's parity line mentions the audio recap any more — the recap family has nothing to read there",
  );
});

// ── The matchers, held to what actually shipped ────────────────────────────

test("the matchers catch the sentences that shipped false", () => {
  const shipped: [string, Family, string?][] = [
    ["Inside Stydra, your notes become a study guide, flashcards and a quiz in one pack; the cards are scheduled with spaced repetition, an AI tutor has read the same notes, and Recall Mode grades what you write from memory against them.", "recall"],
    ["Inside Stydra, your notes become a study guide, flashcards and a quiz in one pack; the cards are scheduled with spaced repetition, an AI tutor has read the same notes, and Recall Mode grades what you write from memory against them.", "tutor"],
    ["Its distinguishing feature is that it grades free-text recall: the card stays hidden, the student types the answer in their own words, and the answer is marked against the source material rather than merely revealed.", "recall"],
    ["Recall Mode hides the answer and the attempt is graded against the source with the specific parts they missed named.", "recall"],
    ["Stydra takes a couple of sentences in your own words, and marks them against the source material: which parts you had, which you missed, and what you said that isn’t right.", "recall"],
    ["Stydra grades the meaning of what you wrote against your material, and a live voice tutor you can actually talk to.", "recall"],
    ["A tutor that knows your notes", "tutor"],
    ["Unlimited packs and an AI tutor that knows your own notes.", "tutor"],
    ["Spaced repetition, an AI tutor that knows your material, and audio recaps.", "tutor"],
    ["AI chat over your own notes", "tutor"],
    ["An AI chat that has read your material, and a live voice tutor you can talk to about it.", "tutor"],
    ["An AI chat that answers from your own study material", "tutor"],
    ["A live voice tutor that knows the lecture’s content", "tutor"],
    ["Go straight into the deck, take the quiz, or open the voice tutor (a Pro feature) and talk the topic through with something that has the lecture in front of it.", "tutor"],
    ["Miss a question and the why is explained instantly — pulled from your own notes, not a generic answer.", "explain"],
    ["Miss a quiz question and Stydra explains why — pulling from your own notes.", "explain"],
    ["Miss a quiz question and Stydra explains the specific misconception using your own material, not a generic definition.", "explain"],
    ["When you miss one, you get the misconception behind it written out from your own material, rather than the right answer repeated.", "explain"],
    ["your notes say the nucleus stores DNA — mitochondria make ATP.", "explain", "toolkit.demoWhy"],
    ["Your notes as a 2-minute audio recap.", "recap", "toolkit.tkPodcastDesc"],
    ["Audio recap of your material", "recap"],
    ["An audio version of your notes to listen to", "recap"],
    ["A podcast version of your material to listen to", "recap"],
    ["Unlimited tutor replies and deep-dive articles are on Pro; the audio recap of your notes is on Max.", "recap"],
    ["- An audio recap of the material (Max plan only).", "recap"],
    ["Stydra is in ten languages, and it generates study material in the language your notes are in.", "language"],
  ];
  for (const [sentence, family, where] of shipped) {
    assert.ok(claims(sentence, where).includes(family), `should read as a ${family} claim: ${sentence}`);
  }
});

test("the matchers pass the sentences that are true", () => {
  const honest: [string, string?][] = [
    ["Recall Mode hides the answer; what you type is graded against the answer on the card, which was written from your notes."],
    ["Inside Stydra, your notes become a study guide, flashcards and a quiz in one pack; the cards are scheduled with spaced repetition, an AI tutor works from the same cards, and Recall Mode grades what you write from memory against the answer on each card."],
    ["Flashcards written from the student's own material, one idea per card, editable."],
    ["Pro builds {cards} flashcards from the same notes, and the tutor answers about them."],
    ["Built from your own material, while you watch."],
    ["A tutor that knows your packs"],
    ["Talk the topic through with a tutor that has the lecture’s cards in front of it."],
    ["A live voice tutor that knows the deck made from the lecture"],
    ["Miss a quiz question and Stydra explains why — drawing on the cards in your pack."],
    ["your cards say the nucleus stores DNA — mitochondria make ATP.", "toolkit.demoWhy"],
    ["Any study pack as a 2-minute audio recap.", "toolkit.tkPodcastDesc"],
    ["Audio recap of what you’re studying"],
    ["An audio recap of the pack (Max plan only)."],
    ["Turn any study pack into a 2-3 minute audio recap you can listen to anywhere."],
    ["An audio recap of the lecture’s cards, for the walk to campus."],
    ["A study guide that is a summary of your notes, step by step."],
    ["The answer is graded on its meaning against the card's answer rather than merely revealed."],
    ["The packs, quiz explanations, recall feedback and tutor answer in whichever of those you pick, even when your notes are in English."],
  ];
  for (const [sentence, where] of honest) {
    assert.deepEqual(claims(sentence, where), [], `should not read as a claim: ${sentence}`);
  }
});
