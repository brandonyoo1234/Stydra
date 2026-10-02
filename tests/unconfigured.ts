/**
 * The repo's own unconfigured state, made true for this process whatever the
 * machine exported: no Supabase project, no service key, no AI provider, and
 * no network.
 *
 * A route test that answers through "Supabase isn't configured" — the demo's
 * meter failing closed with a 503, say — used to read that state off the
 * machine. Run where the real project's URL and service key were exported,
 * the same test built an admin client for that project and wrote a demo claim
 * to it (`POST /rest/v1/anon_try_usage`, twice per run of
 * tests/try-photo.test.ts), and two tests asserted the env was empty and
 * failed instead of making it so.
 *
 * Import it FIRST, before anything from ../app or ../lib: it runs as that
 * import is evaluated, so a module imported after it that reads the env at
 * load time sees it already empty.
 * tests/suite-env.test.ts holds every test file to that.
 *
 * Every `fetch` then throws inside the process, naming the host. Nothing
 * these tests call is meant to reach a server; a refusal here is a failing
 * test, never a request.
 */

/** The variables that point the code at a real backend. */
export const BACKEND_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ANTHROPIC_API_KEY",
] as const;

for (const name of BACKEND_ENV) delete process.env[name];

/** Every request something under test tried to send, by origin. None is sent. */
export const refusedRequests: string[] = [];

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let origin = href;
  try {
    origin = new URL(href).origin;
  } catch {
    // Not a URL at all; report it as given.
  }
  refusedRequests.push(origin);
  throw new Error(`unexpected request to ${origin}: this test runs with no backend`);
}) as typeof fetch;
