/**
 * The photo the picker took and the route refused.
 *
 * /upload measured a selection one way: everything on the wire at once, against
 * MAX_UPLOAD_BYTES. Nothing in the browser had ever heard of MAX_IMAGE_BYTES,
 * the 3.5 MB ceiling /api/extract-image enforces on each photo — it lived in
 * lib/vision-extract.ts, which reaches Anthropic through lib/ai-error.ts, which
 * imports `next/server`, so a client component could not read it without
 * pulling a server runtime into the bundle.
 *
 * A 3.8 MB photo off a phone sits in the window that opens up: under the 4.2 MB
 * the form quotes, over the 3.5 MB the route enforces. The student picked it,
 * the screen showed its size approvingly, the upload ran over mobile data, and
 * the answer came back naming a cap the screen had never mentioned and had in
 * fact contradicted. Twelve-megapixel phones land in that window all day.
 *
 * So the rule is not "check 3.5 MB too". It is that a per-file cap smaller than
 * what the form itself allows is not a backstop — it is a refusal a student can
 * walk into from our own picker — and the picker has to be the one that says
 * so, before the upload rather than after it. That is checkable across the
 * routes rather than at the one that hurt: any cap a route enforces on a single
 * file, that is under MAX_UPLOAD_BYTES, has to be one lib/upload-limits.ts
 * knows the name of.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { MAX_UPLOAD_BYTES, formatMb, overUploadLimit } from "../lib/upload-limits";
import { MAX_IMAGE_BYTES } from "../lib/vision-limits";
import { apiRoutes, block, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

const photo = (name: string, size: number, type = "image/jpeg") =>
  ({ name, size, type }) as File;

// ── What the student is told, before the upload ────────────────────────────

test("a photo the route would refuse is refused here, and named", () => {
  // Under the total, over the per-file cap: the whole window the bug lived in.
  const phone = 3.8 * 1024 * 1024;
  assert.ok(phone < MAX_UPLOAD_BYTES, "the fixture stopped being one the old rule let through");
  assert.ok(phone > MAX_IMAGE_BYTES, "the fixture stopped being one the route refuses");

  const over = overUploadLimit([photo("IMG_4021.jpg", phone)], "en");
  assert.ok(over, "a photo the route will refuse is still accepted by the picker");
  assert.equal(over.kind, "file");
  // The name, because the screen only ever shows the total and a student who
  // picked five photos has to know which one to retake.
  assert.equal(over.kind === "file" && over.name, "IMG_4021.jpg");
  assert.equal(over.limit, formatMb("en", MAX_IMAGE_BYTES, "down"));
  assert.notEqual(over.size, over.limit, "the size and the cap print the same number");
});

test("the file rule answers before the total, because 'send fewer' cannot work", () => {
  // Five 4 MB photos break both rules. Answering with the total would advise
  // sending fewer at a time — advice that fails again on the second attempt,
  // and on the sixth, because the route measures each photo on its own.
  const five = [1, 2, 3, 4, 5].map((i) => photo(`page-${i}.jpg`, 4 * 1024 * 1024));
  const over = overUploadLimit(five, "en");
  assert.equal(over?.kind, "file");
});

test("a photo is what the operating system says it is, not what a prefix says", () => {
  // `type.startsWith("image/")` was the shape this replaced. Real files arrive
  // as `image/jpg` (not a registered type, and what a good deal of software
  // writes) and with parameters attached — and either one read as "not a photo"
  // would put us straight back to uploading something the route refuses.
  const big = MAX_IMAGE_BYTES + 1;
  for (const type of ["image/jpg", "image/jpeg; charset=binary", "IMAGE/PNG"]) {
    assert.equal(overUploadLimit([photo("notes.jpg", big, type)], "en")?.kind, "file", type);
  }
});

test("the picker refuses the photo the route refuses, and no photo it accepts", () => {
  // Read off the route rather than written down here. A picker stricter than
  // the route is the same defect pointing the other way — a photo turned away
  // at the picker that the route would have transcribed — and a picker looser
  // by one byte puts the 413 back. Whichever comparison the route makes, the
  // boundary between them is the one both have to agree on.
  const route = withoutComments(src("app/api/extract-image/route.ts"));
  const cmp = /\.size (>=?) MAX_IMAGE_BYTES/.exec(route);
  assert.ok(cmp, "the route no longer measures one photo against MAX_IMAGE_BYTES");
  // The largest size the route lets through, and the smallest it refuses.
  const [ok, refused] = cmp[1] === ">"
    ? [MAX_IMAGE_BYTES, MAX_IMAGE_BYTES + 1]
    : [MAX_IMAGE_BYTES - 1, MAX_IMAGE_BYTES];

  assert.equal(overUploadLimit([photo("edge.jpg", ok)], "en"), null,
    "the picker refuses a photo the route would have accepted");
  const over = overUploadLimit([photo("edge.jpg", refused)], "en");
  assert.equal(over?.kind, "file", "the smallest photo the route refuses still gets uploaded");

  // And the two numbers in that sentence cannot come out reading as agreeing
  // with each other: one byte over a cap, rounded to a tenth of a megabyte, is
  // exactly where "it is 3.5 MB, and one photo has to be under 3.5 MB" appears.
  // Sizes round up and caps round down for this reason.
  assert.notEqual(over?.size, over?.limit,
    "a photo one byte over prints its size as the very cap it is over");
});

test("a document is measured against the total and nothing else", () => {
  // MAX_IMAGE_BYTES is the vision API's ceiling on one image. The PDF and
  // Office routes cap far above what the form sends at all, so a document that
  // gets past the total has no second cap to fail — and refusing one at 3.5 MB
  // would be the same defect pointing the other way.
  const pdf = { name: "lecture.pdf", size: 4 * 1024 * 1024, type: "application/pdf" } as File;
  assert.equal(overUploadLimit([pdf], "en"), null);
});

// ── The sentence belongs to the refusal that raised it ─────────────────────

/**
 * What each kind of refusal knows, read off the union it is declared as.
 *
 * Refusing is only half of it. Stopping the 3.8 MB photo and then printing
 * "those photos come to 3.8 MB and uploads are capped at 4.2 MB" would be the
 * same screen making both claims at once — a number under a cap, quoted as the
 * reason it is over one — and the advice attached to it, send fewer at a time,
 * is advice that cannot work on a rule that measures one photo.
 */
