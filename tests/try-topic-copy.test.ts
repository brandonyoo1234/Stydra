/**
 * /try's topic mode says "topic", and the topic prompt cannot take the notes
 * demo down with it.
 *
 * w19 gave /try a topic box for the Reel viewer with nothing to paste, and the
 * page around it kept talking about notes: the heading said "Paste your
 * notes", the build status said "Reading your notes…" over a pack built from
 * three words, and the footnote under the cards promised more "from the same
 * notes". Two stacked buttons both opened on "No notes on you?". "Paste my own
 * notes" under the sample focused a textarea that topic mode had unmounted, so
 * the press scrolled to the top and did nothing else. The photo and sample
 * buttons were 42.8px tall. And `forATopic`, which builds the topic prompt
 * from the notes one, threw at module load if a notes-only line moved — which
 * would have taken every press down, notes included, on the page every advert
 * pays for.
 *
 * None of that is a type error, so it is held here: by reading the page, the
 * dictionaries and the route as text, and by calling `forATopic` on prompts
 * it cannot fully recognise.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { buildTryRequest, forATopic } from "../app/api/try/route";
import {
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_ON_THE_TOPIC,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_UNCLEAR,
  TOPIC_WHY_AND_HOW,
} from "../lib/topic-grounding";
import { LOCALES, type Locale } from "../lib/i18n/config";
import type { Dictionary } from "../lib/i18n";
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
import { blockEnd, closeParen, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/try/page.tsx"));
const ROUTE = withoutComments(src("app/api/try/route.ts"));
const DICTS: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/**
 * The lines this file reads, for one locale. `growth` and `uploads` are
 * optional in the Dictionary type (a locale may lag English there); these are
 * not allowed to, so a missing one fails here by name.
 */
function lines(locale: Locale) {
  const d = DICTS[locale];
  const g = d.growth?.try;
  const pick = {
    heading: g?.heading,
    topicHeading: g?.topicHeading,
    trustLine: g?.trustLine,
    topicTrustLine: g?.topicTrustLine,
    stepReading: g?.stepReading,
    stepTopic: g?.stepTopic,
    topicFootnote: g?.topicFootnote,
    sampleCta: g?.sampleCta,
    topicHint: d.uploads?.topicHint,
  };
  for (const [key, value] of Object.entries(pick)) assert.equal(typeof value, "string", `${locale} has no ${key}`);
  return pick as { [K in keyof typeof pick]: string };
}

const all = (source: string, needle: string) => {
  const out: number[] = [];
  for (let at = source.indexOf(needle); at >= 0; at = source.indexOf(needle, at + 1)) out.push(at);
  return out;
};

// ── The words ───────────────────────────────────────────────────────────────

/**
 * Each notes line and the topic line that stands in for it, with the flag that
 * picks between them. `topicOpen` is the box: the heading and the trust line
 * describe what the box wants. `fromTopic` is the pack: the build status and
 * the footnote describe cards, and a visitor can switch the box back to notes
 * with a topic's cards still on screen.
 *
 * `tail` is what follows each arm's `t()` call when there is something: the
 * trust lines are split on their `{privacy}` hole for the link, and the upload
 * lines on their `{signup}` one, each at its own call, because
 * tests/i18n-vars and tests/plan-quota only see a split written straight after
 * the `t("…")` it splits.
 *
 * `topic` is UploadNudge's prop, not a state of the page's own — the test
 * after this one holds both places it is drawn to `topic={topicOpen}`.
 */
const PRIVACY_SPLIT = String.raw`.split(/(\{privacy\})/).map(trustPart)`;
const SIGNUP_SPLIT = String.raw`.split(/(\{signup\})/)`;
const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
/**
 * `flag ? t("…topic")<tail> :` ending right where the notes line starts. The
 * flag has to be the whole condition, straight after what opens the ternary
 * (`{`, `(`, or the `?`/`:` of the ternary it nests in): a bare `\b` also
 * matches after a `!`, and `!fromTopic` puts "Reading your notes…" over a
 * topic's pack while every count here stays right.
 */
