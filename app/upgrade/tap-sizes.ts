/**
 * The classes that make /upgrade's small links 44px tall to a thumb.
 *
 * Under each buy button sit three links in 12px type: the support address in
 * the refund line, and Terms of Service and Privacy Policy in the payment line.
 * Measured at 390 and 320 wide on a production build, a tap landed on 27px of
 * the address (`.tap`'s 12px on a 15px line) and on 15px of Terms and Privacy
 * (the bare text: those two had no region at all). 44 is what both phone
 * platforms ask for.
 *
 * Vertical padding on an inline element grows the box a tap lands on and moves
 * nothing: it does not open the line, so not a word of either paragraph shifts
 * in any of the ten locales. It does reach into the lines above and below, and
 * a padded box is hit on top of whatever inline content came before it. The
 * address ends its paragraph and the line over it is plain text. Terms and
 * Privacy are not so lucky: where the sentence wraps between them (German and
 * French at 320) Privacy's padding lies over Terms' words, and it took up to
 * 70% of the taps aimed at them. So their words sit in TRUST_TEXT, a layer
 * above every padding: each link's words answer for that link wherever the
 * lines break, and the padding answers only between them. Measured after: the
 * address 180×47, Terms and Privacy 45 tall at their text's own width.
 *
 * Here rather than in page.tsx because a page may only export what Next reads
 * from it. tests/upgrade-link-tap-size.test.ts adds these up.
 */

/** Terms of Service and Privacy Policy, inline in the payment line: 15 + 15 + 15. */
export const TRUST_LINK = "underline underline-offset-4 py-[15px]";

/**
 * Their words, inside the link: positioned with a z-index, so a stacking layer
 * painted — and hit-tested — over every link's padding, which is plain inline
 * content, and over the address's positioned `.tap` region, which has none.
 * Positioned on the words only: the same on the padded link would lift its
 * padding with it, and the later link would take the earlier one's words again.
 */
export const TRUST_TEXT = "relative z-[1]";

/** The support address that ends the refund line: 15 + 10 + 10, and `.tap`'s 6 each way. */
export const SUPPORT_EMAIL = "relative tap text-xs py-2.5";
