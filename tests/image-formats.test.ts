/**
 * What counts as an image, said once.
 *
 * There were three lists and four pickers. `IMAGE_MIME` is what the vision API
 * takes, `AVATAR_TYPES` is what the avatar bucket stores — those two are
 * genuinely different questions, and both live in lib. The third was a private
 * `IMAGE_TYPES` in app/upload/page.tsx, and it was a copy: same purpose, one
 * format short. So /upload's Browse button offered JPG, PNG and WebP while its
 * own drop zone, the route behind it, and the route's refusal message all took
 * GIF as well. Dragging a GIF in worked; picking one was impossible; and the
 * error you got for trying named GIF as a format to use.
 *
 * The two avatar pickers had the allowlist typed out a second time each, which
 * is the same failure waiting: a picker that offers a format the check refuses
 * is a file a student can choose and then be told off for choosing.
 *
 * And six sentences named formats in prose, ten times each. Two of them said
 * "JPG, PNG, WEBP" — three formats, and the odd spelling — which had been
 * three-quarters right in every language since the GIF was added.
 *
 * The rules below are what stops a fourth list. They are shaped as "nowhere
 * else", not as "these files are correct", because the defect was never a wrong
 * list — every one of them was right when it was written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { IMAGE_MIME, IMAGE_ACCEPT, IMAGE_LABEL, imageFormats } from "../lib/image-mime";
import { AVATAR_TYPES, AVATAR_ACCEPT } from "../lib/avatar-store";
import { DOC_EXTS, TEXT_EXTS, UPLOAD_ACCEPT } from "../lib/upload-file-kind";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<string, unknown> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

/**
 * The files allowed to name more than one image media type, and why one list
 * is not enough. Two questions, two answers — not two copies of one answer.
 */
const LIST_OWNERS: Record<string, string> = {
  "lib/image-mime.ts":
    "what the vision API will read, plus the aliases an operating system reports for them",
  "lib/avatar-store.ts":
    "what the avatar bucket stores, and under which extension — a storage-key question, " +
    "and a shorter list on purpose: an avatar is re-encoded, a page of notes is not",
};

/**
 * The pickers allowed to say `image/*`, and why the specific list is the wrong
 * answer there. A wildcard is not a copy of anything, so it cannot drift — but
 * it is also not a check, so each one has to be somebody's decision.
 */
const WILDCARD_OK: Record<string, string> = {
  "app/solve/page.tsx":
    "the canvas re-encodes whatever the browser can decode before anything is sent, so the " +
    "format on disk is not the format the API sees — and `capture=\"environment\"` needs the " +
    "wildcard to open the camera rather than the photo library",
};

/** Every concrete `image/<subtype>` written down in `code`, deduplicated. */
const mediaTypes = (code: string) => [...new Set([...code.matchAll(/image\/[a-z0-9.+-]+/g)].map((m) => m[0]))];

/**
 * `rel`'s complaint, or null. One media type is fine and stays fine: the
 * `image/png` in the OG card is the format that card is drawn in, not an
 * opinion about uploads. Two is a list, and a list in a screen is a list that
 * will disagree with lib's on the day lib's grows.
 */
function strayList(rel: string, code: string): string | null {
  const types = mediaTypes(code);
  if (types.length < 2 || rel in LIST_OWNERS) return null;
  return `${rel}: ${types.join(" ")}`;
}

test("nowhere but lib decides what counts as an image", () => {
  const lists = sources()
    .map(([rel, raw]) => strayList(rel, withoutComments(raw)))
    .filter((hit) => hit !== null);
  assert.deepEqual(lists, [], "these keep their own list of image formats — import lib's, or say here why not");

  // Checked the other way, so an owner that stops owning one comes off.
  for (const [rel, why] of Object.entries(LIST_OWNERS)) {
    const raw = sources().find(([f]) => f === rel)?.[1];
    assert.ok(raw, `${rel} is listed as owning a list and is not in the tree`);
    assert.ok(mediaTypes(withoutComments(raw)).length > 1, `${rel} no longer names a list — ${why}`);
  }
});

