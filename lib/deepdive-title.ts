/**
 * The heading a deep dive is filed under when the model wrote the article and
 * no title for it.
 *
 * /api/deepdive asks for `{"title": …, "content": …}` and gets prose back often
 * enough that lib/deepdive-answer.ts keeps a whole branch for it — "models do
 * sometimes write the piece and skip the envelope, and that piece is the
 * article the student paid for". That branch needs a title from somewhere, and
 * the route handed it `` `Deep dive: ${title}` ``: an English literal, on a
 * route whose very next line tells the model to write every sentence in Sinhala.
 *
 * What made that worse than an untranslated label is where it goes. The title
 * is not drawn and forgotten — the browser writes it into the `deepdives`
 * table, and it is what the saved-dives shelf and the article's own `<h2>` read
 * from then on. A stored sentence is frozen in the language it was raised in,
 * so raising it in English froze it there: a Sinhala article, under an English
 * heading, on a Sinhala screen, for as long as the account keeps the article,
 * with the month's Pro count already spent on it. Changing the interface
 * language afterwards cannot reach it, because by then it is a `string` in a
 * column and nothing can tell it was ever a sentence anyone chose.
 *
 * So it is raised in the language the article was asked for, out of the same
 * dictionaries every other sentence in the product comes from — the shape
 * lib/reminders.ts already uses for the one message that leaves the app, and
 * the shape tests/unsub-language.test.ts exists to hold onto.
 *
 * Its own module rather than a couple of lines in the route because a route
 * handler cannot be called from a test without standing up a request, an auth
 * header and a model, and the model call is the one thing this repo must never
 * make for a test.
 */
import { loadDictionary, translate } from "@/lib/i18n";
import { coerceLocale } from "@/lib/i18n/content-language";

/**
 * `<the words for a deep dive>: <the pack's title>`, in the reader's language.
 *
 * @param language the request body's `language`, untrusted — an absent, unknown
 *   or hostile value resolves to English, which is the same default the prompt
 *   instruction beside it takes.
 * @param packTitle the subject the article is about, already capped by
 *   `coerceTitle`. It is the student's own text and is carried through
 *   verbatim; only the words around it are ours to choose.
 *
 * A pack with no usable title falls back to the bare noun rather than to the
 * template, because the template's separator is a promise that something
 * follows it — "Deep dive: " with nothing after it is a heading that stops
 * mid-sentence, saved under exactly that name.
 */
export async function deepDiveFallbackTitle(
  language: unknown,
  packTitle: string,
): Promise<string> {
  const locale = coerceLocale(language);
  // Awaited, not fired off: `translate` answers out of whatever is in memory
  // and falls back to English per key, so skipping this is not a slower title,
  // it is an English one — silently, and only ever in production, where the
  // process that serves the request has never loaded that chunk.
  await loadDictionary(locale);
  // Named the way every sentence on a screen is named, rather than by calling
  // `translate` outright: tests/i18n-vars.test.ts reads `t("key", { … })` call
  // sites to check that whatever fills a sentence's holes is handed over on the
  // line that names it, and a sentence spelled out anywhere that scan cannot
  // read is a sentence that can start printing `{title}` at a student without
  // failing anything.
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const subject = packTitle.trim();
  return subject ? t("deepdive.fallbackTitle", { title: subject }) : t("deepdive.title");
}
