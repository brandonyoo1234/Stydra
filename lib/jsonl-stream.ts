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
 */
export type JsonObjectStream = {
  /** Feed the next decoded chunk of the response body. */
  push(chunk: string): void;
  /** Call once the stream ends, to emit a final object with no trailing newline. */
  flush(): void;
};

export function createJsonObjectStream(onObject: (obj: unknown) => void): JsonObjectStream {
  let buf = "";

  function drain() {
    for (;;) {
      const start = buf.indexOf("{");
      if (start === -1) {
        // Nothing pending can be the start of an object — this is fence or
        // prose, so it's safe to drop rather than grow the buffer forever.
        buf = "";
        return;
      }

      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;

      for (let i = start; i < buf.length; i++) {
        const c = buf[i];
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

      // Object is still arriving — keep it (and drop anything before it).
      if (end === -1) {
        buf = buf.slice(start);
        return;
      }

      const slice = buf.slice(start, end + 1);
      buf = buf.slice(end + 1);
      try {
        onObject(JSON.parse(slice));
      } catch {
        // Balanced braces but not valid JSON — skip it and keep going.
      }
    }
  }

  return {
    push(chunk: string) {
      buf += chunk;
      drain();
    },
    flush() {
      drain();
    },
  };
}
