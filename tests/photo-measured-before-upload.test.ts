/**
 * The photo /solve uploaded before it would say whether it fit.
 *
 * /api/solve caps one image at MAX_IMAGE_BYTES — below MAX_UPLOAD_BYTES, which
 * is what lib/upload-limits.ts means by a cap that is not a backstop: it is a
 * refusal a student reaches from our own picker. /upload learned that once
 * already (tests/picker-caps.test.ts). /solve never did, and its picker is the
 * one that cannot answer it by looking at the file.
 *
 * The screen redraws every photo through a canvas — downscaled to 1600px and
 * re-encoded — so the file's size is a fact about something else. A 6 MB phone
 * photo leaves that canvas as a 300 KB JPEG and solves fine. A 900 KB PNG
 * screenshot of a page leaves it as a 5 MB PNG and cannot. The screen held
 * those 5 MB the whole time, drew the preview anyway, offered Analyze, and
 * spent a minute of a phone's upstream to come back with "That photo is too
 * large. Keep it under 3.5 MB — a normal phone photo of one page is well within
 * that." Every part of that sentence is about a photo the student did not
 * hand us: theirs was 900 KB, a normal phone photo is exactly what they took,
 * and the file they would go and crop is not the thing over the cap.
 *
 * So the rule is not "check 3.5 MB on /solve too". It is that the measurement
 * has to be of the bytes that go on the wire, that the screen has to make it
 * before it offers to send them, and that the screen and the route have to make
 * the same one — a photo accepted by the picker and refused by the route is the
 * same defect written the other way round.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { base64Bytes, formatMb, megabytes, overImageBudget } from "../lib/upload-limits";
import { MAX_IMAGE_BYTES } from "../lib/vision-limits";
import { block, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so a failure is a failure again tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * A base64 payload of exactly `n` bytes, without allocating `n` bytes.
 *
 * The sizes that matter here are megabytes, and the questions being asked are
 * about lengths and padding rather than about content. Checked against a real
 * encoder below before anything trusts it.
 */
function payloadFor(n: number): string {
  const rem = n % 3;
  const groups = (n - rem) / 3;
  const pad = rem === 0 ? 0 : 3 - rem;
  const len = groups * 4 + (rem === 0 ? 0 : 4);
  return "A".repeat(len - pad) + "=".repeat(pad);
}

// ── What a payload weighs ──────────────────────────────────────────────────

test("the size we measure is the size the bytes are", () => {
  // The comparison this replaced scaled the character count by 1.37 and called
  // the result bytes. Base64 writes three bytes as four characters and pads the
  // last group, so the count is 4/3 of the size *rounded up to a whole group* —
  // a ratio that is only right in the middle of its range and never right at
  // the end of it. Nothing about a cap is allowed to be approximate.
  const rand = rng(20260818);
  const sizes = new Set<number>();
  for (let n = 0; n <= 512; n++) sizes.add(n);
  for (let i = 0; i < 240; i++) sizes.add(Math.floor(rand() * 200_000));

  const remainders = [0, 0, 0];
  for (const n of sizes) {
    const encoded = Buffer.alloc(n).toString("base64");
    assert.equal(base64Bytes(encoded), n, `${n} bytes encoded to ${encoded.length} characters`);
    // And the cheap constructor the megabyte-scale tests below lean on agrees
    // with a real encoder, at every padding.
    assert.equal(payloadFor(n).length, encoded.length, `payloadFor(${n}) is the wrong length`);
    assert.equal(base64Bytes(payloadFor(n)), n, `payloadFor(${n}) doesn't weigh ${n}`);
    remainders[n % 3]++;
  }

  // One padding class alone would let `Math.floor(len * 3 / 4)` through: it is
  // exact for a payload with no padding and wrong by one or two bytes for the
  // other two thirds of all sizes.
  for (const r of [0, 1, 2]) {
    assert.ok(remainders[r] >= 100, `only ${remainders[r]} sizes leave ${r} bytes over — the corpus can't tell padding apart`);
  }

  // Unpadded base64 is a thing encoders do, and a partial group still carries
  // whole bytes. Counting them is not the same as trusting the `=`.
  for (const n of [1, 2, 4, 5, 7, 3001]) {
    assert.equal(base64Bytes(Buffer.alloc(n).toString("base64").replace(/=+$/, "")), n, `unpadded ${n}`);
  }
});

