/**
 * The month a rival was last checked, as a comparison page says it.
 *
 * `checked` in lib/comparison.ts is the one date a claim about a competitor
 * has. /vs/turbolearn said "July 2026" in three places by hand while the
 * matrix it reads its parity list from said 2026-08-31, so the page whose
 * whole job is being credible about a competitor was dated two months before
 * its own facts. A page that prints this cannot drift from the matrix.
 *
 * UTC on both sides: `checked` is a calendar date, and a build machine west
 * of Greenwich would otherwise print the month before for a date on the 1st.
 */
export function checkedMonth(checked: string): string {
  const date = new Date(`${checked}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`comparison: "${checked}" is not a YYYY-MM-DD date`);
  }
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
