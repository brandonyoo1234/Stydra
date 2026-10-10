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
 * reading — translated where the route named the failure with a `code`, and
 * falling back through the server's own sentence to a string keyed off the
 * status code.
 */

export type ApiFailure = {
  status: number;
  /** The server's `error` field, when it sent one. English — see below. */
  error: string | null;
  /** Machine-readable code (e.g. "quota_packs_free"). Branch on this, never on `error`. */
  code?: string;
  /** Interpolation values for the code's translated message (e.g. `{ quota: 5 }`). */
  vars?: Record<string, string | number>;
  /**
   * The parsed body, or null when there wasn't one (an HTML error page, an
   * empty response). Only for routes that put something other than an error in
   * a non-2xx body — /api/share answers 401 with the pack's title and card
   * count so the sign-in gate can name what's behind it. Read it with a type
   * guard; nothing here has been validated beyond "it parsed".
   */
  body: unknown;
};

export type ApiResult<T> = { ok: true; data: T } | ({ ok: false } & ApiFailure);

/** Keeps a hostile or malformed `vars` object from reaching `t()`. */
function readVars(value: unknown): Record<string, string | number> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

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

  const obj = (body ?? {}) as { error?: unknown; code?: unknown; vars?: unknown };
  return {
    ok: false,
    status: res.status,
    error: typeof obj.error === "string" ? obj.error : null,
    code: typeof obj.code === "string" ? obj.code : undefined,
    vars: readVars(obj.vars),
    body: body ?? null,
  };
}

/**
 * The failures a student actually meets, keyed by the code the route sends.
 *
 * Every route also sends an English `error` sentence, and for a long time that
 * sentence was what got shown. That is wrong for most of this app's users: the
 * UI ships in nine languages, and the two moments where the wrong language costs
 * the most are exactly the ones the server owns — the upgrade prompt when a free
 * quota runs out, and the upload failures at the top of the funnel.
 *
 * So a known code wins over the server's sentence. The English strings behind
 * these keys are deliberately the same sentences the routes send, which means
 * each one is written down twice; the server copy stays because it's all a
 * non-browser caller (curl, a future mobile client) ever gets.
 *
 * Adding a code here without adding the route that sends it is harmless — an
 * unrecognised code just falls through to the server's sentence.
 */
