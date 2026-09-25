/**
 * Pulls complete top-level JSON objects out of a model's text stream.
 *
 * The generation routes ask for JSONL — one complete single-line JSON object
 * per line, no fences, no array brackets, no pretty-printing — and the models
 * mostly comply. Mostly: a live call to /api/try came back as perfectly good
 * JSONL wrapped in a ```json fence, in spite of the prompt saying not to.
 *
 * That matters because the obvious client (split on "\n", JSON.parse each line,
 * skip what doesn't parse) degrades badly rather than gracefully. A fence costs
 * nothing — the two fence lines just fail to parse and get skipped — but a
 * fenced *pretty-printed* object, or an array wrapper, means not one line parses
 * and the user is told generation failed on a request that actually succeeded.
 *
 * Scanning for balanced braces instead is agnostic to all of it: fences, array
 * brackets, commas between objects, prose before or after, and newlines placed
 * anywhere. The non-streaming path in /api/generate already strips fences for
 * the same reason; this is the streaming equivalent.
 *
 * The one thing balanced-brace scanning is *not* agnostic to is a brace or a
 * quote that never closes — and that is the failure this file most needed to
 * survive, because it is the same prose the fence came wrapped in. One line of
 * chat ("use {} to denote the empty set", a stray apostrophe-as-quote) opens a
 * depth the rest of the response never returns from, and every object after it
 * is swallowed. The student watches a pack generate for thirty seconds, spends
 * one of their monthly packs, and is told it failed. So a candidate that
 * doesn't look like JSON is rejected before it can poison the scan, one whose
 * line ends inside a string is given up at that newline, and one that never
 * closes is abandoned rather than accumulated. All are recoveries rather than
 * aborts: the scan resumes behind the bad brace and picks up every real object
 * that was hiding there. The ones given up are counted — see `unreadable`.
 *
 * Finding an object and reading it are two steps, and the second one is
 * `parseModelJson`'s, not `JSON.parse`'s. In Chinese the model quotes a term
 * with a bare `"` inside a card — `"answer":"强调的是"选择"——…"` — and the scan
 * finds that card whole, because the quotes come in pairs and every brace still
 * balances; it was the strict parse after it that threw the card away. On a
 * Chinese demo that was 5 of its 6 cards on one run and all 6 on the next, and
 * the page told the visitor it had failed. A slice only reaches the parse once
 * its braces have closed, so a card the ceiling cut in half is still never one
 * of them — it is stepped over exactly as before, and TRUNCATED_LINE behind it
 * still says so.
 *
 * A slice that neither reading accepts gets one more chance, and only for two
 * slips whose meaning is not in doubt — see `repairSlips`. A live Korean pack
 * wrote `{"t":"t":"card","question":…,"answer":…}`: a whole card behind a
 * doubled key, dropped without a sign, so the student got 24 of the 25 cards
 * they were promised. What a repair produces is kept only if it is a whole
 * pack item, so a card still needs a question and an answer to get through.
 */
import { parseModelJson } from "./model-json";
import { coerceCard, coerceConcept, coerceStep, coerceTitle } from "./pack-shape";

export type JsonObjectStream = {
  /** Feed the next decoded chunk of the response body. */
  push(chunk: string): void;
  /**
   * Call once the stream ends, to emit a final object with no trailing newline.
   *
   * @param opts.cutOff the stream stopped before the model finished — the
   *   ceiling, or the provider going away. A candidate still open at the end is
   *   then the half-written object the cut left, which TRUNCATED_LINE (or
   *   STOPPED_LINE) already reports, so it is not counted as unreadable.
   */
  flush(opts?: { cutOff?: boolean }): void;
  /**
   * How many objects the model wrote that the student does not get, because
   * no reading of them is possible:
   *
   * - one that closed its braces and still could not be read: not JSON under
   *   either of `parseModelJson`'s readings, and not a whole pack item after
   *   `repairSlips` either;
   * - one whose line ended inside a string. JSON has no raw newline in a
   *   string, so neither reading can accept it, and the usual cause is a bare
   *   quote the model did not pair — an odd number of `"` on the line. Every
   *   brace after it then reads as text and none closes it;
   * - one still open when a stream that finished normally ends.
   *
   * A candidate the cut left open is not counted: see `flush`. The server's
   * billing relay logs this number (lib/sse-relay.ts); the screens only show
   * what could be read.
   */
  readonly unreadable: number;
};

/**
 * How long an unterminated candidate is allowed to get before it's treated as
 * junk rather than as an object still arriving.
 *
 * The biggest object these routes emit is a study-guide step — a heading and
 * two to four sentences, comfortably under 1 KB even in a script that costs
 * more code units per character than English. 16 KB is enough headroom that no
 * real object can trip this, while still bounding both the memory held and the
 * rescan the next chunk triggers.
 */
