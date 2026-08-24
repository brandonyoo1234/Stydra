import type { ReactNode, SVGProps } from "react";

/**
 * The icon set.
 *
 * Every one of these replaced an emoji. Emoji were the whole icon system here —
 * the bottom nav, the section headings, the empty states, the theme pill — and
 * an emoji is not a UI element. It is drawn by the reader's operating system,
 * so it never takes `currentColor`, never matches the type around it, never
 * takes a stroke weight, and looks like a different product on a Pixel than on
 * an iPhone. A control whose mark is a picture from somewhere else is a control
 * the design does not own.
 *
 * The construction is deliberately not the round-cap, round-join line style
 * every icon library ships: `square` caps and `miter` joins on a 24 grid, built
 * from 90 and 45 degree runs and true circles. Drafted, not friendly. It is the
 * same geometry as the logo mark, and it is the reason a screenshot of this app
 * does not look like a screenshot of every other app.
 *
 * `currentColor` is the whole contract with the themes: an icon is the colour
 * of the text it sits in, in all five, with no per-theme table to drift.
 */
const PATHS: Record<string, ReactNode> = {
  // ---- navigation ----------------------------------------------------------
  home: <><path d="M3 11 12 3l9 8" /><path d="M5.5 9.5V21h13V9.5" /></>,
  bolt: <path d="M13 2 4 14h6.5l-1 8L20 10h-6.5z" />,
  spark: <path d="M12 2.5 14 10l7.5 2-7.5 2-2 7.5-2-7.5L2.5 12 10 10z" />,
  quiz: <><circle cx="12" cy="12" r="9" /><path d="M9.2 9.4a2.9 2.9 0 1 1 3.6 2.8v1.6" /><circle cx="12" cy="16.8" r="0.9" fill="currentColor" stroke="none" /></>,
  mic: <><path d="M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z" /><path d="M5 11v1a7 7 0 0 0 14 0v-1" /><path d="M12 19v3" /></>,

  // ---- study surfaces ------------------------------------------------------
  book: <><path d="M3 5h6l3 2 3-2h6v13h-6l-3 2-3-2H3z" /><path d="M12 7v13" /></>,
  cards: <><path d="M4 16V4h12" /><rect x="7.5" y="7.5" width="13" height="12.5" /></>,
  key: <><circle cx="16" cy="8" r="3.5" /><path d="M13.4 10.6 4 20v0" /><path d="M6.6 17.4 8.8 19.6" /><path d="M9.2 14.8 11.4 17" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 6.8V12l3.6 2.2" /></>,
  pencil: <><path d="M4 20h4L20 8l-4-4L4 16z" /><path d="M14.5 5.5 18.5 9.5" /></>,
  doc: <><path d="M6 3h8.5L19 7.5V21H6z" /><path d="M14 3v5h5" /></>,
  image: <><rect x="3" y="5" width="18" height="14" /><path d="M3 16.5 8.5 11l4 4 3-3 5.5 5.5" /><circle cx="8.2" cy="9.2" r="1.3" fill="currentColor" stroke="none" /></>,
  camera: <><path d="M3 7h4.5L9.5 4h5l2 3H21v13H3z" /><circle cx="12" cy="13" r="4" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="M15.4 15.4 21 21" /></>,
  chat: <path d="M4 4h16v12H10l-6 5z" />,
  bulb: <><path d="M12 3a6 6 0 0 0-3.5 10.9V17h7v-3.1A6 6 0 0 0 12 3z" /><path d="M9.5 20h5" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /></>,
  brain: <><circle cx="8" cy="7.5" r="3" /><circle cx="16.5" cy="10" r="2.5" /><circle cx="10" cy="17" r="2.5" /><path d="M10.6 9 14 9.6" /><path d="M9.2 10.4 9.8 14.6" /><path d="M15.4 12.2 11.6 15.4" /></>,

  // ---- state ---------------------------------------------------------------
  check: <path d="M4.5 12.5 9.5 17.5 19.5 7" />,
  x: <><path d="M6 6 18 18" /><path d="M18 6 6 18" /></>,
  warn: <><path d="M12 3.5 21.5 20.5H2.5z" /><path d="M12 10v4.5" /><circle cx="12" cy="17.6" r="0.9" fill="currentColor" stroke="none" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5" /><circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  unlock: <><rect x="4" y="10" width="16" height="11" /><path d="M8 10V7a4 4 0 0 1 7.4-2.1" /></>,
  burst: <><path d="M12 2.5v4.5" /><path d="M12 17v4.5" /><path d="M2.5 12H7" /><path d="M17 12h4.5" /><path d="M5.3 5.3 8.5 8.5" /><path d="M15.5 15.5l3.2 3.2" /><path d="M18.7 5.3 15.5 8.5" /><path d="M8.5 15.5 5.3 18.7" /></>,
  offline: <><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" /><path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6" /><path d="M15.8 8.2a5.4 5.4 0 0 1 0 7.6" /><path d="M5.4 5.4a9.4 9.4 0 0 0 0 13.2" /><path d="M18.6 5.4a9.4 9.4 0 0 1 0 13.2" /></>,

  // ---- people and progress -------------------------------------------------
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20.5v-1.5a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1.5" /><path d="M16.2 5.2a3.5 3.5 0 0 1 0 5.6" /><path d="M17.4 14h.6a4 4 0 0 1 4 4v2.5" /></>,
  cap: <><path d="M2 9 12 4l10 5-10 5z" /><path d="M6.5 11.4V17c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-5.6" /><path d="M21 9.5v5.5" /></>,
  flame: <><path d="M12 2.5 6.4 10.5a6.6 6.6 0 1 0 11.2 0z" /><path d="M12 13.5 9.9 16.6a2.6 2.6 0 1 0 4.2 0z" /></>,
  trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 5.5H4v1.5a3.5 3.5 0 0 0 3.5 3.5" /><path d="M17 5.5h3v1.5a3.5 3.5 0 0 1-3.5 3.5" /><path d="M12 14v3.5" /><path d="M9 21v-3.5h6V21" /><path d="M7.5 21h9" /></>,
  barbell: <><path d="M4 9v6" /><path d="M7.5 6.5v11" /><path d="M16.5 6.5v11" /><path d="M20 9v6" /><path d="M7.5 12h9" /></>,
  crown: <><path d="M3 8.5 7.5 12.5 12 4.5 16.5 12.5 21 8.5V19.5H3z" /><path d="M3 19.5h18" /></>,
  medal: <><circle cx="12" cy="15" r="6" /><path d="M8.5 9.6 6 2.5h12L15.5 9.6" /><path d="M12 12.5v5" /><path d="M9.8 14.2 12 12.5l2.2 1.7" /></>,
  seedling: <><path d="M12 21v-7.5" /><path d="M12 14c0-3.6-2.8-5.5-6.5-5.5 0 3.6 2.8 5.5 6.5 5.5z" /><path d="M12 12.5c0-3.2 2.4-4.8 5.8-4.8 0 3.2-2.4 4.8-5.8 4.8z" /></>,

  // ---- media ---------------------------------------------------------------
  volume: <><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16.5 9.4a3.7 3.7 0 0 1 0 5.2" /><path d="M19 6.6a7.6 7.6 0 0 1 0 10.8" /></>,
  headphones: <><path d="M4 15.5V12a8 8 0 0 1 16 0v3.5" /><rect x="2" y="14" width="4.5" height="7" /><rect x="17.5" y="14" width="4.5" height="7" /></>,
  link: <><path d="M10.5 13.5a4.2 4.2 0 0 0 5.9 0l2.8-2.8a4.2 4.2 0 0 0-5.9-5.9l-1.4 1.4" /><path d="M13.5 10.5a4.2 4.2 0 0 0-5.9 0l-2.8 2.8a4.2 4.2 0 0 0 5.9 5.9l1.4-1.4" /></>,

  checklist: <><path d="M3.5 6.5 5.4 8.4 8.8 5" /><path d="M3.5 15.5 5.4 17.4 8.8 14" /><path d="M12 7h8.5" /><path d="M12 16h8.5" /></>,
  minus: <path d="M5 12h14" />,
  shield: <><path d="M12 2.8 20.5 5.9v6.3c0 4.9-3.7 7.6-8.5 8.9-4.8-1.3-8.5-4-8.5-8.9V5.9z" /><path d="M8.3 11.9 11 14.6l4.8-5.3" /></>,
  gear: <><circle cx="12" cy="12" r="3.3" /><path d="M12 2v3.2" /><path d="M12 18.8V22" /><path d="M2 12h3.2" /><path d="M18.8 12H22" /><path d="M4.9 4.9 7.2 7.2" /><path d="M16.8 16.8 19.1 19.1" /><path d="M19.1 4.9 16.8 7.2" /><path d="M7.2 16.8 4.9 19.1" /></>,
  flask: <><path d="M9 2.8h6" /><path d="M10 2.8v6.7L4.6 19.2A2 2 0 0 0 6.4 22.2h11.2a2 2 0 0 0 1.8-3L14 9.5V2.8" /><path d="M7.2 15h9.6" /></>,
  map: <><path d="M9 3.5 3 6.2v14.3L9 17.8l6 2.7 6-2.7V3.5L15 6.2z" /><path d="M9 3.5v14.3" /><path d="M15 6.2v14.3" /></>,
  filePdf: <><path d="M6 3h8.5L19 7.5V21H6z" /><path d="M14 3v5h5" /><path d="M8.8 14.2h6.4" /><path d="M8.8 17.4h4" /></>,
  youtube: <><rect x="2.5" y="5.5" width="19" height="13" rx="3.5" /><path d="M10 9.4 15.6 12 10 14.6z" /></>,
  // ---- controls ------------------------------------------------------------
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  arrowRight: <><path d="M4 12h15" /><path d="M13 6l6 6-6 6" /></>,
  arrowLeft: <><path d="M20 12H5" /><path d="M11 6l-6 6 6 6" /></>,
  chevronDown: <path d="M5 9l7 7 7-7" />,
  trash: <><path d="M4 7h16" /><path d="M6.5 7V4h11v3" /><path d="M6 7l1 14h10l1-14" /></>,
  share: <><circle cx="18" cy="6" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.7 10.6 15.3 7.4" /><path d="M8.7 13.4 15.3 16.6" /></>,
  download: <><path d="M12 3v12" /><path d="M7 10.5l5 5 5-5" /><path d="M4 20h16" /></>,
  star: <path d="M12 3 14.6 9.2 21 9.7l-4.9 4.3 1.5 6.3L12 17l-5.6 3.3 1.5-6.3L3 9.7l6.4-.5z" />,
  refresh: <><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 3v4.5h-4.5" /></>,
};

export type IconName = keyof typeof PATHS;

/** Every name the set answers to. The test uses this; so can a picker. */
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

type Props = Omit<SVGProps<SVGSVGElement>, "name"> & {
  name: IconName;
  size?: number;
  /**
   * A name for the icon. Supplying one makes it an image with an accessible
   * name; leaving it off makes it `aria-hidden`, which is what an icon sitting
   * beside its own label should be. Decorative by default is the safe default:
   * a mark that repeats the text next to it is noise in a screen reader.
   */
  label?: string;
  /** Line weight on the 24 grid. Heavier reads better at display sizes. */
  weight?: number;
};

export function Icon({ name, size = 20, label, weight = 1.75, className, ...rest }: Props) {
  return (
    <svg
      width={size}
      height={size}
      // An <svg> is `display: inline` by default, which drops it on the
      // baseline: beside a line of text the mark sits low and the row it is in
      // grows by the descender it does not have. `inline-block` with an optical
      // baseline shift puts it where a capital letter would be, and `shrink-0`
      // keeps it square when it lands in a flex row that has to give way.
      className={`inline-block shrink-0 align-[-0.15em]${className ? ` ${className}` : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="square"
      strokeLinejoin="miter"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
