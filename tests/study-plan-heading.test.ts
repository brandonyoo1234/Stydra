/**
 * A study plan keeps its shape in the language it was written in.
 *
 * `/api/study-plan` asks the model to open each day as `Day N: [date label]`
 * (until w45 it asked for `Day N — [Date label]: [tasks]`, and plans in that
 * shape are still stored on students' devices) and then appends
 * `languageInstruction`, which is an all-caps instruction to write every
 * sentence in the student's language. So the headings come back as "Día 1",
 * "1日目", "දින 1" — and the pack screen decided which lines were headings
 * with `/^day\s*\d/i`, the English word spelled out. Nine locales in ten got a
 * plan with no headings at all: a week of tasks as one undifferentiated block
 * of muted text, under a line that said "Day 2 of 5" in their own language.
 *
 * The rule this holds is not a list of ten translations. It is that the
 * heading is found by its structure — a short label carrying the day's number,
 * then a separator — because the structure is the part the prompt fixed and the
 * words are the part it handed to the model. A table of nouns would be wrong
 * the first time a model wrote "DÍA" or put the number first.
 *
 * Which is why this is a corpus and not a list of examples. Every heading a
 * plan could plausibly open a day with is generated — eleven ways of writing
 * the day, seven day numbers, five separators, three kinds of markdown
 * decoration — and the old predicate is reimplemented below and run over the
 * same corpus. The suite fails unless a stated minimum of those cases actually
 * tell the two apart, so a fix that happened to accept everything, or one that
 * quietly reverted, cannot pass by agreeing with the corpus.
 *
 * The negatives carry the other half. A rule that says yes to every line would
 * discriminate beautifully and be worthless, so the body lines of a plan —
 * bullets, numbered tasks, chapter headers, the closing note — have to be
 * rejected by the new rule and by the old one both, which is the part that
 * makes the pill a claim the screen can support.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { isPlanDayHeading } from "../lib/study-plan-text";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * What the pack screen used to do, kept here so the corpus can be put on trial
 * against it. Deleting this and asserting the new behaviour alone would be a
 * test that passes on the day the fix is reverted.
 */
function englishOnly(line: string): boolean {
  return /^day\s*\d/i.test(line.trim());
}

/** Devanagari numerals, which a Hindi plan may well be numbered in. */
const DEVANAGARI = "०१२३४५६७८९";
const inDevanagari = (n: number) =>
  String(n).replace(/\d/g, (d) => DEVANAGARI[Number(d)]);

type Sample = {
  /** A name for the failure message, not a locale code. */
  name: string;
  /** How this language writes the day and its number, as a model writes it. */
  label: (n: number) => string;
  /** The date label the prompt asks for after the separator. */
  date: string;
  /** The two or three concrete tasks the prompt asks for after that. */
  tasks: string;
  /** Lines from the body of a plan in this language. None of them is a day. */
  body: string[];
};

/**
 * The ten locales the app ships in, plus Hindi numbered the way Hindi numbers
 * things. Written out rather than generated, because the point of the corpus is
 * that these are the strings a model actually returns.
 */
