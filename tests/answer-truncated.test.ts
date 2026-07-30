/**
 * An answer that stops mid-sentence, shown as a whole one.
 *
 * Six screens put a model's prose in front of a student: the tutor in the
 * sidebar and in the mobile sheet, the voice tutor's transcript, the exam study
 * plan, the photo solver's hint and solution, the wrong-answer explanation, and
 * the podcast script. Every one of them asks for that prose with a `max_tokens`
 * ceiling on it, and when the model reaches the ceiling the Messages API says
 * so in exactly one place — `stop_reason: "max_tokens"` — which none of the six
 * read. The reply arrives as a 200 with text in it that reads like an answer
 * right up to the word it stops on.
 *
 * The decision this file records is that a cut answer is *kept*, and labelled.
 * That is the opposite of what /api/generate and /api/deepdive do with a cut
 * one, and deliberately so: half a JSON object is garbage, but half a worked
 * solution is most of a worked solution, and the retry lands on the same
 * ceiling. So nothing is thrown away and nothing is refunded — the only thing
 * owed is saying so, which is `errors.partialAnswer` and `<PartialAnswer />`.
 *
 * Two rules, both derived from the tree rather than from a list here:
 *
 *   1. A route that reads a model's prose says whether there was more of it.
 *   2. Every screen that fetches such a route reads that flag and says so.
 *
 * Derived because the list is what rots. The bug being guarded against is the
 * *seventh* screen — the one added next year against a route that already
 * flags truncation, whose author never knew the flag was there. A hand-written
 * list of six passes forever while that screen ships.
 *
 * The parse itself — every text block, `stop_reason` read independently — is
 * `readProse` in lib/model-json.ts and is tested in tests/vision-truncated.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRoutes, closeParen, sources, src, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Source with every string literal emptied, comments already gone.
 *
 * A field named `truncated` is code; the text `"answer_truncated"` is an error
 * code, and /api/deepdive answers with one. Told apart by emptying the strings,
 * because the alternative is a regex that happens not to match today's spelling
 * of one error code and silently reclassifies the route when someone renames
 * it. `skipString` is the audited walker — a template literal's `${…}` is code
 * and holds quotes of its own.
 */
function codeOnly(raw: string): string {
  const s = withoutComments(raw);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(s, i);
      out += c + c;
      i = end;
      continue;
    }
    out += c;
  }
  return out;
}

