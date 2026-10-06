/**
 * Carries the SUBJECT a stranger typed into /try's topic box across signup,
 * the way lib/pending-notes.ts carries the notes they pasted.
 *
 * /try has taken a topic from a visitor with no notes since w26, and the cards
 * it makes are stashed and claimed like any other demo pack. The claimed
 * pack's first-pack offer then links /upload?draft=try — "now build the full
 * one" — and /upload read only the notes draft there. A visitor whose whole
 * visit was one subject landed on an empty notes box with a 200-character
 * floor, holding nothing to paste, one press after being told the next pack
 * was theirs to make.
 *
 * Not lib/pending-notes.ts: a topic written there lands a new account on
 * /upload holding "Photosynthesis" as their lecture. And not
 * lib/pending-topic.ts, which looks like the same thing and is not. That one
 * belongs to an account that has just pressed "Build my first pack on this"
 * on the onboarding screen, and its reader STARTS the generation. Nobody
 * pressed anything here: the subject was typed before there was an account,
 * for a six-card demo, and a free account has three packs a month. So this
 * one only ever fills a field. /upload opens topic mode with the subject in
 * it and Generate under the thumb, and the press is the student's.
 *
 * The device's, like the notes draft, because at the time it is written there
 * is no account to key it to (tests/user-scope.test.ts lists it as DEVICE).
 * The same two guards as that draft, for the same shared-phone reason: an
 * hour, and a reader that restores it only when the arrival itself says it
 * came from the demo — the `?draft=try` mark in app/upload/page.tsx — and only
 * when no notes came with it, since notes are the better pack.
 *
 * Never in an address: `funnel_events.path` records query strings, and a
 * subject is the visitor's own words.
 *
 * Storage and the clock are handed in so the suite runs this without a
 * browser. Nothing here throws.
 */

import { topicFits } from "@/lib/notes-limits";

// Named for what it holds, not `KEY`: see the note on NOTES_KEY in
// lib/pending-notes.ts about tests/user-scope.test.ts resolving identifiers.
export const TRY_TOPIC_KEY = "stydra-try-topic";

/** An hour: the walk is /try → /auth → /claim → the pack → /upload. */
export const TRY_TOPIC_MAX_AGE_MS = 60 * 60 * 1000;

export type TryTopic = { topic: string; savedAt: number };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type TryTopicOptions = {
  /** The store to use. Left out, the browser's localStorage — or none, off a browser. */
  storage?: Store | null;
  /** The time now, in ms. Left out, `Date.now()`. */
  now?: number;
};

function storeOf(opts: TryTopicOptions | undefined): Store | null {
  if (opts && opts.storage !== undefined) return opts.storage;
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    // Reading the property itself throws in a context with storage blocked.
    return null;
  }
}

const timeOf = (opts: TryTopicOptions | undefined) => opts?.now ?? Date.now();

/**
 * Keep the subject of a topic press, and say whether it is actually kept:
 * written and read back, because a webview's store can take a write and hold
 * nothing. A subject the route would refuse is not kept, and takes whatever
 * was there with it — the last press is the one that counts.
 */
export function saveTryTopic(topic: string, opts?: TryTopicOptions): boolean {
  const typed = typeof topic === "string" ? topic.trim() : "";
  if (!topicFits(typed)) {
    clearTryTopic(opts);
    return false;
  }
  const store = storeOf(opts);
  if (!store) return false;
  try {
    const raw = JSON.stringify({ topic: typed, savedAt: timeOf(opts) } satisfies TryTopic);
    store.setItem(TRY_TOPIC_KEY, raw);
    return store.getItem(TRY_TOPIC_KEY) === raw;
  } catch {
    return false;
  }
}

/**
 * The subject this browser is holding, if it is one and it is under an hour
 * old. Read and left where it is — a reload of /upload must find it again —
 * and removed only when it is not worth keeping: past its hour, from a clock
 * that has since gone backwards, without a time at all, or not a subject.
 */
export function readTryTopic(opts?: TryTopicOptions): string | null {
  const store = storeOf(opts);
  if (!store) return null;
  try {
    const raw = store.getItem(TRY_TOPIC_KEY);
    if (!raw) return null;
    const drop = () => { store.removeItem(TRY_TOPIC_KEY); return null; };
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return drop(); }
    if (!parsed || typeof parsed !== "object") return drop();
    const o = parsed as Record<string, unknown>;
    if (typeof o.topic !== "string" || !topicFits(o.topic)) return drop();
    if (typeof o.savedAt !== "number" || !Number.isFinite(o.savedAt)) return drop();
    const age = timeOf(opts) - o.savedAt;
    if (age < 0 || age > TRY_TOPIC_MAX_AGE_MS) return drop();
    return o.topic.trim();
  } catch {
    return null;
  }
}

/** Forget it: a press with notes, a pack turned down, the notes link, or a pack built and saved. */
export function clearTryTopic(opts?: TryTopicOptions): void {
  try {
    storeOf(opts)?.removeItem(TRY_TOPIC_KEY);
  } catch { /* nothing kept, nothing to remove */ }
}

/**
 * "I have notes to paste", pressed under the sample summary's topic box
 * (components/TopicStart.tsx).
 *
 * That link goes to the same `?draft=try` the claimed pack's bridge does,
 * because the mark is also what brings back notes carried from /try — and
 * with no notes carried, the mark hands /upload this subject. So a visitor
 * who pressed a topic on /try within the hour, signed up, studied the sample
 * and then said NOTES arrived on the topic field with that subject in it and
 * the notes box nowhere on screen. They have just answered the question: the
 * subject goes at the press, and the arrival finds the notes box, with
 * whatever notes /try carried still in it. lib/pending-notes.ts is not
 * touched from here.
 *
 * At the press and not on /upload, because the address is the same one the
 * bridge uses for a student who did NOT say notes, and that arrival still
 * opens the topic field.
 */
export function choseNotes(opts?: TryTopicOptions): void {
  clearTryTopic(opts);
}

/**
 * What /upload does with it on arrival — the whole rule, so the screen has
 * nothing of its own to get wrong.
 *
 * Only at the demo's own mark, and only when no notes came through with it:
 * the notes box outranks the topic field, because a pack from their notes is
 * about their class and a pack from a subject is not. `read` is asked last, so
 * an arrival that is not from the demo never touches the store.
 *
 * It answers a subject to put in a field. There is no "start" in what it can
 * answer, on purpose (see the note at the top).
 */
export function tryTopicOnArrival(at: {
  /** The value of `?draft=` this page was opened with. */
  draftMark: string | null;
  /** The notes carried from /try, as lib/pending-notes.ts read them. */
  notesCarried: string | null;
  read: () => string | null;
}): string | null {
  if (at.draftMark !== "try") return null;
  if (at.notesCarried !== null) return null;
  return at.read();
}
