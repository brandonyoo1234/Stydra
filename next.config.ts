import type { NextConfig } from "next";

/**
 * Security headers, set here rather than in a proxy so they cost nothing per
 * request — `headers()` is compiled into the route manifest, while a proxy is a
 * function invocation on every hit.
 *
 * Deliberately NOT a full Content-Security-Policy: Next inlines hydration data
 * as a script on every page, so a real `script-src` needs per-request nonces,
 * which needs a proxy, which is the cost this file is avoiding. The two CSP
 * directives here need no nonce and no allowlist, so they're free.
 */
const securityHeaders = [
  {
    // Clickjacking. `frame-ancestors` is the modern form; X-Frame-Options below
    // is for browsers that don't read CSP. Nothing in the app frames anything —
    // Lemon Squeezy checkout is a navigation, not an overlay — so DENY is safe.
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  // Stops a browser guessing that a user-uploaded file is HTML and running it.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Share links carry a pack id in the path; don't leak it to third parties.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Only features we actually use are granted, and only to our own origin.
    // `microphone` is the voice tutor and the lecture recorder; `camera` is the
    // capture="environment" input on /solve. Removing either breaks a feature —
    // check before you tighten. Unlisted features keep their browser default,
    // which is why `autoplay` (podcast + TTS) isn't named here.
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