/** A field whose name ends in `truncated` or `Truncated`, in key position. */
const FLAG = /[{,(\s]([a-zA-Z]*[Tt]runcated)\s*[,:}]/;

/**
 * Every route that hands back content *and* a flag saying it was cut short, as
 * `[url path, source]`.
 *
 * Found by reading the shape of what each route answers with, not by name. A
 * route that refuses instead — /api/deepdive returns `code: "answer_truncated"`
 * and no article, /api/generate the same for a pack — carries the word only
 * inside a string, and drops out here, which is right: there is no partial
 * answer on those screens for a note to sit under.
 */
function flaggingRoutes(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, raw] of apiRoutes()) {
    const code = codeOnly(raw);
    for (const m of code.matchAll(/NextResponse\.json\(|Response\.json\(/g)) {
      const payload = code.slice(m.index, closeParen(code, m.index + m[0].length - 1));
      if (!FLAG.test(payload)) continue;
      out.push([`/${rel.replace(/^app\//, "").replace(/\/route\.ts$/, "")}`, raw]);
      break;
    }
  }
  return out;
}

/**
 * The screens that fetch `path`, as `[repo-relative path, source]`.
 *
 * Comments stripped but strings kept, unlike `codeOnly` above — the thing being
 * looked for here *is* a string literal. A route named only in a comment is a
 * route this screen doesn't call.
 */
function clientsOf(path: string): [string, string][] {
  return sources().filter(([rel, raw]) => rel.endsWith(".tsx") && withoutComments(raw).includes(`"${path}"`));
}

// ── The routes ─────────────────────────────────────────────────────────────

test("the routes that keep a cut answer are the ones that read prose", () => {
  // The two directions of the same rule. A route that calls `readProse` and
  // then drops `truncated` is the original bug with a helper in it; a route
  // that flags truncation without reading the model's prose is a flag nobody
  // can have set honestly.
  const flagging = new Set(flaggingRoutes().map(([p]) => p));
  for (const [rel, raw] of apiRoutes()) {
    const path = `/${rel.replace(/^app\//, "").replace(/\/route\.ts$/, "")}`;
    // Directly, or through lib/vision-extract, whose `Prose` is the same pair.
    const readsProse = /readProse\(|transcribe(Image|ScannedPdf)\(/.test(withoutComments(raw));
    assert.equal(
      readsProse,
      flagging.has(path),
      readsProse
        ? `${rel}: reads a model's prose and never says it was cut off`
        : `${rel}: answers with a truncation flag it didn't read off a model`,
    );
  }
  assert.ok(flagging.size >= 7, `only ${flagging.size} routes flag truncation`);
});

test("no route reads one block out of the list the API answers with", () => {
  // The other half of what `proseText` fixed, and the half with no symptom:
  // `content[0]` is the prose today and is a thinking block the day extended
  // thinking or a server tool is switched on — at which point the route reports
  // an empty answer for a call that came back complete and was billed for.
  for (const [rel, raw] of sources()) {
    assert.doesNotMatch(
      withoutComments(raw),
      /content\s*\??\.?\[\s*0\s*\]/,
      `${rel}: takes one block from an array of them`,
    );
  }
});

test("no route answers with a truncation it decided in advance", () => {
  // `truncated: false` written into the response passes every rule above and
  // is the original bug with a field name on it. The value has to come from
  // somewhere — a shorthand `truncated`, a `.truncated`, an `||` of two — so
  // that what the student is told is what the API said.
  for (const [, raw] of flaggingRoutes()) {
    const code = codeOnly(raw);
    for (const m of code.matchAll(/NextResponse\.json\(|Response\.json\(/g)) {
      const payload = code.slice(m.index, closeParen(code, m.index + m[0].length - 1));
      for (const field of payload.matchAll(/([a-zA-Z]*[Tt]runcated):\s*([^,}\n]+)/g)) {
        assert.doesNotMatch(
          field[2].trim(),
          /^(true|false)$/,
          `answers ${field[1]}: ${field[2].trim()} without asking the model`,
        );
      }
    }
  }
});

// ── The screens ────────────────────────────────────────────────────────────

/**
 * The two sentences this app has for "the answer stops here".
 *
 * Two rather than one because one of them has advice worth giving: a scan cut
 * short can be finished by uploading the rest as a second file, and
 * `uploads.partial` says so. The other five screens have no such advice —
 * what would help differs per feature, and wrong advice is worse than none —
 * so they share `errors.partialAnswer` through one component.
 */
const SAYS_SO = [/<PartialAnswer\s*\/>/, /t\("uploads\.partial"\)/];

test("every screen that fetches a flagging route reads the flag", () => {
  let checked = 0;
  for (const [path] of flaggingRoutes()) {
    for (const [rel, raw] of clientsOf(path)) {
      checked++;
      const code = withoutComments(raw);
      assert.match(
        code,
        /readApi<\{[^}]*[Tt]runcated\??:[^}]*\}>/,
        `${rel}: fetches ${path}, which says when the answer was cut short, and doesn't read it`,
      );
    }
  }
  // Eight routes and the screens on them; a run that finds none has a broken
  // walker, not a clean tree.
  assert.ok(checked >= 8, `only ${checked} screen/route pairs were checked`);
});

test("every screen that reads the flag says so on the screen", () => {
  for (const [path] of flaggingRoutes()) {
    for (const [rel, raw] of clientsOf(path)) {
      const code = withoutComments(raw);
      assert.ok(
        SAYS_SO.some((re) => re.test(code)),
        `${rel}: knows the ${path} answer stops early and shows the student nothing`,
      );
    }
  }
});

test("the note is chrome, not something appended to the answer", () => {
  // The tutors are the case: both speak their reply out loud. A note
  // concatenated into the text would be read aloud in the tutor's voice as its
  // own last words — which is the confusion it exists to remove — and would
  // then go back up as history on the next turn, teaching the model that it
  // says this. So it is a sibling element and the flag rides on the message.
  for (const rel of ["app/loading-wrapper.tsx", "app/voice-tutor/page.tsx"]) {
    const code = withoutComments(src(rel));
    assert.match(code, /truncated\?: true/, `${rel}: the turn doesn't carry the flag`);
    assert.match(code, /<PartialAnswer \/>/, `${rel}: nothing renders the note`);
    assert.doesNotMatch(
      code,
      /(content|reply):\s*(reply|text)\s*\+/,
      `${rel}: builds the note into the reply, where the voice will read it`,
    );
  }
  // `recentHistory` picks the two fields the API accepts, so neither flag can
  // reach the model however many a screen hangs on a turn.
  assert.match(
    withoutComments(src("lib/tutor-history.ts")),
    /\.map\(\(\{ role, content \}\) => \(\{ role, content \}\)\)/,
    "history stopped picking its fields, so a UI flag can reach the API",
  );
});

test("the photo solver flags its two calls separately", () => {
  // One flag for both would put the note under whichever half is on screen,
  // and the solution is behind a "See solution" button — so a cut solution
  // would label a complete hint as stopping partway through.
  const route = codeOnly(src("app/api/solve/route.ts"));
  assert.match(route, /hintTruncated:\s*hint\.truncated/);
  assert.match(route, /solutionTruncated:\s*solution\.truncated/);
  const screen = withoutComments(src("app/solve/page.tsx"));
  assert.match(screen, /\{hintTruncated && <PartialAnswer \/>\}/);
  assert.match(screen, /\{solutionTruncated && <PartialAnswer \/>\}/);
});

test("a screen clears the flag before the answer it belongs to is replaced", () => {
  // Every one of these can be run twice — Regenerate, the next question, the
  // next photo, another pack. A flag left over from the last answer is a note
  // under an answer it isn't about, which is the same lie in the other
  // direction.
  const stale: string[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/const \[([a-zA-Z]*[Tt]runcated), (set[A-Z][a-zA-Z]*)\] = useState/g)) {
      const clears = new RegExp(`${m[2]}\\(false\\)`, "g");
      if (!clears.test(code)) stale.push(`${rel}: ${m[1]} is never cleared`);
    }
  }
  assert.deepEqual(stale, []);
});

// ── The sentence ───────────────────────────────────────────────────────────

test("the sentence exists, and explains itself", async () => {
  // tests/i18n.test.ts holds the other nine locales to en's shape; what is
  // checked here is that the key the component asks for is a key at all, and
  // that it is a sentence rather than a label — "Truncated" tells a student
  // nothing about what to do with what is on their screen.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  assert.equal(typeof en.errors.partialAnswer, "string");
  assert.ok(en.errors.partialAnswer.length > 40, "too short to explain what happened");
  assert.match(
    withoutComments(src("components/PartialAnswer.tsx")),
    /t\("errors\.partialAnswer"\)/,
    "the shared note stopped using the shared sentence",
  );
});
