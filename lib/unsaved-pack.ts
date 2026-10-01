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
import { scopedKey } from "@/lib/user-scope";
import {
  coerceCards,
  coerceConcepts,
  coerceSteps,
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
 * Whether the stored pack goes on the screen, decided on what is there now.
 *
 * The account read this waits on can take seconds. Never over a pack that is
 * streaming in, and never over one already on screen — those are the student's
 * latest act and this is what they left behind.
 */
export function restorableUnsavedPack(input: {
  pack: UnsavedPack | null;
  streaming: boolean;
  onScreen: boolean;
}): UnsavedPack | null {
  if (!input.pack || input.streaming || input.onScreen) return null;
  return input.pack;
}

/**
 * Whether a streaming pack is due another write: the first item always, and
 * then no more often than `UNSAVED_PACK_WRITE_EVERY_MS`.
 */
export function unsavedWriteDue(lastWriteAt: number | null, now: number): boolean {
  return lastWriteAt === null || now - lastWriteAt >= UNSAVED_PACK_WRITE_EVERY_MS;
}