function refusalFields(): Map<string, string[]> {
  const decl = /export type OverUploadLimit =([\s\S]*?);\n/
    .exec(withoutComments(src("lib/upload-limits.ts")));
  assert.ok(decl, "the refusal is no longer a union this can read the kinds off");
  const out = new Map<string, string[]>();
  for (const m of decl[1].matchAll(/\{([^}]*)\}/g)) {
    const kind = /kind: "(\w+)"/.exec(m[1]);
    assert.ok(kind, `a variant with no kind on it: ${m[1].trim()}`);
    out.set(kind[1], [...m[1].matchAll(/(\w+)\??:/g)].map((f) => f[1]).filter((f) => f !== "kind"));
  }
  assert.ok(out.size >= 2, "the refusal stopped having kinds to tell apart");
  return out;
}

/**
 * The two halves of the conditional whose `?` follows `at`: what is printed
 * when that guard holds, and what is printed when it doesn't.
 *
 * The alternative runs to the end of what it was handed, which is the whole
 * refusal block — enough to ask whether a value appears on the wrong side of
 * the question, which is all this is for.
 */
function branches(code: string, at: number): [string, string] {
  const q = code.indexOf("?", at);
  assert.notEqual(q, -1, "the guard is not asked as a question");
  let depth = 0;
  let nested = 0;
  for (let i = q + 1; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") { if (depth === 0) break; depth--; }
    else if (c === "?" && depth === 0) nested++;
    else if (c === ":" && depth === 0) {
      if (nested === 0) return [code.slice(q + 1, i), code.slice(i + 1)];
      nested--;
    }
  }
  return assert.fail("the conditional has no other half");
}

