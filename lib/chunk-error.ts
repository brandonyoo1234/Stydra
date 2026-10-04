/**
 * A chunk that failed to download, and the one way back from it: a reload.
 *
 * Turbopack's browser runtime keeps one promise per chunk for the life of the
 * tab. The first `import()` of a chunk starts the `<script>`; if that request
 * fails, the promise rejects, and every later `import()` of the same chunk is
 * handed that same rejection without a request going out (in the built
 * runtime, `loadChunkCached` returns the cached promise once `loadingStarted`
 * is set, and the script's onerror only rejects it). So "try again" in the
 * same page — re-running an effect, `unstable_retry()` on an error boundary —
 * cannot fetch the file. Measured on main: a signed-in student whose tutor
 * chunk dropped once on a hard load of /dashboard got the root error screen,
 * and Try again re-rendered it with 0 new requests, forever.
 *
 * A reload is a new runtime with an empty cache, so that is what a retry
 * button does once a chunk has failed. Only on a press, never automatically:
 * a page that reloads itself while the phone is offline reloads into the same
 * failure, in a loop the student cannot stop.
 */

/**
 * The messages the runtimes put on a failed chunk or module download:
 * Turbopack ("Failed to load chunk …", name ChunkLoadError), webpack
 * ("Loading chunk 12 failed."), Firefox ("error loading dynamically imported
 * module"), Chromium ("Failed to fetch dynamically imported module") and
 * Safari ("Importing a module script failed.").
 */
const CHUNK_MESSAGE =
  /Failed to load chunk|Loading chunk .* failed|Loading CSS chunk .* failed|error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed/i;

export function isChunkLoadError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { name, message } = e as { name?: unknown; message?: unknown };
  if (name === "ChunkLoadError") return true;
  return typeof message === "string" && CHUNK_MESSAGE.test(message);
}

let failed = false;

/**
 * Record that a dynamic `import()` in this tab rejected. Called from the places
 * that catch such a rejection and carry on (the lazy Supabase loader, the
 * tutor's import), so a retry button elsewhere on the screen knows a re-run in
 * place will be handed the same rejection.
 */
export function noteChunkFailure(): void {
  failed = true;
}

/** Whether any dynamic import in this tab has failed since it loaded. */
export function chunkFailed(): boolean {
  return failed;
}

/**
 * What a retry button should do: reload the page when a chunk has failed (here,
 * or in `error`), otherwise run the in-place retry it was given.
 *
 * `reload` is a parameter so tests can see which way it went; the default is
 * the real one.
 */
export function retryOrReload(
  retry: () => void,
  error?: unknown,
  reload: () => void = () => window.location.reload(),
): void {
  if (failed || isChunkLoadError(error)) reload();
  else retry();
}

/** Tests only: a fresh tab. */
export function resetChunkFailureForTests(): void {
  failed = false;
}
