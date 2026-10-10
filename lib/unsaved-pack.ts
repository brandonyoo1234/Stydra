/**
 * A pack /upload is holding that the library is not, kept on the device until
 * it is saved.
 *
 * /api/generate writes no pack. The row is inserted by this screen, after the
 * stream ends — so for the forty seconds a pack takes to arrive, and for as
 * long as a failed save sits under "This pack isn't saved yet", the cards were
 * in React state and nowhere else. The "My packs" link is on screen the whole
 * time. A reload, a closed in-app browser or a phone dropping the tab did the
 * same thing: the student came back to an empty form, one of three monthly
 * packs spent (the route keeps the charge once anything streamed), and nothing
 * in the library.
 *
 * So what has arrived is written here as it arrives, and offered back on the
 * next visit in the panel that already exists for half a pack — "That pack
 * stopped partway", "Keep these 3 cards" — or, for a whole pack whose save
 * failed, "This pack isn't saved yet".
 *
 * Kept per account (lib/user-scope.ts) for the reason lib/upload-draft.ts is,
 * and read back after every write for the reason given there. For a day: after
 * that it is a pack the student has stopped looking for, put in front of them
 * on a screen they came to for something else.
 *
 * What comes out of storage is coerced with the functions the stream's own
 * lines go through (lib/pack-shape.ts). A string in localStorage is no more
 * trusted than a line from the model, and one card whose question is an object
 * takes the screen down.
 *
 * Every operation swallows storage failures: private mode, a full quota or a
 * blocked context degrade to what the screen did before.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { scopedKey } from "@/lib/user-scope";
import {
  coerceCards,
  coerceConcepts,
  coerceSteps,
  coerceStoredCards,
  coerceTitle,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";

export const UNSAVED_PACK_KEY = "stydra-unsaved-pack";

/** How long a pack nobody saved is still offered. */
export const UNSAVED_PACK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The longest the newest card can go unwritten while a pack streams. A card
 * arrives about once a second, so this is roughly one write per card and at
 * most one card lost to a tab that dies without a `pagehide`.
 */
export const UNSAVED_PACK_WRITE_EVERY_MS = 1000;

/**
 * How long after its last write a pack still counts as being written by a
 * stream that is open somewhere: in another tab of this browser, most often.
 *
 * The streaming tab stamps `writtenAt` on every item and on a one-second beat
 * between them, and a browser holds a background tab's timers to about one a
 * second, so a live stream is never this far behind. A tab that died without a
 * word is offered to the next one this long after its last write.
 */
export const UNSAVED_PACK_FRESH_MS = 5000;

/**
 * How often the streaming tab says it is still there when no item has arrived
 * to say it: a model that stalls for ten seconds is not a tab that died.
 */
export const UNSAVED_PACK_BEAT_MS = 1000;

/** How often a tab waiting on another tab's pack looks again. */
export const UNSAVED_PACK_RECHECK_MS = 1000;

export type UnsavedPack = {
  title: string;
  steps: StudyStep[];
  concepts: KeyConcept[];
  cards: Flashcard[];
  /** Made from a subject and not from notes, so no source text goes with it. */
  fromTopic: boolean;
  /**
   * The stream finished and only the save failed. False is a pack that was
   * still arriving, or stopped partway: the panel says which.
   */
  complete: boolean;
  /** When the run began, on this device's clock. */
  startedAt: number;
  /**
   * The title an insert for this pack went out under, when one has: the copy
   * is "saving", and the row may be in the library although no answer said so.
   * Absent on a pack no insert was ever sent for. The title and not a flag,
   * because the student can rename the pack on screen while it waits, and the
   * row to look for is the one that was sent. See `findSavedPack`.
   */
  sentAs?: string;
  /**
   * When a stream that was open, or an insert that was going out, last wrote
   * this, on this device's clock. The record is one per account and every tab
   * reads it, and without this a second /upload tab took a pack that was still
   * arriving in the first for one that had stopped partway: "Keep what's here"
   * saved an empty copy beside the real one, and "Try again" bought the pack
   * twice. Absent on a pack nobody is writing any more: one that stopped, one
   * whose page was left, and every record from before this existed.
   */
  writtenAt?: number;
};

