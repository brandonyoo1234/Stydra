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
import { createHash } from "node:crypto";
import { posix } from "node:path";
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
  // A needle that starts a name starts it: `t("growth.try.heading")` is not
  // the tail of the first-paint mark `fpText("growth.try.heading")`.
  const bounded = /^\w/.test(needle);
  for (let at = source.indexOf(needle); at >= 0; at = source.indexOf(needle, at + 1)) {
    if (!bounded || !/\w/.test(source[at - 1] ?? "")) out.push(at);
  }
  return out;
};

// ── The words ───────────────────────────────────────────────────────────────

/**
 * Each notes line and the topic line that stands in for it, with the flag that
 * picks between them. `topicOpen` is the box: the heading and the trust line
 * describe what the box wants, the signed-in notice what it will send, and
 * the signed-in "again" button goes back up to it. `fromTopic` is the pack:
 * the build status and the footnote describe cards, and a visitor can switch
 * the box back to notes with a topic's cards still on screen.
 *
 * `tail` is what follows each arm's `t()` call when there is something: the
 * trust lines are split on their `{privacy}` hole for the link, and the upload
 * lines on their `{signup}` one, each at its own call, because
 * tests/i18n-vars and tests/plan-quota only see a split written straight after
 * the `t("…")` it splits.
 *
 * `topic` is UploadNudge's prop, not a state of the page's own — the test
 * after this one holds what each place it is drawn passes it.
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
  { notes: "signedInNotice", topic: "topicSignedInNotice", flag: "topicOpen", uses: 1, tail: "" },
  { notes: "again", topic: "topicAgain", flag: "topicOpen", uses: 1, tail: "" },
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

test("the upload line follows the box before a press, and the pack under one", () => {
  // PREMISE CHANGED (w22). Both places followed the box (`topicOpen`). Under
  // the button, before a press, the box is all the line can describe, and it
  // still follows it. Under a stranger's pack it describes the cards above
  // it, like the footnote does: the box can be switched back to notes with a
  // topic's cards still on screen, and the notes line then started "The demo
  // reads text you type, paste or photograph" under six cards built from a
  // word, to a visitor whose one demo was already spent. So `fromTopic` there.
  const uses = [...PAGE.matchAll(/<UploadNudge\b[^>]*\/>/g)];
  assert.equal(uses.length, 2, "UploadNudge is drawn somewhere this test does not know about");
  const [underBox, underPack] = uses.map((m) => ({ tag: m[0], before: PAGE.slice(Math.max(0, (m.index ?? 0) - 80), m.index) }));
  assert.match(underBox.before, /\{!accountId && !hasResult && \(\s*$/, "the first UploadNudge is not the one under the box before a press");
  assert.match(underPack.before, /\{hasPack && !accountId && \(\s*$/, "the second UploadNudge is not the one under a stranger's pack");
  assert.match(underBox.tag, /\stopic=\{topicOpen\}[\s/]/, `${underBox.tag} does not follow the box`);
  assert.match(underPack.tag, /\stopic=\{fromTopic\}[\s/]/, `${underPack.tag} does not follow the pack`);
  assert.match(PAGE, /function UploadNudge\(\{ className, topic \}: \{ className: string; topic: boolean \}\)/);
});

test("\"Try another topic\" empties the topic box, and notes mode's button still empties the notes", () => {
  // The button goes back up to the box. In notes mode it always emptied the
  // notes; in topic mode it emptied the hidden notes and left the topic just
  // used in the box it asked for another one in.
  const at = PAGE.indexOf('t("growth.try.again")');
  assert.ok(at > 0, "the again button moved");
  const handler = PAGE.slice(PAGE.lastIndexOf("onClick={", at), at);
  assert.match(handler, /setCards\(\[\]\)/, "the block found is not the again button's handler");
  assert.match(handler, /if \(topicOpen\) setTopic\(""\);\s*else setNotes\(""\);/, "the again button does not empty the box it goes back to");
  assert.equal([...handler.matchAll(/set(?:Notes|Topic)\(/g)].length, 2, "the again button empties a box whichever mode it is in");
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
  assert.doesNotMatch(tr.topicAgain, /\bnotes?\b/i);
  assert.doesNotMatch(tr.topicSignedInNotice, /\bnotes?\b/i);
  for (const locale of LOCALES) {
    const g = DICTS[locale].growth?.try;
    assert.notEqual(g?.topicAgain, g?.again, `${locale}: the topic "again" is the notes one`);
    assert.notEqual(g?.topicSignedInNotice, g?.signedInNotice, `${locale}: the topic signed-in notice is the notes one`);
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
 *
 * After it, the other words a translator reaches for. w21's review wrote 노트
 * into a Korean topic line and this passed, because it asked only for 필기,
 * the word the heading happens to use. Where the language inflects the entry
 * is a stem, so "aufzeichnung" also catches "Aufzeichnungen" and "සටහන" also
 * catches "සටහන්". Every one was absent from every topic line when it went
 * in.
 */