const CODE_KEYS: Record<string, string> = {
  // 401 — the session died mid-session (revoked refresh token, sign-out on
  // another device). Every authenticated route can send this, so it is by far
  // the most-seen failure here; app/loading-wrapper.tsx moves the app to the
  // sign-in screen on the same event, and this is what the student reads on
  // the way there.
  unauthenticated: "errors.signedOut",
  // 403 — plan quota spent. The conversion moment; these have to be readable.
  // The packs one reuses /upload's existing key rather than adding a second
  // translation of the same sentence.
  quota_packs_free: "upload.errQuotaFree",
  quota_solve_free: "errors.quotaSolveFree",
  quota_solve_plan: "errors.quotaSolvePlan",
  quota_chat_free: "errors.quotaChatFree",
  quota_podcast: "errors.quotaPodcast",
  // 429 — fair use. Everyday friction rather than a paywall.
  rate_burst: "errors.rateBurst",
  rate_month: "errors.rateMonth",
  // 503 — the plan or the usage count behind a model route couldn't be read, so
  // the request is refused rather than let through unmetered (lib/rate-limit.ts).
  // To the student Stydra couldn't be reached, which is the sentence it reuses.
  usage_unavailable: "errors.serverDown",
  // 5xx — the AI call itself. See lib/ai-error.ts for why these are generic:
  // the provider's own wording describes our account, not the student's work.
  ai_busy: "errors.aiBusy",
  ai_unavailable: "errors.aiUnavailable",
  ai_empty: "errors.aiEmpty",
  // 502 — the model ran out of room before it finished the pack. Its own code
  // rather than server_error, because "something went wrong" is wrong: nothing
  // did, the answer just didn't fit, and shorter source material is a thing the
  // student can actually do about it.
  pack_truncated: "errors.packTruncated",
  // 502 — the same ceiling, hit by a route that answers in prose rather than in
  // objects. Separate from the one above because there is no half a pack to
  // keep here: an article or a reply that stops mid-sentence is worth nothing,
  // so the request is refunded and this is the whole answer.
  answer_truncated: "errors.answerTruncated",
  // 504 — the model never answered inside the route's deadline. Shares the
  // transport timeout string, because from the student's side it is the same
  // event: it took too long, and a smaller input is the thing to change.
  ai_timeout: "errors.timeout",
  // 403 — a Pro feature reached without a Pro plan. The UI blocks these before
  // a request happens, so this is a stale client or a direct caller.
  pro_required: "errors.proRequired",
  max_required: "errors.maxRequired",
  // 400 — the route couldn't parse the body at all. A client bug rather than
  // anything the student did, but they're the one looking at it.
  bad_request: "errors.badRequest",
  // 400/413 from lib/input-limits.ts, which guards every route that spends
  // model tokens. The size ceiling is the one a real student meets — paste a
  // long transcript and this is the whole response — so it carries its two
  // numbers in `vars` rather than baking them into the sentence.
  text_missing: "errors.textMissing",
  text_too_long: "errors.textTooLong",
  // 400 from /api/generate when a pack is asked for by topic and the topic is
  // not 2–200 characters, or not text. /upload's button stays disabled outside
  // that range, so this is mostly a stale client — but the range is the whole
  // answer, so the sentence names it.
  topic_length: "errors.topicLength",
  // 413 for an array rather than a string. Nothing specific to say beyond
  // "smaller", so it reuses the string a bare 413 already produces.
  payload_too_large: "errors.tooLarge",
  // Anything we didn't foresee. Reuses the transport string a bare 500 would
  // have produced, so a route that says nothing and one that says "server
  // error" read identically.
  server_error: "errors.serverDown",
  // 4xx from the upload funnel.
  file_too_large: "errors.fileTooLarge",
  photo_too_large: "errors.photoTooLarge",
  too_many_photos: "errors.tooManyPhotos",
  unsupported_image: "errors.unsupportedImage",
  unsupported_doc: "errors.unsupportedDoc",
  photo_unreadable: "errors.photoUnreadable",
  pdf_too_large: "errors.pdfTooLarge",
  pdf_scan_too_large: "errors.pdfScanTooLarge",
  pdf_no_text: "errors.pdfNoText",
  pdf_unreadable: "errors.pdfUnreadable",
  pdf_locked: "errors.pdfLocked",
  pdf_invalid: "errors.pdfInvalid",
  doc_unreadable: "errors.docUnreadable",
  doc_no_text: "errors.docNoText",
  transcript_failed: "errors.transcriptFailed",
  no_file: "errors.noFile",
  no_image: "errors.noImage",
  bad_youtube_url: "errors.badYoutubeUrl",
  doc_too_complex: "errors.docTooComplex",
  // 500 from /api/delete-account. Distinct from server_error because what the
  // student most needs to know is that nothing was half-deleted.
  delete_failed: "errors.deleteFailed",
  // 409 from /api/delete-account while a paid plan is on the profile. The same
  // sentence the Danger Zone shows above the button; the route sends the link.
  cancel_billing_first: "settings.cancelBillingFirst",
  // /api/pack/[id]/members. The 409 is the one that matters: a remove that
  // matched no row, which must not read as "they're out".
  members_unavailable: "pack.membersLoadFailed",
  member_remove_failed: "pack.removeMemberFailed",
  not_pack_owner: "pack.notPackOwner",
  pack_delete_failed: "pack.deletePackFailed",
  // /api/try. The demo is the only route a visitor meets before they have an
  // account, so its refusals are the first sentences the product ever says to
  // them — worth translating more than most. `demo_too_short` reuses the key
  // the page already had for the same sentence.
  demo_empty: "growth.try.errEmpty",
  demo_too_short: "growth.try.tooShort",
  demo_ip_used: "growth.try.errIpUsed",
  demo_day_global: "growth.try.errDayGlobal",
  demo_unavailable: "growth.try.errUnavailable",
};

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
 * Order of preference:
 *   1. A recognised `code` — translated, and the specifics the English sentence
 *      carried ("that PDF is 60 MB") come back through `vars`, so nothing is
 *      lost by preferring it.
 *   2. The server's own `error` sentence. English, but specific, and better than
 *      a generic string for any failure we haven't given a code to yet.
 *   3. What the status code implies — a 504 is a timeout whatever the route was.
 *   4. The caller's own fallback.
 *
 * @param fallbackKey i18n key for "this particular thing didn't work", used
 *   when nothing above applies.
 */
export function apiErrorMessage(
  failure: ApiFailure,
  t: (key: string, vars?: Record<string, string | number>) => string,
  fallbackKey: string
): string {
  const codeKey = failure.code ? CODE_KEYS[failure.code] : undefined;
  if (codeKey) return t(codeKey, failure.vars);
  if (failure.error) return failure.error;
  const key = transportKey(failure.status);
  return t(key ?? fallbackKey);
}

/**
 * Prose a 2xx sent, or our own sentence when it sent none.
 *
 * `apiErrorMessage` above covers the failure path: a route names its failure
 * with a code and the browser picks the words. A 200 has no such convention —
 * whatever text is in the body goes straight onto the screen, in whatever
 * language the route wrote it in. So a route with nothing to say should say
 * nothing, and the sentence for "nothing" belongs on this side, where the
 * dictionary is.
 *
 * Written down because it is easy to get half right: `?? fallback` keeps an
 * empty string, and an empty string renders as a blank space where an
 * explanation should be.
 */
export function apiTextOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}
