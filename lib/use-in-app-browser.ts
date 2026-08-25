"use client";

import { useEffect, useState } from "react";
import { isInAppBrowser } from "@/lib/webview";

/**
 * Whether the browser this component is rendering in is one of Meta's in-app
 * ones.
 *
 * Its own module because lib/webview.ts is not a client module — the funnel
 * log reads the same answer from a request's user agent on the server, and one
 * `"use client"` there would make that import a client reference. So the rule
 * lives in a file either side can read, and the React shape lives here.
 *
 * False on the first render, always, and resolved in an effect: `navigator`
 * does not exist while the server renders, and a component that answered
 * differently on the server and on the client would be a hydration mismatch on
 * the two screens a paid click lands on. False first is also the safe
 * direction to be briefly wrong in — the Google button appears for a frame and
 * then leaves, rather than the banner appearing for a frame on a browser that
 * never needed it.
 */
export function useInAppBrowser(): boolean {
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot user-agent check; navigator does not exist on the server
    setInApp(isInAppBrowser(navigator.userAgent));
  }, []);
  return inApp;
}
