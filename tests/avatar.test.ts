/**
 * The avatar upload, which took the file's word for everything.
 *
 * Two screens ran the same four lines: read the extension off `file.name`,
 * build the key `<uid>.<ext>`, upload with `upsert`, save the public URL. The
 * only gate was `accept="image/*"` on the input — a filter for the file picker,
 * not a check, and every picker has an "All Files" escape.
 *
 * So the bucket was public, the key was ours, and the extension and content
 * type were the uploader's. That is a file of their choosing served from the
 * storage origin under a name of their choosing. There was no size limit either,
 * on a screen captioned "JPG, PNG up to 5MB", and no resize — so a 40 MB photo
 * went up once and came back down for everyone who ever saw that person's row
 * on the leaderboard, drawn at 40 pixels square.
 *
 * These tests are mostly about what must be refused. The one thing no test here
 * can prove is the bucket's own policy; what it can prove is that nothing in
 * our code decides anything from a filename any more.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MAX_AVATAR_BYTES,
  MAX_AVATAR_MB,
  checkAvatar,
  avatarProblemKey,
  cacheBusted,
  prepareAvatar,
} from "../lib/avatar";
import { AVATAR_TYPES, isAvatarKey } from "../lib/avatar-store";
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

const ROOT = join(import.meta.dirname, "..");
const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const UID = "11111111-2222-3333-4444-555555555555";

const file = (type: string, size = 1024) => ({ type, size });

// ── what may go in ────────────────────────────────────────────────────────
test("the four picture formats are accepted, and named after their type", () => {
  for (const [mime, ext] of Object.entries(AVATAR_TYPES)) {
    const result = checkAvatar(file(mime), UID);
    assert.ok(result.ok, mime);
    assert.equal(result.path, `${UID}.${ext}`);
    assert.equal(result.contentType, mime);
  }
});

test("a document is refused however it is dressed up", () => {
  // The one that mattered: the bucket is public and `getPublicUrl` hands the
  // link to anyone, so an HTML or SVG object is a page of somebody else's
  // choosing on an origin whose headers we don't set.
  for (const type of [
    "text/html",
    "image/svg+xml",
    "application/pdf",
    "application/octet-stream",
    "video/mp4",
    "text/plain",
    "",
  ]) {
    const result = checkAvatar(file(type), UID);
    assert.equal(result.ok, false, `${type} was accepted`);
    if (!result.ok) assert.equal(result.problem, "type");
  }
});

test("the filename decides nothing", () => {
  // This is the whole fix in one assertion. The old code read the extension
  // off `file.name`, which is a string the uploader controls.
  const named = { type: "image/png", size: 1024, name: "../../evil.html" };
  const result = checkAvatar(named, UID);
  assert.ok(result.ok);
  assert.equal(result.path, `${UID}.png`);
  assert.doesNotMatch(result.path, /evil|html|\.\./);
});

test("a content type with parameters or capitals still resolves", () => {
  // Real browsers send both: `image/jpeg; charset=binary` from some Android
  // pickers, `IMAGE/PNG` from a stray clipboard paste.
  for (const type of ["image/jpeg; charset=binary", "IMAGE/PNG", "  image/webp  "]) {
    assert.ok(checkAvatar(file(type), UID).ok, type);
  }
});

// ── how much ──────────────────────────────────────────────────────────────
test("the cap is the number the caption promises", () => {
  assert.equal(MAX_AVATAR_MB, 5);
  assert.equal(MAX_AVATAR_BYTES, 5 * 1024 * 1024);
});

test("exactly at the cap is allowed; one byte over is not", () => {
  // Off by one here refuses the file whose size the screen told them was fine.
  assert.ok(checkAvatar(file("image/png", MAX_AVATAR_BYTES), UID).ok);
  const over = checkAvatar(file("image/png", MAX_AVATAR_BYTES + 1), UID);
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.problem, "size");
});

test("an empty file is refused rather than stored as a broken image", () => {
  // A zero-byte object uploads fine and renders as a broken picture, which
  // reads as our bug instead of as the empty file it is.
  for (const size of [0, -1]) {
    const result = checkAvatar(file("image/png", size), UID);
    assert.equal(result.ok, false, `${size} bytes`);
    if (!result.ok) assert.equal(result.problem, "empty");
  }
});

test("no user id means no upload, rather than an object called 'undefined.png'", () => {
  const result = checkAvatar(file("image/png"), "");
  assert.equal(result.ok, false);
});

// ── which refusal ─────────────────────────────────────────────────────────
//
// A file can break more than one rule at once, and only one sentence gets
// shown. The rules below are about which one, and they are stated as
// properties over the whole cross product rather than as a list of cases,
// because the interesting file is always the one nobody thought to write down.

/** Sizes that sit on every boundary the check has, and one far past them. */
const SIZES = [
  -1,
  0,
  1,
  MAX_AVATAR_BYTES - 1,
  MAX_AVATAR_BYTES,
  MAX_AVATAR_BYTES + 1,
  40 * 1024 * 1024,
];

