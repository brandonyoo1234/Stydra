import { DEFAULT_LOCALE, isLocale, localeFromSearch, type Locale } from "./config";
import { loadDictionary } from "./index";

/**
 * Which dictionary a document can ask for before React has hydrated, or null
 * for none.
 *
 * Nine of the ten dictionaries are code-split, and the provider used to ask
 * for the reader's only from its mount effect: after every first-wave script
 * had arrived and the tree had hydrated. On a slow phone that put the request
 * about five seconds into a cold open, with the splash held for the words the
 * whole time, and an English reader never paid it. app/language-provider.tsx
 * now calls this when its module is evaluated and starts the download then.
 *
 * It decides what the provider's effect decides first, in the same order, and
 * nothing more: a `?lang=` on the address, else what this device stored. A
 * link that names a language is the whole answer even when it names English,
 * so `?lang=en` over a stored `ko` asks for nothing. So does a stored `en`,
 * which is what pressing "English" in the language row leaves behind.
 *
 * It stops short of the effect in one place, on purpose. With nothing on the
 * address and nothing stored the effect goes on to the browser's language;
 * this does not, and neither does it when storage cannot be read. Those
 * readers get their dictionary when they always did. What is asked for early
 * is only ever a language somebody named.
 *
 * It reads and returns. It stores nothing and claims nothing: which language
 * the page says it is in is still settled by the effect, from what arrived.
 *
 * `readStored` is a function so that a browser whose storage throws is this
 * function's to survive, not each caller's.
 */
export function dictionaryToRequestEarly(
  search: string | null | undefined,
  readStored: () => string | null,
): Locale | null {
  let named: Locale | null = localeFromSearch(search);
  if (!named) {
    try {
      const stored = readStored();
      if (isLocale(stored)) named = stored;
    } catch {
      return null;
    }
  }
  return named && named !== DEFAULT_LOCALE ? named : null;
}

/**
 * Start that dictionary's download and return which one, without waiting.
 *
 * This is the raw loader used outside `adoptLocale`, and it is safe here for
 * the one reason it is unsafe anywhere a language is being claimed: nothing
 * reads the answer. `loadDictionary` never rejects and keeps one download per
 * language, so the provider's `adoptLocale` joins this request, or finds the
 * words in memory, or finds the failure recorded.
 */
export function requestDictionaryEarly(
  search: string | null | undefined,
  readStored: () => string | null,
): Locale | null {
  const early = dictionaryToRequestEarly(search, readStored);
  if (early) void loadDictionary(early);
  return early;
}
