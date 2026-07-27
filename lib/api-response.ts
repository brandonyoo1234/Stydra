/**
 * Reading an /api response from the browser without ever throwing on the body.
 *
 * Every client call site used to do `const data = await res.json()` and then
 * check `res.ok`. That works right up until the response isn't ours: a 413 from
 * the platform edge, a 504 gateway timeout, a CDN error page. All of those are
 * HTML, `res.json()` throws a SyntaxError on the first `<`, and the catch block
 * shows the student "Unexpected token '<'" — in the middle of the upload flow,
 * which is the one screen we cannot afford to look broken on.
 *
 * `readApi` never throws. `apiErrorMessage` turns a failure into something worth
 * reading, preferring the server's own message and falling back to a translated
 * string keyed off the status code.
 */

export type ApiFailure = {
  status: number;
  /** The server's `error` field, when it sent one. English — see below. */
  error: string | null;
  /** Machine-readable code (e.g. "quota_free"). Branch on this, never on `error`. */
  code?: string;
};

export type ApiResult<T> = { ok: true; data: T } | ({ ok: false } & ApiFailure);

export async function readApi<T>(res: Response): Promise<ApiResult<T>> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  // A 200 we can't parse is still a failure — every route here returns JSON, so
  // an unparseable success means something between us and the route rewrote the
  // response.
  if (res.ok && body !== null && typeof body === "object") {
    return { ok: true, data: body as T };
  }

  const obj = (body ?? {}) as { error?: unknown; code?: unknown };
  return {
    ok: false,
    status: res.status,
    error: typeof obj.error === "string" ? obj.error : null,
    code: typeof obj.code === "string" ? obj.code : undefined,
  };
}

/**
 * i18n key for a failure the server didn't describe, or null when the status
 * says nothing more useful than the caller's own fallback would.
 */
function transportKey(status: number): string | null {
  if (status === 413) return "errors.tooLarge";
  if (status === 408 || status === 504) return "errors.timeout";
  if (status === 429) return "errors.busy";
  if (status >= 500) return "errors.serverDown";
  if (status === 0) return "errors.offline";
  return null;
}

/**
 * The message to show for a failed call.
 *
 * Order matters: the server's own message wins when there is one, because it's
 * specific ("that PDF is 60 MB…") in a way a status code can't be. Note that
 * server messages are still English-only across the app — a broader fix than
 * this module — so the translated fallbacks below are the *better* string for
 * a non-English student wherever they apply.
 *
 * @param fallbackKey i18n key for "this particular thing didn't work", used
 *   when neither the server nor the status code offers anything.
 */
export function apiErrorMessage(
  failure: ApiFailure,
  t: (key: string, vars?: Record<string, string | number>) => string,
  fallbackKey: string
): string {
  if (failure.error) return failure.error;
  const key = transportKey(failure.status);
  return t(key ?? fallbackKey);
}
