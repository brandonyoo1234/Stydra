/**
 * What a model call actually cost, written where an operator can read it.
 *
 * Every figure in `.claude/million/w5/ECONOMICS.md` §1 is derived rather than
 * measured: characters-per-token from a sample, prompt sizes from the source,
 * a median paste size nothing records. That last one is the whole uncertainty —
 * it decides whether a study pack costs $0.04 or $0.19, a 4.3× range on the
 * single largest per-action cost in the app, and there is no way to narrow it
 * from the code alone because it is a fact about what students paste.
 *
 * Anthropic answers the question on every call, in `usage`. Nothing read it.
 *
 * **stdout, not a table.** An `api_usage.tokens` column is a migration, and a
 * migration is a paste only the owner can run — so the measurement would not
 * start until somebody acted on it. Vercel's runtime logs are already readable
 * from this machine, so this version starts measuring on deploy and needs
 * nothing from anybody. If the log turns out to be the right place to keep
 * this, it stays; if it doesn't, a month of lines is enough to size the column
 * before adding one.
 *
 * **One format, because it is going to be grepped.** `key=value`, space
 * separated, one line per call, `[usage]` at the front:
 *
 *     [usage] route=generate model=claude-sonnet-5 in=1873 out=4210 cache_read=0 cache_write=0
 *
 * so `vercel logs | grep '^\[usage\]'` is a dataset and
 * `awk -F'in=' '{print $2}'` is the median paste size.
 *
 * `cache_read` and `cache_write` are on the line for a specific reason. The
 * audit found that prompt caching has never fired anywhere in this app —
 * `TEACHING_GUIDANCE` measures 787 tokens and `DEMO_SYSTEM` 404, against
 * Sonnet 4.6's 1,024-token minimum cacheable prefix — but that was arithmetic
 * on a token count we estimated. A run of `cache_read=0` on every line is the
 * provider saying it, and a non-zero one would mean the estimate was wrong.
 */

/** The shape Anthropic sends, with every field optional because they are. */
export type AnthropicUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Pull `usage` out of anything that might be carrying it.
 *
 * Takes `unknown` rather than a parsed shape because both callers are holding
 * exactly that: a buffered response body that might be an error, and an SSE
 * frame that might be any of nine event types. Returns null rather than an
 * empty object when there is nothing to report, so the caller has one check.
 */
export function readUsage(payload: unknown): AnthropicUsage | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = (payload as { usage?: unknown }).usage;
  if (typeof raw !== "object" || raw === null) return null;
  const u = raw as Record<string, unknown>;
  const out: AnthropicUsage = {};
  const input = num(u.input_tokens);
  const output = num(u.output_tokens);
  const read = num(u.cache_read_input_tokens);
  const write = num(u.cache_creation_input_tokens);
  if (input !== null) out.input_tokens = input;
  if (output !== null) out.output_tokens = output;
  if (read !== null) out.cache_read_input_tokens = read;
  if (write !== null) out.cache_creation_input_tokens = write;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Merge the two halves of a streamed call.
 *
 * On a stream the input counts arrive in `message_start` and the output count
 * in `message_delta`, minutes apart on a long pack. Later fields win, because
 * `message_delta` restates `output_tokens` as it grows and the last statement
 * is the true one — but a field the later event omits must not erase what the
 * earlier one said, which is why this is not a spread.
 */
export function mergeUsage(a: AnthropicUsage | null, b: AnthropicUsage | null): AnthropicUsage | null {
  if (!a) return b;
  if (!b) return a;
  return {
    ...a,
    ...(b.input_tokens !== undefined ? { input_tokens: b.input_tokens } : {}),
    ...(b.output_tokens !== undefined ? { output_tokens: b.output_tokens } : {}),
    ...(b.cache_read_input_tokens !== undefined
      ? { cache_read_input_tokens: b.cache_read_input_tokens }
      : {}),
    ...(b.cache_creation_input_tokens !== undefined
      ? { cache_creation_input_tokens: b.cache_creation_input_tokens }
      : {}),
  };
}

/**
 * Write the line.
 *
 * Silent when there is nothing to say — an error response carries no `usage`,
 * and a line of all-zeroes would be indistinguishable from a real call that
 * cost nothing. A missing field prints `-` rather than `0`, because "the
 * provider didn't tell us" and "it was zero" are different answers and the
 * second one is the interesting one for `cache_read`.
 *
 * This never throws. It is called from inside a `ReadableStream.start` on the
 * pack route, where an exception is a student watching a generation die — and
 * a cost measurement that can break the product it is measuring is not worth
 * having.
 */
export function logAnthropicUsage(
  route: string,
  model: string | null | undefined,
  usage: AnthropicUsage | null,
): void {
  if (!usage) return;
  try {
    const f = (v: number | undefined) => (v === undefined ? "-" : String(v));
    console.log(
      `[usage] route=${route} model=${model ?? "-"} in=${f(usage.input_tokens)} ` +
        `out=${f(usage.output_tokens)} cache_read=${f(usage.cache_read_input_tokens)} ` +
        `cache_write=${f(usage.cache_creation_input_tokens)}`,
    );
  } catch {
    // A logger that can take the route down with it is worse than no logger.
  }
}
