/**
 * A link to `/#pricing` lands on the pricing heading at every width and in
 * every language, and so do the header's and footer's jumps.
 *
 * w27 briefly gave every section after `#how` `content-visibility: auto`, so
 * the browser would lay them out only as they came near the screen. A section
 * skipped that way is exactly as tall as its `contain-intrinsic-size`, and a
 * jump to an anchor below it is aimed by that figure, not by the real height.
 * The figures were measured in English at 390px and 1280px wide, and a
 * section's real height moves with every other width and every other
 * language. So the jump missed:
 * - Loaded straight at 768px wide, `/#pricing` left its heading 593px above
 *   the top of the screen, where main leaves it at 160px. At 834px it was 719
 *   above.
 * - At 430px, the heading was under the sticky nav.
 * - The `/#pricing` link on `/try`, the ad landing page, left the heading
 *   331px above the screen at 768px wide.
 * - The header's own link at 1024px wide landed about 100px low, in English
 *   and in German.
 * `/#pricing` is linked from `/try`, all four `/vs` pages and every use-case
 * page. What the change saved was layout work, and that never showed up in
 * the time until the first button works. So it was taken out rather than
 * tuned: no single pair of figures fits every width and all ten dictionaries.
 *
 * The rule this file keeps is the general one. On the landing page, the last
 * section a link jumps to and everything above it lay themselves out at once.
 * None of them may defer, by a class, by an inline style, or through a
 * constant that carries either. Anything below that section, such as the
 * closing band or the footer, is free to.
 *
 * One exception, because its stand-in is not a guess: a line whose whole
 * content is a short literal (no `t()`, so the same in all ten languages),
 * set in `text-sm` with nothing changing its leading, and whose stand-in is
 * that leading, `auto 1.25rem`. Such a line is one 20px line at every width,
 * so the jump is aimed by its real height. w31 deferred the solver demo's
 * `∫ 2x · eˣ² dx = ?` this way, so laying out its ˣ no longer fetches Geist
 * Mono's latin-ext file before Start answers a tap, and measured the jumps:
 * `/#pricing` and `/#faq` at 320, 360, 390, 430, 768, 834, 1024 and 1280px
 * wide landed on the same pixel as on main, 16 of 16.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Every way to tell the browser it may skip a box's layout until later. */
const DEFERS = /content-visibility|contentVisibility|contain-intrinsic|containIntrinsic/;

const page = withoutComments(src("app/landing-page.tsx"));