const NOTES_WORDS: Record<Locale, readonly [string, ...string[]]> = {
  en: ["notes"],
  es: ["apuntes", "notas"],
  fr: ["notes"],
  pt: ["anotações", "notas", "apontamentos"],
  de: ["notizen", "mitschrift", "aufzeichnung"],
  hi: ["नोट्स", "नोट", "टिप्पणि"],
  zh: ["笔记", "讲义"],
  ja: ["ノート", "メモ", "板書"],
  ko: ["필기", "노트", "메모"],
  si: ["සටහන්", "සටහන", "නෝට්"],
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
    "growth.try.topicSignedInNotice": g?.topicSignedInNotice,
    "growth.try.topicAgain": g?.topicAgain,
    "growth.try.makeTopicInstead": g?.makeTopicInstead,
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
    const [word] = NOTES_WORDS[locale];
    const g = DICTS[locale].growth?.try;
    assert.ok((g?.heading ?? "").toLowerCase().includes(word), `${locale}: the notes heading no longer says "${word}" — take NOTES_WORDS from it again`);
    assert.ok((g?.label ?? "").toLowerCase().includes(word), `${locale}: the notes box's label does not say "${word}"`);
    for (const [key, value] of Object.entries(topicModeLines(locale))) {
      assert.equal(typeof value, "string", `${locale} has no ${key}`);
      for (const said of NOTES_WORDS[locale]) {
        assert.ok(!value!.toLowerCase().includes(said), `${locale}: ${key} says "${said}" in topic mode: ${value}`);
      }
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

/**
 * Every `growth.try` line /try draws that is not a topic line, in the order
 * of its key: what a visitor in notes mode reads, whichever mode it was
 * written for.
 */
const NOTES_MODE_KEYS = [...new Set([...PAGE.matchAll(/\bt\("growth\.try\.(\w+)"/g)].map((m) => m[1]))]
  .filter((k) => !/topic/i.test(k))
  .sort();

function notesModeHash(locale: Locale): string {
  const g = (DICTS[locale].growth?.try ?? {}) as Record<string, unknown>;
  const pairs = NOTES_MODE_KEYS.map((k) => [k, g[k] ?? null]);
  return createHash("sha256").update(JSON.stringify(pairs)).digest("hex").slice(0, 16);
}

/**
 * What notes mode said when w22 gave topic mode its own "again" and signed-in
 * lines, one hash per locale over NOTES_MODE_KEYS.
 *
 * Topic mode's lines are written by swapping a notes line for a topic one,
 * and the easy slip is to edit the notes line instead — which every other
 * test here passes, since they check that topic lines avoid a word, not that
 * notes lines keep theirs. w21's review changed a notes-mode line and nothing
 * failed. /try is the page every advert pays for, and its notes copy is the
 * part the conversion numbers were measured on, so a change to it should be
 * one somebody meant: if you did, run this file, check the diff of the
 * dictionaries is the change you intended, and paste the new hash in.
 */
const NOTES_MODE_SHA: Record<Locale, string> = {
  // w57 outage-screens: all ten moved because the page draws one more line,
  // growth.try.aiDownNote, under an outage. Each dictionary gained that key
  // and no notes line changed (the diff of each file is additions only).
  en: "a4ec6eda7c277ee2",
  es: "61c29faa6a5e1e94",
  fr: "e0cf01677b79a1ff",
  // w50: /try's pack word moved to the one the rest of pt.ts uses
  // (pack → pacote); nothing else in pt's notes lines changed.
  pt: "1dc74b4a80f1e474",
  de: "a960e554e84d7409",
  hi: "cdefa9d4ad4ef68d",
  zh: "68520fac528deeb3",
  ja: "17721bcba62db4de",
  // w50 ko-register: the Korean notes lines that stated things in 해요체
  // (uploadNudge, signedInNotice, willTrim, saveReassureEmail and the other
  // statements) now end in 합쇼체 like the lines beside them, held by
  // tests/ko-register; no meaning changed.
  ko: "d12ce6df42c61c37",
  // w23: planNote's pack word moved to the one the rest of si.ts uses
  // (පැක් එක → පැකේජය); nothing else in si's notes lines changed.
  si: "0fdf76729bc646c0",
};

test("notes mode's copy is byte-for-byte what it was", () => {
  // Proof the key list is the page's: the lines every other test here reads
  // are in it, and no topic line is.
  for (const k of ["heading", "sub", "label", "trustLine", "stepReading", "footnote", "uploadNudge", "again", "signedInNotice"]) {
    assert.ok(NOTES_MODE_KEYS.includes(k), `growth.try.${k} is not among the lines the pin reads`);
  }
  const changed = LOCALES.filter((l) => notesModeHash(l) !== NOTES_MODE_SHA[l]);
  assert.deepEqual(
    changed.map((l) => `${l}: ${notesModeHash(l)}`),
    [],
    "a notes-mode line on /try changed; if that was meant, see NOTES_MODE_SHA",
  );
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
  // Twice since w60, and still once under the topic line: the other is inside
  // an outage's alert (tests/try-outage-sample.test.ts), which is not on
  // screen with an empty box.
  assert.equal(all(PAGE, 't("growth.try.sampleCta")').length, 2);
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
  // The button sits in a form of its own since w35 (tests/try-early-press), and
  // what it runs has a name because the form's replay runs it too.
  const gate = PAGE.lastIndexOf("!realPackOnScreen && !spentSlot && (", hint);
  assert.equal(PAGE.slice(gate, hint).split("<button").length, 2, "the gate found is not the one on the topic line");
  assert.match(PAGE.slice(gate, hint), /^!realPackOnScreen && !spentSlot && \(\s*<form[\s\S]*<button[\s\S]*openTopic\(\)/);
  assert.match(PAGE, /function openTopic\(\) \{\s*setTopicOpen\(true\)/);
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
  // A label for the file input since w37 (tests/try-early-press.test.ts), so
  // that it opens the picker before React has loaded. The same target.
  const photo = tag(PAGE, PAGE.lastIndexOf("<label", PAGE.indexOf('{reading ? t("growth.try.photoReading")')));
  assert.match(photo, /htmlFor="try-photo"/, "the tag found is not the photo control");
  const sample = tag(PAGE, PAGE.lastIndexOf("<button", PAGE.indexOf('{t("growth.try.sampleCta")}')));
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
 * it, the top-level statements it runs, and the functions those statements
 * call.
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
 * direction.
 *
 * Imports are where w21's review found the gap: `import assert from
 * "node:assert"` and `assert(DEMO_TOPIC.missing.length === 0)` at load is a
 * throw with no `throw` in the file, and the scan passed it. So a call to
 * anything imported from an assertion module counts as a throw, and a call to
 * a function imported from this app's own source (`@/…`, `./…`) is followed
 * into the file that declares it and read the same way. Packages from
 * node_modules are not followed. A throw inside a `try` that has a `catch` is
 * caught there and does not count; its `catch` block is read as usual, so a
 * rethrow does, and so does a throw in a callback written inside the `try`,
 * which runs after it.
 *
 * @param from read the body of this function instead of the module's load, so
 *   a test can show the scan finds a throw where there is one.
 * @param path where `source` sits, for resolving its relative imports.
 */
function atLoad(
  source: string,
  from?: string,
  path = "app/api/try/route.ts",
): { throws: string[]; called: string[]; statements: string[] } {
  const throws: string[] = [];
  const called: string[] = [];
  const seen = new Set<string>();
  const parsed = new Map<string, Module | null>();
  const moduleAt = (rel: string): Module | null => {
    if (!parsed.has(rel)) {
      let text: string | null;
      try {
        text = src(rel);
      } catch {
        text = null;
      }
      parsed.set(rel, text === null ? null : readModule(text, rel));
    }
    return parsed.get(rel) ?? null;
  };
  const home = readModule(source, path);
  let caught = 0;
  const follow = (name: string, fn: ts.Node, mod: Module, label: string) => {
    const key = `${mod.path}#${name}#${caught > 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!called.includes(label)) called.push(label);
    visit(fn, mod);
  };
  const visit = (node: ts.Node, mod: Module): void => {
    if (ts.isTryStatement(node) && node.catchClause) {
      caught++;
      visit(node.tryBlock, mod);
      caught--;
      visit(node.catchClause, mod);
      if (node.finallyBlock) visit(node.finallyBlock, mod);
      return;
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node) || ts.isAccessor(node)) {
      // A function written inside a `try` runs whenever it is called, and
      // the `try` has usually finished by then.
      const outer = caught;
      caught = 0;
      ts.forEachChild(node, (child) => visit(child, mod));
      caught = outer;
      return;
    }
    if (ts.isThrowStatement(node) && caught === 0) throws.push(node.getText(mod.file).slice(0, 80));
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const own = ts.isIdentifier(callee) ? mod.declared.get(callee.text) : undefined;
      if (own && ts.isIdentifier(callee)) follow(callee.text, own, mod, mod === home ? callee.text : `${mod.path}:${callee.text}`);
      const root = rootName(callee);
      const imported = root === undefined ? undefined : mod.imports.get(root);
      if (imported && ASSERT_MODULES.has(imported.module)) {
        if (caught === 0) throws.push(node.getText(mod.file).slice(0, 80));
      } else if (imported) {
        const name = imported.name === "*" && ts.isPropertyAccessExpression(callee) ? callee.name.text : imported.name;
        const target = resolveLocal(imported.module, mod.path, moduleAt);
        const fn = target?.exported.get(name);
        if (target && fn) follow(name, fn, target, `${target.path}:${name}`);
      }
    }
    ts.forEachChild(node, (child) => visit(child, mod));
  };
  const roots = from === undefined
    ? home.file.statements.filter(
        (s) => !ts.isFunctionDeclaration(s) && !ts.isImportDeclaration(s) && !ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s),
      )
    : [home.declared.get(from)].filter((b): b is ts.Node => b !== undefined);
  for (const s of roots) visit(s, home);
  return { throws, called, statements: roots.map((s) => s.getText(home.file)) };
}

/** The modules whose every export is there to throw. */
const ASSERT_MODULES = new Set(["assert", "assert/strict", "node:assert", "node:assert/strict"]);

type Module = {
  path: string;
  file: ts.SourceFile;
  /** Function bodies by name: declarations, and `const f = () => …`. */
  declared: Map<string, ts.Node>;
  /** The part of `declared` another module can import. */
  exported: Map<string, ts.Node>;
  /** Each local name an import binds, with where it comes from. */
  imports: Map<string, { module: string; name: string }>;
};

function readModule(text: string, path: string): Module {
  const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const declared = new Map<string, ts.Node>();
  const exported = new Map<string, ts.Node>();
  const imports = new Map<string, { module: string; name: string }>();
  const isExported = (s: ts.Statement) =>
    ts.canHaveModifiers(s) && (ts.getModifiers(s) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const s of file.statements) {
    if (ts.isFunctionDeclaration(s) && s.name && s.body) {
      declared.set(s.name.text, s.body);
      if (isExported(s)) exported.set(s.name.text, s.body);
    } else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        const init = d.initializer;
        if (ts.isIdentifier(d.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          declared.set(d.name.text, init.body);
          if (isExported(s)) exported.set(d.name.text, init.body);
        }
      }
    } else if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.importClause && !s.importClause.isTypeOnly) {
      const from = s.moduleSpecifier.text;
      const clause = s.importClause;
      if (clause.name) imports.set(clause.name.text, { module: from, name: "default" });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { module: from, name: "*" });
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          if (!el.isTypeOnly) imports.set(el.name.text, { module: from, name: (el.propertyName ?? el.name).text });
        }
      }
    }
  }
  return { path, file, declared, exported, imports };
}