/** Steps, concepts or cards: something a student would want back. */
function hasContent(pack: Pick<UnsavedPack, "steps" | "concepts" | "cards">): boolean {
  return pack.steps.length > 0 || pack.concepts.length > 0 || pack.cards.length > 0;
}

/** Write and read back: see `kept` in lib/notes-draft.ts. */
function kept(key: string, value: string): boolean {
  localStorage.setItem(key, value);
  return localStorage.getItem(key) === value;
}

/**
 * Keep what has arrived of a pack. One with nothing in it is not written, and
 * leaves whatever is stored alone: a run that has only its title is not worth
 * a pack that has cards.
 *
 * Answers whether storage now holds what it was handed.
 */
export function saveUnsavedPack(userId: string | null | undefined, pack: UnsavedPack): boolean {
  const key = scopedKey(UNSAVED_PACK_KEY, userId);
  if (!key || !hasContent(pack)) return false;
  try {
    return kept(key, JSON.stringify(pack));
  } catch {
    return false;
  }
}

/**
 * This account's unsaved pack, or null when there is none, it is older than a
 * day, or it can't be read. One that is stale or unreadable is removed, so it
 * is not parsed again on every visit.
 */
export function readUnsavedPack(
  userId: string | null | undefined,
  now: number = Date.now(),
): UnsavedPack | null {
  const key = scopedKey(UNSAVED_PACK_KEY, userId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const pack = parse(raw, now);
    if (pack === null) localStorage.removeItem(key);
    return pack;
  } catch {
    return null;
  }
}

function parse(raw: string, now: number): UnsavedPack | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  const startedAt = o.startedAt;
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return null;
  // Older than a day, or from a clock that has since been set back: either
  // way its age is not one this can vouch for.
  const age = now - startedAt;
  if (age < 0 || age >= UNSAVED_PACK_MAX_AGE_MS) return null;
  const pack: UnsavedPack = {
    title: coerceTitle(o.title, ""),
    steps: coerceSteps(o.steps),
    concepts: coerceConcepts(o.concepts),
    cards: coerceCards(o.cards),
    fromTopic: o.fromTopic === true,
    complete: o.complete === true,
    startedAt,
    ...(typeof o.sentAs === "string" ? { sentAs: o.sentAs } : {}),
    ...(typeof o.writtenAt === "number" && Number.isFinite(o.writtenAt) ? { writtenAt: o.writtenAt } : {}),
  };
  return hasContent(pack) ? pack : null;
}

/** Spent: the pack is in the library, or the student threw it away. */
export function clearUnsavedPack(userId: string | null | undefined): void {
  const key = scopedKey(UNSAVED_PACK_KEY, userId);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do: a store that can't remove can't have been read either.
  }
}

/**
 * Whether somebody wrote this pack a moment ago: a stream that is open in
 * another tab, or an insert on its way out of one.
 *
 * A stamp from the future is a clock that was set back, and vouches for
 * nothing; so does no stamp at all.
 */
export function unsavedPackFresh(pack: UnsavedPack | null | undefined, now: number): boolean {
  if (!pack || typeof pack.writtenAt !== "number") return false;
  const age = now - pack.writtenAt;
  return age >= 0 && age < UNSAVED_PACK_FRESH_MS;
}

/**
 * Whether the stored pack goes on the screen, decided on what is there now.
 *
 * The account read this waits on can take seconds. Never over a pack that is
 * streaming in, and never over one already on screen — those are the student's
 * latest act and this is what they left behind.
 *
 * And never a pack that is still arriving in another tab: half of it is not a
 * pack that stopped partway. The caller looks again (`UNSAVED_PACK_RECHECK_MS`)
 * for as long as that holds. A whole pack is answered whatever its age, since
 * its panel saves through `savePackOnce`, which looks before it inserts.
 */
export function restorableUnsavedPack(input: {
  pack: UnsavedPack | null;
  streaming: boolean;
  onScreen: boolean;
  now: number;
}): UnsavedPack | null {
  if (!input.pack || input.streaming || input.onScreen) return null;
  if (!input.pack.complete && unsavedPackFresh(input.pack, input.now)) return null;
  return input.pack;
}