export const MAX_OBJECT_CHARS = 16_384;

/**
 * How many over-length candidates one chunk may abandon before the buffer is
 * declared garbage and dropped.
 *
 * A stream poisoned by a stray brace produces exactly one of these and then
 * recovers, so this never bites on anything salvageable. It exists because
 * abandoning a candidate rescans what's left, and text shaped like `{"a{"a{"a`
 * makes every brace look like a candidate and none of them close — which is
 * quadratic, on the main thread, on a phone, while the student watches.
 */
const MAX_SALVAGE_PER_CHUNK = 4;

/**
 * Does the `{` at `at` open a JSON object, or is it a brace in a sentence?
 *
 * A JSON object is `{"…` or `{}` — with whitespace allowed, since a
 * pretty-printed object is one of the shapes this parser exists to accept.
 * Anything else ("{see below}", "{}s are sets") is prose, and letting it into
 * the scan is what costs the rest of the stream.
 *
 * "unknown" means the chunk ended mid-decision: the answer is in bytes that
 * haven't arrived, so the caller has to wait rather than guess.
 */
function objectStart(buf: string, at: number): "yes" | "no" | "unknown" {
  for (let i = at + 1; i < buf.length; i++) {
    const c = buf[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      // A brace followed by more whitespace than a whole object is allowed to
      // be isn't pretty-printing.
      if (i - at > MAX_OBJECT_CHARS) return "no";
      continue;
    }
    return c === '"' || c === "}" ? "yes" : "no";
  }
  return "unknown";
}

/**
 * Where each string in `json` starts and ends (both quotes included), found
 * the way `parseModelJson`'s second reading finds them: a `"` inside a string
 * ends it only when `,` `:` `]` or `}` comes next. In JSON that is always true
 * of a closing quote, so on a line with no bare Chinese quote in it this is
 * ordinary JSON tokenising; on one with a bare quote it does not lose its
 * place at the first `"选择"`.
 */
function stringSpans(json: string): [number, number][] {
  const spans: [number, number][] = [];
  let open = -1;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (open === -1) {
      if (c === '"') open = i;
      continue;
    }
    if (c === "\\") {
      i++;
      continue;
    }
    if (c !== '"') continue;
    let j = i + 1;
    while (j < json.length && /\s/.test(json[j])) j++;
    if (/[,:\]}]/.test(json[j] ?? "")) {
      spans.push([open, i + 1]);
      open = -1;
    }
  }
  return spans;
}

/**
 * `json` with the two slips a model makes whose meaning is not in doubt
 * undone, or `json` unchanged if it has neither.
 *
 * - **A doubled key**: `"t":"t":"card"`. The same key twice, each followed by
 *   a colon, can only mean the key once. Two different strings in a row
 *   (`"t":"x":"card"`) could mean either, so they are left alone.
 * - **A trailing comma**: `"answer":"…",}`. One comma straight before a `}` or
 *   a `]` closes nothing off and can only be dropped. `,,}` keeps one of its
 *   commas and stays unreadable, because two commas were not a slip of one.
 *
 * Nothing inside a string is ever touched.
 */
function repairSlips(json: string): string {
  // Every token outside a string, in order: a string as its span, anything
  // else as the one character it is.
  type Token = { at: number; end: number; text: string };
  const tokens: Token[] = [];
  const spans = stringSpans(json);
  let s = 0;
  for (let i = 0; i < json.length; i++) {
    if (s < spans.length && spans[s][0] === i) {
      const [at, end] = spans[s++];
      tokens.push({ at, end, text: json.slice(at, end) });
      i = end - 1;
    } else if (!/\s/.test(json[i])) {
      tokens.push({ at: i, end: i + 1, text: json[i] });
    }
  }
  const isString = (t: Token | undefined) => t !== undefined && t.text.length > 1 && t.text.startsWith('"');
  const cuts: [number, number][] = [];
  for (let k = 0; k < tokens.length; k++) {
    const [before, key, colon, again, colon2] = [tokens[k - 1], tokens[k], tokens[k + 1], tokens[k + 2], tokens[k + 3]];
    if (
      (before?.text === "{" || before?.text === ",") &&
      isString(key) &&
      colon?.text === ":" &&
      isString(again) &&
      again.text === key.text &&
      colon2?.text === ":"
    ) {
      cuts.push([again.at, colon2.end]);
      k += 3;
    } else if (key.text === "," && (colon?.text === "}" || colon?.text === "]")) {
      cuts.push([key.at, key.end]);
    }
  }
  let out = json;
  for (const [at, end] of cuts.reverse()) out = out.slice(0, at) + out.slice(end);
  return out;
}

