/**
 * The typed tutor's conversation, kept for the tab it was had in.
 *
 * The transcript lived in one `useState` in app/ai-tutor-chrome.tsx and
 * nowhere else, and the history the model is sent is derived from it
 * (`recentHistory` in lib/tutor-history.ts). So a refresh, or a phone that
 * dropped the tab while the student looked something up in another app,
 * brought back an empty tutor: the replies a free account had spent from its
 * month were off the screen, and the next message went up with no history.
 * The tutor ends each answer by asking for the idea back, and the student's
 * answer then reached a model with no idea what it had asked.
 *
 * sessionStorage, not localStorage, and on purpose. It survives a reload and a
 * tab the browser discarded and restored, which is the loss; it ends with the
 * tab, which is where a conversation ends. A second tab starts its own, as two
 * mounted tutors always have. And it is not the store the lecture autosave
 * lives in (lib/notes-draft.ts), so nothing here competes for that room.
 *
 * One conversation per account and not per pack: the tutor's thread is one
 * across every screen it follows the student to. Keyed through
 * lib/user-scope.ts, so on a shared computer the next account in the same tab
 * reads nothing of the last one's, and Sign out removes it outright
 * (lib/sign-out.ts).
 */
import { scopedKey, SCOPE } from "@/lib/user-scope";
import { TUTOR_HISTORY_TURNS, type TutorMessage } from "@/lib/tutor-history";

const TUTOR_KEY = "stydra-tutor-thread";

/**
 * A turn as the tutor's screen draws it: `SidebarMessage` in
 * app/ai-tutor-chrome.tsx, field for field.
 *
 * The three marks are kept because each one decides something after a restore.
 * `failed` is what keeps our own sentence out of the history the next turn
 * replays, `retryable` is what draws Try again under it, and `truncated` is the
 * note under a reply the model ran out of room for.
 */
export type KeptTurn = TutorMessage & { truncated?: true; retryable?: true };

/**
 * How long a conversation is still the one the student was having.
 *
 * Counted from the last settled turn. Twelve hours covers an evening's revision
 * in a tab left open and the morning after it, and ends before a thread about
 * last week's chapter is replayed to the model as the context of a new
 * question.
 */
export const TUTOR_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * The most turns kept: twice what a request replays (TUTOR_HISTORY_TURNS), so
 * the screen holds a little more than the model is told and never grows with
 * the session. Even, because what is kept are exchanges.
 */
export const TUTOR_MAX_TURNS = 2 * TUTOR_HISTORY_TURNS;

/**
 * The most text kept, in characters of the turns' own content.
 *
 * A question is at most 4,000 characters (lib/tutor-turn.ts) and a reply is
 * bounded by the route's output tokens, so a full window of the longest of
 * both is past 100,000. This keeps the newest exchanges of such a thread, which
 * is at least five of them, and leaves a tab's storage alone.
 */
export const TUTOR_MAX_CHARS = 60_000;

/**
 * The transcript as whole exchanges: a question and the turn that answered it,
 * and nothing else.
 *
 * A failed answer is still an answer here. It is on the screen with its
 * question, and `recentHistory` is what keeps the pair from the model. What is
 * left out is a question nothing came back for: the request was still out when
 * the page went away, and a restored question with no reply and no dots under
 * it reads as a tutor that ignored it.
 */
function exchanges(turns: readonly KeptTurn[]): KeptTurn[][] {
  const pairs: KeptTurn[][] = [];
  for (let i = 0; i + 1 < turns.length; i++) {
    if (turns[i].role !== "user" || turns[i + 1].role !== "assistant") continue;
    pairs.push([turns[i], turns[i + 1]]);
    i++;
  }
  return pairs;
}

/**
 * The newest exchanges that fit both bounds, oldest first.
 *
 * Walked from the newest back and stopped at the first exchange that does not
 * fit, so what is dropped is always the oldest and always a whole exchange: a
 * kept thread never opens on an answer to a question that is gone.
 */
function bounded(turns: readonly KeptTurn[]): KeptTurn[] {
  const kept: KeptTurn[][] = [];
  let chars = 0;
  for (const pair of exchanges(turns).reverse()) {
    const size = pair[0].content.length + pair[1].content.length;
    if ((kept.length + 1) * 2 > TUTOR_MAX_TURNS) break;
    if (chars + size > TUTOR_MAX_CHARS) break;
    chars += size;
    kept.unshift(pair);
  }
  return kept.flat();
}

