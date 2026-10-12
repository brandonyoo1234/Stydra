/**
 * "This is on our side", on the four screens that said only "Couldn't reach
 * the AI just now. Try again in a moment." through an outage: the tutor sheet,
 * /solve, the voice tutor and /try.
 *
 * That sentence reads as the student's own connection. /upload has said whose
 * side it is on since w56 (tests/ai-down-notice.test.ts covers the route's
 * reading, the cache and that screen). What is pinned here is the same three
 * things on each of these four:
 *
 *   - the health route is asked only once an outage failure is on screen, so
 *     the hook's argument is the route's code and never `true`;
 *   - the line is the muted `status` under the failure, not a second alert;
 *   - a quota wall and a demo cap are not outages and draw nothing.
 *
 * And one thing only the voice tutor has: the line is drawn and never spoken.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SCREENS = {
  tutor: "app/ai-tutor-chrome.tsx",
  solve: "app/solve/page.tsx",
  voice: "app/voice-tutor/page.tsx",
  demo: "app/try/page.tsx",
} as const;

const code = Object.fromEntries(
  Object.entries(SCREENS).map(([name, file]) => [name, withoutComments(src(file))]),
) as Record<keyof typeof SCREENS, string>;

/** The argument of the file's one `useAiDown(` call, to its closing `);`. */
function hookArgument(source: string, file: string): string {
  const calls = source.split("useAiDown(").length - 1;
  // One import and one call. A second call is a second place to get the
  // condition wrong, and the sheet and the sidebar share one hook for that.
  assert.equal(calls, 1, `${file}: one useAiDown( call`);
  const from = source.indexOf("useAiDown(") + "useAiDown(".length;
  const to = source.indexOf(");", from);
  assert.ok(to > from, file);
  return source.slice(from, to);
}