// ── Where the boundary is ──────────────────────────────────────────────────

test("a photo is over budget exactly when its bytes are over the cap", () => {
  const rand = rng(20260819);
  const sizes = new Set<number>();
  // The band the answer turns over in, byte by byte, and a spread either side
  // wide enough that a comparison against the wrong quantity lands in it.
  for (let d = -4; d <= 4; d++) sizes.add(MAX_IMAGE_BYTES + d);
  for (let i = 0; i < 80; i++) sizes.add(Math.floor(rand() * MAX_IMAGE_BYTES * 2));

  let fitted = 0;
  let refused = 0;
  for (const n of sizes) {
    const over = overImageBudget(payloadFor(n));
    if (n <= MAX_IMAGE_BYTES) {
      assert.equal(over, null, `${n} bytes is inside the cap and was refused`);
      fitted++;
      continue;
    }
    assert.ok(over, `${n} bytes is over the cap and was accepted`);
    // The size it reports is the photo's, not the payload's character count —
    // the two differ by a third, which is the whole of the old bug.
    assert.equal(over.size, n, `refused ${n} bytes and reported ${over.size}`);
    assert.equal(over.limit, MAX_IMAGE_BYTES);
    refused++;
  }
  assert.ok(fitted >= 20, `only ${fitted} payloads fit — nothing here would notice a picker that refuses everything`);
  assert.ok(refused >= 20, `only ${refused} payloads were refused — nothing here would notice a picker that refuses nothing`);
});

test("the two numbers a refusal prints can never read as agreeing", () => {
  // lib/upload-limits.ts's rule, applied to this cap: a size rounds up and a
  // cap rounds down, so "it is 3.5 MB, and a photo has to be under 3.5 MB" —
  // the app refusing what it has just called allowed — cannot be printed.
  const rand = rng(20260820);
  const printed = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const n = MAX_IMAGE_BYTES + 1 + Math.floor(rand() * 4 * 1024 * 1024);
    const over = overImageBudget(payloadFor(n));
    assert.ok(over);
    const size = formatMb("en", over.size, "up");
    const limit = formatMb("en", over.limit, "down");
    assert.notEqual(size, limit, `${n} bytes prints its size as the very cap it is over`);
    assert.ok(megabytes(over.size, "up") > megabytes(over.limit, "down"), `${n} bytes rounds below the cap`);
    printed.add(size);
  }
  assert.ok(printed.size >= 20, `${printed.size} distinct sizes — the corpus is one number wearing hats`);
});

// ── Who asks, and when ─────────────────────────────────────────────────────

/** A named function's body, braces included. */
function body(source: string, name: string): string {
  const at = source.indexOf(name);
  assert.notEqual(at, -1, `${name} is gone`);
  return block(source, source.indexOf("{", at));
}

