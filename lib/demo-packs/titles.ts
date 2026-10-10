import type { SupabaseClient } from "@supabase/supabase-js";
import { type Locale } from "@/lib/i18n/config";

/**
 * The title each locale's ready-made pack is written under — and the only
 * thing on the row that still says it is the sample once the link that opened
 * it is gone.
 *
 * components/DemoPackOffer inserts the sample as an ordinary `packs` row under
 * the student's own id, with nothing in any column to say whose material it
 * is, and adding one is a migration. It marks the pack on the link instead
 * (`?sample=1`), which is enough for the one visit the button starts. It is not
 * enough for the visits after it, and those were the point: the session
 * summary on the sample hands out a calendar link back to it, and the home
 * screen's "Study anyway" opens it straight into a session for as long as it
 * is the only pack the account holds — both carrying `?study=1` and nothing
 * else. What the row does keep for good is its title, and every one of these
 * says "sample pack" in its own language.
 *
 * Copies of the titles in lib/demo-packs/<locale>.ts rather than a read of
 * them: those files are a whole pack of prose each, fetched on demand for the
 * reason lib/demo-pack.ts gives, and the pack screen needs ten short strings on
 * every open, not ten chunks. tests/sample-pack.test.ts holds the two copies
 * together.
 *
 * A row keeps the title it was inserted with. So a title changed in one of
 * those files — a translator's fix — turns every sample already written under
 * the old one back into the student's own pack as far as this is concerned:
 * keep the old string recognised alongside the new one, in
 * RETIRED_SAMPLE_TITLES below. This table is only what a sample is written
 * under today; "is this row the sample" is asked of ALL_SAMPLE_TITLES.
 */
export const SAMPLE_PACK_TITLES: Record<Locale, string> = {
  en: "Photosynthesis (sample pack)",
  es: "La fotosíntesis (pack de ejemplo)",
  fr: "La photosynthèse (pack d’exemple)",
  pt: "Fotossíntese (pacote de exemplo)",
  de: "Photosynthese (Beispielpaket)",
  hi: "प्रकाश संश्लेषण (नमूना पैक)",
  zh: "光合作用（示例学习包）",
  ja: "光合成（サンプルパック）",
  ko: "광합성 (샘플 팩)",
  si: "ප්‍රභාසංශ්ලේෂණය (නියැදි පැකේජය)",
};

/**
 * Titles a sample was once written under and no longer is. Rows saved under
 * them are still in students' libraries with the title unchanged, and they
 * are still the sample: nothing rewrites a saved row.
 *
 * The Spanish and French samples said "paquete" and "paquet" until the two
 * languages settled on "pack" for the thing everywhere else on the screen
 * (tests/one-noun-for-a-pack.test.ts), which left a new account's one pack
 * named with a word the product had stopped using, under "Mis packs".
 *
 * Add to this list when a title in SAMPLE_PACK_TITLES changes; never remove.
 */
export const RETIRED_SAMPLE_TITLES: readonly string[] = [
  "La fotosíntesis (paquete de ejemplo)",
  "La photosynthèse (paquet d’exemple)",
];

/**
 * Every title that marks a row as the sample: the ten written today and the
 * retired ones. What any "is this the sample" question, here or in a query
 * (lib/open-demo-pack.ts), is asked against.
 */
export const ALL_SAMPLE_TITLES: readonly string[] = [
  ...Object.values(SAMPLE_PACK_TITLES),
  ...RETIRED_SAMPLE_TITLES,
];

const TITLES: ReadonlySet<string> = new Set(ALL_SAMPLE_TITLES);

/**
 * Whether a pack's saved title is one the ready-made pack is written under.
 *
 * Exact, not "contains the word sample": a student's own pack about sampling
 * methods is theirs, and the student's own packs are the ones this must never
 * claim. A sample the student has renamed stops matching and reads as theirs,
 * which was the pack screen's answer for every sample before this existed.
 */
export function isSamplePackTitle(title: string | null | undefined): boolean {
  return typeof title === "string" && TITLES.has(title);
}

/**
 * Whether this student owns a pack besides `besides` that is not the sample —
 * one they made.
 *
 * For the end of a session on the sample, whose way to the paste box said
 * "Create my first study pack" to everybody who studied it. The sample is not
 * only a new account's: it stays in the library beside every pack the student
 * goes on to make, and the calendar link its own summary hands out brings it
 * back weeks later. "First" to somebody with ten packs of their own is the
 * screen not knowing who it is talking to.
 *
 * Nothing the pack screen already reads answers it — its one `packs` read is
 * the row on screen — so this is a read of its own, and the smallest one that
 * does: one column of at most one row. The samples are left out on the server
 * rather than filtered here, because an account can take the sample more than
 * once, and a page of rows that came back holding only samples would have to
 * be read as "don't know". `besides` goes by id as well as by title, for the
 * sample a student renamed and opened from the link that still says so.
 *
 * `null` when the read failed or threw. That is "don't know", and the caller
 * has to say the sentence that is true either way.
 */
export async function ownsPackBesides(
  db: SupabaseClient,
  userId: string,
  besides: number,
): Promise<boolean | null> {
  try {
    const { data, error } = await db
      .from("packs")
      .select("id")
      .eq("user_id", userId)
      .neq("id", besides)
      .notIn("title", [...ALL_SAMPLE_TITLES])
      .limit(1);
    if (error || !data) return null;
    return data.length > 0;
  } catch {
    return null;
  }
}
