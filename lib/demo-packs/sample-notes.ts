import { type Locale } from "@/lib/i18n/config";

/**
 * The notes "Use sample notes" pastes into /try's box, in the visitor's own
 * language.
 *
 * The button pasted four English paragraphs about photosynthesis and then ran
 * the canned pack for the current locale, so a Hindi visitor watched English
 * notes turn into Hindi flashcards. The demo's entire claim is that the product
 * read the text in front of you; that screen could not survive being read.
 * Every pack file now carries a translation of those same paragraphs next to
 * the cards that are written out of them.
 *
 * English is the one locale with no entry here. Its copy is the `SAMPLE`
 * constant in app/try/page.tsx, which tests/demo-limits.test.ts reads out of
 * the source to check it clears the length floor, and a second copy in this
 * directory would be a second thing to keep in step. `null` means "paste that
 * one" — the same answer for a locale nobody has translated yet and for a chunk
 * the network dropped, on the reasoning lib/demo-pack.ts spells out: notes in
 * the wrong language are a far smaller failure than a button that does nothing.
 *
 * Nothing is imported at module scope, unlike lib/demo-pack.ts: this file is
 * reached on first paint by the page that owns the button, and a static import
 * of a pack would put a locale's prose in that page's bundle.
 */
/**
 * The English sample notes — the text every file in this directory is a
 * translation of, and the only one written out here rather than fetched.
 *
 * `sampleNotes("en")` still answers `null`, because its callers read `null` as
 * "paste the English one" and a locale whose chunk the network dropped has to
 * reach the same answer. This is that one, named so a second page can paste it
 * without keeping its own copy: app/try/page.tsx offers it as a button and
 * components/ExamplePack.tsx prints it beside the pack it produced.
 *
 * tests/demo-limits.test.ts reads it out of this file to check it clears the
 * demo's own minimum length — the sample tripping the "that's too short" hint
 * would be the worst first impression the product can make.
 */
export const EN_SAMPLE_NOTES = `Photosynthesis converts light energy into chemical energy stored in glucose. It happens in two linked stages inside the chloroplast.

The light-dependent reactions occur in the thylakoid membranes. Chlorophyll absorbs photons, which excite electrons and drive them along the electron transport chain. Water is split (photolysis), releasing oxygen as a by-product and replacing the lost electrons. The energy carried by those electrons pumps protons into the thylakoid space, creating a gradient. As protons flow back out through ATP synthase, ATP is made. This is chemiosmosis. NADP+ is reduced to NADPH.

The Calvin cycle takes place in the stroma and does not need light directly. The enzyme RuBisCO fixes carbon dioxide onto a five-carbon sugar, RuBP. The resulting molecules are reduced using the ATP and NADPH from the light reactions to form G3P, some of which becomes glucose while the rest regenerates RuBP so the cycle can continue.

Three factors can each become the limiting factor: light intensity, carbon dioxide concentration, and temperature. Whichever is in shortest supply caps the overall rate, and increasing the others will not help until the limiting factor is addressed.`;

const LOADERS: Record<Exclude<Locale, "en">, () => Promise<{ sampleNotes: string }>> = {
  es: () => import("@/lib/demo-packs/es"),
  fr: () => import("@/lib/demo-packs/fr"),
  pt: () => import("@/lib/demo-packs/pt"),
  de: () => import("@/lib/demo-packs/de"),
  hi: () => import("@/lib/demo-packs/hi"),
  zh: () => import("@/lib/demo-packs/zh"),
  ja: () => import("@/lib/demo-packs/ja"),
  ko: () => import("@/lib/demo-packs/ko"),
  si: () => import("@/lib/demo-packs/si"),
};

/**
 * This locale's sample notes, or `null` when English is the honest answer.
 *
 * The chunk it fetches is the one holding that locale's pack, which is what the
 * reveal that follows reads its cards from — so the press costs one fetch, not
 * two.
 */
export async function sampleNotes(locale: Locale): Promise<string | null> {
  const loader = LOADERS[locale as Exclude<Locale, "en">];
  if (!loader) return null;
  try {
    return (await loader()).sampleNotes;
  } catch {
    return null;
  }
}
