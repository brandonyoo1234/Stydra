/**
 * A clock on every request the browser's Supabase client sends, so a request
 * that stalls ends in an error the screen already knows how to show.
 *
 * `fetch()` in a page waits forever. A phone that walks out of wifi, an
 * in-app browser that parks a socket, a proxy that takes the connection and
 * answers nothing: the request never settles, and neither does anything that
 * awaits it. lib/fetch-deadline.ts closed that gap for our own /api routes,
 * and lib/ai-error.ts for the model calls behind them; the database path had no
 * guard at all. So a PostgREST read that stalled left /dashboard, a pack, the
 * review screen or an upload's save on a spinner with no error and no retry —
 * every one of those screens has a "couldn't load, try again" branch, and a
 * request that never answers is the one failure that never reaches it. A token
 * refresh that stalled was worse: auth-js holds its lock across the refresh,
 * so every later `getSession()` on the page queued behind it too.
 *
 * What the budgets are for. Like lib/fetch-deadline.ts's, they end a hang, they
 * are not a latency target: each is many times the slowest healthy answer in
 * its row, because cutting off a slow request that was going to work is a
 * worse bug than the one this fixes.
 *
 * - `/auth/v1/token` (sign-in, refresh) — 10 s. auth-js retries a failed
 *   refresh inside a 30 s window, and it keeps the session through a request
 *   that failed without an answer (an `AuthRetryableFetchError`), so a stalled
 *   refresh now costs three tries and ~31 s, then the screen's error, with the
 *   student still signed in.
 * - `/auth/v1/signup`, `/recover`, `/otp`, `/magiclink`, `/resend` — 25 s:
 *   the auth server sends an email before it answers these.
 * - anything else under `/auth/v1/` — 15 s.
 * - `/rest/v1/` GET and HEAD — 15 s.
 * - `/rest/v1/` writes — 30 s: an insert of a whole pack is the biggest body
 *   this client sends.
 * - `/storage/v1/` — none. An avatar upload over a bad connection is slow and
 *   healthy, and its body is the wait.
 * - any other URL — none. Not ours to bound.
 *
 * Why the error is named "AbortError". postgrest-js retries a GET that
 * rejects — three more tries, 1 s, 2 s and 4 s apart — unless the rejection is
 * named "AbortError". A "TimeoutError" (what `AbortSignal.timeout` throws)
 * is retried, so a read that stalled would have spun for 4 × 15 s + 7 s = 67 s
 * before the screen heard anything. Retrying does not help here either: the
 * browser sends the retry down the same pooled connection the first one
 * stalled on. As an "AbortError" the screen gets its error at 15 s and the
 * student gets the Retry button; it carries its own class so our code can
 * still tell it from a cancel, and says "timed out" in its message.
 *
 * Known risk, not fixed here: a WRITE that runs out of time may still have
 * been committed — the request reached the server and only the answer was
 * lost. The screen then says the save failed, and a retry writes again. On
 * /upload that is `runRetrySave` (app/upload/page.tsx), which inserts the pack
 * a second time: the student can end up with the same pack twice. It needs an
 * idempotency key or a read-before-insert on that path. The same is true of a
 * refresh that the server rotated before the answer was lost: the retry
 * presents a token the server has revoked, and past GoTrue's reuse interval
 * (10 s by default) that is a 400 and a sign-out. Both existed before this —
 * without a deadline the browser eventually drops a dead socket the same way,
 * only minutes later — but a deadline makes them reachable sooner.
 */

/** A request that ran out of its budget. See the file comment for the name. */
export class SupabaseDeadlineError extends DOMException {
  constructor(
    readonly ms: number,
    where: string,
  ) {
    super(`Supabase request to ${where} timed out after ${ms / 1000} s`, "AbortError");
  }
}

export const AUTH_TOKEN_DEADLINE_MS = 10_000;
export const AUTH_EMAIL_DEADLINE_MS = 25_000;
export const AUTH_DEADLINE_MS = 15_000;
export const REST_READ_DEADLINE_MS = 15_000;
export const REST_WRITE_DEADLINE_MS = 30_000;

/**
 * The read budget on the server: lib/supabase-admin.ts, lib/auth-api.ts and
 * lib/rate-limit.ts.
 *
 * Those three clients had no clock at all. `fetch` in Node waits as long as a
 * page's does, so a Supabase that took the connection and said nothing held
 * the whole response: a share or an invite link, opened on a phone by someone
 * with no account, was a blank white tab for as long as the stall lasted (30 s
 * measured against a fake that held every read that long) and then most likely
 * the platform's own timeout page. /share and /invite both have a
 * could-not-load screen with a retry, and the routes behind them a 503; a
 * request that never answers is the one failure that never reached either.
 *
 * Shorter than the browser's 15 s because of who is waiting. In a page the
 * read is behind a screen that is already drawn; here it is in front of the
 * first byte, and nothing is on the screen until it settles. 8 s is still many
 * times a healthy read.
 *
 * Only reads. A server write keeps the 30 s every write has, for the reason in
 * the file comment (a write cut off may have landed), and the auth paths keep
 * theirs.
 */