/**
 * The pack as a tab writes it: stamped while its stream is open (`liveAt`),
 * and with no stamp once nobody is writing it — the stream ended or failed,
 * or the page is going away — so the next tab to read it is offered it at once
 * and not after the window.
 */
export function unsavedPackWritten(pack: UnsavedPack, liveAt: number | null): UnsavedPack {
  const { writtenAt: stale, ...rest } = pack;
  void stale;
  return liveAt === null ? rest : { ...rest, writtenAt: liveAt };
}

/**
 * Whether a streaming pack is due another write: the first item always, and
 * then no more often than `UNSAVED_PACK_WRITE_EVERY_MS`.
 */
export function unsavedWriteDue(lastWriteAt: number | null, now: number): boolean {
  return lastWriteAt === null || now - lastWriteAt >= UNSAVED_PACK_WRITE_EVERY_MS;
}

/** The row an insert may have left behind: whose, under which title, since when. */
export type SavedLookup = { userId: string; title: string; startedAt: number };

/**
 * What to look for before this pack is inserted again or offered as unsaved,
 * or null when there is nothing to look for.
 *
 * Only a pack an insert went out for (`sentAs`). One that stopped partway, or
 * is still arriving, was never sent, and a lookup for it could only find some
 * other pack of the same name.
 */
export function savedLookupFor(
  userId: string | null | undefined,
  pack: UnsavedPack | null | undefined,
): SavedLookup | null {
  if (!userId || !pack || typeof pack.sentAs !== "string") return null;
  return { userId, title: pack.sentAs, startedAt: pack.startedAt };
}

/**
 * The id of the row an earlier insert left, or null.
 *
 * An insert whose answer never arrived is not an insert that failed: the
 * connection can drop after the row is written, and the page can be reloaded
 * while the write is in the air. "Save again" used to insert a second copy on
 * top of it. So the library is asked first — this account's pack with the
 * title that was sent, created since the run began. The run began before the
 * stream did, so a pack of the same name from last week is not it.
 *
 * Null on no row, on a refused read and on a throw: all three leave the
 * caller where it was before this existed, which is to insert.
 */
export async function findSavedPack(
  db: SupabaseClient,
  sent: SavedLookup,
): Promise<number | null> {
  try {
    const { data, error } = await earliestSent(db, sent, "id");
    if (error || !Array.isArray(data) || data.length === 0) return null;
    const id = (data[0] as { id?: unknown }).id;
    return typeof id === "number" ? id : null;
  } catch {
    return null;
  }
}

/** The one query both lookups make: the earliest row the sent insert could have left. */
function earliestSent(db: SupabaseClient, sent: SavedLookup, columns: string) {
  return db
    .from("packs")
    .select(columns)
    .eq("user_id", sent.userId)
    .eq("title", sent.title)
    .gte("created_at", new Date(sent.startedAt).toISOString())
    .order("created_at", { ascending: true })
    .limit(1);
}

/** A pack as the library holds it now: the row, not what this device remembers of it. */
export type SavedPackRow = {
  id: number;
  title: string;
  steps: StudyStep[];
  concepts: KeyConcept[];
  cards: Flashcard[];
};

/** Exactly what `findSavedPackRow` asks for: the id and the four editable columns. */
export const SAVED_PACK_COLUMNS = "id, title, study_guide, key_concepts, flashcards";

/**
 * The row an earlier insert left, with what it holds today, or null.
 *
 * `findSavedPack` with the content, for the one caller that puts a pack on
 * screen without a press: /upload opening on a device copy whose insert was
 * never answered. The copy is kept for a day, and in that day the row may have
 * been edited on its own page — a card deleted, an answer rewritten. So what
 * goes on screen as "saved" is the row, read in the same request that finds
 * it, and never the copy. See `savedPackOnArrival`.
 *
 * Null for everything `findSavedPack` answers null for.
 */