/** The ids on the landing page that some link in the app jumps to, with the files that link to each. */
function jumpedTo(): Map<string, string[]> {
  const linked = new Map<string, string[]>();
  for (const [rel, raw] of sources()) {
    for (const m of withoutComments(raw).matchAll(/href=\{?["'`]\/?(?:\?[^"'`#]*)?#([\w-]+)["'`]/g)) {
      if (page.includes(`id="${m[1]}"`)) linked.set(m[1], [...(linked.get(m[1]) ?? []), rel]);
    }
  }
  return linked;
}

/**
 * Where each JSX opening tag that defers starts: by its own class or style, or
 * by naming a constant whose value defers.
 */
function deferringTags(code: string): { at: number; tag: string }[] {
  const carriers = [...code.matchAll(/\bconst\s+(\w+)\s*=([^;]*)/g)].filter((m) => DEFERS.test(m[2])).map((m) => m[1]);
  const carries = carriers.length ? new RegExp(`\\b(?:${carriers.join("|")})\\b`) : null;
  const found: { at: number; tag: string }[] = [];
  for (const m of code.matchAll(/<([A-Za-z][\w.]*)\b((?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g)) {
    if (DEFERS.test(m[2]) || carries?.test(m[2])) found.push({ at: m.index, tag: m[0].slice(0, 90) });
  }
  return found;
}

/**
 * Whether the deferring tag at `at` is the one kind whose stand-in is exact:
 * a single line of literal text in `text-sm` whose stand-in is its own
 * leading. Anything else — a child element, an expression, a `t()` string,
 * another size, a leading class, a longer text that could wrap — is not.
 */
function exactOneLine(code: string, at: number): boolean {
  const m = /^<(\w+)\b((?:[^>{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)>([^<>{}]*)<\/\1>/.exec(code.slice(at));
  if (!m) return false;
  const [, , attrs, text] = m;
  const cls = /className="([^"]*)"/.exec(attrs)?.[1].split(/\s+/) ?? [];
  return (
    cls.includes("text-sm") &&
    !cls.some((c) => /(^|:)(leading-|text-(xs|base|lg|\d?xl|\[))/.test(c)) &&
    /containIntrinsicBlockSize:\s*"auto 1\.25rem"/.test(attrs) &&
    !/containIntrinsicSize|containIntrinsicHeight|contain-intrinsic/.test(attrs) &&
    text.trim().length > 0 &&
    [...text.trim()].length <= 20
  );
}

test("the scan sees the links that jump into the landing page", () => {
  const ids = jumpedTo();
  // The header's and footer's four, and the other pages' /#pricing.
  for (const id of ["how", "toolkit", "pricing", "faq"]) assert.ok(ids.has(id), `no link to #${id} was found; the scan has gone blind`);
  for (const rel of ["app/try/page.tsx", "app/vs/anki/page.tsx", "components/UseCasePage.tsx"]) {
    assert.ok(ids.get("pricing")?.includes(rel), `${rel}'s /#pricing link was not found; the scan has gone blind`);
  }
});

test("nothing on the landing page down to the last section a link jumps to defers its layout", () => {
  const targets = [...jumpedTo().keys()].map((id) => ({ id, at: page.indexOf(`id="${id}"`) }));
  const last = targets.reduce((a, b) => (b.at > a.at ? b : a));
  for (const { at, tag } of deferringTags(page)) {
    assert.ok(
      at > last.at || exactOneLine(page, at),
      `${tag}… defers its layout, and it is #${last.id} or above it, and a link jumps to #${last.id}. ` +
        "A skipped box is as tall as its stand-in, not its content, so every jump past it lands off by the difference.",
    );
  }
});

test("the scan finds each way a box can defer", () => {
  // Anti-vacuity: a class, an inline style, and a constant that carries a class.
  const sample = [
    'const LATER = { toolkit: "[content-visibility:auto] [contain-intrinsic-size:auto_2042px]" } as const;',
    '<section id="toolkit" className={`rise px-6 ${LATER.toolkit}`}>',
    '<section className="rise [content-visibility:auto]">',
    '<div style={{ contentVisibility: "auto", containIntrinsicSize: "auto 900px" }}>',
    '<div className="rise">',
  ].join("\n");
  assert.deepEqual(deferringTags(sample).map((f) => f.tag.slice(0, 12)), ["<section id=", "<section cla", "<div style={"]);
});

test("only a literal line in text-sm with its own leading as its stand-in is let through", () => {
  const ok = '<p className="mono text-sm" style={{ color: S.text, contentVisibility: "auto", containIntrinsicBlockSize: "auto 1.25rem" }}>\n  ∫ 2x · eˣ² dx = ?\n</p>';
  const one = (s: string) => exactOneLine(s, deferringTags(s)[0].at);
  assert.equal(one(ok), true);
  // Translated, so its height moves with the language.
  assert.equal(one(ok.replace("∫ 2x · eˣ² dx = ?", '{t("landing.toolkit.demoHint")}')), false);
  // A child element, whose own box the scan cannot see.
  assert.equal(one(ok.replace("∫ 2x", "<b>∫</b> 2x")), false);
  // A stand-in that is not the line's leading.
  assert.equal(one(ok.replace("auto 1.25rem", "auto 2rem")), false);
  assert.equal(one(ok.replace("text-sm", "text-lg")), false);
  assert.equal(one(ok.replace("mono text-sm", "mono text-sm leading-relaxed")), false);
  // Long enough to wrap on a narrow phone.
  assert.equal(one(ok.replace("∫ 2x · eˣ² dx = ?", "∫ 2x · eˣ² dx = ? and a good deal more")), false);
  // A whole section, as w27 had it.
  assert.equal(one('<section className="rise [content-visibility:auto] [contain-intrinsic-size:auto_2042px]">x</section>'), false);
});
