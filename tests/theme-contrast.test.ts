/**
 * Two things nothing else was checking.
 *
 * 1. Text has to be readable. `--muted` is the colour of almost every sentence
 *    on the site that isn't a heading, and it had been picked by eye: 3.8:1
 *    against the page in forest, 2.5:1 in ocean, dusk, ember and arctic. WCAG
 *    AA wants 4.5:1 for text at these sizes, and at 2.5:1 the ember and arctic
 *    body copy is a shade away from the background — the marketing pages that
 *    explain why to pay for this were the copy in question.
 *
 * 2. The palette is written down twice — as CSS custom properties in
 *    app/globals.css, which is what the browser renders with, and as a TS
 *    object in lib/themes.ts, which the theme picker and the pre-hydration
 *    favicon script read. Nothing tied them together, so fixing a colour in
 *    one and not the other was a silent half-fix.
 *
 * The ratios below are computed the way WCAG defines them (sRGB relative
 * luminance), against every background a token is actually painted on — which
 * includes the primary tint over `--surface`, the lightest of them and
 * therefore the one that decides the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THEMES, type ThemeName } from "../lib/themes";
import { closeParen, skipString, sources, src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

/**
 * The sheet with its comments out, because a commented-out declaration is not a
 * declaration. Reading it raw, the block finder below would happily take a
 * palette somebody had parked in a comment for the one the browser paints with,
 * and report agreement with lib/themes.ts on a colour nobody can see.
 */