test("each screen imports the hook and the code test, and draws the note", () => {
  for (const [name, file] of Object.entries(SCREENS)) {
    const source = code[name as keyof typeof SCREENS];
    assert.match(source, /import \{ isAiOutageCode, useAiDown \} from "@\/lib\/use-ai-health";/, file);
    assert.match(source, /import \{ AiDownNote \} from "@\/components\/AiDownNote";/, file);
    assert.match(source, /\{aiDown && <AiDownNote /, file);
    // Never the health route itself: the hook is the one reader, with its
    // two-minute memory, so four screens in one tab are still one request.
    assert.doesNotMatch(source, /health\/ai|readAiHealth|AI_HEALTH_PATH/, file);
  }
});

test("no screen asks on arrival: the hook's argument starts from the route's outage code", () => {
  for (const [name, file] of Object.entries(SCREENS)) {
    const argument = hookArgument(code[name as keyof typeof SCREENS], file);
    assert.match(argument, /^isAiOutageCode\((failCode|failure\?\.code|lastShown\?\.code)\) && /, file);
    // `failed === true` is a comparison; a bare `true` would be a clause that
    // always holds, which is a request on every arrival.
    assert.doesNotMatch(argument.replaceAll("=== true", ""), /\btrue\b/, file);
    assert.doesNotMatch(argument, /\|\|/, `${file}: every clause narrows`);
  }
  // The code is state that starts empty, so the first render asks nothing.
  assert.match(code.tutor, /const \[failCode, setFailCode\] = useState<string \| null>\(null\);/);
  // The voice tutor keeps it on the failed turn itself, and a transcript
  // starts empty.
  assert.match(code.voice, /const \[messages, setMessages\] = useState<VoiceMessage\[\]>\(\[\]\);/);
  assert.match(code.demo, /const \[failCode, setFailCode\] = useState<string \| null>\(null\);/);
  assert.match(code.solve, /const \[failure, setFailure\] = useState<\{ code: string \| null; message: string \} \| null>\(null\);/);
});

test("the tutor sheet and the sidebar draw it while the failed bubble is the last one, above Try again", () => {
  const argument = hookArgument(code.tutor, SCREENS.tutor);
  assert.match(argument, /lastTurn\?\.role === "assistant" && lastTurn\.failed === true$/);
  assert.match(code.tutor, /const lastTurn = messages\[messages\.length - 1\];/);
  // A new question takes the code away before the request leaves, and only a
  // refused turn puts one back.
  assert.match(code.tutor, /if \(!text\.trim\(\) \|\| loading\) return;\s+setFailCode\(null\);/);
  assert.match(code.tutor, /if \(!r\.ok\) setFailCode\(r\.code \?\? null\);/);
  // Both transcripts: the desktop sidebar and the phone's sheet.
  const drawn = code.tutor.split('{aiDown && <AiDownNote className="px-1" text={t("errors.aiDownShort")} />}');
  assert.equal(drawn.length - 1, 2);
  for (const after of drawn.slice(1)) {
    assert.match(after, /^\s*\{canRetry && \(/, "directly above Try again, which is above the composer");
  }
});

test("/solve draws it under the red box for the sentence that failure wrote, and never on a quota wall", () => {
  const argument = hookArgument(code.solve, SCREENS.solve);
  assert.match(argument, /error !== null && !upsell && error === failure\?\.message$/);
  // Noted where the route's answer is read, after both quota codes returned.
  const write = code.solve.indexOf("refused = { code: r.code ?? null, message };");
  assert.ok(write > 0);
  const quota = code.solve.lastIndexOf('r.code === "quota_solve_free" ? "free" : "plan"', write);
  assert.ok(quota > 0 && quota < write, "the quota branch is above it");
  assert.match(code.solve.slice(quota, write), /return;/, "and leaves before it");
  assert.match(code.solve.slice(write, write + 200), /^refused = \{ code: r\.code \?\? null, message \};\s+throw new UserFacingError\(message\);/);
  // Written in the catch, behind the same `mine()` as the sentence, and null
  // for a failure the route never answered.
  assert.equal(code.solve.split("setFailure(").length - 1, 1, "one writer");
  assert.match(code.solve, /if \(!mine\(\)\) return;\s+setError\(userMessage\(err, t\("common\.error"\)\)\);\s+setFailure\(refused\);/);
  assert.match(code.solve, /let refused: \{ code: string \| null; message: string \} \| null = null;/);
  // Outside the red box, straight after it.
  // (`{ }` is what the JSX comment between them is once comments are blanked.)
  assert.ok(
    /\{error && !upsell && \(\s*<div[^>]*>\s*<p role="alert"[^>]*>\{error\}<\/p>\s*<\/div>\s*\)\}\s*(?:\{\s*\}\s*)?\{aiDown && <AiDownNote className="mt-3" text=\{t\("errors\.aiDownShort"\)\} \/>\}/.test(code.solve),
    "the note follows the red box and is not inside it",
  );
});

test("the voice tutor draws it on the transcript and never speaks it", () => {
  const argument = hookArgument(code.voice, SCREENS.voice);
  assert.match(argument, /lastShown\?\.role === "assistant" && lastShown\.failed === true$/);
  assert.match(code.voice, /const lastShown = shownMessages\[shownMessages\.length - 1\];/);
  assert.match(code.voice, /\.\.\.\(failed && \{ failed: true as const \}\),\s+\.\.\.\(!r\.ok && r\.code && \{ code: r\.code \}\),/);
  // The key is read in one place, and that place is the JSX.
  const uses = code.voice.split("aiDownShort");
  assert.equal(uses.length - 1, 1);
  assert.match(code.voice, /<\/div>\s*\)\)\}\s*\{aiDown && <AiDownNote className="px-1 text-left" text=\{t\("errors\.aiDownShort"\)\} \/>\}\s*<\/div>/);
  // Everything this screen says aloud goes through `speak(`, and no call of it
  // is handed the note, the hook's answer or the code.
  const spoken = [...code.voice.matchAll(/\bspeak\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(spoken.length >= 2, "the reply and the failure are spoken");
  for (const said of spoken) assert.doesNotMatch(said, /aiDown|AiDownNote|\.code\b/, said);
  // Nor is the sentence put into a message, which is what the transcript and
  // the next turn's history are built from. (The route's code is kept on the
  // failed turn; lib/tutor-history.ts sends `role` and `content` only.)
  for (const m of code.voice.matchAll(/setMessages\(([\s\S]*?)\);/g)) assert.doesNotMatch(m[1], /aiDown/);
  assert.doesNotMatch(code.voice, /setStatusText\([^)]*aiDown/);
});

test("/try draws it inside the alert above the two buttons, for an outage and never for a cap", () => {
  const argument = hookArgument(code.demo, SCREENS.demo);
  assert.match(argument, /offerAccount && error !== null$/);
  // The code is the route's, beside the flag that raises the buttons: a cap
  // (`demo_ip_used`) arrives the same way and is not an outage code.
  assert.match(code.demo, /setOfferRetry\(demoRetryOffered\(ours, refusal\)\);\s+setFailCode\(refusal\);/);
  assert.match(code.demo, /setOfferRetry\(false\);\s+setFailCode\(answer\.code \?\? null\);/);
  assert.equal(code.demo.split("setFailCode(").length - 1, 2, "written where offerAccount is raised and nowhere else");
  const note = code.demo.indexOf('{aiDown && <AiDownNote className="mt-3" text={t("growth.try.aiDownNote")} />}');
  const alert = code.demo.lastIndexOf('role="alert"', note);
  const buttons = code.demo.indexOf("{offerAccount && !hasPack && (", note);
  assert.ok(alert > 0 && note > alert && buttons > note);
  assert.doesNotMatch(code.demo.slice(note, buttons), /<button|<Link|<a /, "nothing between the note and the buttons");
  // Both buttons are still there, in the block under it.
  const block = code.demo.slice(buttons, buttons + 4000);
  assert.match(block, /\{offerRetry && \(\s*<button/);
  assert.match(block, /t\("common\.retry"\)/);
  assert.match(block, /signupPath\(/);
});

test("the two sentences exist in all ten languages, as plain sentences", async () => {
  type Dict = { errors: Record<string, string>; growth: { try: Record<string, string> } };
  const en = (await import("../lib/i18n/dictionaries/en")).default as unknown as Dict;
  const seen = new Set<string>();
  for (const locale of LOCALES) {
    const d = (await import(`../lib/i18n/dictionaries/${locale}`)).default as unknown as Dict;
    for (const line of [d.errors.aiDownShort, d.growth.try.aiDownNote]) {
      assert.equal(typeof line, "string", locale);
      assert.ok(line.length > 40, `${locale}: a sentence, not a stub`);
      assert.doesNotMatch(line, /[—–]/, `${locale}: no dash`);
      assert.doesNotMatch(line, /[{}]/, `${locale}: no placeholder`);
      assert.ok(!seen.has(line), `${locale}: its own words`);
      seen.add(line);
    }
    // Shorter than /upload's line, which also promises the notes are kept.
    assert.notEqual(d.errors.aiDownShort, d.errors.aiDownNote, locale);
    if (locale !== "en") {
      assert.notEqual(d.errors.aiDownShort, en.errors.aiDownShort, locale);
      assert.notEqual(d.growth.try.aiDownNote, en.growth.try.aiDownNote, locale);
    }
  }
  // Each clause is a fact: a refused call is refunded, /review needs no model.
  assert.match(en.errors.aiDownShort, /on our side, not your connection/);
  assert.match(en.errors.aiDownShort, /not counted against your plan/);
  assert.match(en.errors.aiDownShort, /saved cards still work/);
  // Nothing was typed into a box on those three screens, so no promise about one.
  assert.doesNotMatch(en.errors.aiDownShort, /still here|box/);
  // /try: whose side, that the account button leads to the same wall, and that
  // the notes were not lost.
  assert.match(en.growth.try.aiDownNote, /on our side, not your connection or your notes/);
  assert.match(en.growth.try.aiDownNote, /paused for everyone right now, with an account too/);
  assert.match(en.growth.try.aiDownNote, /notes stay in this box/);
});

test("/try names a pack by the noun the rest of each file uses", async () => {
  const NOUN: Record<string, RegExp> = {
    en: /packs/, ko: /팩/, si: /පැකේජ/, es: /packs/, fr: /packs/, pt: /pacotes/, de: /Pakete/, zh: /学习包/, ja: /パック/, hi: /पैक/,
  };
  assert.deepEqual(Object.keys(NOUN).sort(), [...LOCALES].sort());
  for (const locale of LOCALES) {
    const d = (await import(`../lib/i18n/dictionaries/${locale}`)).default as unknown as { growth: { try: { aiDownNote: string } } };
    assert.match(d.growth.try.aiDownNote, NOUN[locale], locale);
  }
});