const SAMPLES: Sample[] = [
  {
    name: "en",
    label: (n) => `Day ${n}`,
    date: "Monday, Aug 18",
    tasks: "Review chapter 3 and 20 flashcards",
    body: [
      "Review chapter 3 and the 20 cards you rated hard",
      "Chapter 3: mitosis and meiosis",
      "You have got this — one week is plenty of time!",
    ],
  },
  {
    name: "es",
    label: (n) => `Día ${n}`,
    date: "lunes 18 de agosto",
    tasks: "Repasar el capítulo 3 y 20 tarjetas",
    body: [
      "Repasar el capítulo 3 y las 20 tarjetas difíciles",
      "Capítulo 3: mitosis y meiosis",
      "¡Tú puedes con esto!",
    ],
  },
  {
    name: "fr",
    label: (n) => `Jour ${n}`,
    date: "lundi 18 août",
    tasks: "Réviser le chapitre 3 et 20 cartes",
    body: [
      "Réviser le chapitre 3 et les 20 cartes difficiles",
      "Chapitre 3 : la mitose et la méiose",
      "Tu vas y arriver !",
    ],
  },
  {
    name: "pt",
    label: (n) => `Dia ${n}`,
    date: "segunda-feira, 18 de agosto",
    tasks: "Revisar o capítulo 3 e 20 cartões",
    body: [
      "Revisar o capítulo 3 e os 20 cartões difíceis",
      "Capítulo 3: mitose e meiose",
      "Você consegue!",
    ],
  },
  {
    name: "de",
    label: (n) => `Tag ${n}`,
    date: "Montag, 18. August",
    tasks: "Kapitel 3 und 20 Karten wiederholen",
    body: [
      "Kapitel 3 und die 20 schweren Karten wiederholen",
      "Kapitel 3: Mitose und Meiose",
      "Du schaffst das!",
    ],
  },
  {
    name: "hi",
    label: (n) => `दिन ${n}`,
    date: "सोमवार, 18 अगस्त",
    tasks: "अध्याय 3 और 20 कार्ड दोहराएं",
    body: [
      "अध्याय 3 और 20 कठिन कार्ड दोहराएं",
      "आप यह कर सकते हैं!",
    ],
  },
  {
    name: "hi (देवनागरी अंक)",
    label: (n) => `दिन ${inDevanagari(n)}`,
    date: `सोमवार, ${inDevanagari(18)} अगस्त`,
    tasks: `अध्याय ${inDevanagari(3)} और ${inDevanagari(20)} कार्ड दोहराएं`,
    body: [
      `अध्याय ${inDevanagari(3)} और ${inDevanagari(20)} कठिन कार्ड दोहराएं`,
      "आप यह कर सकते हैं!",
    ],
  },
  {
    name: "si",
    label: (n) => `දින ${n}`,
    date: "අගෝස්තු 18 සඳුදා",
    tasks: "3 වන පරිච්ඡේදය සහ කාඩ්පත් 20ක් සමාලෝචනය කරන්න",
    body: [
      "3 වන පරිච්ඡේදය සහ අපහසු කාඩ්පත් 20ක් සමාලෝචනය කරන්න",
      "ඔබට මෙය කළ හැකියි!",
    ],
  },
  {
    name: "zh",
    label: (n) => `第${n}天`,
    date: "8月18日星期一",
    tasks: "复习第3章和20张卡片",
    body: [
      "复习第3章和20张标记为困难的卡片",
      "你一定可以做到！",
    ],
  },
  {
    name: "ja",
    label: (n) => `${n}日目`,
    date: "8月18日(月)",
    tasks: "第3章と20枚のカードを復習",
    body: [
      "第3章と難しいと評価した20枚のカードを復習する",
      "きっとできます！",
    ],
  },
  {
    name: "ko",
    label: (n) => `${n}일차`,
    date: "8월 18일 월요일",
    tasks: "3장과 카드 20장 복습",
    body: [
      "3장과 어렵다고 평가한 카드 20장 복습",
      "충분히 해낼 수 있습니다!",
    ],
  },
];

/**
 * The prompt asks for a colon and used to ask for an em dash. Models give an
 * em dash, an en dash, a plain hyphen, a colon, and — in Chinese and Japanese
 * output — the fullwidth colon, which is the colon in those scripts.
 */
const SEPARATORS = ["—", "–", "-", ":", "："];

/** Markdown a model wraps a heading in. The bare form is the common one. */
const DECORATIONS: ((line: string) => string)[] = [
  (line) => line,
  (line) => `**${line}**`,
  (line) => `## ${line}`,
];

const DAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * The fewest generated headings that must tell the new rule and the old one
 * apart. The corpus is 11 x 7 x 5 x 3 = 1155 headings, and the only ones the
 * old predicate ever got right are the undecorated English ones — 35 of them.
 * The floor is set below that difference rather than at it so that adding a
 * separator or a locale to the corpus does not require editing a number, but
 * far enough above zero that a rule which had quietly stopped being an
 * improvement could not clear it.
 */
const MIN_DISCRIMINATING = 1000;

type Case = { sample: Sample; line: string };

function headingCorpus(): Case[] {
  const out: Case[] = [];
  for (const sample of SAMPLES) {
    for (const day of DAYS) {
      for (const separator of SEPARATORS) {
        const line = `${sample.label(day)} ${separator} ${sample.date}: ${sample.tasks}`;
        for (const decorate of DECORATIONS) out.push({ sample, line: decorate(line) });
      }
    }
  }
  return out;
}

test("every day heading a plan can open a day with is read as one", () => {
  const corpus = headingCorpus();
  assert.equal(corpus.length, SAMPLES.length * DAYS.length * SEPARATORS.length * DECORATIONS.length);

  const missed = corpus.filter((c) => !isPlanDayHeading(c.line));
  assert.deepEqual(
    missed.map((c) => `${c.sample.name}: ${c.line}`), [],
    "these open a day and would render as body text",
  );
});