const css = withoutCssComments(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8"));

/** The CSS var block for one theme, as a map of custom property to hex. */
function cssVars(theme: ThemeName): Record<string, string> {
  const block = new RegExp(`\\[data-theme="${theme}"\\][^{]*\\{([^}]*)\\}`).exec(css);
  assert.ok(block, `app/globals.css has no [data-theme="${theme}"] block`);
  return Object.fromEntries(
    [...block[1].matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(([, k, v]) => [k, v.toUpperCase()])
  );
}

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => channel(c / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `color-mix(in srgb, <a> <share>%, <b>)`, the way the browser resolves it. */
function mix(a: string, b: string, share: number): string {
  const [x, y] = [a, b].map((h) => parseInt(h.slice(1), 16));
  const channelMix = (shift: number) =>
    Math.round((((x >> shift) & 255) * share + ((y >> shift) & 255) * (1 - share)));
  return "#" + [16, 8, 0].map((s) => channelMix(s).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * The share of `--text` in `--prose`, read out of the declaration itself
 * rather than copied here. Copying it would recreate, inside the file whose
 * whole job is catching that, the drift this suite exists to catch.
 */
const PROSE_TEXT_SHARE = (() => {
  const decl = /--prose:\s*color-mix\(in srgb,\s*var\(--text\)\s*(\d+)%,\s*var\(--muted\)\s*\)/.exec(css);
  assert.ok(decl, "app/globals.css no longer declares --prose as a text/muted color-mix");
  return Number(decl[1]) / 100;
})();

const themeNames = Object.keys(THEMES) as ThemeName[];

/**
 * Two files paint forest by hand, and both have a good reason to.
 *
 * app/global-error.tsx replaces the root layout when the root layout itself
 * throws, so it can assume neither globals.css nor any module it would import
 * — a module that fails to evaluate is one of the reasons it is on screen.
 *
 * lib/og-pack-card.tsx renders a PNG in the OG runtime for the share link and
 * the invite link, where there is no document, no custom properties, and no
 * reader whose theme could be consulted anyway.
 *
 * So they hold copies, and copies drift: both were still carrying the --muted
 * from before the contrast fix, a colour that no longer existed anywhere else
 * in the app. Nothing catches that except a test that reads the files.
 */
const HARDCODES_FOREST = {
  "app/global-error.tsx": ["bg", "text", "border", "primary", "muted"],
  "lib/og-pack-card.tsx": ["bg", "primary", "text", "muted"],
  "lib/og-card.tsx": ["bg", "surface", "border", "primary", "text"],
} as const;

test("the files that hardcode forest still agree with forest", () => {
  for (const [rel, tokens] of Object.entries(HARDCODES_FOREST)) {
    const hexes = new Set([...src(rel).matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((m) => m[0].toUpperCase()));
    for (const token of tokens) {
      const want = THEMES.forest[token as keyof typeof THEMES.forest].toUpperCase();
      assert.ok(
        hexes.has(want),
        `${rel} no longer contains forest's ${token} (${want}). It holds ${[...hexes].join(", ")} — one of them is a stale copy of a colour that has since moved.`
      );
    }
  }
});

test("every file allowed to paint by hand is checked for drift", () => {
  // Two lists that have to agree, so they are made to. UNTHEMED is permission
  // to hold a copy of the palette; HARDCODES_FOREST is the check that the copy
  // is still current. A file in the first and not the second is a copy nothing
  // reads — which is how both files in the earlier version of this test came to
  // be carrying the --muted from before the contrast fix, a colour that by then
  // existed nowhere else in the app.
  //
  // lib/themes.ts is the palette rather than a copy of it, and the two email
  // documents paint the brand green on white rather than a theme, so neither
  // owes forest anything.
  const exempt = new Set(["lib/themes.ts", "lib/reminders.ts", "lib/unsub.ts"]);
  const unchecked = [...UNTHEMED].filter((f) => !exempt.has(f) && !(f in HARDCODES_FOREST));
  assert.deepEqual(unchecked, [], "these hold a copy of forest that nothing compares against forest");
});

for (const name of themeNames) {
  const theme = THEMES[name];
  const vars = cssVars(name);

  test(`${name}: globals.css and lib/themes.ts describe the same palette`, () => {
    for (const [token, prop] of [
      ["bg", "--bg"],
      ["surface", "--surface"],
      ["border", "--border"],
      ["primary", "--primary"],
      ["text", "--text"],
      ["muted", "--muted"],
      ["accent", "--accent"],
    ] as const) {
      assert.equal(
        vars[prop],
        theme[token].toUpperCase(),
        `${name}.${token} is ${theme[token]} in lib/themes.ts but ${vars[prop]} in app/globals.css`
      );
    }
  });

  /**
   * Every background a text token is painted on. The two tints are the
   * pill/chip treatment used across the landing and comparison pages
   * (`color-mix(in srgb, var(--primary) N%, transparent)`), which lands on
   * whatever is behind it — the page on the landing hero, a card everywhere
   * else. The tint over `--surface` is the lightest background in the app and
   * therefore the one that decides every threshold below; it is also the one
   * that was missing here, which is how `--muted` on a tinted card sat at
   * 4.23:1 in three themes with this suite passing.
   */
  const backgrounds = {
    "--bg": theme.bg,
    "--surface": theme.surface,
    "--surface-hover": vars["--surface-hover"] ?? theme.surface,
    "a 10% primary tint on --bg": mix(theme.primary, theme.bg, 0.1),
    "a 12% primary tint on --surface": mix(theme.primary, theme.surface, 0.12),
  };

  for (const [where, bg] of Object.entries(backgrounds)) {
    test(`${name}: body text is readable on ${where}`, () => {
      const ratio = contrast(theme.muted, bg);
      assert.ok(
        ratio >= 4.5,
        `${name}: --muted ${theme.muted} on ${bg} is ${ratio.toFixed(2)}:1, under the 4.5:1 normal-size text needs. Raise the lightness, keep the hue.`
      );
    });
  }

  const worstOn = (fg: string) =>
    Object.values(backgrounds).reduce((a, bg) => Math.min(a, contrast(fg, bg)), Infinity);

  test(`${name}: headings clear their threshold`, () => {
    // --text carries headings and the emphasis inside body copy, so it is held
    // to the normal-size bar even though most of what wears it is large.
    const worst = worstOn(theme.text);
    assert.ok(worst >= 4.5, `${name}: --text is only ${worst.toFixed(2)}:1 at worst`);
  });

  /**
   * --primary is held to the body-text bar, not the large-text one, because
   * that is how it is actually used: ~225 call sites set it as `color` on
   * eyebrow labels, step numerals, inline stats and "7-day free trial", nearly
   * all of them under 18px. It used to clear only 3:1 — 3.86:1 in dusk, 4.08:1
   * in ocean on a tinted card — and the fix was to move the two colours rather
   * than to audit 225 call sites (see lib/themes.ts). Holding it here is what
   * stops the next palette tweak from quietly undoing that.
   *
   * --accent stays the lighter tint of the same hue and clears the same bar
   * with room to spare, so it remains the right pick where brand-coloured text
   * sits on the lightest surfaces — /privacy's table of contents, for one.
   */
  test(`${name}: --primary is safe for text at body size`, () => {
    const worst = worstOn(theme.primary);
    assert.ok(
      worst >= 4.5,
      `${name}: --primary ${theme.primary} is ${worst.toFixed(2)}:1 at worst, under the 4.5:1 the ~225 places that use it as a text colour need. Raise the lightness, keep the hue.`
    );
  });

  test(`${name}: the primary CTA's label survives hover`, () => {
    // .btn-glow paints --primary-dark on --primary and swaps the fill to
    // --primary-hover on hover. Only the resting state was ever checked, so
    // ocean and dusk dropped their button labels to 3.66:1 and 3.45:1 the
    // moment a cursor touched them.
    const hover = cssVars(name)["--primary-hover"];
    assert.ok(hover, `${name}: no --primary-hover in app/globals.css`);
    const ratio = contrast(vars["--primary-dark"] ?? theme.bg, hover);
    assert.ok(
      ratio >= 4.5,
      `${name}: the button label is ${ratio.toFixed(2)}:1 on --primary-hover ${hover}`
    );
  });

  test(`${name}: --accent is safe for brand-coloured text at body size`, () => {
    const worst = worstOn(theme.accent);
    assert.ok(
      worst >= 4.5,
      `${name}: --accent is ${worst.toFixed(2)}:1 at worst, so inline links wearing it no longer clear 4.5:1`
    );
  });

  test(`${name}: legal-page prose sits between muted and text`, () => {
    // --prose is declared once, in :root, as a mix of two per-theme tokens
    // (see app/globals.css). That means it can't be checked by reading a hex
    // out of a theme block — it has to be computed the way the browser
    // computes it, which is what this does.
    const prose = mix(theme.text, theme.muted, PROSE_TEXT_SHARE);
    for (const [where, bg] of Object.entries(backgrounds)) {
      const ratio = contrast(prose, bg);
      assert.ok(
        ratio >= 4.5,
        `${name}: --prose resolves to ${prose}, which is ${ratio.toFixed(2)}:1 on ${where}`
      );
    }
    // The point of the token is the gap on either side of it: brighter than a
    // caption, dimmer than a heading. If either end closes it stops earning
    // its place and one of the two existing tokens should be used instead.
    const [p, m, t] = [prose, theme.muted, theme.text].map((c) => contrast(c, theme.bg));
    assert.ok(p > m * 1.15, `${name}: --prose (${p.toFixed(2)}:1) is barely above --muted (${m.toFixed(2)}:1)`);
    assert.ok(p < t * 0.95, `${name}: --prose (${p.toFixed(2)}:1) has caught up with --text (${t.toFixed(2)}:1)`);
  });

  test(`${name}: muted still reads as secondary, not as body`, () => {
    // The point of raising it was legibility, not promotion. If it ever gets
    // within striking distance of --text the hierarchy the page is built on
    // stops existing.
    const mutedRatio = contrast(theme.muted, theme.bg);
    const textRatio = contrast(theme.text, theme.bg);
    assert.ok(
      textRatio / mutedRatio >= 2,
      `${name}: --muted (${mutedRatio.toFixed(2)}:1) is too close to --text (${textRatio.toFixed(2)}:1) to read as secondary`
    );
  });
}

/**
 * Everything above this line checks a colour. This checks that the colour
 * checked above is the colour that reaches the screen.
 *
 * `opacity` composites an element over its background, so it multiplies the
 * contrast of every ratio computed here. Twelve places painted text in a
 * palette token and then set an opacity on it or on its wrapper, and every one
 * of them landed under the 4.5:1 the token had just been raised to clear:
 *
 *   app/loading-wrapper.tsx  the four bottom-nav labels, at 0.5 → 2.25:1
 *   app/loading-wrapper.tsx  the tutor tab, at 0.7            → 3.23:1
 *   app/signed-in-home.tsx   the locked upgrade cards, at 0.55 → 2.45:1
 *   app/error.tsx            the support reference, at 0.7    → 3.31:1
 *   app/landing-page.tsx     the line under the CTA, at 0.7   → 3.31:1
 *   app/settings/page.tsx    "(optional)", at 0.7             → 3.31:1
 *   app/pack/[id]/page.tsx   three shortcut numerals, at 0.5  → 2.23:1
 *   components/ReviewSession three shortcut numerals, at 0.6  → 2.64:1
 *
 * The rule is therefore not "faded text must still clear 4.5:1" — a source scan
 * cannot know what an element is painted on, and in all twelve cases the right
 * answer was to delete the opacity rather than to tune it. The rule is that
 * text does not get one at all. Hierarchy is what `--muted`, `--prose`, size
 * and weight are for, and those are the levers this file can actually check.
 *
 * The first version of this scan looked for two shapes: a style object setting
 * a colour and an opacity together, and a Tailwind `opacity-N` on an element
 * that also carried a text size. Both are real, and between them they missed
 * five more sites, because a fade does not have to sit on the thing it fades:
 *
 *   app/dashboard/page.tsx   the achievement strip, 0.55 on the card  → 2.47:1
 *   app/profile/page.tsx     the same strip, 0.7 on the card          → 3.31:1
 *   app/dashboard/page.tsx   the ✕ closing an error banner, 0.7       → 3.25:1
 *   app/pack/[id]/page.tsx   the same banner's ✕                      → 3.25:1
 *   app/landing-page.tsx     the — for a row TurboLearn lacks, 0.5    → 2.25:1
 *
 * The first two put the opacity on a card and the colour on its children. The
 * next two carry no size class, so nothing in the className says "text". The
 * last is an icon component taking `color` as a prop, so its style object holds
 * the opacity alone.
 *
 * What all five have in common with the original twelve is not their shape but
 * their subject: every one of them fades something a person is meant to read.
 * So the scan asks that instead. An element with a partial opacity is a defect
 * when it has children or carries a colour, and decoration otherwise — which is
 * exactly the difference between `<div style={{ opacity: 0.5 }}>text</div>` and
 * the eleven self-closing gradient washes, ping rings, heat-map cells and
 * progress fills that legitimately have one. Nothing is listed by name now.
 *
 * That left one shape of hole, and it was not about which elements the scan
 * looked at but about which fades it could see at all: it read a number where a
 * number was written, and a fade that names its value instead of spelling it
 * read as no fade. Two more sites lived in it, both on the landing page's
 * scroll-scrubbed story (since removed), both spelled through `motion`:
 *
 *   components/ScrollStory  the step rail, 0.3 in a keyframe table → 1.5:1
 *   components/ScrollStory  the settled deck's back cards, 0.25    → 2.2:1
 *
 * The first is the one that cost something. The rail is the page's answer to
 * "what does this do", and two of its three steps sat at 0.3 from the moment
 * the page painted — before any scroll, in every theme, for as long as the
 * section has shipped.
 *
 * So the reader follows a name to its numbers now, and the last test below is
 * the half that keeps it honest: an opacity it cannot resolve is reported,
 * rather than passing as the absence of one. That is the same failure this
 * paragraph is about, and it is silent by construction.
 */

/**
 * Every `opacity` a style object sets in some source, as the text of its value.
 *
 * A ternary is a fade too, and it is the shape the bottom nav's bug had:
 * `opacity: active ? 1 : 0.5` reads as full opacity right up until you notice
 * the other branch. So this hands back the whole declaration and lets the
 * caller pull every number out of it, rather than the first one.
 *
 * `{ opacity, x, y }` is the same declaration with the value's name left off,
 * which is how the landing page's flying cards write theirs. Read for
 * `opacity:` alone, that object sets no opacity at all. The value has to sit in
 * property position — after a `{` or a `,` — or `willChange: "opacity,
 * transform"` reads as one.
 */
function opacityValues(source: string): string[] {
  return [...source.matchAll(/(?:^|[{,]\s*)opacity\s*(?::([^,}\n]+)|(?=\s*[,}]))/g)]
    .map((m) => m[1] ?? "opacity");
}

/** One call's arguments, split on the commas that are not inside something. */
function topLevelArgs(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(inner, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) { out.push(inner.slice(start, i)); start = i + 1; }
  }
  out.push(inner.slice(start));
  return out.map((a) => a.trim());
}

/**
 * A `useTransform`'s opacities, which are its third argument and nothing else.
 *
 * `useTransform(progress, [0.02, 0.38], [0, 1])` is an entrance — nothing to
 * everything — and the 0.02 and the 0.38 are scroll positions. Reading every
 * number in the call would take the input range for the output one and report
 * eight of this app's nine entrances as illegible text. Which argument is which
 * is a fact about `motion`, the one library this app animates opacity with, and
 * not a fact about this tree, so it is safe to write down.
 *
 * `track(at, to)` is the same two ranges written down ahead of the call —
 * the since-removed ScrollStory kept its keyframes in a table of them so it can
 * draw its first frame before `motion` has loaded — and its opacities are its
 * second argument for the same reason.
 */
function outputRange(expr: string): string | null {
  const call = /\b(useTransform|track)\s*\(/.exec(expr);
  if (!call) return null;
  const open = call.index + call[0].length - 1;
  const args = topLevelArgs(expr.slice(open + 1, closeParen(expr, open) - 1));
  if (call[1] === "track") return args.length === 2 ? args[1] : null;
  return args.length === 3 ? args[2] : null;
}

/**
 * The name whose numbers an expression's numbers are.
 *
 * `STEP_RANGES[index].opacity` is answered by what is written under `opacity:`
 * — the table's other column holds scroll positions, and reading both would
 * report every scroll position as an opacity. So a property read resolves to
 * its last segment, an index into an array to the array, and a bare identifier
 * to itself.
 */
function trailingNames(expr: string): string[] {
  const path = /[A-Za-z_$][\w$]*(?:\s*(?:\[[^\]]*\]|\.\s*[A-Za-z_$][\w$]*))*/g;
  return [...expr.matchAll(path)].map((m) => {
    const dotted = m[0].replace(/\s+/g, "").replace(/\[[^\]]*\]/g, "");
    return dotted.slice(dotted.lastIndexOf(".") + 1);
  });
}

/** The text from `from` to the end of the value that starts there. */
function valueAt(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) return source.slice(from, i); depth--; }
    else if ((c === "," || c === ";") && depth === 0) return source.slice(from, i);
  }
  return source.slice(from);
}

