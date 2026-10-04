import Link from "next/link";
import { LOCALES, LOCALE_NAMES, bcp47, localeHomePath, type Locale } from "@/lib/i18n/config";

/**
 * A plain row of links to the translated landing pages, for a crawler and for
 * a reader who would rather read the page in their own language.
 *
 * The language selector cannot do this job: its options are buttons, rendered
 * only while it is open, so the served HTML names no URL. Before this, `/` —
 * the page holding nearly all of the site's link equity — linked to none of
 * /es … /si; only the nine locale pages linked to each other.
 *
 * Every href is a fixed URL, so the row is the same whatever the reader chose
 * and the server render never disagrees with the client's. `current` is the
 * page this row sits on (`/` is English's landing), which is left out rather
 * than linked to itself. `hrefLang` and `lang` because these are exactly the
 * links those attributes are for; no `rel`, being followed is the point.
 *
 * No hooks, so it renders on either side. The names are each in their own
 * script, and that costs no font on an English page: the web fonts for
 * Sinhala and Devanagari are named only under those readers' data-lang
 * (globals.css), and CJK comes from the device.
 */
export function LocaleLinks({
  current,
  label,
  className,
}: {
  current: Locale;
  label: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={className}>
      <p className="label">{label}</p>
      {/* min-h-11 min-w-11: the footer's 44 px tap target. A wrapped row of
          short names on a phone is aimed at by thumb, and the column gap is
          what keeps two neighbours from overlapping. */}
      <ul className="mt-3 flex flex-wrap gap-x-5 text-sm">
        {LOCALES.filter((l) => l !== current).map((l) => (
          <li key={l}>
            <Link
              href={localeHomePath(l)}
              hrefLang={bcp47(l)}
              lang={bcp47(l)}
              className="inline-flex min-h-11 min-w-11 items-center hover:underline"
            >
              {LOCALE_NAMES[l]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