/** One turn, field by field, or null for anything that is not one. */
function coerceTurn(value: unknown): KeptTurn | null {
  if (typeof value !== "object" || value === null) return null;
  const { role, content, failed, retryable, truncated } = value as Record<string, unknown>;
  if (role !== "user" && role !== "assistant") return null;
  if (typeof content !== "string" || content.trim() === "") return null;
  // Only the one value that means it, as lib/quiz-run-store.ts reads `finished`.
  return {
    role,
    content,
    ...(failed === true && { failed: true as const }),
    ...(retryable === true && { retryable: true as const }),
    ...(truncated === true && { truncated: true as const }),
  };
}

/**
 * A stored thread, read back as the thing it claims to be, or nothing.
 *
 * All or nothing about the turns. One entry that is not a turn means this
 * module did not write the value, and a transcript with a hole in it is replayed
 * to the model as a conversation that did not happen.
 */
function coerceThread(raw: string | null, now: number): KeptTurn[] {
  let value: unknown;
  try {
    value = raw === null ? null : JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof value !== "object" || value === null) return [];
  const { at, turns } = value as { at?: unknown; turns?: unknown };
  if (typeof at !== "number" || !Number.isFinite(at)) return [];
  // The distance, so a clock that went backwards reads as old and not as fresh.
  if (Math.abs(now - at) > TUTOR_MAX_AGE_MS) return [];
  if (!Array.isArray(turns)) return [];
  const read: KeptTurn[] = [];
  for (const entry of turns) {
    const turn = coerceTurn(entry);
    if (!turn) return [];
    read.push(turn);
  }
  return bounded(read);
}

/**
 * The conversation this account left in this tab, or an empty list: no account,
 * another account's thread, one past its twelve hours, a value this module did
 * not write, and a browser with no storage to read all answer the same way.
 *
 * Removes what it rejects, so an expired thread does not sit in the tab.
 *
 * @param now Injected so a test can be on a different day.
 */
export function readTutor(userId: string | null | undefined, now: number = Date.now()): KeptTurn[] {
  const key = scopedKey(TUTOR_KEY, userId);
  if (!key) return [];
  try {
    const raw = sessionStorage.getItem(key);
    const kept = coerceThread(raw, now);
    if (raw !== null && kept.length === 0) sessionStorage.removeItem(key);
    return kept;
  } catch {
    // A private window, storage switched off, or no browser at all.
    return [];
  }
}

/**
 * Whether Sign out has been through this page.
 *
 * Sign out forgets the thread and then leaves by a full page load, and the page
 * goes on running until the next one arrives. A reply that lands in that gap,
 * or a request the leaving page cut short and drew as a failed turn, is a
 * settled turn like any other and would be written straight back into the tab
 * the student has just signed out of. Module state, so it lasts exactly as long
 * as the page does: the load that follows starts it again as false.
 */
let signedOut = false;

/**
 * Write the conversation down as it stands after a settled turn.
 *
 * The fields by name and never the objects as handed over, so nothing the
 * screen may later hang on a message goes into storage unread. A transcript
 * with no whole exchange in it is not written and leaves what is there alone.
 * One whose newest exchange is over the cap by itself takes the old thread
 * away instead: a restore that is missing the last thing said is a different
 * conversation.
 *
 * Silent on failure. The conversation is on the screen either way.
 */
export function saveTutor(userId: string | null | undefined, turns: readonly KeptTurn[], now: number = Date.now()): void {
  const key = scopedKey(TUTOR_KEY, userId);
  if (!key || signedOut) return;
  try {
    const clean =turns.map((turn) => coerceTurn(turn)).filter((turn) => turn !== null);
    if (exchanges(clean).length === 0) return;
    const kept = bounded(clean);
    if (kept.length === 0) {
      sessionStorage.removeItem(key);
      return;
    }
    sessionStorage.setItem(key, JSON.stringify({ at: now, turns: kept }));
  } catch {
    // A private window or a full quota.
  }
}

/**
 * Forget the conversation: this account's, or with no account named, every
 * account's in this tab.
 *
 * The second is Sign out's (lib/sign-out.ts), which has no id to hand over and
 * is the one moment nothing of any thread should be left behind, so it also
 * ends this page's writes (`signedOut` above). The names are
 * collected before any is removed, because a store is indexed and removing an
 * entry moves every later one down.
 */
export function forgetTutor(userId?: string | null): void {
  try {
    const key = scopedKey(TUTOR_KEY, userId);
    if (key) {
      sessionStorage.removeItem(key);
      return;
    }
    // Before the store is touched, so a browser that refuses the sweep below
    // still writes nothing more from this page.
    signedOut = true;
    const threadNames: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const name = sessionStorage.key(i);
      if (name !== null && name.startsWith(TUTOR_KEY + SCOPE)) threadNames.push(name);
    }
    for (const threadName of threadNames) sessionStorage.removeItem(threadName);
  } catch {
    // Nothing kept that this could reach, which is what was asked for.
  }
}
