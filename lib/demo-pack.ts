/**
 * A fully-formed, ready-to-study demo pack, in the reader's own language.
 *
 * Activation problem: ~half of signups never create a pack, so they never feel
 * the product. The old "sample" path still sent them to /upload to run (and
 * wait on, and possibly fail) an AI generation. This is the opposite: a
 * complete pack inserted instantly so a brand-new user is flipping real
 * flashcards within a second — the fastest possible path to the "aha", with
 * zero wait, zero API call, zero failure mode. Shape matches what
 * app/api/generate emits and app/pack/[id] renders.
 *
 * It was one English pack for every locale, and onboarding wrote it into
 * the account's real library. So the "aha" of a student who signed up in
 * Sinhala was seven steps of English biology, permanently, as the first thing
 * their library ever held — and this is a product whose audience was reached
 * in Sinhala. A translated interface wrapped around untranslated content is
 * arguably worse than no translation at all: it promises in their language and
 * delivers in someone else's.
 *
 * One file per locale, loaded on demand, because the alternative is every
 * locale's prose in the bundle of a screen that shows exactly one of them.
 */
import { type Locale } from "@/lib/i18n/config";
import type { StudyPack } from "@/lib/pack-shape";
import en from "@/lib/demo-packs/en";

/**
 * Written as literal, statically analysable specifiers so the bundler emits one
 * chunk per locale — see the same note in lib/i18n/index.ts. Collapsing these
 * into `import(`./demo-packs/${locale}`)` makes the bundler include all ten,
 * which is the cost this file exists to avoid.
 */
const LOADERS: Record<Exclude<Locale, "en">, () => Promise<{ default: StudyPack }>> = {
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
 * The demo pack `locale` should read, or the English one if that chunk can't be
 * fetched.
 *
 * Resolving rather than rejecting on a failed load, deliberately, and it is the
 * same call the dictionary loader makes: this is the only button on the last
 * screen of signup, and a pack in the wrong language is a far smaller failure
 * than an account that finishes signup with an empty library and an error.
 */
export async function demoPack(locale: Locale): Promise<StudyPack> {
  const loader = LOADERS[locale as Exclude<Locale, "en">];
  if (!loader) return en;
  try {
    return (await loader()).default;
  } catch {
    return en;
  }
}
