/**
 * Marks on the words of a prerendered page, so the reader's language can be
 * written into them before the JavaScript arrives.
 *
 * /auth is prerendered once, in English. A Sinhala reader on Slow 4G saw that
 * English from first paint, about 2 s, until hydration and their dictionary
 * finished, about 11 s. Nine seconds of "Email" on the form an advert sent them
 * to fill in. The script in ./first-paint-script.ts runs right after the form
 * in the HTML and rewrites every element marked here from a table of the
 * reader's strings. So the first paint is already in their language.
 *
 * Client-safe on purpose: app/auth/page.tsx imports this, and it holds no
 * dictionary. The table and the script are built on the server, in
 * app/auth/layout.tsx.
 *
 * Every mark carries `suppressHydrationWarning`. Hydration runs in English,
 * because the provider starts in English, so it finds the reader's words
 * where it expects "Email". The flag tells React to keep the DOM's text and
 * attributes rather than report a mismatch. React does not patch them during
 * hydration. When the provider switches to the reader's language, React
 * writes the same words again. It covers the element's own text and
 * attributes only, which is why each word gets its own mark.
 */

/** The element's text is this key's string. */
export const FP_TEXT_ATTR = "data-fp";
/** The element's placeholder is this key's string. */
export const FP_PLACEHOLDER_ATTR = "data-fp-ph";
/**
 * The element's `<span>` children are this key's string, split around its
 * `{placeholders}`. It is for a sentence with links in it.
 */
export const FP_SPLIT_ATTR = "data-fp-split";

type Mark = { suppressHydrationWarning: true } & Record<string, string | true>;

/** Spread onto an element whose only child is `t(key)`. */
export function fpText(key: string): Mark {
  return { [FP_TEXT_ATTR]: key, suppressHydrationWarning: true };
}

/** Spread onto an input whose placeholder is `t(key)`. */
export function fpPlaceholder(key: string): Mark {
  return { [FP_PLACEHOLDER_ATTR]: key, suppressHydrationWarning: true };
}

/**
 * Spread onto the element holding `t(key)` split around its placeholders.
 * Each text part goes in a `<span>` that is spread with `fpPart()`.
 */
export function fpSplit(key: string): Record<string, string> {
  return { [FP_SPLIT_ATTR]: key };
}

/** Spread onto each `<span>` text part inside an `fpSplit` element. */
export function fpPart(): { suppressHydrationWarning: true } {
  return { suppressHydrationWarning: true };
}

/**
 * How `fpSplit` sentences are cut, by the script. The page writes the same
 * regex inline, because tests/i18n-vars.test.ts and tests/plan-quota.test.ts
 * read which holes a screen fills from its `.split(/…/)` literal;
 * tests/auth-first-paint.test.ts fails if the two differ.
 */
export const FP_SPLIT_PATTERN = /(\{terms\}|\{privacy\})/;