/** The index of the `=` that assigns to a declaration starting at `from`, or -1. */
function assignAfter(source: string, from: number): number {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === ";" && depth === 0) return -1;
    // Looked for rather than matched, because a type annotation can hold a `;`
    // — `{ at: number[]; opacity: number[] }[]` does — and an arrow type's `=>`
    // is not an assignment.
    else if (c === "=" && depth === 0 && !"=>".includes(source[i + 1]) && !"=!<>".includes(source[i - 1])) return i;
  }
  return -1;
}

/** Every expression a name is bound to in one file: as a const, or as a property. */
function bindingsOf(file: string, name: string): string[] {
  const out: string[] = [];
  for (const m of file.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`, "g"))) {
    const eq = assignAfter(file, m.index + m[0].length);
    if (eq !== -1) out.push(valueAt(file, eq + 1));
  }
  for (const m of file.matchAll(new RegExp(`(?:^|[{,]\\s*)${name}\\s*:`, "g"))) {
    out.push(valueAt(file, m.index + m[0].length));
  }
  return out;
}

/**
 * Every number an opacity expression can come to rest at.
 *
 * The scan used to read a number where a number was written, and a fade that
 * names its value instead of spelling it was a fade the scan did not see. The
 * landing page's step rail is written that way — `style={{ opacity: active }}`,
 * with the 0.3 three hops away in a table of keyframes — so two of the three
 * things the page says it does have sat at 1.5:1 since the section shipped,
 * from the moment the page loads and before anyone has scrolled anywhere.
 *
 * Names are resolved across the whole file, not in scope: a lint over source
 * text has no scopes, and the mistake that costs is reading a sibling's
 * number, which flags something legible rather than waving it through. The
 * `seen` set is what stops `opacity: active` → `active` → `opacity` going round
 * for ever.
 */
function restingNumbers(file: string, expr: string, seen: Set<string>): number[] {
  const text = outputRange(expr) ?? expr;
  const here = [...text.matchAll(/\d*\.?\d+/g)].map((n) => Number(n[0]));
  if (here.length) return here;
  const found: number[] = [];
  for (const name of trailingNames(text)) {
    if (seen.has(name)) continue;
    seen.add(name);
    for (const bound of bindingsOf(file, name)) found.push(...restingNumbers(file, bound, seen));
  }
  return found;
}

/** Fully transparent and fully opaque are the two ends of a fade, not a fade. */
const partial = (n: number) => n > 0 && n < 1;

/** The partial opacity a JSX opening tag sets, by any route, or null. */
function fade(file: string, openTag: string): number | null {
  for (const value of opacityValues(openTag)) {
    const inline = restingNumbers(file, value, new Set()).find(partial);
    if (inline !== undefined) return inline;
  }
  // Tailwind. `opacity-0` and `opacity-100` are the ends of a fade, and
  // `hover:opacity-100` restores rather than fades, so only the bare utility
  // counts.
  for (const m of openTag.matchAll(/className="([^"]*)"/g)) {
    for (const c of m[1].split(/\s+/)) {
      const n = /^opacity-(\d+)$/.exec(c);
      if (n && partial(Number(n[1]) / 100)) return Number(n[1]) / 100;
    }
  }
  return null;
}

/**
 * Whether a faded element is showing somebody something, as against decorating
 * what is already there.
 *
 * Children is the stronger half: a wrapper with content inside it fades that
 * content, however the content is coloured, which is the case a scan looking
 * only at the wrapper's own colours cannot see. Colour is the other half, for
 * the leaf that paints itself — including an icon component that takes `color`
 * as a prop rather than a CSS key, which is how the comparison table's "—" hid.
 */
function carriesContent(openTag: string): boolean {
  if (!openTag.trimEnd().endsWith("/>")) return true;
  return /\bcolor[:=]/.test(openTag);
}

/** Every JSX tag in one file that fades something legible, as the places it is. */
function fadedIn(rel: string, code: string): string[] {
  const out: string[] = [];
  const s = withoutComments(code);
  // Components as well as host elements: <Minus color=… style={{ opacity }} />
  for (const m of s.matchAll(/<[A-Za-z][\w.]*/g)) {
    const openTag = tag(s, m.index);
    const f = fade(s, openTag);
    if (f === null || !carriesContent(openTag)) continue;
    out.push(`${rel}:${s.slice(0, m.index).split("\n").length} (${f})`);
  }
  return out;
}

test("nothing legible is faded", () => {
  assert.deepEqual(sources().flatMap(([rel, raw]) => fadedIn(rel, raw)), []);
});

test("a fade is a fade however its value is spelled", () => {
  // With the two `motion` sites fixed the tree is all-passing again, and an
  // all-passing tree cannot tell a rule that holds from a rule that looks at
  // nothing. These are the three spellings the app uses, in one file: a name,
  // a name left off, and an entrance that only looks like a fade. Delete the
  // shorthand branch, or the hop through `useTransform`, and this says so.
  const fixture = [
    "const STEPS = [{ at: [0, 1], dim: [1, 0.3] }];",
    "const solid = useTransform(p, [0, 0.4], [0, 1]);",
    "function Row({ i }) {",
    "  const active = useTransform(p, STEPS[i].at, STEPS[i].dim);",
    "  const opacity = useTransform(p, [0, 1], [0, 0.25]);",
    "  return (",
    "    <div>",
    "      <motion.div style={{ opacity: active }}>text</motion.div>",
    "      <motion.div style={{ opacity, x }}>text</motion.div>",
    "      <motion.div style={{ opacity: solid }}>text</motion.div>",
    "    </div>",
    "  );",
    "}",
    // And the same two written ahead of the call, as a table of `track`s: a
    // fade that rests at 0.4, and an exit whose scroll positions are the only
    // partial numbers in it.
    "const T = { fading: track([0, 0.3], [1, 0.4]), leaving: track([0, 0.3], [1, 0]) };",
    "const Still = () => <K.Div style={{ opacity: T.fading }}>text</K.Div>;",
    "const Gone = () => <K.Div style={{ opacity: T.leaving }}>text</K.Div>;",
  ].join("\n");
  assert.deepEqual(fadedIn("fixture.tsx", fixture), [
    "fixture.tsx:8 (0.3)",
    "fixture.tsx:9 (0.25)",
    "fixture.tsx:15 (0.4)",
  ], "a fade this app actually writes is being read as no fade — or an entrance as one");
});

test("the scan still reaches the tree it is supposed to scan", () => {
  // The counterpart to "nothing legible is faded", and the reason it can be
  // trusted. Two different things would turn that test green without a single
  // fade having been fixed: `carriesContent` could start answering true for
  // everything, so nothing is ever flagged; or `sources()` could stop yielding
  // files, and a scan of nothing reports nothing.
  //
  // The first is covered by the fixture two tests above, which pins two named
  // flags on a string this file owns — so it keeps holding no matter what the
  // app contains. This is the second, and it is stated in the terms that
  // actually hold still: how many files were opened, how many tags were walked
  // inside them, and that at least one fade still survives the discriminator
  // rather than every one of them being swallowed.
  //
  // It used to be a count of decoration — eleven, then eight, then six. That
  // was the wrong shape. The 2026-09 design pass deleted the things it was
  // counting: the landing page's scroll-progress hairline and its demo bars,
  // the splash aurora and its two pulse rings, the radial washes behind the
  // signed-in hero and /try, and most of the ping rings on the study screens.
  // Every one of those deletions made the number fall without making the rule
  // any weaker, and a guard that has to be lowered each time the app improves
  // is a guard on its way to being deleted outright. The two floors below were
  // measured at 344 files and 4594 tags and set well under both, so ordinary
  // work moves them and only a broken scan trips them.
  let files = 0;
  let tags = 0;
  const decorative: string[] = [];
  for (const [rel, raw] of sources()) {
    files += 1;
    const s = withoutComments(raw);
    for (const m of s.matchAll(/<[A-Za-z][\w.]*/g)) {
      tags += 1;
      const openTag = tag(s, m.index);
      if (fade(s, openTag) !== null && !carriesContent(openTag)) decorative.push(rel);
    }
  }
  assert.ok(files > 200,
    `the scan opened only ${files} files — sources() has stopped finding the app`);
  assert.ok(tags > 3000,
    `the scan walked only ${tags} tags across ${files} files — the tag pattern has stopped matching`);
  assert.ok(decorative.length >= 1,
    "every faded element in the tree now reads as content-carrying: either the app has no " +
    "decoration left at all, which is worth being told, or `carriesContent` has stopped discriminating");
});

test("no fade is written in a way this scan cannot read", () => {
  // The other half of the rule above, and the one the rule above cannot state:
  // `fade` answers null both for an element that has no opacity and for an
  // opacity it failed to resolve, and those two are the same green. That is
  // how the step rail's 0.3 sat here unread — the tag said `opacity: active`,
  // and `active` was a name this file had no way to follow.
  //
  // So an opacity that resolves to no number at all is reported. Fixing one
  // means either writing the value where the fade is, or giving the scan the
  // hop it is missing; what it must not mean is leaving a fade nothing checks.
  const unreadable: string[] = [];
  for (const [rel, raw] of sources()) {
    const s = withoutComments(raw);
    for (const m of s.matchAll(/<[A-Za-z][\w.]*/g)) {
      const openTag = tag(s, m.index);
      for (const value of opacityValues(openTag)) {
        if (restingNumbers(s, value, new Set()).length > 0) continue;
        unreadable.push(`${rel}:${s.slice(0, m.index).split("\n").length} — opacity: ${value.trim()}`);
      }
    }
  }
  assert.deepEqual(unreadable, [], "this fade sets an opacity nothing here can put a number to");
});

test("the bottom nav says which tab is the page you are on", () => {
  // Colour alone is not a cue: it is silent to a screen reader, and it is two
  // greys to anyone whose display or vision does not separate primary from
  // muted. WCAG 1.4.1 and 4.1.2.
  const s = withoutComments(readFileSync(new URL("../app/loading-wrapper.tsx", import.meta.url), "utf8"));
  const nav = s.slice(s.indexOf("function BottomNav"));
  assert.match(nav, /aria-current=\{active \? "page" : undefined\}/);
  // The second <nav> on every screen it appears on. Two unnamed navigation
  // landmarks are one landmark as far as a rotor is concerned.
  assert.match(nav, /<nav aria-label=\{t\("nav\.sections"\)\}/);
});

/**
 * A near-black hex written as a literal is one theme's page colour, copied by
 * hand into a component that five themes render.
 *
 * There were four to begin with: the Hard and Medium buttons in the review
 * session (#1A0A0A, #1A1000), the wrong-answer panel in the quiz (#1A0A0A) and
 * the streak notice on the profile (#1A0F00). Each is a tint — a red or amber
 * wash over the page — with the wash baked into a single frozen black. On
 * ember, whose page is warm brown, the review's Hard button was a cold
 * red-black tile beside an Easy button that tinted correctly; on arctic and
 * ocean, both were warm against a blue-black page. Nothing was unreadable, so
 * nothing complained.
 *
 * The fix each time is the idiom the rest of the app already uses:
 * `color-mix(in srgb, <hue> 12%, var(--bg))`, the same wash computed against
 * whatever page it lands on.
 *
 * The first version of this test matched `background: "#RRGGBB"` — the literal
 * in the one position the four known cases happened to occupy. Six more were
 * standing in plain sight the whole time it was green:
 *
 *   app/profile/page.tsx     #0F1A3A, the Max badge, inside a ternary
 *   app/dashboard/page.tsx   #1A1000, the urgent exam pill, inside a ternary
 *   app/pack/[id]/page.tsx   #1A1000, the same pill on the study screen
 *   app/knowledge/page.tsx   five frozen blacks in a `bg:` field, then read
 *                            back out as `background: accent.bg`
 *
 * So the position is not read at all now: any hex dark enough to be a surface
 * is a frozen surface, wherever in the file it is written. That is a rule about
 * the value, and a value cannot hide inside an expression.
 */

/**
 * The lightest thing the app ever paints behind something — a 12% primary tint
 * over `--surface`, across all five themes.
 *
 * This is the line between "a background" and "a colour". Below it a hex is
 * standing in for the page; above it, it is a hue chosen to be seen. Reading it
 * off the palette rather than picking a number keeps it honest: the earlier
 * version thresholded on `--surface` itself, and #0F1A3A — a navy tile behind
 * the Max badge, unmistakably a background — cleared it by 0.0009.
 */
const BACKGROUND_MAX = Math.max(
  ...themeNames.map((n) => luminance(mix(THEMES[n].primary, THEMES[n].surface, 0.12)))
);

/**
 * Files that paint by hand because there are no custom properties where they
 * render. Not a list of exceptions — a list of runtimes.
 *
 * app/global-error.tsx replaces the root layout when the root layout throws,
 * so it can assume neither globals.css nor any module it would import.
 *
 * lib/og-card.tsx and lib/og-pack-card.tsx render PNGs in
 * the OG runtime: no document, no custom properties, and no reader whose theme
 * could be consulted anyway.
 *
 * lib/reminders.ts and lib/unsub.ts write HTML for mail clients and for a page
 * served outside the app shell. Custom properties are the first thing a mail
 * client strips.
 *
 * lib/themes.ts is the palette. It is supposed to be the only place these
 * values exist, which is the whole point of the rule.
 */
const UNTHEMED = new Set([
  "app/global-error.tsx",
  "lib/og-card.tsx",
  "lib/og-pack-card.tsx",
  "lib/reminders.ts",
  "lib/unsub.ts",
  "lib/themes.ts",
]);

test("no component hardcodes a theme's page colour", () => {
  const frozen: string[] = [];
  for (const [rel, raw] of sources()) {
    if (UNTHEMED.has(rel)) continue;
    for (const m of withoutComments(raw).matchAll(/#[0-9A-Fa-f]{6}\b/g)) {
      if (luminance(m[0]) <= BACKGROUND_MAX) frozen.push(`${rel}: ${m[0]}`);
    }
  }
  assert.deepEqual(frozen, [], "use color-mix(in srgb, <hue> 12%, var(--bg)) so it follows the theme");
});

test("the threshold separates the backgrounds from the hues", () => {
  // A rule that scans every literal is only as good as the line it draws, and
  // that line is now doing the work the property name used to do. So: the
  // darkest hue the app actually paints has to sit clear of it, or the rule is
  // one palette tweak away from flagging a colour somebody chose on purpose.
  const hues = ["#6366F1", "#8B5CF6", "#EF4444", "#059669", "#3B82F6", "#EC4899", "#F87171", "#14B8A6", "#F59E0B", "#38BDF8"];
  const darkest = Math.min(...hues.map(luminance));
  assert.ok(
    darkest > BACKGROUND_MAX * 3,
    `the darkest hue in use is ${darkest.toFixed(4)} against a ${BACKGROUND_MAX.toFixed(4)} threshold — too close to tell a fill from a colour`
  );
});

/**
 * The other way a component pins itself to one theme: not by inventing a dark
 * fill, but by writing down a colour the palette already holds.
 *
 * app/friends/page.tsx did. Its primary button filled with #059669 on hover —
 * forest's `--primary-hover`, typed out — so on the other four themes the CTA
 * changed hue under the cursor: blue, violet, orange and cyan buttons all
 * turning green when you reached for them. components/Confetti.tsx did too,
 * leading its default burst with forest's `--primary` and `--accent`, so every
 * celebration in the app was green including on the four themes that are not.
 *
 * Neither is dark, so neither is a surface, and the test above cannot see
 * either. This one reads the palette itself — both halves of it, since
 * `--primary-hover` and `--surface-hover` exist only in the CSS.
 */
const name8 = (m: Map<string, string>, hex: string, as: string) => { if (!m.has(hex)) m.set(hex, as); };

test("no component writes down a colour the palette already holds", () => {
  const palette = new Map<string, string>();
  for (const name of themeNames) {
    for (const [token, hex] of Object.entries(THEMES[name])) {
      if (/^#[0-9A-Fa-f]{6}$/.test(hex)) name8(palette, hex.toUpperCase(), `${name}'s ${token}`);
    }
    // The CSS holds three tokens lib/themes.ts doesn't (--primary-hover,
    // --surface-hover, --primary-dark) and three legacy aliases that duplicate
    // hexes it does. First name wins, so a colour is reported as `accent`
    // rather than as `--text-secondary`.
    for (const [prop, hex] of Object.entries(cssVars(name))) name8(palette, hex, `${name}'s ${prop}`);
  }
  const copies: string[] = [];
  for (const [rel, raw] of sources()) {
    if (UNTHEMED.has(rel)) continue;
    for (const m of new Set([...withoutComments(raw).matchAll(/#[0-9A-Fa-f]{6}\b/g)].map((x) => x[0].toUpperCase()))) {
      const token = palette.get(m);
      if (token) copies.push(`${rel}: ${m} is ${token}`);
    }
  }
  assert.deepEqual(copies, [], "use the custom property — var(--primary-hover) and so on — so it follows the theme");
});

/**
 * Every fixed hue that is now washed at 12% over the page, and what is read on
 * top of that wash.
 *
 * The washes replacing the frozen blacks are computed per theme, so the ratios
 * have to be too. All of this is normal-size text: 4.5:1.
 */
const WASHED: { label: string; hue: string; on: string[] }[] = [
  // Rating buttons, the quiz's wrong-answer panel, the streak notice, the
  // expired-exam pill: the hue labels its own wash.
  { label: "danger", hue: "#F87171", on: ["#F87171"] },
  { label: "warning", hue: "#F59E0B", on: ["#F59E0B"] },
  // The Max badge prints indigo-300 on an indigo-500 wash, not the hue itself.
  { label: "the Max badge", hue: "#6366F1", on: ["#A5B4FC"] },
  // The five fixed subject cards. Each carries its own accent for the level
  // name, plus --text for the title and --muted for the count and the date —
  // and those two are per theme, so they are added below rather than here.
  { label: "subject blue", hue: "#3B82F6", on: ["#60A5FA"] },
  { label: "subject violet", hue: "#8B5CF6", on: ["#A78BFA"] },
  { label: "subject amber", hue: "#F59E0B", on: ["#FCD34D"] },
  { label: "subject pink", hue: "#EC4899", on: ["#F9A8D4"] },
  { label: "subject teal", hue: "#14B8A6", on: ["#5EEAD4"] },
];

test("everything painted on a 12% wash stays readable on every theme", () => {
  for (const { label, hue, on } of WASHED) {
    for (const name of themeNames) {
      const bg = mix(hue, THEMES[name].bg, 0.12);
      for (const fg of on) {
        const ratio = contrast(fg, bg);
        assert.ok(ratio >= 4.5, `${label}: ${fg} on its own 12% wash is ${ratio.toFixed(2)}:1 in ${name}`);
      }
    }
  }
});

test("the subject cards carry the page's own text on their washes", () => {
  // app/knowledge/page.tsx sets `background: accent.bg` and then puts --text
  // (the pack title) and --muted (the card count and the date) on it. Those are
  // the tokens the top of this file spends its time raising, and a wash is a
  // background they were never checked against.
  const hues = WASHED.filter((w) => w.label.startsWith("subject")).map((w) => w.hue);
  assert.equal(hues.length, 5, "the subject rotation changed size");
  for (const hue of [...hues, "%primary%"]) {
    for (const name of themeNames) {
      const theme = THEMES[name];
      const bg = mix(hue === "%primary%" ? theme.primary : hue, theme.bg, 0.12);
      for (const [token, fg] of [["--text", theme.text], ["--muted", theme.muted]] as const) {
        const ratio = contrast(fg, bg);
        assert.ok(ratio >= 4.5, `${name}: ${token} on the ${hue} card is ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

/**
 * The browser is told the app is dark, twice.
 *
 * Every theme above is dark, and for a long time nothing said so to the
 * browser, which went on drawing its own parts for a light page: a black
 * calendar glyph on the dark exam-date field of /onboarding (the field the
 * countdown and the reminders are set from), Chrome's pale blue autofill with
 * black text inside the dark login card, and a white canvas for as long as the
 * stylesheet took to arrive. Measured in headless Chrome on main: computed
 * `color-scheme` on <html> was `normal` and the system colour Canvas was
 * rgb(255, 255, 255).
 *
 * Two statements, because they are read at different moments. The viewport
 * export becomes <meta name="color-scheme" content="dark">, which is in the
 * first bytes of the document and applies before any CSS. The declaration on
 * :root is what the cascade carries afterwards.
 */
test("the viewport export tells the browser the page is dark before any CSS", () => {
  const layout = withoutComments(src("app/layout.tsx"));
  const viewport = /export const viewport\b[^=]*=\s*\{([^}]*)\}/.exec(layout);
  assert.ok(viewport, "app/layout.tsx no longer exports a viewport object literal");
  const scheme = /\bcolorScheme\s*:\s*(["'`])([^"'`]*)\1/.exec(viewport[1]);
  assert.ok(scheme, "the viewport export has no colorScheme, so no <meta name=\"color-scheme\"> is written");
  // Not "dark light" and not "light dark": there is no light theme to hand a
  // light-mode reader, only dark tokens under light native controls.
  assert.equal(scheme[2], "dark");
});

/**
 * Where the sheet is, for the one test below that has to look at a comment.
 * Everything else here reads `css`, the sheet with its comments out, and should.
 */
const SHEET_AS_WRITTEN = new URL("../app/globals.css", import.meta.url);

test(":root declares color-scheme: dark, ahead of any comment in its block", () => {
  // Found in the sheet with its comments out, like everything else in this
  // file: which block, and on which lines its brace and the declaration sit.
  const lineOf = (at: number) => css.slice(0, at).split("\n").length - 1;
  const spans: [number, number][] = [];
  for (const rule of css.matchAll(/^:root\s*\{([^}]*)\}/gm)) {
    const decl = /(?:^|[;\s])color-scheme\s*:/.exec(rule[1]);
    if (decl) spans.push([lineOf(rule.index), lineOf(rule.index + rule[0].indexOf("{") + 1 + decl.index + decl[0].length)]);
  }
  assert.equal(spans.length, 1, `expected one :root block declaring color-scheme, found ${spans.length}`);

  // And then the one question a stripped sheet cannot answer, because it is a
  // question about a comment: does one stand between that brace and that
  // declaration? Lightning CSS has dropped every declaration after a comment
  // inside a block in this file, silently and only in the compiled sheet.
  // withoutCssComments keeps every newline, so the line numbers above are the
  // lines of the file as written, and those lines are all that is read raw.
  const written = readFileSync(SHEET_AS_WRITTEN, "utf8").split("\n").slice(spans[0][0], spans[0][1] + 1).join("\n");
  assert.match(written, /^:root\s*\{[^}]*color-scheme\s*:\s*dark\s*;/, "the stripped sheet and the written one disagree about where :root's color-scheme is");
  assert.ok(!/\/\*|\*\//.test(written), "a comment sits above color-scheme inside :root, and the compiler drops what follows one");

  // Every value, wherever it is declared, with comments out: a parked
  // declaration is not one, and a `light` anywhere hands native controls back.
  const values = [...css.matchAll(/(?:^|[;{\s])color-scheme\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(values.length >= 1, "app/globals.css declares no color-scheme");
  for (const value of values) assert.equal(value, "dark");
  assert.ok(!/prefers-color-scheme/.test(css), "the sheet branches on prefers-color-scheme, and there is no light theme to branch to");
});