export async function findSavedPackRow(
  db: SupabaseClient,
  sent: SavedLookup,
): Promise<SavedPackRow | null> {
  try {
    const { data, error } = await earliestSent(db, sent, SAVED_PACK_COLUMNS);
    if (error || !Array.isArray(data) || data.length === 0) return null;
    const o = data[0] as unknown as Record<string, unknown>;
    if (typeof o.id !== "number") return null;
    return {
      id: o.id,
      title: coerceTitle(o.title, ""),
      steps: coerceSteps(o.study_guide),
      concepts: coerceConcepts(o.key_concepts),
      // Every card the row has, blank ones included: a card dropped here would
      // be a card the next edit on this screen writes out of the row.
      cards: coerceStoredCards(o.flashcards),
    };
  } catch {
    return null;
  }
}

/** A pack put on /upload as it opens: what is shown, and the row it is, if it is one. */
export type ArrivingPack = {
  title: string;
  steps: StudyStep[];
  concepts: KeyConcept[];
  cards: Flashcard[];
  /** The library row this is. Null: the device copy, not saved yet. */
  savedAs: number | null;
};

/**
 * What goes on screen when /upload opens on a device copy, given what the
 * library answered about it.
 *
 * No row: the copy, unsaved, as before. A row: the row's own content, as
 * saved. The copy's content is dropped then, and that is the point — nobody
 * pressed anything, the row is the newer of the two whenever they differ
 * because it has been in the library to be edited while the copy sat on the
 * device, and a screen showing the copy as "saved" is one the autosave sends
 * over the row. The caller stamps what this returns as written, so opening
 * the page writes nothing.
 */
export function savedPackOnArrival(device: UnsavedPack, row: SavedPackRow | null): ArrivingPack {
  if (row === null) {
    return { title: device.title, steps: device.steps, concepts: device.concepts, cards: device.cards, savedAs: null };
  }
  return { title: row.title, steps: row.steps, concepts: row.concepts, cards: row.cards, savedAs: row.id };
}

/** A pack in the library: the row found (`adopted`) or the one just inserted. */
export type SavedOnce =
  | { ok: true; id: number; adopted: boolean }
  | { ok: false; error: unknown };

/**
 * Save a pack that may already have been saved: look first, and insert only
 * when the look finds nothing. `sent` null is a pack no insert ever went out
 * for, and goes straight to the insert.
 *
 * `beforeInsert` runs only when an insert is about to go out, and before it
 * does: it is where the caller marks the device copy with the title this
 * insert is sent under, so a reload from here on looks for this row.
 */
export async function savePackOnce(
  db: SupabaseClient,
  input: {
    userId: string;
    row: { title: string } & Record<string, unknown>;
    sent: SavedLookup | null;
    beforeInsert?: () => void;
  },
): Promise<SavedOnce> {
  if (input.sent !== null) {
    const found = await findSavedPack(db, input.sent);
    if (found !== null) return { ok: true, id: found, adopted: true };
  }
  input.beforeInsert?.();
  const { data, error } = await db
    .from("packs")
    .insert({ user_id: input.userId, ...input.row })
    .select("id")
    .single();
  if (error) return { ok: false, error };
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== "number") return { ok: false, error: new Error("the insert answered without an id") };
  return { ok: true, id, adopted: false };
}

/**
 * What a subject carried in from onboarding does when this account also has an
 * unsaved pack on the device.
 *
 * The subject used to win: it started by itself, and the first thing a run
 * does is clear the pack it replaces — so a pack already paid for with one of
 * the month's generations was deleted by an arrival the student never pressed
 * anything on. With a pack held, the pack goes on screen as it would have and
 * the subject is held in its box, started only by a press.
 */
export function carryBesideHeldPack(carry: "start" | "hold", held: boolean): "start" | "hold" {
  return held ? "hold" : carry;
}

/**
 * The subject box after "+ New pack": empty and closed, as it always was —
 * unless a carried subject has been waiting behind a pack that was put back.
 *
 * The form is not drawn while a pack is on screen, so the box that subject was
 * put in is one the student has not seen yet. "+ New pack" is how they reach
 * it, and it used to empty every box on its way there.
 */
export function topicBoxAfterNewPack(waiting: string | null): { topic: string; open: boolean } {
  const subject = waiting?.trim() ? waiting : "";
  return { topic: subject, open: subject !== "" };
}
