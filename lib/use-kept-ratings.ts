import { useCallback, useSyncExternalStore } from "react";
import { kept, onOutboxChange } from "@/lib/rating-outbox";

const none = () => 0;

/**
 * How many of this account's ratings failed and are kept to be sent again, kept
 * current as the outbox changes (lib/rating-outbox.ts).
 *
 * Not `useOutboxFlush`'s `left`. That counts everything in the box, and since a
 * rating goes into the box before its request leaves, it counts every rating
 * for one round trip: a notice reading it would say "didn't save" about a
 * write that is merely out. This counts only what was answered by a failure
 * (`kept`), and hears a rating turn from one into the other, which changes no
 * count in the box.
 *
 * `userId` null (still loading, signed out, the `?mock` preview) is 0.
 */
export function useKeptRatings(userId: string | null): number {
  const subscribe = useCallback(
    (changed: () => void) => onOutboxChange((who) => {
      if (who === userId) changed();
    }),
    [userId],
  );
  const read = useCallback(() => (userId ? kept(userId).ratings : 0), [userId]);
  return useSyncExternalStore(subscribe, read, none);
}
