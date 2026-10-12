/**
 * The reply nobody hears.
 *
 * tests/status-announced.test.ts made this app say when something went wrong.
 * It found those messages by the name of the state holding them — `error`,
 * `msg`, `success` — which is why the AI tutor fell straight through it: its
 * output does not live in a message, it lives in a `messages` array, and it is
 * not a failure. It is the answer.
 *
 * So on all three tutor surfaces a student using a screen reader pressed Send,
 * heard their input clear, and then heard nothing. Three bouncing dots appeared
 * — divs, no text, silent. The reply was appended above the input with no live
 * region anywhere in app/ai-tutor-chrome.tsx, so nothing announced it. There was
 * no way to tell a reply that had arrived from one still generating from one
 * that had failed, short of leaving the input and reading back through the list
 * after every question. WCAG 2.2 calls that a status message (4.1.3, AA), and
 * this is the feature Pro is sold on, on every signed-in screen.
 *
 * A transcript is a `role="log"`: content is added at the end and the order
 * matters, which is exactly what the role is for. The region has to be mounted
 * before the reply lands — a live region announces *changes* to itself, so one
 * that appears already full says nothing. Both tutors mount theirs with the
 * greeting inside, which is why the greeting is silent and every reply after it
 * is read.
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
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

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };

/**
 * Every screen that renders a back-and-forth with the tutor, and how each one
 * tells a student who can't see it that something arrived.
 *
 * Found by looking rather than by listing: a transcript is the one place this
 * app discriminates on `role === "user"`, so a fourth tutor surface fails this
 * table the day somebody writes it, rather than shipping silent.
 */
const TRANSCRIPTS: Record<string, { announces: RegExp; surfaces: number; why: string }> = {
  "app/ai-tutor-chrome.tsx": {
    announces: /role="log" aria-live="polite" aria-relevant="additions" aria-label=\{t\("tutor\.title"\)\}/g,
    surfaces: 2,
    why: "the desktop sidebar and the mobile sheet, which are text and nothing else.",
  },
  "app/voice-tutor/page.tsx": {
    announces: /<p role="status"/g,
    surfaces: 1,
    why:
      "the phase, not the transcript. This tutor reads its own reply out loud, " +
      "so a log on the list below would say the whole answer a second time, over " +
      "the top of itself. What is missing without a live region is everything the " +
      "orb says in colour and motion: listening, thinking, speaking.",
  },
};

function filesWithATranscript(): string[] {
  const found = new Set<string>();
  for (const [file, source] of sources()) {
    if (withoutComments(source).includes('role === "user"')) found.add(file);
  }
  return [...found].sort();
}

test("every tutor transcript is on this list", () => {
  assert.deepEqual(filesWithATranscript(), Object.keys(TRANSCRIPTS).sort());
});

test("and every one of them announces", () => {
  for (const [file, { announces, surfaces, why }] of Object.entries(TRANSCRIPTS)) {
    // Counted, not merely present. Both tutors render the same conversation
    // twice — once per breakpoint — and a rule satisfied by finding one
    // announcer anywhere in the file is satisfied by the surface nobody is
    // looking at, while the visible one says nothing.
    const found = src(file).match(announces) ?? [];
    assert.equal(found.length, surfaces, `${file}: ${why}`);
  }
});

// ── the two text tutors ───────────────────────────────────────────────────
const SHELL = withoutComments(src("app/ai-tutor-chrome.tsx"));

test("both text surfaces have one, not one between them", () => {
  // They are mounted together and CSS picks which is visible. Exactly one is in
  // the accessibility tree at a time — the other is display:none at this width,
  // or `inert` while the sheet is closed — so both need the role and neither
  // double-announces.
  const logs = SHELL.match(/role="log"/g) ?? [];
  assert.equal(logs.length, 2, "the desktop sidebar and the mobile sheet");
});