const swapBefore = (flag: string, topic: string, tail: string) =>
  new RegExp(String.raw`[{(?:]\s*${flag}\s*\?\s*t\("growth\.try\.${topic}"\)${quote(tail)}\s*:\s*$`);
const SWAPS = [
  { notes: "heading", topic: "topicHeading", flag: "topicOpen", uses: 1, tail: "" },
  { notes: "trustLine", topic: "topicTrustLine", flag: "topicOpen", uses: 1, tail: PRIVACY_SPLIT },
  { notes: "stepReading", topic: "stepTopic", flag: "fromTopic", uses: 1, tail: "" },
  { notes: "footnote", topic: "topicFootnote", flag: "fromTopic", uses: 2, tail: "" },
  { notes: "uploadNudge", topic: "topicUploadNudge", flag: "topic", uses: 1, tail: SIGNUP_SPLIT },
] as const;

test("topic mode never renders a notes line: each sits behind the flag, opposite its topic line", () => {
  for (const { notes, topic, flag, uses, tail } of SWAPS) {
    // The pattern itself refuses a negated flag, so this test cannot go
    // vacuous on the one-character mutant that swaps both lines.
    const pattern = swapBefore(flag, topic, tail);
    const arm = `t("growth.try.${topic}")${tail}\n : `;
    assert.match(`{${flag} ? ${arm}`, pattern, `the ${flag} pattern does not match its own ternary`);
    for (const negated of [`{!${flag} ? `, `{! ${flag} ? `, `? !${flag}\n ? `, `{!!${flag} ? `]) {
      assert.doesNotMatch(negated + arm, pattern, `the ${flag} pattern accepts ${JSON.stringify(negated.trim())}`);
    }
    const at = all(PAGE, `t("growth.try.${notes}"`);
    assert.equal(at.length, uses, `growth.try.${notes} is rendered ${at.length} times, not ${uses}`);
    assert.equal(all(PAGE, `t("growth.try.${topic}")`).length, uses, `growth.try.${topic} does not stand in for every ${notes}`);
    for (const i of at) {
      // The notes line is the false arm, and the true arm is its topic line:
      // `flag ? t("…topic") : t("…notes"`.
      const before = PAGE.slice(Math.max(0, i - 200), i);
      assert.match(
        before,
        pattern,
        `growth.try.${notes} is rendered without \`${flag} ? t("growth.try.${topic}") :\` in front of it`,
      );
      // And both arms print the same way: a split trust line on one side and
      // a bare string on the other would lose the privacy link in one mode.
      if (tail) assert.match(PAGE.slice(closeParen(PAGE, i + 1)), new RegExp(`^${quote(tail)}`), `growth.try.${notes} is not split the way its topic line is`);
    }
  }
});

test("the upload line follows the box, at both places it is drawn", () => {
  // Under the button before a press, and under a stranger's pack after one.
  // The box is what the sentence describes, as the heading and the trust line
  // do — so `topicOpen`, and not `fromTopic` or a constant.
  const uses = [...PAGE.matchAll(/<UploadNudge\b[^>]*\/>/g)].map((m) => m[0]);
  assert.equal(uses.length, 2, "UploadNudge is drawn somewhere this test does not know about");
  for (const use of uses) {
    assert.match(use, /\stopic=\{topicOpen\}[\s/]/, `${use} does not follow the box`);
  }
  assert.match(PAGE, /function UploadNudge\(\{ className, topic \}: \{ className: string; topic: boolean \}\)/);
});

test("notes mode still renders every notes line, in the order the other tests read them", () => {
  // tests/try-message-match and tests/building-screen read these by position:
  // heading before sub before the box, and the three steps in order.
  const heading = PAGE.indexOf('t("growth.try.heading")');
  const sub = PAGE.indexOf('t("growth.try.sub")');
  const box = PAGE.indexOf('id="try-notes"');
  assert.ok(heading > 0 && heading < sub && sub < box, "the heading, sub and box are out of order");
  const reading = PAGE.indexOf('t("growth.try.stepReading")');
  const facts = PAGE.indexOf('t("growth.try.stepFacts")');
  assert.ok(reading > 0 && reading < facts, "the reading step no longer comes first");
  // The count stays in the notes footnote — only the topic one drops it.
  for (const i of all(PAGE, 't("growth.try.footnote"')) {
    assert.equal(PAGE.slice(i, closeParen(PAGE, i + 1)), 't("growth.try.footnote", { count: cards.length })');
  }
});

