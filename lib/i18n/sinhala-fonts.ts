/**
 * Where Sinhala text finds a font before the browser has to go looking for
 * one.
 *
 * Nothing in the app's font stacks draws Sinhala except Noto Sans Sinhala, and
 * that web font is named only for readers who chose Sinhala (globals.css). When
 * a character reaches the end of a stack without finding a face that has it,
 * the browser asks the operating system for one. That lookup is per text run,
 * and on /si there are hundreds of runs. Measured in Chrome's own trace for
 * 2026-09-28: two `next start` builds, desktop Chrome on macOS at 390 x 844,
 * 4x CPU slowdown, fast 4G, paired medians of five:
 *
 *  - An English reader on /si never loads Noto. Every Sinhala run fell through
 *    Geist, every CJK family in the stack and the system names before reaching
 *    the OS. The first layout took 1437 ms; it takes 520 ms with the system
 *    face named. First paint came 876 ms sooner.
 *  - A Sinhala reader loads Noto, but with `swap` the first layout happens
 *    before the file arrives, so every run fell through the same way. The first
 *    layout took 1055 ms; it takes 460 ms with the fallback named. First paint
 *    came 452 ms sooner.
 *
 * The face named is the one the OS lookup was returning anyway. Checked with
 * CSS.getPlatformFontsForNode on both builds, at weights 400 to 700. So the
 * page is drawn in the same glyphs, and the browser stops searching for them.
 * Once fonts settle, full-page captures at 390 and 320 are byte-identical to
 * the build without this, for both readers.
 *
 * One difference remains. For a Sinhala reader, the plain fallback name draws
 * `font-medium` in the regular face during the moments before Noto arrives,
 * where the lookup drew the bold face. That text is swapped to Noto either way.
 *
 * The saving applies on macOS, and on iOS if WebKit's lookup is also per run,
 * which was not measured. Anywhere without this font, the name matches nothing
 * and the old lookup runs, so those screens are unchanged.
 */

/** The system Sinhala face on macOS and iOS, and what their fallback picks. */
export const SINHALA_SYSTEM_FAMILY = "Sinhala Sangam MN";

/**
 * The family the landing page names, so that it can pick the bold face the
 * way the OS lookup did.
 *
 * The plain name in a stack would be matched by CSS weight rules, which send
 * `font-medium` (500) to the regular face. The fallback it replaces sent 500 to
 * the bold one, so body copy set in `font-medium` would get thinner. Two
 * `@font-face` rules split at the same weight reproduce that exactly.
 */
export const SINHALA_ALIAS_FAMILY = "Stydra Sinhala";

/**
 * The weight at which the OS lookup switched to the bold face. Read from
 * CSS.getPlatformFontsForNode: 400 drew SinhalaSangamMN, and 500, 600 and 700
 * drew SinhalaSangamMN-Bold.
 */
export const SINHALA_BOLD_FROM = 500;

/**
 * Sinhala's block, plus ZWNJ and ZWJ. Sinhala writes conjuncts such as ශ්‍රී
 * with a zero-width joiner. A joiner drawn from a different face from the
 * letters around it splits the cluster, and the conjunct falls apart.
 */
export const SINHALA_UNICODE_RANGE = "U+0D80-0DFF, U+200C-200D";

/**
 * The attribute on the landing page's wrapper that the rules below are scoped
 * to.
 */
export const SINHALA_FALLBACK_ATTR = "data-sinhala-fallback";

/**
 * The `data-lang` values that have their own stack in globals.css. Those
 * readers keep their stack unchanged.
 *
 * Sinhala readers are covered by the `fallback` on Noto Sans Sinhala in
 * app/layout.tsx, and it comes after Noto. The alias here would come before
 * Noto and replace it. Chinese, Korean and Hindi readers are rare on /si, and
 * a copy of their stacks would be three more things to keep in step with
 * globals.css. tests/sinhala-fonts.test.ts checks that this list matches the
 * stylesheet.
 */
export const OWN_STACK_LANGS = ["zh", "ko", "si", "hi"] as const;

/**
 * The default stacks from globals.css, with the alias inserted after Geist.
 * The alias covers Sinhala only, so every other character still resolves as
 * it did. The test checks that these are the stylesheet's stacks plus that one
 * name.
 */
export const LANDING_BODY_STACK =
  `var(--font-geist-sans), "${SINHALA_ALIAS_FAMILY}", var(--font-jp), var(--font-sc), var(--font-kr), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
export const LANDING_DISPLAY_STACK =
  `var(--font-display), var(--font-geist-sans), "${SINHALA_ALIAS_FAMILY}", var(--font-jp), var(--font-sc), var(--font-kr), system-ui, sans-serif`;

/**
 * The stylesheet the Sinhala landing page carries. It names the system face
 * for every reader on a default stack.
 */
export function sinhalaLandingFontCss(): string {
  const face = (weights: string, names: string[]) =>
    `@font-face{font-family:"${SINHALA_ALIAS_FAMILY}";src:${names.map((n) => `local("${n}")`).join(",")};` +
    `font-weight:${weights};unicode-range:${SINHALA_UNICODE_RANGE}}`;
  const reader = `html${OWN_STACK_LANGS.map((l) => `:not([data-lang="${l}"])`).join("")}`;
  const scope = `${reader} [${SINHALA_FALLBACK_ATTR}]`;
  return [
    // Full name first, then the PostScript name, which is what local() matches
    // on some platforms.
    face(`100 ${SINHALA_BOLD_FROM - 1}`, [SINHALA_SYSTEM_FAMILY, "SinhalaSangamMN"]),
    face(`${SINHALA_BOLD_FROM} 900`, [`${SINHALA_SYSTEM_FAMILY} Bold`, "SinhalaSangamMN-Bold"]),
    `${scope}{font-family:${LANDING_BODY_STACK}}`,
    `${scope} .font-display{font-family:${LANDING_DISPLAY_STACK}}`,
  ].join("\n");
}
