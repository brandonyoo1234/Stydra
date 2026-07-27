"use client";

import { useEffect, useState } from "react";

/**
 * True once the page has scrolled past `threshold` pixels.
 *
 * Both halves of the home route use it for the same thing: the sticky nav is
 * transparent at the top of the page and turns to frosted glass with a hairline
 * border once anything has scrolled under it. It lives here rather than in
 * either file because the signed-in home and the marketing page are now
 * separate modules and neither owns it.
 *
 * The listener is passive — this never calls preventDefault, and saying so lets
 * the browser scroll without waiting on React.
 */
export function useScrolled(threshold = 24) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}