test("the sub under the heading is a notes sentence, and topic mode hides it", () => {
  // "Built from your own material" is not what a topic pack is built from.
  const sub = PAGE.indexOf('t("growth.try.sub")');
  const guard = PAGE.lastIndexOf("{!topicOpen && (", sub);
  assert.ok(guard > 0, "the sub is not behind !topicOpen");
  const open = guard + "{!topicOpen && ".length;
  assert.ok(closeParen(PAGE, open) > sub, "the !topicOpen guard closes before the sub");
  assert.ok(!PAGE.slice(open, sub).includes("<h1"), "the guard in front of the sub also hides the heading");
});

test("a pack remembers what its press sent, so the lines under it do not follow the box", () => {
  assert.match(PAGE, /const \[packSource, setPackSource\] = useState<"notes" \| "topic" \| null>\(null\);/);
  assert.match(PAGE, /const fromTopic = packSource === null \? topicOpen : packSource === "topic";/);
  // Both presses set it before the stream goes up, so the build status agrees
  // with the press from its first frame.
  const starts = all(PAGE, "setStreaming(true)");
  assert.equal(starts.length, 2);
  const [run, sample] = starts.map((at) => PAGE.slice(at - 120, at));
  assert.match(run, /setPackSource\(asked === null \? "notes" : "topic"\);\s*setBuildStep\(0\);\s*$/, "a real press does not record what it sent");
  assert.match(sample, /setPackSource\("notes"\);\s*setBuildStep\(0\);\s*$/, "the sample does not record that it is notes");
  // `asked` is the topic when the box is a topic box, and null for notes.
  assert.match(PAGE, /const asked = topicOpen \? topic\.trim\(\) : null;/);
  // A pack the stash put back after a refusal is not this press's.
  assert.match(PAGE, /setFromStash\("refusal"\);\s*setPackSource\(null\);/);
  const writes = [...PAGE.matchAll(/setPackSource\(/g)].map((m) => {
    const open = (m.index ?? 0) + m[0].length - 1;
    return PAGE.slice(open + 1, closeParen(PAGE, open) - 1);
  });
  assert.deepEqual(writes.sort(), ['"notes"', 'asked === null ? "notes" : "topic"', "null"], "a write of packSource this test does not know about");
});

test("the new lines say topic, not notes, and keep the notes lines' holes", () => {
  const tr = en.growth.try;
  assert.doesNotMatch(tr.topicHeading, /\bnotes?\b|\bpaste/i);
  assert.doesNotMatch(tr.topicTrustLine, /\bpaste/i);
  assert.doesNotMatch(tr.stepTopic, /\bnotes?\b/i);
  assert.doesNotMatch(tr.topicFootnote, /\bnotes?\b/i);
  for (const locale of LOCALES) {
    const d = lines(locale);
    assert.notEqual(d.topicHeading, d.heading, `${locale}: the topic heading is the notes heading`);
    assert.notEqual(d.topicTrustLine, d.trustLine, `${locale}: the topic trust line is the notes one`);
    assert.notEqual(d.stepTopic, d.stepReading, `${locale}: the topic step is the reading step`);
    assert.ok(d.topicTrustLine.includes("{privacy}"), `${locale}: the topic trust line lost its privacy link`);
    assert.ok(!/\{\w+\}/.test(d.topicFootnote), `${locale}: the topic footnote has a hole the page does not fill`);
    assert.ok(!/\{\w+\}/.test(d.topicHeading + d.stepTopic), `${locale}: a topic line has a hole the page does not fill`);
  }
});

/**
 * Each locale's own word for "notes", as its notes-mode heading says it.
 * Written out rather than cut from the heading, because zh and ja have no
 * spaces to cut on — and checked against the heading and the notes box's
 * label below, so a translation that changes the word fails here by name
 * rather than leaving this test checking for a word nobody uses. Lower case:
 * de writes it inside compounds ("Unterrichtsnotizen").
 */
const NOTES_WORD: Record<Locale, string> = {
  en: "notes",
  es: "apuntes",
  fr: "notes",
  pt: "anotações",
  de: "notizen",
  hi: "नोट्स",
  zh: "笔记",
  ja: "ノート",
  ko: "필기",
  si: "සටහන්",
};

/**
 * Every line topic mode draws of its own, on /try and on /upload (the
 * `uploads.*` ones are both pages'). Not `uploads.topicHint`: that is the
 * notes box's way into topic mode, gone once topic mode is open, and asking
 * "No notes on you?" is its job.
 */
function topicModeLines(locale: Locale): Record<string, string | undefined> {
  const d = DICTS[locale];
  const g = d.growth?.try;
  const u = d.uploads;
  return {
    "growth.try.topicHeading": g?.topicHeading,
    "growth.try.topicTrustLine": g?.topicTrustLine,
    "growth.try.stepTopic": g?.stepTopic,
    "growth.try.topicFootnote": g?.topicFootnote,
    "growth.try.topicUploadNudge": g?.topicUploadNudge,
    "growth.try.uploadNudgeCta": g?.uploadNudgeCta,
    "uploads.topicLabel": u?.topicLabel,
    "uploads.topicPlaceholder": u?.topicPlaceholder,
    "uploads.topicCaveat": u?.topicCaveat,
    "uploads.topicBack": u?.topicBack,
  };
}

test("no topic-mode line says its locale's own word for notes", () => {
  // The reader of every one of these has just said they have no notes, and
  // en's regex above was the only check: nine locales could say it freely.
  for (const locale of LOCALES) {
    const word = NOTES_WORD[locale];
    const g = DICTS[locale].growth?.try;
    assert.ok((g?.heading ?? "").toLowerCase().includes(word), `${locale}: the notes heading no longer says "${word}" — take NOTES_WORD from it again`);
    assert.ok((g?.label ?? "").toLowerCase().includes(word), `${locale}: the notes box's label does not say "${word}"`);
    for (const [key, value] of Object.entries(topicModeLines(locale))) {
      assert.equal(typeof value, "string", `${locale} has no ${key}`);
      assert.ok(!value!.toLowerCase().includes(word), `${locale}: ${key} says "${word}" in topic mode: ${value}`);
    }
  }
  // And the list is every topic line the page draws, so a new one is held
  // to the same rule without anyone remembering to add it.
  const drawn = new Set(
    [...PAGE.matchAll(/\bt\("((?:growth\.try|uploads)\.\w*[Tt]opic\w*)"/g)].map((m) => m[1]),
  );
  drawn.delete("uploads.topicHint");
  assert.deepEqual([...drawn].filter((k) => !(k in topicModeLines("en"))), [], "a topic line /try draws is not checked for the notes word");
});

// ── One way in ──────────────────────────────────────────────────────────────

test("one button asks \"No notes on you?\", not two", () => {
  // The topic line (uploads.topicHint) sits directly above the sample button,
  // and both used to open on the same question. The question is the topic
  // line's; the sample button just says what it does.
  for (const locale of LOCALES) {
    const d = lines(locale);
    const lead = /^.*?[?？]/.exec(d.topicHint)?.[0];
    assert.ok(lead, `${locale}: the topic line no longer asks its question`);
    assert.ok(!/[?？]/.test(d.sampleCta), `${locale}: the sample button asks a question again: ${d.sampleCta}`);
    assert.ok(!d.sampleCta.includes(lead.replace(/[?？]$/, "")), `${locale}: the sample button repeats the topic line's question`);
  }
  assert.equal(all(PAGE, 't("uploads.topicHint")').length, 1);
  assert.equal(all(PAGE, 't("growth.try.sampleCta")').length, 1);
});

// ── "Paste my own notes" from topic mode ────────────────────────────────────

test("\"Paste my own notes\" leaves topic mode before it focuses the notes box", () => {
  const label = PAGE.indexOf('t("growth.try.sampleUseMine")');
  const button = tag(PAGE, PAGE.lastIndexOf("<button", label));
  const leave = button.indexOf("if (topicOpen) flushSync(() => setTopicOpen(false));");
  const focus = button.indexOf("notesRef.current?.focus(");
  assert.ok(leave > 0, "\"Paste my own notes\" no longer switches a topic box back to notes");
  assert.ok(focus > leave, "the notes box is focused before it is mounted");
  // Synchronously, so the focus lands inside the tap: iOS opens the keyboard
  // only for a focus made in the gesture's own handler, not in a later effect.
  assert.match(PAGE, /^import \{ flushSync \} from "react-dom";$/m);
  // It empties the box, as it did, and writes nothing else into it — the topic
  // is not notes (tests/try-topic.test.ts keeps that list).
  assert.deepEqual([...button.matchAll(/setNotes\(([^)]*)\)/g)].map((m) => m[1]), ['""']);
  assert.ok(!/setTopic\(/.test(button), "the topic they typed is thrown away on the way back");
});

test("the sample panel, and its button, can be on screen while the topic box is open", () => {
  // Which is why the button above has to handle it. The topic line is hidden
  // only by a real pack or a spent slot; the sample is neither.
  assert.match(PAGE, /const realPackOnScreen = cards\.length > 0 && !sampleShown;/);
  const hint = PAGE.indexOf('t("uploads.topicHint")');
  assert.match(PAGE.slice(hint - 900, hint), /!realPackOnScreen && !spentSlot && \(\s*<button[\s\S]*setTopicOpen\(true\)/);
});

// ── 44px ────────────────────────────────────────────────────────────────────

/**
 * The height a class list guarantees, in CSS pixels: `min-h-11` is 44,
 * `min-h-[42px]` is 42. Only the unprefixed utility counts — a phone at 390
 * is below every breakpoint.
 */
function minHeight(className: string): number {
  const m = /(?:^|\s)min-h-(?:\[(\d+(?:\.\d+)?)px\]|(\d+(?:\.\d+)?))(?=\s|$)/.exec(className);
  if (!m) return 0;
  return m[1] !== undefined ? Number(m[1]) : Number(m[2]) * 4;
}
const classOf = (t: string) => /className="([^"]*)"/.exec(t)?.[1] ?? "";

test("the photo and sample buttons are at least 44px", () => {
  // `.btn-ghost` sets line-height 1.2, so py-3 on text-sm is 16.8 + 24 + 2 =
  // 42.8px — a thumb's target missed by a pixel and a bit. The min-height is
  // what makes it 44; nothing else about the buttons moves.
  const photo = tag(PAGE, PAGE.lastIndexOf("<button", PAGE.indexOf("photoRef.current?.click()")));
  const sample = tag(PAGE, PAGE.lastIndexOf("<button", PAGE.indexOf("sampleNotes(locale)")));
  for (const [name, t] of [["photo", photo], ["sample", sample]] as const) {
    assert.ok(minHeight(classOf(t)) >= 44, `the ${name} button's class guarantees ${minHeight(classOf(t))}px: ${classOf(t)}`);
    assert.match(classOf(t), /\bpy-3\b/, `the ${name} button's padding moved`);
  }
});

test("every ghost button under /try's nav is at least 44px", () => {
  // The nav's "Log in" is left out on purpose: at 44px it would push the whole
  // page down under a 38px logo on the one screen the ad buys.
  const main = PAGE.slice(PAGE.indexOf("<main"));
  let seen = 0;
  for (const m of main.matchAll(/<(button|Link)\b/g)) {
    const t = tag(main, m.index ?? 0);
    const cls = classOf(t);
    if (!/(?:^|\s)btn-ghost(?=\s|$)/.test(cls)) continue;
    seen++;
    assert.ok(minHeight(cls) >= 44, `a ghost ${m[1]} guarantees ${minHeight(cls)}px: ${cls}`);
    // A link is inline, and an inline box ignores min-height.
    if (m[1] === "Link") assert.match(cls, /(?:^|\s)(?:inline-)?flex(?=\s|$)/, `a ghost link is inline, so its min-height does nothing: ${cls}`);
  }
  assert.ok(seen >= 6, `only ${seen} ghost controls found — the scan stopped reading the page`);
});

// ── forATopic ───────────────────────────────────────────────────────────────

type Sent = { system: { text: string }[] };
const systemOf = (body: string) => (JSON.parse(body) as Sent).system[0].text;
/** DEMO_SYSTEM itself: a notes press with no language sends it unchanged. */
const DEMO_SYSTEM = systemOf(buildTryRequest({ notes: "x".repeat(400), language: undefined }));
const TOPIC_SYSTEM = systemOf(buildTryRequest({ topic: "Photosynthesis", language: undefined }));
const TOPIC_RULES = [
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_ON_THE_TOPIC,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_WHY_AND_HOW,
  TOPIC_UNCLEAR,
];
/** The three notes-only lines, by a phrase only each one says. */
const NOTES_ONLY = ["A long document arrives as an excerpt", "Add no outside facts", "If the material is short, thin or off-topic"];
const lineWith = (system: string, phrase: string) => {
  const hits = system.split("\n").filter((line) => line.includes(phrase));
  assert.equal(hits.length, 1, `DEMO_SYSTEM has ${hits.length} lines saying "${phrase}"`);
  return hits[0];
};

test("the topic swap finds every line it swaps in DEMO_SYSTEM", () => {
  // The failure that used to be a crash at module load is this assertion now.
  const built = forATopic(DEMO_SYSTEM);
  assert.deepEqual(built.missing, [], "DEMO_SYSTEM's notes-only lines moved, so the topic prompt is degraded — fix NOTES_ONLY_LINES");
  assert.equal(built.text, TOPIC_SYSTEM, "the topic request is not DEMO_SYSTEM with the swap");
  for (const phrase of NOTES_ONLY) assert.ok(!built.text.includes(phrase), `the topic prompt still says "${phrase}"`);
});

test("a notes-only line that moves degrades the topic prompt, and nothing throws", () => {
  const lines = DEMO_SYSTEM.split("\n");
  const cases: [string, string][] = [];
  for (const phrase of NOTES_ONLY) {
    const line = lineWith(DEMO_SYSTEM, phrase);
    cases.push([`without "${phrase}"`, lines.filter((l) => l !== line).join("\n")]);
    cases.push([`with "${phrase}" reworded`, lines.map((l) => (l === line ? `- Reworded: ${l.slice(2)}` : l)).join("\n")]);
  }
  cases.push(["with none of the three", lines.filter((l) => !NOTES_ONLY.some((p) => l.includes(p))).join("\n")]);
  cases.push(["empty", ""]);
  for (const [name, system] of cases) {
    let built: ReturnType<typeof forATopic> | undefined;
    assert.doesNotThrow(() => { built = forATopic(system); }, `forATopic throws on a prompt ${name}`);
    assert.ok(built);
    assert.ok(built.missing.length > 0, `a prompt ${name} is reported as complete`);
    for (const rule of TOPIC_RULES) assert.ok(built.text.includes(rule), `a prompt ${name} lost the topic rule: ${rule.slice(0, 50)}…`);
    // The lines it did recognise still go, wherever they are.
    for (const phrase of NOTES_ONLY) {
      if (lines.some((l) => l.includes(phrase) && system.split("\n").includes(l))) {
        assert.ok(!built.text.includes(phrase), `a prompt ${name} kept the recognised line "${phrase}"`);
      }
    }
  }
  // One that moved away from the others is still found and swapped out.
  const excerpt = lineWith(DEMO_SYSTEM, NOTES_ONLY[0]);
  const moved = forATopic([...lines.filter((l) => l !== excerpt), excerpt].join("\n"));
  assert.deepEqual(moved.missing, []);
  for (const phrase of NOTES_ONLY) assert.ok(!moved.text.includes(phrase), `a moved line "${phrase}" survived the swap`);
});

/**
 * What a module runs as it loads, read off its syntax tree: every `throw` in
 * it, the top-level statements it runs, and the functions of its own those
 * statements call.
 *
 * The scan this replaced read the text from `const DEMO_TOPIC =
 * forATopic(DEMO_SYSTEM);` to the line that takes `.text`. So `if
 * (DEMO_TOPIC.missing.length) throw …` one line below that, or at the bottom
 * of the file, or inside a helper the `.text` line calls, passed, and each one
 * is the crash forATopic stopped being: a throw at load takes down every
 * press, notes included.
 *
 * At load means every top-level statement but a function or type declaration,
 * plus the body of each function declared here that one of them calls, and so
 * on through what those call. A function body nobody calls at load, POST's
 * among them, is not read. An arrow function inside a load statement is read
 * even though it may not run then, which can only fail this in the safe
 * direction. Imported modules are not followed.
 *
 * @param from read the body of this function instead of the module's load, so
 *   a test can show the scan finds a throw where there is one.
 */
function atLoad(source: string, from?: string): { throws: string[]; called: string[]; statements: string[] } {
  const file = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declared = new Map<string, ts.FunctionDeclaration>();
  for (const s of file.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) declared.set(s.name.text, s);
  }
  const throws: string[] = [];
  const called: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isThrowStatement(node)) throws.push(node.getText(file).slice(0, 80));
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fn = declared.get(node.expression.text);
      if (fn?.body && !called.includes(node.expression.text)) {
        called.push(node.expression.text);
        visit(fn.body);
      }
    }
    ts.forEachChild(node, visit);
  };
  const roots = from === undefined
    ? file.statements.filter(
        (s) => !ts.isFunctionDeclaration(s) && !ts.isImportDeclaration(s) && !ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s),
      )
    : [declared.get(from)?.body].filter((b): b is ts.Block => b !== undefined);
  for (const s of roots) visit(s);
  return { throws, called, statements: roots.map((s) => s.getText(file)) };
}