/** `assert` in `assert(…)`, `assert.ok(…)` and `assert.strict.equal(…)`. */
function rootName(callee: ts.Expression): string | undefined {
  let e = callee;
  while (
    ts.isPropertyAccessExpression(e) ||
    ts.isElementAccessExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isParenthesizedExpression(e)
  ) {
    e = e.expression;
  }
  return ts.isIdentifier(e) ? e.text : undefined;
}

/** The app's own module an import names, or null for a package. */
function resolveLocal(spec: string, fromPath: string, moduleAt: (rel: string) => Module | null): Module | null {
  let base: string;
  if (spec.startsWith("@/")) base = spec.slice(2);
  else if (spec.startsWith("./") || spec.startsWith("../")) base = posix.join(posix.dirname(fromPath), spec);
  else return null;
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, base]) {
    const mod = moduleAt(candidate);
    if (mod) return mod;
  }
  return null;
}

test("the load scan counts an imported assertion and a throwing helper from another file", () => {
  // The scan's own proof of life, on sources written to be caught. The first
  // is w21's surviving mutant: no `throw` anywhere in the file.
  const asserted = atLoad(
    'import assert from "node:assert";\nconst X = build();\nassert(X.missing.length === 0);\nfunction build() { return { missing: [] }; }\n',
  );
  assert.deepEqual(asserted.throws, ["assert(X.missing.length === 0)"]);
  const renamed = atLoad('import { strict as a } from "assert";\nconst X = 1;\na.equal(X, 1);\n');
  assert.equal(renamed.throws.length, 1, "a renamed import from an assertion module reads as safe");
  const ns = atLoad('import * as nodeAssert from "node:assert/strict";\nnodeAssert.ok(true);\n');
  assert.equal(ns.throws.length, 1, "a namespace import from an assertion module reads as safe");
  // Followed into the app's own files. lib/model-json's parseModelJson
  // throws what JSON.parse threw; displayText never throws.
  const helper = atLoad('import { parseModelJson } from "@/lib/model-json";\nconst X = parseModelJson("{}");\n');
  assert.ok(helper.throws.length > 0, "a throw in an imported helper called at load is not seen");
  assert.ok(helper.called.includes("lib/model-json.ts:parseModelJson"), "the scan did not follow the import into lib/model-json.ts");
  const relative = atLoad('import { parseModelJson } from "../../../lib/model-json";\nparseModelJson("{}");\n');
  assert.ok(relative.throws.length > 0, "a relative import is not followed");
  const safe = atLoad('import { displayText } from "@/lib/model-json";\nconst X = displayText("a");\n');
  assert.deepEqual(safe.throws, [], "an imported helper with no throw in it reads as one");
  // Caught where it is thrown, it is not a throw at load; rethrown, it is.
  assert.deepEqual(atLoad('import assert from "node:assert";\ntry { assert(false); } catch { console.error("x"); }\n').throws, []);
  assert.equal(atLoad('try { JSON.parse(""); } catch (e) { throw e; }\n').throws.length, 1, "a rethrow from a catch at load is not seen");
  assert.equal(atLoad('try { setTimeout(() => { throw new Error("x"); }); } catch {}\n').throws.length, 1, "a try is taken to catch a callback's throw");
  // A package that is not an assertion module is neither followed nor counted.
  assert.deepEqual(atLoad('import ts from "typescript";\nts.createSourceFile("a", "", 99);\n').throws, []);
});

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
