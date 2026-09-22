/**
 * The address a buyer is told to write to, in one place.
 *
 * It used to be a string constant in components/CopyEmail.tsx, which was
 * accurate while /terms and /privacy were the only two pages that printed it.
 * They are not: it is now under the price on all ten landing pages, on
 * /upgrade, in seven paragraphs of the privacy notice and on the three
 * comparison pages — fourteen indexable public surfaces, three of which had
 * the address typed out again as their own literal. A support address that
 * lives in four files is one that gets changed in three.
 *
 * So it is read from the environment, with today's constant as the fallback.
 * Nothing changes until `NEXT_PUBLIC_SUPPORT_EMAIL` is set — the value below
 * is exactly what every one of those surfaces prints today — and when the
 * owner does set it, all fourteen move together.
 *
 * Read as a whole `process.env.NEXT_PUBLIC_…` expression on purpose: that
 * literal form is what Next.js substitutes at build time, and a destructured
 * or computed read is not replaced at all in a client bundle. The same note is
 * on lib/pixel-boot.ts and lib/checkout.ts for the same reason.
 *
 * The shape check is not validation for its own sake. This string is
 * interpolated into the pasted HTML of app/privacy/page.tsx, which reaches the
 * page through `dangerouslySetInnerHTML`; an address carrying a `<` would be
 * markup by the time a reader saw it. A value that is not an address is
 * therefore not used, and the page prints the address it printed yesterday
 * rather than a broken one.
 */
const CONFIGURED = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim();

/** What every one of those surfaces prints today, and prints still if nothing is set. */
const FALLBACK = "brandonyoo3147@gmail.com";

/** One local part, one domain with a dot in it, and nothing that could be markup. */
const SHAPE = /^[^\s<>&"'@]+@[^\s<>&"'@]+\.[^\s<>&"'@]+$/;

export const SUPPORT_EMAIL = SHAPE.test(CONFIGURED) ? CONFIGURED : FALLBACK;

/** The same address as an `href`. Built here so no caller spells the scheme. */
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;