test("a refusal is worded with a sentence written for that refusal", () => {
  const fields = refusalFields();
  const page = withoutComments(src("app/upload/page.tsx"));
  const call = page.indexOf("overUploadLimit(");
  assert.notEqual(call, -1, "the picker no longer asks whether the selection fits");
  const region = block(page, page.indexOf("{", page.indexOf("if (tooBig)", call)));

  // What one kind knows and another doesn't is the whole of what a sentence
  // can be wrong about here: a total has no file to name, so anything that
  // names one is a claim only one kind is entitled to make, and it has to be
  // written on the side of the question where that kind is what we are holding.
  const owned = [...fields].flatMap(([kind, mine]) =>
    mine.filter((f) => [...fields].every(([k, theirs]) => k === kind || !theirs.includes(f)))
      .map((f) => [kind, f] as const));
  assert.ok(owned.length > 0, "every kind carries the same things — nothing is left to get wrong");

  let checked = 0;
  for (const [kind, field] of owned) {
    const uses = new RegExp(`tooBig\\.${field}\\b`);
    if (!uses.test(region)) continue; // carried, but not printed on this screen
    checked++;
    const at = region.indexOf(`tooBig.kind === "${kind}"`);
    assert.notEqual(at, -1,
      `\`tooBig.${field}\` is something only a ${kind} refusal has, and nothing here asks whether that is what this one is`);
    const [held, otherwise] = branches(region, at);
    assert.match(held, uses,
      `the ${kind} branch doesn't use \`tooBig.${field}\` — the sentence it prints is somebody else's`);
    assert.doesNotMatch(otherwise, uses,
      `\`tooBig.${field}\` is read where the refusal is not a ${kind} — a sentence about the wrong thing`);
  }
  assert.ok(checked > 0, "no kind prints anything of its own any more — the scan is looking at nothing");
});

// ── The rule the routes are held to ────────────────────────────────────────

/** The literal a cap is declared with, wherever it is declared. */
function capExpression(name: string, route: string): string | null {
  const decl = new RegExp(`const ${name} = ([^;]+);`);
  for (const [, code] of [["", route] as [string, string], ...sources()]) {
    const m = decl.exec(withoutComments(code));
    if (m) return m[1].trim();
  }
  return null;
}

/** Every ceiling a route puts on one file's bytes, as a number. */
function perFileCaps(): { route: string; name: string; bytes: number }[] {
  const out: { route: string; name: string; bytes: number }[] = [];
  for (const [rel, raw] of apiRoutes()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\.(?:size|byteLength) > (\w+)/g)) {
      const name = m[1];
      if (out.some((c) => c.route === rel && c.name === name)) continue;
      const expr = capExpression(name, raw);
      assert.ok(expr, `${rel} caps at ${name}, which is declared nowhere this can read`);
      // Arithmetic only — `4.5 * 1024 * 1024` and nothing that could run.
      assert.match(expr, /^[\d\s*+/().-]+$/, `${rel}: ${name} is not a plain number`);
      out.push({ route: rel, name, bytes: Number(new Function(`return ${expr}`)()) });
    }
  }
  assert.ok(out.length >= 3, `the scan for per-file caps found ${out.length} — it has stopped matching`);
  return out;
}

test("a per-file cap under the upload cap is one the picker enforces too", () => {
  const caps = perFileCaps();
  const reachable = caps.filter((c) => c.bytes < MAX_UPLOAD_BYTES);
  assert.ok(reachable.some((c) => c.name === "MAX_IMAGE_BYTES"),
    `the photo cap is no longer being found — ${caps.map((c) => c.name).join(", ")}`);

  // Imports come out first: a cap this module names in an import and then
  // never compares anything against is a cap the picker does not enforce, and
  // that reads exactly like the bug this test is about.
  const picker = withoutComments(src("lib/upload-limits.ts")).replace(/\bimport\b[^;]*;/g, "");
  const unchecked = reachable
    .filter((c) => !picker.includes(c.name))
    .map((c) => `${c.route} refuses a file over ${c.name}, which the picker never checks`);
  assert.deepEqual(unchecked, [],
    "a cap under MAX_UPLOAD_BYTES is not a backstop — it is a refusal a student reaches from our own form, after the upload, having been shown a larger number");
});

test("the caps the picker reads cost it nothing from the server", () => {
  // Why lib/vision-limits.ts exists at all. The moment this module reaches a
  // file that imports `next/server`, /upload — a client component — cannot
  // import it, and the cap goes back to being a number only the server knows.
  const seen = new Set<string>();
  const stack = ["lib/upload-limits.ts"];
  while (stack.length) {
    const rel = stack.pop()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    const code = src(rel);
    assert.doesNotMatch(code, /from "next\/server"/,
      `${rel} is server-only, and lib/upload-limits.ts reaches it — the picker can't import this`);
    for (const m of code.matchAll(/from "([^"]+)"/g)) {
      const spec = m[1];
      const base = spec.startsWith("@/") ? spec.slice(2)
        : spec.startsWith(".") ? join(dirname(rel), spec)
          : null;
      if (!base) continue;
      const hit = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")]
        .find((c) => existsSync(join(ROOT, c)));
      if (hit) stack.push(hit);
    }
  }
  assert.ok(seen.has("lib/vision-limits.ts"), "the photo cap is no longer read from the leaf module");
});