/**
 * Things a picker or a drop target can hand us that are not pictures we take.
 * `image/heic` is the one that matters most: it is what an iPhone stores photos
 * as, it is not on the allowlist, and it is routinely several megabytes.
 */
const NOT_PICTURES = [
  "image/heic",
  "image/heif",
  "image/svg+xml",
  "application/pdf",
  "video/quicktime",
  "text/html",
  "application/octet-stream",
  "",
];

test("what a file is decides the refusal before how big it is", () => {
  // Both of the other sentences call the file a picture — "That picture is over
  // 5MB" and "Couldn't upload that picture" — so neither is a true thing to say
  // about a PDF, at any size. The size ceiling is 5 MB and the sizes below run
  // to 40 MB, so this fails for the whole top half of the range if the checks
  // are ever reordered.
  for (const type of NOT_PICTURES) {
    for (const size of SIZES) {
      const result = checkAvatar(file(type, size), UID);
      assert.equal(result.ok, false, `${type || "(no type)"} at ${size} bytes was accepted`);
      if (!result.ok) {
        assert.equal(
          result.problem,
          "type",
          `${type || "(no type)"} at ${size} bytes was refused for its "${result.problem}"`,
        );
      }
    }
  }
});

test("doing the one thing a refusal asks for gets the student through", () => {
  // The promise every refusal makes. "Keep it under 5MB" is only worth saying
  // to someone for whom that is the last thing standing in the way; said to an
  // iPhone user holding a 6 MB HEIC it costs them a crop, a second upload, and
  // a second refusal naming a different reason.
  //
  // So: take everything refused for its size, change nothing but its size to
  // the number the sentence quotes, and it has to go through.
  let checked = 0;
  for (const type of [...Object.keys(AVATAR_TYPES), ...NOT_PICTURES]) {
    for (const size of SIZES) {
      const first = checkAvatar(file(type, size), UID);
      if (first.ok || first.problem !== "size") continue;
      checked++;
      const second = checkAvatar(file(type, MAX_AVATAR_BYTES), UID);
      assert.ok(
        second.ok,
        `a ${type || "(no type)"} file was told to come back under the cap, and refused at the cap anyway`,
      );
    }
  }
  // A rule nothing reaches proves nothing; the loop has to have found the
  // over-cap files it is about.
  assert.ok(checked > 0, "no file was refused for its size, so the rule went untested");
});

test("each refusal keeps its own sentence, in every language", () => {
  // The three keys exist because one sentence for all three refusals sends a
  // student back to try the same thing again. That distinction is only real for
  // a reader whose dictionary kept it: two of them collapsed into one string is
  // the single-sentence bug again, for that language only.
  for (const [tag, dict] of Object.entries(LOCALES)) {
    for (const namespace of ["settings", "profile"] as const) {
      const keys = (["size", "type", "empty"] as const).map((p) => avatarProblemKey(p, namespace));
      const said = keys.map((key) => {
        const [ns, name] = key.split(".");
        // A dictionary section is not `Record<string, string>` — some entries
        // are plural objects — so read the leaf as unknown and let the
        // assertion be what establishes it is a sentence at all.
        const section = (dict as unknown as Record<string, Record<string, unknown>>)[ns];
        const sentence = section?.[name];
        assert.equal(typeof sentence, "string", `${tag} is missing ${key}`);
        return sentence as string;
      });
      assert.equal(new Set(said).size, said.length, `${tag} ${namespace}: two refusals share a sentence`);
    }
  }
});