/**
 * Is a repaired object something a pack screen would keep whole?
 *
 * The same readers every screen puts a line through, so a repair can never
 * produce a card the screen then drops — or one it keeps with half a card in
 * it. Anything that is not a title, step, concept or card is refused: the
 * route's own lines are never malformed, and nothing else is a pack item.
 */
function wholeItem(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  switch (o.t) {
    case "card":
      return coerceCard(o) !== null;
    case "concept":
      return coerceConcept(o) !== null;
    case "step":
      return coerceStep(o, 0) !== null;
    case "title":
      return coerceTitle(o.title, "") !== "";
    default:
      return false;
  }
}

/**
 * The object in a balanced slice, or `undefined` if there isn't one to keep.
 *
 * `parseModelJson` first, and a slice either of its readings accepts is
 * returned as it was before any of this: whatever it holds, the caller's
 * coercers decide. Only a slice both refuse is repaired, and only a whole pack
 * item comes back out of the repair.
 */
function readSlice(slice: string): unknown {
  try {
    return parseModelJson(slice);
  } catch {
    const repaired = repairSlips(slice);
    if (repaired === slice) return undefined;
    try {
      const value = parseModelJson(repaired);
      return wholeItem(value) ? value : undefined;
    } catch {
      return undefined;
    }
  }
}

export function createJsonObjectStream(onObject: (obj: unknown) => void): JsonObjectStream {
  let buf = "";
  let unreadable = 0;

  /**
   * @param final No more input is coming, so waiting for more is not an option.
   * @param cutOff The stream was cut short, so what is still open at the end
   *   is the cut's to report, not a count of this parser's.
   */
  function drain(final: boolean, cutOff = false) {
    let salvaged = 0;
    let tailCounted = false;
    for (;;) {
      const start = buf.indexOf("{");
      if (start === -1) {
        // Nothing pending can be the start of an object — this is fence or
        // prose, so it's safe to drop rather than grow the buffer forever.
        buf = "";
        return;
      }

      const verdict = objectStart(buf, start);
      if (verdict === "no") {
        // Prose. Step over just this brace: a real object may be sitting
        // immediately behind it, and slicing further would eat it.
        buf = buf.slice(start + 1);
        continue;
      }
      if (verdict === "unknown") {
        if (final) {
          buf = "";
          return;
        }
        buf = buf.slice(start);
        return;
      }

      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;
      let brokenLine = -1;

      for (let i = start; i < buf.length; i++) {
        const c = buf[i];
        if (inString && c === "\n") {
          // The line ended inside a string, and a JSON string never holds a
          // raw newline, so nothing can read this candidate. Before the
          // line's end the scan could not know; after it, every quote reads
          // the wrong way round, every brace behind this line is text to it,
          // and the objects there would wait for MAX_OBJECT_CHARS or the end
          // of the stream to be found.
          brokenLine = i;
          break;
        }
        if (escaped) {
          escaped = false;
          continue;
        }
        if (inString && c === "\\") {
          escaped = true;
          continue;
        }
        if (c === '"') {
          inString = !inString;
          continue;
        }
        if (inString) continue;
        if (c === "{") {
          depth++;
        } else if (c === "}") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }

      if (brokenLine !== -1) {
        // Counted, and the scan resumes on the next line, where the next
        // object starts.
        unreadable++;
        buf = buf.slice(brokenLine + 1);
        continue;
      }

      if (end === -1) {
        // Still arriving — keep it (and drop anything before it).
        if (!final && buf.length - start <= MAX_OBJECT_CHARS) {
          buf = buf.slice(start);
          return;
        }
        // The stream finished and this never closed: something the model
        // wrote that nobody gets. Once, because the rescan below can find
        // another brace inside the same broken object. Not when the stream
        // was cut, where an open object is the cut and is reported as one.
        if (final && !cutOff && !tailCounted) {
          tailCounted = true;
          unreadable++;
        }
        // Too long to be one of ours, or the stream is over and it never
        // closed. Either way this brace opened a depth nothing will close.
        // Step over it and rescan: every object it was swallowing is still
        // in the buffer.
        if (++salvaged > MAX_SALVAGE_PER_CHUNK) {
          buf = "";
          return;
        }
        buf = buf.slice(start + 1);
        continue;
      }

      const slice = buf.slice(start, end + 1);
      buf = buf.slice(end + 1);
      const value = readSlice(slice);
      // Balanced braces and nothing to keep in them: counted, stepped over,
      // and the scan goes on.
      if (value === undefined) unreadable++;
      else onObject(value);
    }
  }

  return {
    push(chunk: string) {
      buf += chunk;
      drain(false);
    },
    flush(opts) {
      drain(true, opts?.cutOff === true);
    },
    get unreadable() {
      return unreadable;
    },
  };
}
