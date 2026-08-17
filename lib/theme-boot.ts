import { THEMES, type ThemeName } from "@/lib/themes";

/**
 * Everything that has to agree about the theme before React exists.
 *
 * Three things carry the theme outside the stylesheet: the `data-theme`
 * attribute the CSS variables hang off, the favicon in the tab, and the
 * `theme-color` meta that paints the Android address bar and an installed
 * PWA's status bar. All three have to be right on the *first* paint, so they
 * are settled by a script in the head — and all three then have to keep being
 * right when a student picks a different theme, which is app/theme-provider.
 *
 * The two used to be written twice: a minified template literal in
 * app/layout.tsx and a component next to it, each with its own copy of the
 * storage key, the attribute name, the element ids and the cache tag on the
 * icon URL. The literal was already the odd one out — the language and
 * auth-hint scripts beside it are both built from modules with tests. This is
 * that treatment for the third one.
 */

export const THEME_STORAGE_KEY = "stydra-theme";
export const THEME_ATTR = "data-theme";
export const FAVICON_ID = "app-favicon";
export const THEME_COLOR_ID = "app-theme-color";
export const DEFAULT_THEME: ThemeName = "forest";

/**
 * The tab icon for a theme.
 *
 * Tagged with the theme rather than the clock: each theme already has its own
 * file, so the URL only has to change when the theme does. A timestamp meant
 * every page load asked for a URL nothing had ever seen — a fresh download
 * each time and, behind the service worker, another cached copy of the same
 * PNG. See public/sw.js, which caches these by URL.
 */
export function faviconHref(theme: ThemeName): string {
  return `/${THEMES[theme].icon}?v=${theme}`;
}

/**
 * The script that settles the theme before React hydrates.
 *
 * It *creates* the icon link and the theme-color meta rather than editing ones
 * the layout rendered, and that is the whole point rather than a detail.
 * React 19 hoists `<link>` and `<meta>` written in a layout's head, and it
 * matches them on hydration by their attributes. A script that has already
 * changed `href` or `content` leaves nothing for React to match, so React
 * inserts its own copy — and its copy holds the value the server rendered,
 * which can only be a hardcoded default. A production build with `ocean`
 * saved ended up with two elements sharing `app-favicon` (one ocean, one
 * forest), two `theme-color` metas naming two different colours, and the
 * forest one last in both cases. It looked right to everyone who had never
 * changed the theme, which included every test.
 *
 * Nothing renders these tags now, so there is nothing to duplicate. The cost
 * is that a client with no JavaScript gets no themed icon — it falls back to
 * app/favicon.ico, which is the same mark in the default theme.
 *
 * Written in ES5 by hand: this ships as source into every HTML response and
 * nothing transpiles or minifies it. The theme table is emitted as a literal
 * because no module has loaded yet, and it is derived from THEMES rather than
 * retyped, so a new theme cannot be missing from it.
 */
export function preHydrationThemeScript(): string {
  // [name, icon file, chrome colour] per theme. One array rather than a map
  // keyed by name: a lookup by `T[stored]` would answer for "constructor" and
  // every other thing on Object.prototype.
  const table = Object.entries(THEMES).map(([name, t]) => [name, t.icon, t.bg]);
  const fallback = table.findIndex(([name]) => name === DEFAULT_THEME);
  return [
    "try{",
    `var T=${JSON.stringify(table)},K=${JSON.stringify(THEME_STORAGE_KEY)},g=${fallback};`,
    // Its own try: a storage read throws in some privacy modes, and taking the
    // whole script with it would cost the attribute and both tags — a themed
    // student would get the default theme's chrome for no reason but a
    // blocked read.
    "try{var s=localStorage.getItem(K);",
    "for(var i=0;i<T.length;i++){if(T[i][0]===s){g=i;break;}}",
    "}catch(e){}",
    "var c=T[g];",
    `document.documentElement.setAttribute(${JSON.stringify(THEME_ATTR)},c[0]);`,
    "var l=document.createElement('link');",
    `l.id=${JSON.stringify(FAVICON_ID)};l.rel='icon';l.type='image/png';`,
    // Kept in step with faviconHref above by tests/theme-boot.test.ts.
    "l.href='/'+c[1]+'?v='+c[0];",
    "document.head.appendChild(l);",
    "var m=document.createElement('meta');",
    `m.id=${JSON.stringify(THEME_COLOR_ID)};m.name='theme-color';m.content=c[2];`,
    "document.head.appendChild(m);",
    "}catch(e){}",
  ].join("");
}

/**
 * The theme a stored value names, or null when it names none.
 *
 * The provider reads the same key a moment after the script above does, and
 * the two have to reach the same answer — a page painted by one reading and a
 * picker labelled by the other is a screen disagreeing with itself.
 *
 * So this matches the whole name against the list of names, exactly as the
 * script does, and for the same reason: `THEMES[stored]` answers for
 * "constructor", "__proto__", "toString" and "valueOf", so a lookup would
 * accept four strings that name no theme and hand one of them back as one.
 * app/theme-provider.tsx did that lookup, and would then have put an attribute
 * on the document that no stylesheet has a rule for, over a page the script
 * had already got right.
 *
 * `null` is not the default theme. It means nobody has chosen, which is what
 * the provider needs in order to leave the script's work alone — and, being a
 * fact rather than a guess, it is enough to let the picker start speaking.
 */
export function storedTheme(raw: string | null): ThemeName | null {
  const names = Object.keys(THEMES) as ThemeName[];
  return names.find((name) => name === raw) ?? null;
}
