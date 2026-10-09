import Link from "next/link";
import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, bcp47, localeHomePath, type Locale } from "@/lib/i18n/config";
import { LocaleChoiceLink } from "@/components/LocaleChoiceLink";

/** The row's tap target, on the one class string both kinds of link carry. */
const LINK_CLASS = "inline-flex min-h-11 min-w-11 items-center hover:underline";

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
 *
 * **English is the one link whose URL does not carry its language.** `/ko` is
 * Korean for everybody; `/` is whatever the reader has stored or the browser
 * says, so on a translated landing "English" led a Korean reader to `/` in
 * Korean. That entry is a LocaleChoiceLink: the same anchor in the served
 * HTML, which in the browser of a reader of another language becomes
 * `/?lang=en`, the way that page's own buttons name theirs, loaded as a
 * document so the root is never drawn in the old language. It is the only
 * client child here and `/` never renders it, since `/` leaves its own
 * language out.
 *
 * `prefetch={false}` on every one. A `<Link>` left at its default fetches its
 * route the moment it scrolls into view, and these nine are whole landing
 * pages in languages the reader has, by being here, not chosen: on a local
 * build, reading `/` to its end on a 390 px phone sent 36 `?_rsc=` requests
 * for /es … /si, about 400 KB decoded on phone data, for pages almost nobody
 * taps. In the App Router `false` means never — not in the viewport and not
 * on hover (node_modules/next/dist/docs, components/link.md) — and a tap is
 * still a client-side navigation, only one that fetches when asked.
 *
 * One list for all ten landings: `/` and the nine translated pages render
 * this component, so the tap target, the attributes and the prefetch rule
 * cannot drift apart between them. `color` is the translated pages' accent.
 */
export function LocaleLinks({
  current,
  label,
  className,
  color,
}: {
  current: Locale;
  label: string;
  className?: string;
  /** The links' colour, where the page wants one other than the footer's own. */
  color?: string;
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
            {l === DEFAULT_LOCALE ? (
              <LocaleChoiceLink
                locale={l}
                href={localeHomePath(l)}
                hrefLang={bcp47(l)}
                lang={bcp47(l)}
                style={color ? { color } : undefined}
                className={LINK_CLASS}
              >
                {LOCALE_NAMES[l]}
              </LocaleChoiceLink>
            ) : (
              <Link
                href={localeHomePath(l)}
                hrefLang={bcp47(l)}
                lang={bcp47(l)}
                prefetch={false}
                style={color ? { color } : undefined}
                className={LINK_CLASS}
              >
                {LOCALE_NAMES[l]}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
