"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { replacesGuard } from "@/lib/review-session";

/**
 * A nav link on a page that holds a review session — /review and /weak-spots —
 * that never leaves the session's Back guard under where it goes.
 *
 * The first rating pushes one history entry (lib/session-back-guard.ts). The
 * session's own way out, `leave`, replaces that entry when the student is
 * standing on it; the page's logo and "← Dashboard" were plain pushes, and the
 * dashboard went on top of the guard. Back from there remounted the review,
 * and the next Back stepped onto the guard's entry — the same address, a fresh
 * session that holds no guard, nothing on screen moving. See `replacesGuard`.
 *
 * `router.replace`, where `leave` uses `location.replace`. `leave` leaves the
 * document on purpose, after waiting on the ratings still in flight
 * (lib/pending-saves.ts). These links were soft navigations before this and
 * still are: a client-side replace keeps the page's JavaScript alive, so a
 * rating's write that is still out lands just as it did under the push — a
 * hard `location.replace` here would cancel it. Next's own navigations write a
 * fresh history state rather than copying the old one, so the guard's marker
 * goes with the entry.
 *
 * Off the guard, and for any click the browser handles itself (a new tab or
 * window), this is the plain `Link` it replaced.
 */
export function SessionNavLink({ href, onClick, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (!replacesGuard(e, window.history.state)) return;
        e.preventDefault();
        router.replace(href);
      }}
    />
  );
}
