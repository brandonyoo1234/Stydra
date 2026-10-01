import { isIOSAgent } from "@/lib/install-boot";
import { isInAppBrowser } from "@/lib/webview";

/**
 * Whether to tell this visitor how to add the app to their home screen: iOS
 * Safari, not already installed, and not an app's own browser.
 *
 * iOS has no install prompt, so a sentence is the only way there, and a Home
 * Screen web app is the only place iOS delivers a push to — the one reminder
 * channel an iPhone has. Inside Instagram or TikTok the share sheet has no
 * "Add to Home Screen", so the sentence would be an instruction nobody could
 * follow; the way-back strip (components/BrowserHint.tsx) is what is true there.
 *
 * The same question components/SessionNextSteps.tsx asks at the end of a pack's
 * session, asked here for the daily review's. False on the server.
 */
export function offersIosHomeScreen(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return iosHomeScreenApplies(navigator.userAgent, standalone);
}

/** The decision itself, given the user agent and whether the app is already installed. */
export function iosHomeScreenApplies(userAgent: string, standalone: boolean): boolean {
  return isIOSAgent(userAgent) && !isInAppBrowser(userAgent) && !standalone;
}
