import { isChunkLoadError, noteChunkFailure } from "./chunk-error";

/**
 * What an optional piece of chrome does when its `import()` rejects: carry on
 * without it, and say truthfully why.
 *
 * Two different things reject an `import()`. The file did not download — and
 * the build's runtime keeps that rejection for the life of the tab, so the
 * failure is recorded and a retry button elsewhere on the screen reloads
 * (lib/chunk-error.ts). Or the file arrived and the module threw while it was
 * evaluated: a bug in it. That one used to be recorded as a failed download
 * too, which was wrong twice over. Nothing reached the console, so a tutor
 * that was broken for everyone looked like a tutor nobody had; and every Try
 * again in the tab turned into a full page reload — into the same throw — for
 * a screen whose own read would have retried in place.
 *
 * So only a download failure is noted. Anything else is logged, named, with
 * the error itself, and the screen under it keeps its in-place retry.
 */
export function optionalImportFailed<T>(
  e: unknown,
  name: string,
  fallback: T,
  log: (...args: unknown[]) => void = console.error,
): T {
  if (isChunkLoadError(e)) noteChunkFailure();
  else log(`[shell] ${name} failed to load:`, e);
  return fallback;
}