test("the log is the list, not something next to it", () => {
  // A live region announces changes to *itself*. One that sits beside the
  // messages rather than around them never changes, so it never speaks — and
  // in source it reads exactly like one that works. So: the tag carrying the
  // role has to be the scrolling container the messages are rendered into.
  for (const m of [...SHELL.matchAll(/role="log"/g)]) {
    const open = tag(SHELL, SHELL.lastIndexOf("<", m.index));
    assert.match(open, /className="flex-1 overflow-y-auto/, "the region must be the list itself");
    assert.doesNotMatch(open, /\/>$/, "an empty region has nothing to announce");
  }
  // And each one has to open before the messages it is announcing, and close
  // before the next surface begins.
  const logs = [...SHELL.matchAll(/role="log"/g)].map((m) => m.index);
  const lists = [...SHELL.matchAll(/\{messages\.map\(/g)].map((m) => m.index);
  assert.equal(lists.length, 2, "one message list per surface");
  assert.ok(logs[0] < lists[0], "the sidebar's region must wrap its list");
  assert.ok(lists[0] < logs[1], "and close before the sheet's begins");
  assert.ok(logs[1] < lists[1], "the sheet's region must wrap its list");
});

test("the wait says so out loud", () => {
  // Three bouncing dots are divs with no text: they say "wait" to somebody
  // watching and nothing at all to somebody listening.
  const named = SHELL.match(/<span className="sr-only">\{t\("tutor\.thinking"\)\}<\/span>/g) ?? [];
  assert.equal(named.length, 2, "both surfaces");
  // And inside the log, so it is an addition to a region that already exists
  // rather than a region that appears already full.
  for (const m of [...SHELL.matchAll(/tutor\.thinking/g)]) {
    const log = SHELL.lastIndexOf('role="log"', m.index);
    assert.ok(log > 0 && log < m.index, "the label belongs inside the transcript");
  }
});

test("the dots themselves stay quiet", () => {
  // Otherwise a screen reader reads the label and then walks three empty divs.
  const dots = SHELL.match(/className="flex gap-1 items-center h-\d" aria-hidden/g) ?? [];
  assert.equal(dots.length, 2, "both surfaces");
});

test("the voice tutor does not also log its transcript", () => {
  // Deliberate, and the reason is worth keeping: that screen speaks the reply
  // itself. See TRANSCRIPTS above.
  assert.doesNotMatch(src("app/voice-tutor/page.tsx"), /role="log"/);
});

test("the status the orb shows is the status a live region reads", () => {
  const voice = withoutComments(src("app/voice-tutor/page.tsx"));
  const at = voice.indexOf('<p role="status"');
  assert.ok(at > 0, "the phase text must be a live region");
  // The element carrying the role has to be the element carrying the text. An
  // empty sibling with the role on it announces an empty string, forever.
  const open = tag(voice, at);
  assert.doesNotMatch(open, /\/>$/, "an empty region has nothing to announce");
  // Since w58 what is shown is `shownStatus`: the status the handlers set, or
  // the sentence naming the permission while a blocked microphone is at rest.
  // Either way the region's one child is the text the student sees.
  assert.match(voice.slice(at + open.length, voice.indexOf("</p>", at)), /^\s*\{shownStatus\}\s*$/);
  assert.match(voice, /const shownStatus = [^;\n]* : statusText;/, "and it is the handlers' status whenever nothing overrides it");
});

// ── it is said in the reader's language ───────────────────────────────────
test("the wait is announced in all nine languages", () => {
  for (const [name, dict] of Object.entries(LOCALES)) {
    const tutor = dict.tutor as unknown as Record<string, string>;
    assert.equal(typeof tutor.thinking, "string", `${name} has no tutor.thinking`);
    assert.ok(tutor.thinking.trim().length > 0, `${name}: tutor.thinking is blank`);
    assert.doesNotMatch(tutor.thinking, /\{\w+\}/, `${name}: nothing supplies a variable here`);
  }
});
