/**
 * Vet a caller-supplied destination before navigating to it.
 *
 * `/auth?redirect=` is the funnel's own mechanism — /try sends visitors to
 * `/auth?redirect=/claim` so the pack they just generated follows them through
 * signup. But `router.push()` will happily navigate to an absolute URL, so an
 * unvetted value turns the sign-in page into an open redirect: the link is
 * genuinely ours, the visitor signs in for real, and then lands on somebody
 * else's page — which is exactly the moment they'd believe a "confirm your
 * password" prompt.
 *
 * Only a rooted, same-origin path survives. Anything else is dropped in favour
 * of the caller's default rather than being repaired, because a destination we
 * had to guess at isn't one worth honouring.
 */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = value.trim();

  if (!path.startsWith("/")) return null;
  // Protocol-relative: "//evil.com" is an absolute URL. Browsers also treat a
  // backslash as a separator in the authority position, so "/\evil.com"
  // resolves the same way "//evil.com" does.
  if (path.startsWith("//") || path.startsWith("/\\")) return null;
  // Control characters (including a bare newline or tab) are stripped by some
  // URL parsers, which lets "/\thttps:/evil.com" reassemble into a scheme.
  if (/[\u0000-\u001F\u007F]/.test(path)) return null;

  return path;
}
