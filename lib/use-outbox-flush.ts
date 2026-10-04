import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { flushOutbox, onFlushed, type FlushResult } from "@/lib/outbox-flush";
import { onOutboxChange, pending } from "@/lib/rating-outbox";

/**
 * Send the account's outbox (lib/rating-outbox.ts) now and whenever the browser
 * comes back online, for as long as the screen is mounted.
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
    const flush = () => void flushOutbox(client, userId);
    window.addEventListener("online", flush);
    flush();
    return () => {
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