test("the scan reads a media type and not a path", () => {
  // The rule above passes by finding nothing, which is also what a scan that
  // has stopped scanning returns.
  assert.deepEqual(mediaTypes('const t = "image/png";'), ["image/png"]);
  assert.deepEqual(mediaTypes('["image/jpeg", "image/gif"]'), ["image/jpeg", "image/gif"]);
  assert.deepEqual(mediaTypes('a === "image/png" || b === "image/png"'), ["image/png"], "not deduplicated");
  assert.deepEqual(mediaTypes('accept="image/*"'), [], "a wildcard is not a format");
  assert.deepEqual(mediaTypes('<img src="/image/logo.svg" />'), ["image/logo.svg"], "a path reads as one — see below");

  // Where the line between a fact and a list is drawn, and who may cross it.
  assert.equal(strayList("app/x.tsx", 'const type = "image/png";'), null, "one is a fact");
  assert.equal(strayList("app/x.tsx", '["image/png", "image/gif"]'), "app/x.tsx: image/png image/gif");
  assert.equal(strayList("lib/image-mime.ts", '["image/png", "image/gif"]'), null, "the owner may");

  // And which pickers are a copy of a list.
  assert.equal(strayAccept("app/x.tsx", "{ACCEPT}"), null, "an expression is a reference");
  assert.equal(strayAccept("app/x.tsx", '"image/png,image/gif"'), 'app/x.tsx: accept="image/png,image/gif"');
  assert.equal(strayAccept("app/x.tsx", '"image/*"'), 'app/x.tsx: accept="image/*"', "unexplained wildcard");
  assert.equal(strayAccept("app/solve/page.tsx", '"image/*"'), null, "explained wildcard");
  assert.equal(strayAccept("app/solve/page.tsx", '".pdf"'), 'app/solve/page.tsx: accept=".pdf"', "only the wildcard");
});

test("every picker offers exactly what its check accepts", () => {
  assert.deepEqual(IMAGE_ACCEPT.split(","), [...IMAGE_MIME]);
  assert.deepEqual(AVATAR_ACCEPT.split(","), Object.keys(AVATAR_TYPES));

  // /upload's list has file extensions in front of the image half, because a
  // .pptx has no media type worth filtering on — Windows reports "" for it as
  // often as not, and it reports "" for a .pdf on a machine with no PDF reader.
  // The image half is still lib's, whole, and the document half is now the same
  // list the screen recognises files by rather than a second copy of it.
  // The notes files (w40) are extensions too: a .md is "" almost everywhere.
  assert.equal(UPLOAD_ACCEPT, [...DOC_EXTS.map((e) => `.${e}`), ...TEXT_EXTS.map((e) => `.${e}`), IMAGE_ACCEPT].join(","));
  const upload = sources().find(([rel]) => rel === "app/upload/page.tsx")?.[1] ?? "";
  assert.doesNotMatch(withoutComments(upload), /const ACCEPT =/, "/upload built its own picker list again");
});

/**
 * What is wrong with `accept=<value>` on `rel`, or null. An expression is some
 * const, and which const is the question the two rules above answer; a literal
 * is a second copy of a list, unless it is the wildcard and somebody said why.
 */
function strayAccept(rel: string, value: string): string | null {
  if (value.startsWith("{")) return null;
  if (value === '"image/*"' && rel in WILDCARD_OK) return null;
  return `${rel}: accept=${value}`;
}

test("no file picker in the tree spells a format out", () => {
  const spelled: string[] = [];
  for (const [rel, raw] of sources()) {
    for (const [, value] of withoutComments(raw).matchAll(/accept=(\{[^}]*\}|"[^"]*")/g)) {
      const hit = strayAccept(rel, value);
      if (hit) spelled.push(hit);
    }
  }
  assert.deepEqual(spelled, [], "these write out an accept list — hand them lib's, or add a wildcard exemption");

  // And the exemptions can only shrink.
  for (const [rel, why] of Object.entries(WILDCARD_OK)) {
    const raw = sources().find(([f]) => f === rel)?.[1];
    assert.ok(raw, `${rel} is exempt and is not in the tree`);
    assert.match(withoutComments(raw), /accept="image\/\*"/, `${rel} no longer says image/* — ${why}`);
  }
});

