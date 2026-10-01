/**
 * The recap a subscriber already paid for, kept where they left it.
 *
 * Podcast Recap is the one thing only Max has, and it is metered at seven a
 * month — app/api/podcast/route.ts counts each one before it spends anything.
 * The audio is the browser's own voice reading a script, so the script is the
 * whole product, and it lived in `useState` on /podcast and nowhere else.
 * Locking the phone long enough for the tab to be discarded, pulling to
 * refresh, or simply coming back for the walk home put the picker back on
 * screen with one fewer recap left and nothing to replay. Pressing the same
 * pack again bought a second script about the same notes.
 *
 * Browser-local rather than a table, for the reason lib/study-plan-store.ts
 * gives: a column is a migration the owner runs by hand against the live
 * project. The cost is the same and is honest — a recap does not follow the
 * student to another device.
 *
 * Keyed per account and per pack (see lib/user-scope.ts). Two students on one
 * school computer must not hear each other's, and the "Listen again" one of
 * them is offered must be about their own pack 12, not the other's.
 */
import { SCOPE, scopedKey } from "@/lib/user-scope";
import { sweepScoped } from "@/lib/store-sweep";

const RECAP_PREFIX = "stydra-podcast-recap-";

/**
 * The longest script this will write down, in characters.
 *
 * `outputTokens(2000, language)` already bounds a script at the model; this is
 * the backstop, and it is here for the reason every cap in this store is: the
 * allowance is one per origin, and the key it would take room from is the
 * lecture autosave in lib/notes-draft.ts. An oversize script is simply not
 * stored, which is what happened to every recap before this file existed.
 */
export const MAX_RECAP_CHARS = 20_000;

/**
 * How many recaps one account keeps on one browser: the newest of them.
 *
 * A cap on one key is not a cap on a feature — lib/store-sweep.ts is about
 * exactly that — and this module writes one key per pack. Seven a month is the
 * quota, so ten is every recap of the last month and a few before it; the
 * eleventh-newest is the one nobody was going to press.
 */
export const MAX_KEPT_RECAPS = 10;

/** A recap as it is written down. */
export type StoredRecap = {
  script: string;
  /** The model stopped at its ceiling, so the script ends part-way through. */
  truncated: boolean;
  /** Milliseconds since the epoch, on the browser's clock, when it was made. */
  savedAt: number;
  /**
   * The BCP-47 tag of the language the script was written in — `speechLang` of
   * the interface language the request was made under.
   *
   * The script is read by a voice, and the voice was chosen from whatever the
   * interface language is *now*: a Korean recap replayed after switching to
   * English was handed to an English engine, which is the noise lib/speech.ts
   * exists to stop. Absent on every recap written before this field was, and
   * those are read in the current language as they always were.
   */
  lang?: string;
};

/**
 * What a language tag looks like, and no more than that: "ko-KR", "si_LK",
 * "zh-Hans-CN". The value goes to `utterance.lang` and into a voice lookup, so
 * the check is on shape and size rather than on a list of languages — the list
 * is lib/i18n's and grows without this file hearing about it.
 */
const LANG_TAG = /^[a-z]{2,3}(?:[-_][a-z0-9]{1,8}){0,3}$/i;

function langOf(value: unknown): string | undefined {
  return typeof value === "string" && LANG_TAG.test(value) ? value : undefined;
}

/**
 * A stored value, read back as the thing it claims to be — or nothing.
 *
 * localStorage is user-writable text. A `script` that came back as an object
 * would be handed to the speech engine and to the renderer, and a `savedAt`
 * that came back as a string would sort the newest recap last.
 */