test("nothing in the topic prompt's construction can throw at load, and the notes request never reads it", () => {
  const fn = ROUTE.indexOf("export function forATopic(");
  assert.ok(fn >= 0, "forATopic is no longer an exported function");
  // Past the parameters and the `{ text, missing }` return type, which is a
  // brace too: the body is the block after it.
  const returnType = ROUTE.indexOf("{", closeParen(ROUTE, ROUTE.indexOf("(", fn)));
  const open = ROUTE.indexOf("{", blockEnd(ROUTE, returnType));
  const body = ROUTE.slice(open, blockEnd(ROUTE, open));
  assert.match(body, /\breturn \{ text: /, "the scan is not reading forATopic's body");
  assert.doesNotMatch(body, /\bthrow\b/, "forATopic throws again");
  // Everything the module runs as it loads, and not only the lines between
  // the swap and its `.text`: see `atLoad`.
  const load = atLoad(src("app/api/try/route.ts"));
  assert.ok(load.called.includes("forATopic"), "the topic prompt is no longer built from forATopic at load");
  assert.ok(
    load.statements.some((s) => s.includes("DEMO_TOPIC.missing")) && load.statements.some((s) => s.startsWith("const DEMO_TOPIC_SYSTEM")),
    "the scan is not reading the statements that use the swap",
  );
  // It reads to the end of the module, past `.text`: the last top-level
  // constant is after every handler but one.
  assert.ok(load.statements.some((s) => s.startsWith("const REFUSAL_CODE")), "the scan stopped before the end of the module");
  assert.deepEqual(load.throws, [], "the route throws at load, which takes the notes demo down with the topic one");
  // And it does find a throw when there is one to find: POST has one, and
  // POST is read only when a request calls it.
  assert.ok(atLoad(src("app/api/try/route.ts"), "POST").throws.length > 0, "the scan finds no throw in POST, so it finds none anywhere");
  // The notes branch is DEMO_SYSTEM as written, whatever the swap did.
  assert.match(ROUTE, new RegExp(String.raw`input\.topic === undefined\s*\?\s*\`\$\{DEMO_SYSTEM\}`));
  assert.equal(all(ROUTE, "DEMO_TOPIC_SYSTEM").length, 2, "the topic prompt is read somewhere other than the topic branch");
});
