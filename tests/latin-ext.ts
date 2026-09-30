/**
 * The latin-ext unicode-range, shared by the source scan
 * (tests/landing-latin-ext-deferred.test.ts) and the built-page check
 * (tests/landing-deferral-built.test.ts), so the two cannot disagree about
 * which characters fetch the file.
 */

/**
 * Geist Mono's latin-ext face as next/font writes it into the build's CSS.
 * Characters that are in its latin face too (U+304, U+308, U+329, U+2020)
 * are left out: those are served by the file the first screen already needs.
 */
export const LATIN_EXT: [number, number][] = [
  [0x100, 0x2ba], [0x2bd, 0x2c5], [0x2c7, 0x2cc], [0x2ce, 0x2d7], [0x2dd, 0x2ff],
  [0x1d00, 0x1dbf], [0x1e00, 0x1e9f], [0x1ef2, 0x1eff],
  [0x20a0, 0x20ab], [0x20ad, 0x20c0], [0x2113, 0x2113], [0x2c60, 0x2c7f], [0xa720, 0xa7ff],
];
/** The characters of `s` that are in LATIN_EXT, in order. */
export const latinExt = (s: string) =>
  [...s].filter((c) => {
    const p = c.codePointAt(0)!;
    return LATIN_EXT.some(([a, b]) => p >= a && p <= b);
  });