function coerceRecap(raw: string | null): StoredRecap | null {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const script = typeof v.script === "string" ? v.script : "";
  const savedAt = typeof v.savedAt === "number" && Number.isFinite(v.savedAt) ? v.savedAt : null;
  if (!script.trim() || script.length > MAX_RECAP_CHARS || savedAt === null) return null;
  const recap: StoredRecap = { script, savedAt, truncated: v.truncated === true };
  // A bad tag costs the tag, not the recap: the script is what was paid for,
  // and without a language it is read as it was before there was one.
  const lang = langOf(v.lang);
  if (lang) recap.lang = lang;
  return recap;
}

/** The pack a key under the prefix is about, or null if it isn't one. */
function packOf(key: string, mine: string): number | null {
  if (!key.startsWith(RECAP_PREFIX) || !key.endsWith(mine)) return null;
  const id = key.slice(RECAP_PREFIX.length, key.length - mine.length);
  return /^\d+$/.test(id) ? Number(id) : null;
}

/**
 * Every recap this account can still listen to on this browser, by pack.
 *
 * `packIds` is the complete list of packs the picker is about to draw, and a
 * recap for a pack that is not on it — deleted, or a group the student left —
 * has no row to be offered from, so it goes. So does anything that isn't a
 * recap, and whatever is past the newest `MAX_KEPT_RECAPS`. This screen is the
 * only thing in the app that knows these keys exist, which is why the sweep
 * lives in its read.
 *
 * Only ever this account's: see `sweepScoped`, which will not touch a key
 * that ends in somebody else's id.
 *
 * An empty answer on any storage failure. That is what this screen showed on
 * every visit before this file existed.
 */
export function readRecaps(
  userId: string | null | undefined,
  packIds: readonly number[],
): Record<number, StoredRecap> {
  if (!userId) return {};
  const mine = SCOPE + userId;
  const listed = new Set(packIds);
  const found: { packId: number; key: string; recap: StoredRecap }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      const packId = packOf(key, mine);
      if (packId === null || !listed.has(packId)) continue;
      const recap = coerceRecap(localStorage.getItem(key));
      if (recap) found.push({ packId, key, recap });
    }
  } catch {
    return {};
  }
  found.sort((a, b) => b.recap.savedAt - a.recap.savedAt);
  const kept = found.slice(0, MAX_KEPT_RECAPS);
  const keep = new Set(kept.map((f) => f.key));
  sweepScoped(RECAP_PREFIX, userId, (key) => !keep.has(key));
  const out: Record<number, StoredRecap> = {};
  for (const f of kept) out[f.packId] = f.recap;
  return out;
}

/**
 * Write the recap down, and say what was written.
 *
 * Returns the entry rather than nothing so the screen can offer "Listen again"
 * for the rest of this visit from the same object it would have read back —
 * and returns it even when the disk refused, because the student is holding
 * the script either way and a full quota is not a reason to charge them for it
 * twice in one sitting. Null only when there is nothing worth keeping.
 *
 * Silent on failure: what failed is remembering the recap, not producing it.
 *
 * @param now Injected so a test can order two saves. Real callers pass nothing.
 */
export function saveRecap(
  userId: string | null | undefined,
  packId: number | null,
  entry: { script: string; truncated?: boolean; lang?: string },
  now: number = Date.now(),
): StoredRecap | null {
  if (packId === null || typeof entry.script !== "string" || !entry.script.trim()) return null;
  // Field by field, never `entry` whole: the caller is a component, and the
  // day it hands this the API response, whatever else the route starts
  // returning goes into the shared store with it.
  const recap: StoredRecap = { script: entry.script, truncated: entry.truncated === true, savedAt: now };
  // Present only when there is one, so a recap saved without a language is
  // byte for byte what this wrote before the field existed.
  const lang = langOf(entry.lang);
  if (lang) recap.lang = lang;
  const key = scopedKey(RECAP_PREFIX + packId, userId);
  if (!key || recap.script.length > MAX_RECAP_CHARS) return recap;
  try {
    localStorage.setItem(key, JSON.stringify(recap));
  } catch {
    // Private mode, or a full quota — see MAX_RECAP_CHARS for whose room this
    // is competing for.
  }
  return recap;
}
