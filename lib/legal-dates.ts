/**
 * The day each legal document last changed, written down once.
 *
 * Each of these was written twice — once in the page's "Last updated" line and
 * once in the sitemap row in lib/public-pages.ts — and neither followed the
 * text. The Terms said July 28 while their own body, which is generated from
 * lib/plan.ts, went on to state a first-pack rule (September 18), new prices
 * (September 23), a wider fair-use clause (September 26) and a yearly plan
 * (October 2). The Privacy Policy said August 25 above a section on the Meta
 * pixel and click identifiers that was rewritten four times in September.
 *
 * The Terms promise notice of a material change. A document dated before a
 * clause it contains is the weak point in a refund dispute or a privacy
 * complaint, and it went stale silently: nobody edits app/terms/page.tsx to
 * change a price, so nobody was ever looking at the date when it became wrong.
 *
 * So the page and the sitemap both read the constant, and
 * tests/legal-dates.test.ts keeps a fingerprint of each document's words beside
 * the date. Change the words — here, or in lib/plan.ts — and that test fails
 * until the date below and the fingerprint are bumped together.
 *
 * `YYYY-MM-DD`, the day of the last change to what the document says. Not the
 * day of a restyle, and not today because today is when somebody looked.
 */
export const TERMS_UPDATED = "2026-10-02";
export const PRIVACY_UPDATED = "2026-09-25";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/**
 * `2026-10-02` as "October 2, 2026", the way both documents have always
 * written it.
 *
 * Read off the digits rather than through `Date`: `new Date("2026-10-02")` is
 * midnight UTC, which `toLocaleDateString` renders as October 1 on any machine
 * west of Greenwich — and both pages are prerendered, so the build machine's
 * zone would be the date a contract says it was last changed.
 *
 * Split, not matched: tests/day-key.test.ts keeps the pattern that reads a
 * stored day in lib/dates.ts alone, and this is a constant written above, not a
 * day read from a row.
 */
export function longDate(iso: string): string {
  const parts = iso.split("-");
  const [year = "", mm = "", dd = ""] = parts;
  const shaped =
    parts.length === 3 &&
    year.length === 4 &&
    mm.length === 2 &&
    dd.length === 2 &&
    parts.every((part) => /^[0-9]+$/.test(part));
  const month = shaped ? MONTHS[Number(mm) - 1] : undefined;
  const day = shaped ? Number(dd) : 0;
  if (!month || day < 1 || day > 31) throw new Error(`not a YYYY-MM-DD date: ${iso}`);
  return `${month} ${day}, ${year}`;
}
