/**
 * The translation checks TypeScript can't do.
 *
 * `Dictionary = typeof en` already makes a missing key a compile error, so
 * these cover the three ways a translation still breaks silently:
 *
 *  1. `t("a.b.c")` takes a plain string, so a typo in the key type-checks fine
 *     and renders the raw key to the user.
 *  2. A translated string can lose or invent a {placeholder}, which reads as
 *     literal braces in the middle of a sentence.
 *  3. CODE_KEYS maps server error codes to keys as data, not as t() literals,
 *     so nothing checks those resolve either.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";

const ROOT = join(import.meta.dirname, "..");
const TRANSLATIONS = { si, es, fr, pt, de, hi, zh, ja };

type Nested = { [k: string]: string | Nested };

/** Every leaf as "a.b.c" → value. */
function flatten(obj: Nested, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]): [string, string][] =>
    typeof v === "object" && v !== null
      ? flatten(v, `${prefix}${k}.`)
      : [[`${prefix}${k}`, String(v)]]
  );
}

function lookup(dict: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
}

/** Source files that can contain t() calls. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === ".git") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (p.endsWith(".ts") || p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every t() key in the app resolves to a string in en", () => {
  const files = sourceFiles(join(ROOT, "app")).concat(sourceFiles(join(ROOT, "components")));
  const unresolved: string[] = [];
  let total = 0;

  for (const file of files) {
    const src = readFileSync(file, "utf8");
    // Only literal keys — a computed key can't be checked here, and there are
    // none in the app today.
    for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z][\w.]*)"/g)) {
      total++;
      if (typeof lookup(en, m[1]) !== "string") {
        const line = src.slice(0, m.index).split("\n").length;
        unresolved.push(`${file.replace(ROOT + "/", "")}:${line} → "${m[1]}"`);
      }
    }
  }

  assert.ok(total > 900, `expected the app to be broadly translated, found only ${total} t() calls`);
  assert.deepEqual(unresolved, []);
});

test("every locale has every key English has", () => {
  const keys = flatten(en as unknown as Nested).map(([k]) => k);
  for (const [name, dict] of Object.entries(TRANSLATIONS)) {
    const have = new Set(flatten(dict as unknown as Nested).map(([k]) => k));
    assert.deepEqual(keys.filter((k) => !have.has(k)), [], `${name} is missing keys`);
  }
});

test("translations keep the placeholders their English original uses", () => {
  const enMap = new Map(flatten(en as unknown as Nested));
  const mismatches: string[] = [];
  for (const [name, dict] of Object.entries(TRANSLATIONS)) {
    for (const [key, value] of flatten(dict as unknown as Nested)) {
      const original = enMap.get(key);
      if (original === undefined) continue;
      const [a, b] = [placeholders(original).join(","), placeholders(value).join(",")];
      if (a !== b) mismatches.push(`${name} ${key}: en has {${a}}, translation has {${b}}`);
    }
  }
  assert.deepEqual(mismatches, []);
});

/**
 * The server error codes, and the interpolation values each route sends with
 * them. Kept by hand: it is the contract between the API routes and the
 * dictionaries, and writing it down is the only way a translation that reaches
 * for a value the route never sends becomes a test failure instead of a
 * literal "{quota}" in front of a student.
 */
const SENT_VARS: Record<string, string[]> = {
  quota_packs_free: ["quota"],
  quota_solve_free: ["quota"],
  quota_solve_plan: ["quota"],
  quota_podcast: ["quota"],
  pro_required: ["feature"],
  max_required: ["feature"],
  rate_burst: [],
  rate_month: [],
  file_too_large: ["name", "limit"],
  photo_too_large: ["limit"],
  too_many_photos: ["max"],
  unsupported_image: ["format"],
  unsupported_doc: [],
  photo_unreadable: [],
  pdf_too_large: ["size"],
  pdf_scan_too_large: ["limit"],
  pdf_no_text: [],
  pdf_unreadable: [],
  doc_unreadable: [],
  doc_no_text: [],
  transcript_failed: [],
  bad_request: [],
  // lib/auth-api.ts, reached by every authenticated route.
  unauthenticated: [],
  // lib/input-limits.ts. The size cap names both numbers; nothing else does.
  text_missing: [],
  text_too_long: ["size", "limit"],
  payload_too_large: [],
  // The extraction routes and /api/solve.
  no_file: [],
  no_image: [],
  bad_youtube_url: [],
  doc_too_complex: [],
  delete_failed: [],
  // /api/pack/[id]/members — who is in a pack, and taking someone out of one.
  members_unavailable: [],
  member_remove_failed: [],
  not_pack_owner: [],
  pack_delete_failed: [],
  ai_busy: [],
  ai_unavailable: [],
  ai_empty: [],
  ai_timeout: [],
  server_error: [],
  // /api/try — the public demo. Only the per-visitor cap names a number.
  demo_empty: [],
  demo_too_short: [],
  demo_day_ip: ["limit"],
  demo_day_global: [],
  demo_unavailable: [],
};

/** CODE_KEYS parsed out of the source — it isn't exported, by design. */
function codeKeys(): Record<string, string> {
  const src = readFileSync(join(ROOT, "lib/api-response.ts"), "utf8");
  const start = src.indexOf("const CODE_KEYS");
  const body = src.slice(start, src.indexOf("};", start));
  return Object.fromEntries([...body.matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

test("every error code a route sends is mapped, and vice versa", () => {
  const map = codeKeys();
  assert.deepEqual(Object.keys(map).filter((c) => !(c in SENT_VARS)), [], "mapped but no route sends it");
  assert.deepEqual(Object.keys(SENT_VARS).filter((c) => !(c in map)), [], "sent but not mapped");
});

test("every error code resolves in every locale, using only vars its route sends", () => {
  const map = codeKeys();
  const problems: string[] = [];
  for (const [name, dict] of Object.entries({ en, ...TRANSLATIONS })) {
    for (const [code, key] of Object.entries(map)) {
      const value = lookup(dict, key);
      if (typeof value !== "string") {
        problems.push(`${name}: ${code} → ${key} does not resolve`);
        continue;
      }
      const unsupplied = placeholders(value).filter((v) => !SENT_VARS[code].includes(v));
      if (unsupplied.length) {
        problems.push(`${name}: ${code} uses {${unsupplied.join("},{")}} which the route never sends`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