test("the screen asks before it offers to send, not after", () => {
  const page = withoutComments(src("app/solve/page.tsx"));
  const handle = body(page, "async function handleFile(");

  const ask = /const (\w+) = overImageBudget\((\w+)\)/.exec(handle);
  assert.ok(ask, "handleFile no longer measures the photo it just encoded — the student finds out after the upload");
  const [, held, measured] = ask;

  // The refusal is a branch that leaves. Reporting it and carrying on would put
  // the preview and the Analyze button back on screen under an error saying the
  // photo is too big — two claims at once, and the second one is a control.
  const guard = handle.indexOf(`if (${held})`);
  assert.notEqual(guard, -1, `nothing asks whether \`${held}\` came back with anything`);
  const refusal = block(handle, handle.indexOf("{", guard));
  assert.match(refusal, /\breturn;/, "the screen says the photo is too large and then accepts it anyway");
  assert.match(refusal, /setError\(/, "the photo is dropped without a word");

  // And the photo is accepted outside that branch rather than before it: an
  // order the file reads in but the depth does not is how a guard gets credit
  // for a write it never stood in front of.
  const accept = handle.indexOf(`setImage(${measured})`);
  assert.notEqual(accept, -1, `handleFile no longer hands \`${measured}\` to the screen`);
  assert.ok(accept > guard + refusal.length,
    "the photo is accepted before, or inside, the branch that refuses it");
});

test("the bytes that are measured are the bytes that are sent", () => {
  // A screen that weighed one thing and uploaded another would pass every test
  // above and none of the student's.
  const page = withoutComments(src("app/solve/page.tsx"));
  const measured = /overImageBudget\((\w+)\)/.exec(body(page, "async function handleFile("));
  assert.ok(measured);
  assert.match(body(page, "async function handleFile("), new RegExp(`setImage\\(${measured[1]}\\)`),
    "the payload that was weighed is not the one the screen keeps");

  const kept = /const \[(\w+), setImage\]/.exec(page);
  assert.ok(kept, "the photo is no longer held in a state this can follow");
  const sent = /imageBase64: (\w+)/.exec(body(page, "async function runAnalyze("));
  assert.ok(sent, "the request no longer carries an imageBase64 this can follow");
  assert.equal(sent[1], kept[1], "the photo that was weighed is not the photo that is uploaded");

  const route = withoutComments(src("app/api/solve/route.ts"));
  const asked = /overImageBudget\((\w+)\)/.exec(route);
  assert.ok(asked, "the route no longer measures the image it was sent");
  const forwarded = /data: (\w+),/.exec(route);
  assert.ok(forwarded, "the image block no longer names the field it forwards");
  assert.equal(asked[1], forwarded[1], "the route weighs one field and forwards another");
});

test("the screen and the route ask one question, not two that agree today", () => {
  // Two comparisons drift, and the drift is invisible until a student is
  // standing in the gap between them holding a photo one of them accepted.
  for (const rel of ["app/solve/page.tsx", "app/api/solve/route.ts"]) {
    const code = withoutComments(src(rel));
    assert.match(code, /overImageBudget\(/, `${rel} no longer asks lib/upload-limits.ts whether the photo fits`);
    assert.doesNotMatch(code, /[<>]=?\s*MAX_IMAGE_BYTES|MAX_IMAGE_BYTES\s*[*/+-]|MAX_IMAGE_BYTES\s*[<>]/,
      `${rel} does its own arithmetic against the photo cap — that is the second boundary this exists to remove`);
  }
});

test("no cap on this path is a character count wearing a byte cap's name", () => {
  // The general shape of what was here: a base64 string's `.length` compared
  // against a constant documented in bytes, with an inflation factor written
  // into the comparison. It is wrong by a third, in the direction that accepts,
  // and the sentence it raises quotes the constant rather than the comparison.
  let named = 0;
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    if (code.includes("MAX_IMAGE_BYTES")) named++;
    for (const m of code.matchAll(/\.length\s*[<>]=?\s*([^;)\n]+)/g)) {
      assert.doesNotMatch(m[1], /MAX_\w*BYTES/,
        `${rel}: \`${m[0].trim()}\` measures characters against a cap counted in bytes`);
    }
  }
  assert.ok(named >= 3, `only ${named} files mention the photo cap — the sweep has stopped reaching them`);
});

// ── What the student is told ───────────────────────────────────────────────

test("the refusal names the photo, its size and the cap it is over", () => {
  const page = withoutComments(src("app/solve/page.tsx"));
  const handle = body(page, "async function handleFile(");
  const call = /t\("([\w.]+)", \{([^}]*)\}/.exec(handle.slice(handle.indexOf("setError(", handle.indexOf("overImageBudget("))));
  assert.ok(call, "the refusal is no longer worded from a dictionary key this can read");
  const [, key, args] = call;

  // Its own size, not the cap twice: a student who is told only the ceiling
  // cannot tell whether to crop a corner or halve the picture.
  assert.match(args, /name:/, "the refusal doesn't say which photo");
  assert.match(args, /size: formatMb\([^)]*"up"\)/, "the size doesn't round up, so it can print as the cap itself");
  assert.match(args, /limit: formatMb\([^)]*"down"\)/, "the cap doesn't round down, so it can print as the size itself");

  // And the sentence has somewhere to put all three. A var with no placeholder
  // is a number the student never sees.
  // Stripped, because `block` measures braces and a comment can hold one.
  const en = withoutComments(src("lib/i18n/dictionaries/en.ts"));
  const path = key.split(".");
  const group = block(en, en.indexOf("{", en.indexOf(`${path[0]}: {`)));
  const line = new RegExp(`${path[1]}: "([^"]*)"`).exec(group);
  assert.ok(line, `${key} is not a sentence in en.ts`);
  for (const slot of ["name", "size", "limit"]) {
    assert.ok(line[1].includes(`{${slot}}`), `${key} takes a ${slot} and never prints it: ${line[1]}`);
  }
});
