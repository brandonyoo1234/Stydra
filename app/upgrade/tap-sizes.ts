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
 * in any of the ten locales. Both links sit on their paragraph's last line, and
 * the lines their padding reaches into are plain text, so they take no tap from
 * anything else. Measured after: the address 180×47, Terms and Privacy 45 tall
 * at their text's own width.
 *
 * Here rather than in page.tsx because a page may only export what Next reads
 * from it. tests/upgrade-link-tap-size.test.ts adds these up.
 */

/** Terms of Service and Privacy Policy, inline in the payment line: 15 + 15 + 15. */
export const TRUST_LINK = "underline underline-offset-4 py-[15px]";

/** The support address that ends the refund line: 15 + 10 + 10, and `.tap`'s 6 each way. */
export const SUPPORT_EMAIL = "relative tap text-xs py-2.5";
