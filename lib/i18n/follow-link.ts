import type { Locale } from "./config";

/**
 * What the provider lends to `followLinkLanguage`: its own storage, chunk
 * loader and state, behind four names so the order below can be run by a test
 * with none of them real.
 */
export type LinkLanguageDoors = {
  /** The reader has opened the picker and chosen. Read live, never cached. */
  picked: () => boolean;
  /** Record that a link asked for `asked` — the newest one asked wins. */
  claim: (asked: Locale) => void;
  /** The language the newest link asked for. */
  latest: () => Locale | null;
  /** Keep `asked` for the next page and the next load. */
  store: (asked: Locale) => void;
  /** Fetch the dictionary; answers with the language actually in memory. */
  adopt: (asked: Locale) => Promise<Locale>;
  /** Turn the page to `locale`. */
  show: (locale: Locale) => void;
};

/**
 * Turn the app to the language a link named, on a navigation that loaded no
 * new document.
 *
 * `?lang=si` was only ever read twice: by the script in the head, and by the
 * provider's mount effect. Both run once per document. The provider sits in
 * the root layout, so a `next/link` press replaces the page underneath it and
 * runs neither — and every button on a locale landing is a `next/link` to
 * `…?lang=si`. A reader with an English phone read the whole of /si in
 * Sinhala, pressed "try it", and got /try?lang=si in English with nothing
 * stored; the signup door did the same, and since signup writes the language
 * on screen into the account, the account was filed English as well.
 *
 * This is the mount path's answer, not the picker's, and the difference is
 * three things it leaves alone. It does not say the reader picked: they
 * followed a link, and the picker's flag would stop the profile sync for
 * someone who never chose anything. It writes nothing to the profile: a link
 * is where somebody else pointed them. And it leaves `?lang=` in the address:
 * a reload of this URL should land where the click did.
 *
 * The order is the picker's, for the picker's reasons. Stored before the
 * chunk, so the language survives a second press made while it downloads.
 * Shown only after it, so the page changes once and never through a frame
 * that is labelled Sinhala and worded English — and shown as what `adopt`
 * came back with, which is English when the chunk never arrived.
 *
 * And a reader who has picked outranks every link from then on. Back, after a
 * pick, to an entry whose address still says `?lang=si` is a navigation like
 * any other, and without the first line below it would undo the choice.
 */
export async function followLinkLanguage(asked: Locale, doors: LinkLanguageDoors): Promise<void> {
  if (doors.picked()) return;
  doors.claim(asked);
  doors.store(asked);
  const got = await doors.adopt(asked);
  // Asked again on this side of the chunk: it is a network round trip, and
  // both a pick and a second link can happen inside it. A slower chunk for an
  // older link must not land on top of a newer one.
  if (doors.picked() || doors.latest() !== asked) return;
  doors.show(got);
}