export const SERVER_REST_READ_DEADLINE_MS = 8_000;

/** Budgets a caller of `withDeadline` may replace. Anything left out is the default. */
export type DeadlineBudgets = {
  /** `/rest/v1/` GET and HEAD, in milliseconds. */
  read?: number;
};

const AUTH_EMAIL_PATHS = ["/signup", "/recover", "/otp", "/magiclink", "/resend"];

/**
 * The budget for one request, or `null` for one that is never cut off. Read
 * off the path, so a project URL on any host (or a local fake) is treated the
 * same way.
 */
export function deadlineFor(url: string, method = "GET", budgets: DeadlineBudgets = {}): number | null {
  let path: string;
  try {
    path = new URL(url, "http://localhost").pathname;
  } catch {
    return null;
  }
  const verb = method.toUpperCase();
  const auth = path.indexOf("/auth/v1/");
  if (auth !== -1) {
    const rest = path.slice(auth + "/auth/v1".length);
    if (rest === "/token") return AUTH_TOKEN_DEADLINE_MS;
    if (AUTH_EMAIL_PATHS.includes(rest)) return AUTH_EMAIL_DEADLINE_MS;
    return AUTH_DEADLINE_MS;
  }
  if (path.includes("/rest/v1/")) {
    return verb === "GET" || verb === "HEAD" ? (budgets.read ?? REST_READ_DEADLINE_MS) : REST_WRITE_DEADLINE_MS;
  }
  return null;
}

function describe(input: RequestInfo | URL): { url: string; method?: string } {
  if (typeof input === "string") return { url: input };
  if (input instanceof URL) return { url: input.href };
  return { url: input.url, method: input.method };
}

/**
 * `inner` with a deadline on every request `deadlineFor` gives one.
 *
 * The clock covers reaching the response, not reading its body — the same line
 * lib/fetch-deadline.ts draws, and every body here is JSON that arrives with
 * its headers.
 *
 * The caller's own `init.signal` still cancels: postgrest-js hands one in for
 * `.abortSignal()`. It is forwarded by hand rather than through
 * `AbortSignal.any`, which Safari only learned in 17.4 and older in-app
 * browsers never did; a `TypeError` on every database read would be a far
 * worse bug than a hang. The returned promise settles on the deadline even if
 * `inner` ignores the signal, and the timer and the listener are cleared on
 * every path, so nothing outlives the request.
 *
 * `budgets` replaces the ones it names and no others; with none, this is the
 * browser's clock exactly.
 */
export function withDeadline(inner: typeof fetch, budgets: DeadlineBudgets = {}): typeof fetch {
  return (input, init) => {
    const { url, method } = describe(input);
    const ms = deadlineFor(url, init?.method ?? method ?? "GET", budgets);
    if (ms === null) return inner(input, init);

    const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    if (caller?.aborted) return Promise.reject(caller.reason ?? new DOMException("Aborted", "AbortError"));

    const controller = new AbortController();
    return new Promise<Response>((resolve, reject) => {
      let where = url;
      try {
        where = new URL(url, "http://localhost").pathname;
      } catch {
        // `url` already failed to parse above; `deadlineFor` returned null.
      }
      const timer = setTimeout(() => {
        const err = new SupabaseDeadlineError(ms, where);
        controller.abort(err);
        settle(() => reject(err));
      }, ms);
      const relay = () => {
        const reason = caller?.reason ?? new DOMException("Aborted", "AbortError");
        controller.abort(reason);
        settle(() => reject(reason));
      };
      let done = false;
      function settle(then: () => void) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        caller?.removeEventListener("abort", relay);
        then();
      }
      caller?.addEventListener("abort", relay, { once: true });
      let sent: Promise<Response>;
      try {
        sent = inner(input, { ...init, signal: controller.signal });
      } catch (e) {
        settle(() => reject(e));
        return;
      }
      sent.then(
        (res) => settle(() => resolve(res)),
        (e) => settle(() => reject(e)),
      );
    });
  };
}

/**
 * The `global.fetch` of a server Supabase client: the same clock, with the
 * server's read budget.
 *
 * `fetch` is looked up when a request is sent, not when the client is built.
 * lib/auth-api.ts keeps one client for the life of a warm function, and a
 * `fetch` captured at its first use would be the one from before anything
 * (Next's own patch, a test's stub) replaced the global.
 */
export function serverFetch(read: number = SERVER_REST_READ_DEADLINE_MS): typeof fetch {
  return withDeadline((input, init) => fetch(input, init), { read });
}
