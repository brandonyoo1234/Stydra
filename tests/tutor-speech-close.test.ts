/**
 * What the typed tutor says aloud, and when it stops.
 *
 * Closing the phone sheet is how a student makes it stop. Escape, the backdrop
 * and the X each only told the shell to slide the sheet away, and the one
 * "stop" link is inside the sheet: at 390x844 a 900-word answer went on being
 * read after Close with nothing on the screen to end it.
 *
 * And every bubble was read, the app's own included: a dropped connection, an
 * outage sentence, and for a free account the month's wall with its offer to
 * upgrade.
 *
 * The component is pinned in its source, comments stripped, the way the other
 * tutor tests pin it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));

/** One function's source, from its declaration to the next one at column 0. */
function fn(name: string): string {
  const at = chrome.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} is declared`);
  const next = chrome.slice(at + 1).search(/\n(?:export (?:default )?)?function /);
  return next < 0 ? chrome.slice(at) : chrome.slice(at, at + 1 + next);
}

/** Every `useEffect(...)` in a piece of source, each with its dependency list. */
function effects(source: string): string[] {
  const out: string[] = [];
  for (let at = source.indexOf("useEffect("); at >= 0; at = source.indexOf("useEffect(", at + 1)) {
    let depth = 0;
    for (let i = at + "useEffect".length; i < source.length; i++) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")" && --depth === 0) { out.push(source.slice(at, i + 1)); break; }
    }
  }
  return out;
}

const sheet = fn("MobileAISheet");
const hook = fn("useAITutor");

test("closing the sheet stops the voice and the mic, on the close and not on the mount", () => {
  const closing = effects(sheet).filter((e) => /\bstopSpeaking\(\)/.test(e));
  assert.equal(closing.length, 1, "one effect in the sheet stops the voice");
  const [effect] = closing;
  assert.match(effect, /\bstopListening\(\)/, "and the mic with it");
  assert.match(effect, /\[[^\]]*\bopen\b[^\]]*\]\s*\)$/, "it runs when `open` changes");
  // `open` is false on the mount as well, and a mount is not a close: the
  // effect has to know the sheet was open before.
  assert.match(effect, /wasOpenRef\.current && !open/, "only when the sheet was open and now is not");
  const guard = effect.indexOf("if (!closed) return;");
  assert.ok(guard >= 0, "anything but a close returns first");
  assert.ok(guard < effect.indexOf("stopSpeaking()"), "before the voice is stopped");
  assert.ok(guard < effect.indexOf("stopListening()"), "and before the mic is");
  assert.match(sheet, /const wasOpenRef = useRef\(open\);/, "which starts as the sheet starts");
});

test("the close is the change of `open`, so no way of closing can miss it", () => {
  // The three there are today: Escape, the backdrop and the X. None of them
  // stops anything itself; all of them end in `open` going false.
  assert.equal((sheet.match(/\bonClose\(\)/g) ?? []).length, 1, "Escape");
  assert.equal((sheet.match(/onClick=\{onClose\}/g) ?? []).length, 2, "the backdrop and the X");
});

test("only the tutor's own words are read aloud", () => {
  const calls = hook.match(/^.*\bspeak\(reply\).*$/gm) ?? [];
  assert.equal(calls.length, 1, "the reply is spoken in one place");
  assert.match(calls[0], /^\s*if \(!failed && shown\) speak\(reply\);$/, "and not when the turn failed");
  // `failed` is what the transcript is told, so the bubble marked as ours and
  // the bubble kept quiet are the same bubbles: a refusal, a throw, an empty 200.
  assert.match(hook, /let failed = true;/, "a turn is a failure until an answer says otherwise");
  assert.match(hook, /failed = !answer;/, "and an answer is the only thing that does");
  assert.match(hook, /\.\.\.\(failed && \{ failed: true as const \}\)/, "the same flag the bubble carries");
});

test("a reply that lands after the sheet was closed is not started aloud", () => {
  assert.match(hook, /const shown = sheetOpenRef\.current \|\| window\.matchMedia\(RAIL_MEDIA\)\.matches;/,
    "on screen is the open sheet, or the rail at its width");
  const [effect] = effects(sheet).filter((e) => /\bstopSpeaking\(\)/.test(e));
  const told = effect.indexOf("sheetOpenRef.current = open;");
  assert.ok(told >= 0, "the sheet says whether it is open");
  assert.ok(told < effect.indexOf("if (!closed) return;"), "on the open as well as on the close");
});

test("the rail keeps its stop link, and the sheet its own", () => {
  assert.equal((chrome.match(/<button onClick=\{stopSpeaking\}/g) ?? []).length, 2);
});