// ── the sentences ──────────────────────────────────────────────────────────

/** Every string in `dict`, by dotted path. */
function leaves(dict: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(dict as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else if (value && typeof value === "object") leaves(value, path, out);
  }
  return out;
}

/** Which of the four a sentence names. Word-bounded: "GIFT" names nothing. */
const namedIn = (value: string) =>
  Object.values(IMAGE_LABEL).filter((label) => new RegExp(`(?<![A-Za-z])${label}(?![A-Za-z])`, "i").test(value));

test("a sentence that names one format names all of them", () => {
  const partial: string[] = [];
  for (const [locale, dict] of Object.entries(DICTS)) {
    for (const [path, value] of Object.entries(leaves(dict))) {
      const named = namedIn(value);
      if (named.length > 0 && named.length < IMAGE_MIME.length) {
        partial.push(`${locale} ${path}: names ${named.join(", ")} — ${JSON.stringify(value)}`);
      }
    }
  }
  // "Supports JPG, PNG, WEBP" was this, in ten languages, for as long as the
  // GIF has been accepted. Either build the list with `imageFormats`, or name
  // all four: a student reading a short list treats it as the whole list.
  assert.deepEqual(partial, [], "these name some of the formats we take and not the rest");
});

test("the format scan can tell a name from a word that starts the same way", () => {
  assert.deepEqual(namedIn("Try a JPG, PNG, WebP or GIF."), ["JPG", "PNG", "GIF", "WebP"]);
  assert.deepEqual(namedIn("A gift, a pngram and a webpage walk in."), [], "prefixes are not names");
  assert.deepEqual(namedIn("JPG、PNG、GIF、WebP"), ["JPG", "PNG", "GIF", "WebP"], "no spaces in CJK punctuation");
  assert.deepEqual(namedIn("Supports {formats}"), [], "the built form names nothing itself");
  assert.deepEqual(namedIn("Upload a webp"), ["WebP"], "case is the writer's choice, not the check's");
});

test("the built sentence is in the reader's language, and names everything", () => {
  const written = LOCALES.map((locale) => imageFormats(locale));
  for (const [i, locale] of LOCALES.entries()) {
    const sentence = written[i];
    for (const label of Object.values(IMAGE_LABEL)) {
      assert.ok(sentence.includes(label), `${locale}: "${sentence}" is missing ${label}`);
    }
  }
  // Ten identical strings would mean every locale fell back to English — which
  // is what a Node built without full ICU does, silently, and it would pass
  // every assertion above.
  assert.ok(new Set(written).size > 1, `every locale writes the same list: ${written[0]}`);
  assert.equal(imageFormats("en"), "JPG, PNG, GIF, or WebP");
  assert.notEqual(imageFormats("de"), imageFormats("en"), "German has its own word for or");
});

test("a sentence with a {formats} in it is given one", () => {
  const keys = Object.entries(leaves(en)).filter(([, v]) => v.includes("{formats}")).map(([k]) => k);
  assert.ok(keys.length > 0, "nothing builds its format list any more — is this file still needed?");

  for (const key of keys) {
    const calls = sources().flatMap(([rel, raw]) => {
      const code = withoutComments(raw);
      return [...code.matchAll(new RegExp(`t\\("${key.replace(".", "\\.")}"([^)]*)`, "g"))]
        .map((m) => [rel, m[1]] as const);
    });
    assert.ok(calls.length > 0, `nothing calls t("${key}"), and it has a placeholder to fill`);
    for (const [rel, args] of calls) {
      assert.match(args, /formats:/, `${rel} calls t("${key}") without a formats — the student reads "{formats}"`);
    }
  }
});
