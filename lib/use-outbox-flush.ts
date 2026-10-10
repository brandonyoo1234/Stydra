import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { flushOutbox, onFlushed, type FlushResult } from "@/lib/outbox-flush";
import { onOutboxChange, pending } from "@/lib/rating-outbox";

/** The auth events that say "this client now holds a usable session". */
const SESSION_ARRIVED = new Set(["TOKEN_REFRESHED", "SIGNED_IN"]);

/**
 * Ask for a flush when the client's session comes back as this student's.
 *
 * `flushOutbox` leaves the box alone while the client would not be sending as
 * the student: a token that expired while the auth server or the connection
 * was failing. Mount and `online` were the only two things that asked again,
 * and neither happens when the refresh succeeds a minute later on the same
 * screen, so a whole review stayed in localStorage until the next visit to
 * this device. supabase-js says when the session is usable again
 * (TOKEN_REFRESHED, or SIGNED_IN when it is recovered or signed into), and
 * that is the moment to ask.
 *
 * The flush is put off to the next task: supabase-js runs this callback while
 * it holds its auth lock, and the flush's first step is `getSession`, which
 * waits for that lock. Somebody else's session is not this box's business,
 * and SIGNED_OUT and INITIAL_SESSION carry no news the mount's flush hasn't
 * acted on.
 *
 * A client with no `auth` (a test's stand-in) has nothing to listen to.
 * Returns the unsubscribe, which also calls off a flush not yet started.
 */
export function flushWhenSessionArrives(
  client: SupabaseClient,
  userId: string,
  flush: () => void = () => void flushOutbox(client, userId),
): () => void {
  const auth = (client as { auth?: SupabaseClient["auth"] }).auth;
  if (typeof auth?.onAuthStateChange !== "function") return () => {};
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let off = false;
  let subscription: { unsubscribe: () => void } | undefined;
  try {
    ({ data: { subscription } } = auth.onAuthStateChange((event, session) => {
      if (off || !SESSION_ARRIVED.has(event) || session?.user?.id !== userId) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        flush();
      }, 0);
      timers.add(timer);
    }));
  } catch {
    // A client that cannot be listened to is one mount and `online` still serve.
  }
  return () => {
    if (off) return;
    off = true;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    subscription?.unsubscribe();
  };
}

/**
 * Send the account's outbox (lib/rating-outbox.ts) now, whenever the browser
 * comes back online and whenever the sign-in is refreshed or recovered, for as
 * long as the screen is mounted.
 *
 * Returns how many ratings and days are still waiting — kept current as the box
 * changes, so a screen can stop saying "didn't save" once the outbox has sent
 * it — and the flush itself, for a screen that wants one at a moment of its own
 * (the review's way out). `onFlush` hears every finished flush for the account,
 * whoever started it.
 *
 * `userId` null (still loading, signed out, the `?mock` preview) does nothing.
 */
export function useOutboxFlush(
  client: SupabaseClient,
  userId: string | null,
  onFlush?: (result: FlushResult) => void,
): { left: { ratings: number; days: number }; flush: () => Promise<FlushResult | null> } {
  const [left, setLeft] = useState({ ratings: 0, days: 0 });
  const heard = useRef(onFlush);
  useEffect(() => {
    heard.current = onFlush;
  }, [onFlush]);

  useEffect(() => {
    if (!userId) return;
    const update = () => {
      const now = pending(userId);
      setLeft((was) => (was.ratings === now.ratings && was.days === now.days ? was : now));
    };
    update();
    const offChange = onOutboxChange((who) => {
      if (who === userId) update();
    });
    const offFlushed = onFlushed((who, result) => {
      if (who === userId) heard.current?.(result);
    });
    const offSession = flushWhenSessionArrives(client, userId);
    const flush = () => void flushOutbox(client, userId);
    window.addEventListener("online", flush);
    flush();
    return () => {
      offSession();
      window.removeEventListener("online", flush);
      offChange();
      offFlushed();
    };
  }, [client, userId]);

  const flush = useCallback(
    () => (userId ? flushOutbox(client, userId) : Promise.resolve(null)),
    [client, userId],
  );
  return { left, flush };
}