// ── the key stays sweepable ───────────────────────────────────────────────
test("every key still matches what account deletion looks for", () => {
  // A key the sweep doesn't recognise outlives the person in the photo, in a
  // public bucket. This used to be the shape written out here and a regex
  // pinning the route's copy of it; both are now `isAvatarKey`, so this asks
  // the sweep directly instead of asking whether it still reads the same.
  const keys = Object.keys(AVATAR_TYPES).map((mime) => {
    const result = checkAvatar(file(mime), UID);
    assert.ok(result.ok);
    return result.path;
  });
  keys.push(`${UID}.webp`); // what a shrunk upload is stored as
  for (const key of keys) {
    assert.ok(isAvatarKey(key, UID), key);
  }
});

// ── replacing a photo actually replaces it ────────────────────────────────
test("a new picture gets a URL the caches haven't seen", () => {
  // The key is derived from the user id, so an upsert reuses the old URL byte
  // for byte and every cache in between keeps serving the previous photo.
  const url = "https://x.supabase.co/storage/v1/object/public/avatars/uid.webp";
  assert.equal(cacheBusted(url, 42), `${url}?v=42`);
  assert.equal(cacheBusted(`${url}?token=abc`, 42), `${url}?token=abc&v=42`);
  assert.notEqual(cacheBusted(url, 1), cacheBusted(url, 2));
});

// ── preparing an upload ───────────────────────────────────────────────────
test("without a canvas the original file is uploaded, not nothing", () => {
  // The resize is an optimisation. A browser that can't decode the format —
  // or this test runner, which has no DOM — must still get the upload it had
  // before, because the file already passed the allowlist and the cap.
  return prepareAvatar({ type: "image/png", size: 2048 } as File, UID).then((ready) => {
    assert.ok(ready.ok);
    assert.equal(ready.path, `${UID}.png`);
    assert.equal(ready.contentType, "image/png");
  });
});

test("a refusal survives the preparation step", async () => {
  const ready = await prepareAvatar({ type: "text/html", size: 10 } as File, UID);
  assert.equal(ready.ok, false);
  if (!ready.ok) assert.equal(ready.problem, "type");
});

// ── what the person reads ─────────────────────────────────────────────────
test("each refusal gets its own sentence, on both screens", () => {
  // "Couldn't upload that picture, please try again" is right for a dropped
  // connection and wrong for a 40 MB file: it tells someone to do the exact
  // thing that just failed, when one different choice would have worked.
  for (const ns of ["settings", "profile"] as const) {
    const keys = (["size", "type", "empty"] as const).map((p) => avatarProblemKey(p, ns));
    assert.equal(new Set(keys).size, 3, `${ns}: two refusals collapsed onto one sentence`);
    assert.equal(keys[0], `${ns}.avatarTooBig`);
    assert.equal(keys[1], `${ns}.avatarWrongType`);
    assert.equal(keys[2], `${ns}.avatarFailed`, "anything else falls back to the existing generic");
  }
});

test("both sentences exist in every language, and the size one says the size", () => {
  for (const [name, dict] of Object.entries(LOCALES)) {
    for (const ns of ["settings", "profile"] as const) {
      const strings = (dict as unknown as Record<string, Record<string, string>>)[ns];
      assert.equal(typeof strings.avatarTooBig, "string", `${name}.${ns}.avatarTooBig`);
      assert.equal(typeof strings.avatarWrongType, "string", `${name}.${ns}.avatarWrongType`);
      // The cap is a constant; a locale that spells the number out goes stale
      // silently the day it changes.
      assert.match(strings.avatarTooBig, /\{mb\}/, `${name}.${ns}.avatarTooBig must use {mb}`);
      assert.doesNotMatch(strings.avatarWrongType, /\{\w+\}/, `${name}.${ns}.avatarWrongType`);
    }
    assert.match(
      (dict as unknown as Record<string, Record<string, string>>).settings.photoHint,
      /\{mb\}/,
      `${name}: the caption promised a limit nothing enforced — it must come from the constant now`,
    );
  }
});

// ── and neither screen kept its own copy ──────────────────────────────────
test("no screen builds an avatar key out of a filename", () => {
  for (const page of ["app/settings/page.tsx", "app/profile/page.tsx"]) {
    const src = readFileSync(join(ROOT, page), "utf8");
    assert.doesNotMatch(src, /file\.name/, `${page} is reading the uploader's filename again`);
    assert.match(src, /prepareAvatar\(file, userId\)/, `${page} must go through lib/avatar.ts`);
    // Without an explicit contentType the object is served as whatever the
    // upload guessed, which is the half of the hole that isn't the extension.
    assert.match(src, /upsert: true, contentType/, `${page} must declare the type it checked`);
  }
});
