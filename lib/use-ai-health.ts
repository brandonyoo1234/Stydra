"use client";

import { useEffect, useState } from "react";

/**
 * Whether the model behind every AI feature is answering, asked from a screen.
 *
 * /api/health/ai (lib/ai-health.ts) was built for the owner: a workflow asks it
 * every two hours and sends a mail. No screen asked it, so through an outage
 * that lasts hours /upgrade sold a plan whose every AI feature fails on the
 * first press, and /upload answered each Generate with "Couldn't reach the AI
 * just now. Try again in a moment.", which reads as the student's connection.
 *
 * Three answers and not two, because only one of them may change a screen.
 * "down" is the route saying so itself: a 503 whose body is `{ ok: false }`.
 * Everything that is not that or a clean 200 is "unknown" (a dropped
 * connection, a 500, a proxy's HTML page), and a screen draws "unknown"
 * exactly as it draws "ok". A health check that could not be read is not news
 * about the AI, and saying "this is on our side" over a student's own dead
 * Wi-Fi would be the same mistake the other way round.
 *
 * The route is cached at the CDN (five minutes healthy, one minute not), so the
 * question costs no model call of its own.
 */
export type AiHealth = "ok" | "down" | "unknown";

/** The route. Named once so the test that pins who may ask it has one string to find. */
export const AI_HEALTH_PATH = "/api/health/ai";

/**
 * How long one answer is kept, in memory and in sessionStorage.
 *
 * Long enough that /upgrade, then /upload, then /upgrade again is one request;
 * short enough that a tab left open through the end of an outage stops saying
 * there is one within a couple of minutes of the route's own one-minute cache
 * turning over.
 */
export const AI_HEALTH_TTL_MS = 120_000;

/** Gives up on a route that is itself hanging. The probe behind it allows 15 s. */
const DEADLINE_MS = 20_000;

const STORE_KEY = "stydra-ai-health";

/**
 * The failure codes that mean the model did not answer us (lib/ai-error.ts):
 * a refusal or an error from the provider, or the provider at capacity. A
 * timeout is left out on purpose. It is as often a long input as an outage,
 * and "try something shorter" is already what that sentence says.
 */
export function isAiOutageCode(code: string | undefined | null): boolean {
  return code === "ai_unavailable" || code === "ai_busy";
}

/**
 * One request, read into a verdict. Never throws.
 *
 * Status and body both have to agree. A 503 from a host that is restarting
 * carries no `{ ok: false }` and is "unknown"; a 200 that is a captive
 * portal's sign-in page is "unknown" too.
 */
export async function readAiHealth(fetcher: typeof fetch = fetch): Promise<AiHealth> {
  try {
    const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(DEADLINE_MS)
      : undefined;
    const res = await fetcher(AI_HEALTH_PATH, { signal });
    if (res.status !== 200 && res.status !== 503) return "unknown";
    const body: unknown = await res.json();
    const ok = typeof body === "object" && body !== null ? (body as { ok?: unknown }).ok : undefined;
    if (res.status === 200 && ok === true) return "ok";
    if (res.status === 503 && ok === false) return "down";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/** What a full page load in the same tab finds. Private windows throw; that is "nothing kept". */
function stored(now: number): AiHealth | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { v?: unknown; at?: unknown };
    if (kept.v !== "ok" && kept.v !== "down") return null;
    if (typeof kept.at !== "number" || now < kept.at || now - kept.at >= AI_HEALTH_TTL_MS) return null;
    return kept.v;
  } catch {
    return null;
  }
}

function keep(v: AiHealth, at: number) {
  // "unknown" is held in memory only: a reload is a fair moment to ask again.
  if (v === "unknown") return;
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ v, at }));
  } catch {}
}

let memo: { at: number; answer: Promise<AiHealth> } | null = null;

/**
 * The answer, asked at most once per tab per two minutes.
 *
 * Callers that arrive while the request is in flight share it, and so do the
 * ones that arrive after: two screens asking is one GET.
 */
export function aiHealth(now: number = Date.now()): Promise<AiHealth> {
  if (memo && now >= memo.at && now - memo.at < AI_HEALTH_TTL_MS) return memo.answer;
  const kept = stored(now);
  const answer = kept
    ? Promise.resolve(kept)
    : readAiHealth().then((v) => {
        keep(v, now);
        return v;
      });
  memo = { at: now, answer };
  return answer;
}