test("the corpus tells the new rule apart from the English-word one", () => {
  const corpus = headingCorpus();
  const discriminating = corpus.filter((c) => isPlanDayHeading(c.line) && !englishOnly(c.line));

  assert.ok(
    discriminating.length >= MIN_DISCRIMINATING,
    `only ${discriminating.length} of ${corpus.length} generated headings distinguish the ` +
    `structural rule from /^day\\s*\\d/i; at least ${MIN_DISCRIMINATING} must, or this suite ` +
    "would pass with the old predicate back in place",
  );

  // Per language, so that the total cannot be carried by one verbose locale.
  for (const sample of SAMPLES) {
    if (sample.name === "en") continue;
    const mine = corpus.filter((c) => c.sample === sample);
    const old = mine.filter((c) => englishOnly(c.line));
    assert.deepEqual(old.map((c) => c.line), [], `${sample.name} was never English`);
  }

  // And the English ones are the reason the old rule looked like it worked.
  const plainEnglish = corpus.filter((c) => c.sample.name === "en" && englishOnly(c.line));
  assert.ok(plainEnglish.length > 0, "the old predicate did work for undecorated English");
});

test("the body of a plan is not made of day headings", () => {
  const body: Case[] = [];
  for (const sample of SAMPLES) {
    for (const line of sample.body) {
      body.push({ sample, line });
      body.push({ sample, line: `- ${line}` });
      body.push({ sample, line: `• ${line}` });
      body.push({ sample, line: `1. ${line}` });
      body.push({ sample, line: `2) ${line}` });
    }
  }
  // Lines that open the way a heading opens without being one: a numbered task
  // with a colon in it, a range of numbers, a section header, a bare note.
  const nearMisses = [
    "1. Cards: 20 from chapter 3",
    "2) 復習: 第3章",
    "2-3 tasks per day, 20 cards in total",
    "20 - 30 cards each evening",
    "Chapter 3: mitosis and meiosis",
    "Kapitel 3: Mitose und Meiose",
    "Total: 42 cards across 7 days",
    "Good luck: you have a week and a short deck.",
    "",
    "   ",
    "**Focus areas**",
  ];
  for (const line of nearMisses) body.push({ sample: SAMPLES[0], line });

  const claimed = body.filter((c) => isPlanDayHeading(c.line));
  assert.deepEqual(
    claimed.map((c) => `${c.sample.name}: ${c.line}`), [],
    "these are body text and would be given a day pill they cannot support",
  );

  // The negatives must not be doing the discriminating: the old predicate has
  // to reject them too, or "rejects the body" would be a property the corpus
  // above already had.
  const oldClaimed = body.filter((c) => englishOnly(c.line));
  assert.deepEqual(oldClaimed.map((c) => c.line), []);
});

test("a whole generated plan is read the same in Sinhala as in English", () => {
  const english = [
    "**Day 1 — Monday, Aug 18**: Review chapter 3, then 20 flashcards",
    "- Focus on the 6 cards you rated hard",
    "Day 2 — Tuesday, Aug 19: Free recall on key concepts",
    "Day 3 — Wednesday, Aug 20: Full deck, then rest",
    "You have a week and a short deck. This is very doable!",
  ];
  const sinhala = [
    "**දින 1 — අගෝස්තු 18 සඳුදා**: 3 වන පරිච්ඡේදය, ඉන්පසු කාඩ්පත් 20ක්",
    "- ඔබ අපහසු ලෙස ශ්‍රේණිගත කළ කාඩ්පත් 6 කෙරෙහි අවධානය යොමු කරන්න",
    "දින 2 — අගෝස්තු 19 අඟහරුවාදා: ප්‍රධාන සංකල්ප නිදහස් සිහිකැඳවීම",
    "දින 3 — අගෝස්තු 20 බදාදා: සම්පූර්ණ තට්ටුව, ඉන්පසු විවේකය",
    "ඔබට සතියක් තිබේ. මෙය සම්පූර්ණයෙන්ම කළ හැකියි!",
  ];

  const shape = (lines: string[]) => lines.map(isPlanDayHeading);
  assert.deepEqual(shape(english), [true, false, true, true, false]);
  assert.deepEqual(
    shape(sinhala), shape(english),
    "the same plan in a different language has the same number of days in it",
  );
  // What the screen used to draw for that Sinhala plan: nothing at all.
  assert.deepEqual(sinhala.map(englishOnly), [false, false, false, false, false]);
});

test("the pack screen asks the shared rule which of its lines are days", () => {
  const page = withoutComments(src("app/pack/[id]/page.tsx"));

  assert.match(
    page, /const isDay = isPlanDayHeading\(line\)/,
    "the study plan renderer has to go through lib/study-plan-text.ts, or this " +
    "whole suite is testing a function the screen does not call",
  );
  assert.equal(
    /\/\^day/i.test(page), false,
    "the screen is matching the English word 'day' against prose written in ten languages again",
  );
});
