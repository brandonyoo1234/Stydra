/**
 * A failure a student is told about has to be told on the screen they are
 * looking at.
 *
 * Both generation screens are two screens in one file. There is a working
 * screen — the recorder, the file picker — and there is the screen the pack
 * replaces it with, and the second one renders in a branch the first one's
 * error banner is not inside. Which is fine right up until the failure being
 * reported is a *save*, because a save can only fail after the pack exists,
 * which is the moment the branch changes.
 *
 * That is what shipped in /notes. All three paths that could fail to save a
 * lecture called `setError(t("notes.notSaved"))`, and the page's only
 * `{error && …}` is inside `{!hasResults && (`. The student got a finished
 * pack, a "Save to library" button, and no reason for it — while the string
 * they were meant to read ("try saving again") sat in a state nothing on that
 * screen draws. It was dead in all ten locales.
 *
 * /upload had already met this and answered it with a dedicated `editFailed`
 * boolean. Both are checked here, because the mistake is a shape rather than
 * a line: the fix is only stable if the next screen built this way copies the
 * page that got it right.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments } from "./strip-comments";

const src = (rel: string) =>
  withoutComments(readFileSync(join(import.meta.dirname, "..", rel), "utf8"));

const NOTES = src("app/notes/page.tsx");
const UPLOAD = src("app/upload/page.tsx");
const TRY = src("app/try/page.tsx");

const SCREENS = [
  {
    what: "a lecture pack that never reached the library",
    file: "app/notes/page.tsx",
    src: NOTES,
    /** The branch that has replaced the one `error` is drawn in. */
    opens: "{(hasResults || generating) && (",
    said: 't("notes.notSaved")',
  },
  {
    what: "an edit to a saved pack that never reached the library",
    file: "app/upload/page.tsx",
    src: UPLOAD,
    opens: "{(hasContent || streaming) && (",
    said: 't("upload.editSaveFailed")',
  },
  {
    what: "a demo pack a signed-in visitor asked us to keep",
    file: "app/try/page.tsx",
    src: TRY,
    opens: "{hasPack && (",
    said: 't("growth.try.signedInFailed")',
  },
];

for (const screen of SCREENS) {
  test(`${screen.what} is said on the screen it happens on`, () => {
    const opens = screen.src.indexOf(screen.opens);
    assert.ok(opens > 0, `couldn't find ${screen.opens} in ${screen.file}`);
    const said = screen.src.indexOf(screen.said);
    assert.ok(said > 0, `${screen.file} no longer says anything about a failed save`);
    assert.ok(
      said > opens,
      `${screen.file} reports a failed save in a branch that failure has already left`,
    );
  });

  test(`${screen.what} is announced, not just drawn`, () => {
    const said = screen.src.indexOf(screen.said);
    assert.ok(said > 0, `${screen.file} no longer says anything about a failed save`);
    // It arrives without being asked for, onto a screen the student is already
    // reading, and the thing it is telling them is that the page is lying.
    assert.match(
      screen.src.slice(Math.max(0, said - 300), said),
      /role="alert"/,
      `${screen.file} lets a failed save arrive as ordinary text`,
    );
  });
}

test("the lecture save failure no longer goes out as an error nothing draws", () => {
  // The three setters this fix replaced. `error` still carries everything the
  // recording screen reports — a denied microphone, an empty transcript, a
  // spent quota — and all of those happen while that screen is the one on.
  assert.doesNotMatch(
    NOTES,
    /setError\(t\("notes\.notSaved"\)\)/,
    "a save failure is being written to a state the screen it happens on cannot render",
  );
  assert.match(NOTES, /setSaveFailed\(true\)/);
});

test("the reason comes before the button that answers it", () => {
  // "try saving again" is the end of the sentence, and Save to library is what
  // it means. A student who has started reading the study guide has stopped
  // looking at the top of the screen, so the order is the whole of the point.
  assert.ok(
    NOTES.indexOf('t("notes.notSaved")') < NOTES.indexOf('t("notes.saveAgain")'),
    "the pack screen offers the retry above the reason for it",
  );
});

test("a new recording does not inherit the last one's failure", () => {
  // Set on a path that leaves the pack on screen, so nothing else takes it
  // down: not the generate that follows, not the retry, not New recording.
  assert.ok(
    (NOTES.match(/setSaveFailed\(false\)/g) ?? []).length >= 3,
    "a failed save stays on screen past the run it belongs to",
  );
});

test("a save that throws after the pack is on screen is caught where it happened", () => {
  // savePack answers false rather than throwing, but its own auth read is a
  // network call. A throw would otherwise land in the generation catch, which
  // sets `error` — correct for a generation failure, invisible for this one.
  const generate = NOTES.slice(
    NOTES.indexOf("async function runGenerateFromTranscript"),
    NOTES.indexOf("function reset()"),
  );
  assert.ok(generate.length > 200, "couldn't find the generation path");
  assert.match(
    generate,
    /try \{\s*stored = await savePack\(data\);\s*\} catch/,
    "the save after generation can still throw its way into the wrong branch",
  );
});