/**
 * For tests: forget the tab's answer. `keepStored` forgets only the memory,
 * which is what a full page load in the same tab does.
 */
export function forgetAiHealth(keepStored = false) {
  memo = null;
  if (keepStored) return;
  try {
    sessionStorage.removeItem(STORE_KEY);
  } catch {}
}

/**
 * How long after a "down" the question is put again: the answer's lifetime and
 * a little, so the timer's own question is never answered from memory.
 */
const AGAIN_MS = AI_HEALTH_TTL_MS + 250;

/**
 * Ask now, and keep asking for as long as the answer is "down".
 *
 * One answer per mount was the first version, and it left a tab that had been
 * open through an outage saying "paused on our side" after the outage was
 * over, for as long as the tab lived: the two-minute lifetime above only helps
 * a caller who asks again, and nobody did. So a "down" is asked again when its
 * lifetime is up, and nothing else is: "ok" and "unknown" draw nothing, and a
 * screen with nothing on it has no line to take back.
 *
 * A hidden tab does not ask. Its timer runs out and is not set again, and the
 * tab coming back to the front is what asks, at once. Coming back while the
 * timer is still running asks nothing: the answer is under two minutes old.
 * Either way it is `aiHealth()` that is called, so every screen in the tab
 * shares the one GET per two minutes.
 *
 * Returns the stop: the timer and the listener both go with the screen.
 */
export function watchAiHealth(heard: (v: AiHealth) => void): () => void {
  let alive = true;
  let down = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const shown = () => document.visibilityState !== "hidden";
  const ask = () => {
    void aiHealth().then((v) => {
      if (!alive) return;
      down = v === "down";
      heard(v);
      clearTimeout(timer);
      timer = down ? setTimeout(due, AGAIN_MS) : undefined;
    });
  };
  const due = () => {
    timer = undefined;
    if (shown()) ask();
  };
  const back = () => {
    if (alive && down && timer === undefined && shown()) ask();
  };
  document.addEventListener("visibilitychange", back);
  ask();
  return () => {
    alive = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", back);
  };
}

/**
 * The answer while `when` holds, and null until there is one.
 *
 * For a screen that has to tell "not down" from "not asked yet".
 */
export function useAiVerdict(when: boolean): AiHealth | null {
  const [heard, setHeard] = useState<AiHealth | null>(null);
  useEffect(() => {
    if (!when) return;
    return watchAiHealth(setHeard);
  }, [when]);
  return when ? heard : null;
}

/**
 * Whether an offer to buy may be drawn on this answer: only once there is
 * one, and only when it is not "down".
 *
 * Not before the answer. The first version drew the offer while the question
 * was out and took it back on a "down", so through an outage the dashboard's
 * card was painted and pulled on every visit, the list of packs under it
 * jumping up by its height each time, and for as long as the route took (up
 * to DEADLINE_MS) the card this hook exists to withhold was one tap from the
 * checkout. Waiting costs an ordinary day nothing it was not already paying:
 * these offers arrive late as it is, after the plan, the pack count and a
 * storage read, and the route is answered from the CDN's cache.
 *
 * "unknown" draws. A check that could not be read is not news about the AI,
 * and a health route that is broken must not be what stops the app from being
 * paid for.
 */
export function offerClear(answer: AiHealth | null): boolean {
  return answer !== null && answer !== "down";
}

/**
 * `offerClear` for an offer that is about to be drawn: pass the condition that
 * would draw it, so an offer that would not be drawn anyway asks nothing.
 * The same value gates the drawing and the `upgrade_shown` that counts it.
 */
export function useOfferClear(when: boolean): boolean {
  return offerClear(useAiVerdict(when));
}

/**
 * True once the route has said the AI is down, and only while `when` holds.
 *
 * `when` is the whole point of the argument. /upgrade passes `true`, because
 * the question there is "should this person be told before they pay". /upload
 * passes "an AI failure is on screen", so a student who never meets a failure
 * never causes a request, and the first paint of the busiest signed-in screen
 * is what it was. The quota wall passes "this wall names a price".
 */
export function useAiDown(when: boolean): boolean {
  return useAiVerdict(when) === "down";
}
