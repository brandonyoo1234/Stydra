/**
 * The lecture that never starts.
 *
 * `/voice-tutor?mode=lecture&pack=N` opens on "Starting lecture…" and an effect
 * that begins the lecture once the packs arrive. Every way that effect could
 * fail to find a pack was a bare `return`: a read that failed, a library with
 * nothing in it, a `?pack=` naming a pack that has since been deleted — or,
 * because the id was parsed with a bare `Number()`, one that was never a pack
 * id at all. The screen is an orb and a status line, the orb looks the same
 * whether or not it is about to speak, and the effect that keeps the status in
 * the reader's language re-derived "Starting lecture…" for as long as nothing
 * was happening. So the sentence never came back, on the feature only
 * subscribers can reach. Same class as #25, #156 and #157.
 *
 * Two things had to be true for it to stop. The read has to say when it is
 * *over* — `packs.length === 0` cannot, because an empty library and a read
 * still in flight are both `[]`, which is why the failed read waited forever
 * rather than reporting. And the idle status has to be a key rather than a
 * sentence, so the effect below can both re-translate it and replace it.
 *
 * That last part opens a hole this file also closes: `t(idleKey)` is invisible
 * to the scanner in tests/i18n.test.ts, which reads `t("literal")` out of the
 * source. A key passed through a variable resolves in no dictionary and shows
 * the student the key itself. So the three the union names are looked up here,
 * in all nine.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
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
const SCREEN = "app/voice-tutor/page.tsx";
const code = withoutComments(src(SCREEN));

/** The body of the effect that starts the lecture. */
function autoStart(): string {
  const at = code.indexOf("lectureStartedRef.current ||");
  assert.ok(at > 0, "the lecture's auto-start effect is still here");
  return code.slice(code.lastIndexOf("useEffect(", at), code.indexOf("}, [packs", at));
}

test("the id in the URL is a pack id, by the definition the routes use", () => {
  assert.match(code, /packIdFrom\(searchParams\.get\("pack"\) \?\? ""\)/);
  assert.match(code, /from "@\/lib\/pack-id"/);
  // The fifth answer to a question that has one home. `?pack=abc` was NaN,
  // which matches no pack — and is not null either, so the subject list had no
  // option marked selected, not even "General".
  assert.doesNotMatch(code, /Number\(urlPackId\)/);
  assert.match(code, /useState<number \| null>\(urlPackId\)/, "and the picker starts on it");
});

test("the lecture waits for the read to finish, not for a pack to appear", () => {
  // `packs.length === 0` was the wait, and it is not a question anybody can
  // answer: an account with nothing in it looks exactly like a read that has
  // not come back, and one of those is going to arrive.
  assert.match(autoStart(), /!packsLoaded\) return;/);
  assert.doesNotMatch(autoStart(), /packs\.length === 0/);
  // Both ways out of the read say it is over. The failing one is the whole
  // point: it is the branch that used to leave the lecture waiting.
  const read = code.slice(code.indexOf('.from("packs")'), code.indexOf("}).catch("));
  assert.match(read, /setPacksFailed\(true\);\s*setPacksLoaded\(true\);/, "the read that failed");
  assert.match(read, /setPacks\(coerceStoredPacks\(packsData\)\);\s*setPacksLoaded\(true\);/, "and the one that worked");
});

/** Where `needle` is in `body` — asserting it is there at all, because an
 *  ordering check reads a missing line as position -1, which is early. */
function at(body: string, needle: string): number {
  const i = body.indexOf(needle);
  assert.notEqual(i, -1, `the lecture's effect no longer contains ${needle}`);
  return i;
}

test("and says so when there is no lecture to start", () => {
  const body = autoStart();
  // Once, whatever happens. Without this the refusal is re-decided on every
  // render that changes `packs`, and a lecture that did start could be started
  // a second time by one.
  assert.ok(
    at(body, "lectureStartedRef.current = true;") < at(body, "packs.find("),
    "the attempt is spent before it is judged",
  );
  assert.match(
    body,
    /if \(!pack\) \{\s*setIdleKey\("voiceTutor\.lectureUnavailable"\);\s*return;\s*\}/,
    "no pack: the student is told, not left on the promise",
  );
  // And the promise expires when it is kept. `mode=lecture` is in the URL for
  // the whole visit, so ending the session used to put the screen back on
  // "Starting lecture…", waiting for a second lecture nobody was starting.
  assert.ok(
    at(body, 'setIdleKey("voiceTutor.tapToStart")') < at(body, "setActive(true)"),
    "the lecture that starts stops saying it is starting",
  );
});

test("the idle status is a key, so it can be re-translated and replaced", () => {
  const at = code.indexOf('if (active || phase !== "idle") return;');
  assert.ok(at > 0, "the effect that keeps the idle status in the reader's language");
  const body = code.slice(at, code.indexOf("}, [", at) + 40);
  assert.match(body, /setStatusText\(t\(idleKey\)\);/, "one source for what idle says");
  assert.doesNotMatch(body, /isLectureMode/, "which is no longer decided here");
  assert.match(body, /\}, \[t, idleKey, active, phase\]\);/, "and it re-runs when the key changes");
});

test("all three idle statuses resolve in all nine languages", () => {
  // tests/i18n.test.ts reads `t("literal")` out of the source and cannot see
  // these: they reach `t` through a variable. A key that resolves nowhere is
  // rendered as itself, which on this screen is the only text on the page.
  const union = code.match(/type IdleKey =([^;]+);/);
  assert.ok(union, "the union still names them");
  const keys = [...union[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    keys.sort(),
    ["voiceTutor.lectureUnavailable", "voiceTutor.startingLecture", "voiceTutor.tapToStart"],
    "starting, started, and never going to",
  );
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const key of keys) {
      const value = key.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], dict);
      assert.equal(typeof value, "string", `${name}: ${key} does not resolve`);
      assert.notEqual((value as string).trim(), "", `${name}: ${key} is empty`);
    }
  }
});
