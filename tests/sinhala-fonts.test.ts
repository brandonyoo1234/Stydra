/**
 * Sinhala text on /si finds a font in the stack. The browser does not ask the
 * operating system for one.
 *
 * Without a named face, Chrome's per-run OS lookup was most of /si's first
 * layout. For an English reader it took 1437 ms at 4x CPU, against 520 ms with
 * the face named. For a Sinhala reader it took 1055 ms before Noto arrived,
 * against 460 ms. lib/i18n/sinhala-fonts.ts has the rest. Both fixes keep the
 * page's glyphs, because each names the face the lookup returned. So each one
 * has to stay a copy of something else:
 *
 *  - The landing stacks are globals.css's default stacks plus one name. If
 *    globals.css changes a stack and this does not, an English reader on /si
 *    gets a stack nobody else has.
 *  - The readers the landing rule skips are exactly the ones with their own
 *    stack in globals.css. A reader left out of the skip list loses their
 *    stack on /si. A reader added to it keeps the old lookup.
 *  - The bold face starts at 500, where the OS lookup switched. A plain family
 *    name would draw `font-medium` in the regular face.
 *  - The joiners are in the unicode-range, or conjuncts like ශ්‍රී split.
 *  - Noto Sans Sinhala in app/layout.tsx names the same system face as its
 *    fallback. next/font needs a literal there, so a string compare is the
 *    only thing that keeps the two in step.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LANDING_BODY_STACK,
  LANDING_DISPLAY_STACK,
  OWN_STACK_LANGS,
  SINHALA_ALIAS_FAMILY,
  SINHALA_BOLD_FROM,
  SINHALA_FALLBACK_ATTR,
  SINHALA_SYSTEM_FAMILY,
  SINHALA_UNICODE_RANGE,
  sinhalaLandingFontCss,
} from "@/lib/i18n/sinhala-fonts";
import { withoutComments, withoutCssComments } from "./strip-comments";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const globals = withoutCssComments(read("app/globals.css"));

const norm = (stack: string) => stack.split(",").map((s) => s.trim()).filter(Boolean);
/** The font-family of the first rule whose selector list is exactly `selector`. */
function stackOf(selector: string): string[] {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = globals.match(new RegExp(`(?:^|\\n|\\})\\s*${esc}\\s*\\{[^}]*?font-family:\\s*([^;]+);`));
  assert.ok(m, `globals.css has a rule for ${selector}`);
  return norm(m[1]);
}
const withoutAlias = (stack: string) => norm(stack).filter((f) => f !== `"${SINHALA_ALIAS_FAMILY}"`);

test("the landing stacks are globals.css's defaults with only the Sinhala alias added", () => {
  assert.deepEqual(withoutAlias(LANDING_BODY_STACK), stackOf("body"));
  assert.deepEqual(withoutAlias(LANDING_DISPLAY_STACK), stackOf(".font-display"));
  for (const stack of [LANDING_BODY_STACK, LANDING_DISPLAY_STACK]) {
    const fams = norm(stack);
    assert.equal(fams.filter((f) => f === `"${SINHALA_ALIAS_FAMILY}"`).length, 1);
    // Straight after Geist: Latin still resolves to Geist, and Sinhala stops
    // before the CJK families, which have no Sinhala and cost a lookup each.
    assert.equal(fams[fams.indexOf("var(--font-geist-sans)") + 1], `"${SINHALA_ALIAS_FAMILY}"`);
  }
});

test("the landing rule skips exactly the readers who have their own stack", () => {
  const own = [...globals.matchAll(/html\[data-lang="([a-z]+)"\] body/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(own)].sort(), [...OWN_STACK_LANGS].sort());
  const css = sinhalaLandingFontCss();
  const rules = css.split("\n").filter((l) => !l.startsWith("@font-face"));
  assert.equal(rules.length, 2);
  for (const rule of rules) {
    for (const lang of OWN_STACK_LANGS) assert.ok(rule.includes(`:not([data-lang="${lang}"])`), `${rule} skips ${lang}`);
    assert.ok(rule.includes(`[${SINHALA_FALLBACK_ATTR}]`), "scoped to the landing wrapper");
  }
  assert.ok(rules[0].endsWith(`{font-family:${LANDING_BODY_STACK}}`));
  assert.ok(rules[1].includes(" .font-display{") && rules[1].endsWith(`{font-family:${LANDING_DISPLAY_STACK}}`));
});

test("the alias switches to the bold face at 500, as the OS lookup did", () => {
  const faces = sinhalaLandingFontCss().split("\n").filter((l) => l.startsWith("@font-face"));
  assert.equal(faces.length, 2);
  const weights = faces.map((f) => f.match(/font-weight:(\d+) (\d+)/)!.slice(1).map(Number));
  assert.equal(SINHALA_BOLD_FROM, 500);
  assert.deepEqual(weights, [[100, 499], [500, 900]]);
  assert.ok(faces[0].includes(`local("${SINHALA_SYSTEM_FAMILY}")`) && !faces[0].includes("Bold"));
  assert.ok(faces[1].includes(`local("${SINHALA_SYSTEM_FAMILY} Bold")`));
  for (const f of faces) {
    assert.ok(f.includes(`font-family:"${SINHALA_ALIAS_FAMILY}"`));
    assert.ok(f.includes(`unicode-range:${SINHALA_UNICODE_RANGE}`));
  }
});

test("the alias covers Sinhala and the joiners its conjuncts are written with", () => {
  const ranges = SINHALA_UNICODE_RANGE.split(",").map((r) => r.trim().replace(/^U\+/, "").split("-").map((h) => parseInt(h, 16)));
  const covers = (cp: number) => ranges.some(([a, b = a]) => cp >= a && cp <= b);
  for (const ch of "ශ්‍රී ලංකා") {
    if (ch === " ") continue;
    assert.ok(covers(ch.codePointAt(0)!), `U+${ch.codePointAt(0)!.toString(16)} is in range`);
  }
  assert.ok(covers(0x200c) && covers(0x200d));
  // Latin, digits and punctuation stay with Geist.
  for (const ch of "Aa1.,$") assert.ok(!covers(ch.codePointAt(0)!));
});

test("Noto Sans Sinhala falls back to the same system face", () => {
  const layout = withoutComments(read("app/layout.tsx"));
  const call = layout.match(/Noto_Sans_Sinhala\(\{([\s\S]*?)\}\);/);
  assert.ok(call, "layout.tsx configures Noto_Sans_Sinhala");
  const fallback = call[1].match(/fallback:\s*\[([^\]]*)\]/);
  assert.ok(fallback, "Noto_Sans_Sinhala names a fallback");
  assert.deepEqual(fallback[1].split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean), [SINHALA_SYSTEM_FAMILY]);
});

test("the Sinhala landing page carries the stylesheet and the wrapper attribute", () => {
  const src = withoutComments(read("components/LocalizedLanding.tsx"));
  assert.match(src, /locale === "si" && \([\s\S]*?<style dangerouslySetInnerHTML=\{\{ __html: sinhalaLandingFontCss\(\) \}\} \/>/);
  assert.match(src, /<div lang=\{tag\} \{\.\.\.\(locale === "si" \? \{ \[SINHALA_FALLBACK_ATTR\]: "" \} : \{\}\)\}>/);
});
