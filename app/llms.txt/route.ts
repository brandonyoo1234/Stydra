import { llmsTxt } from "@/lib/llms-txt";

/**
 * Serves `/llms.txt`. The file itself is built in lib/llms-txt.ts, which is
 * where the reasoning lives; this is only the wire format.
 *
 * `force-static` because the content is derived entirely from constants in the
 * repo — there is nothing per-request in it, and a route handler is uncached by
 * default in this version, which would mean rebuilding the same string on every
 * crawl. Static also means it ships in the build output, so the file is checked
 * by `npm run build` rather than first evaluated in production by a crawler:
 * the exhaustiveness throw in `pageLines` is a build failure here and would
 * otherwise be a 500 served to GPTBot.
 *
 * `text/plain` rather than `text/markdown`, matching robots.txt and the
 * convention's own examples. The content is markdown and the extension says
 * `.txt`; a browser that is handed `text/markdown` downloads the file instead
 * of showing it, and a person checking this URL by hand is a person who wanted
 * to read it.
 *
 * The charset is explicit. Without it a strict client is entitled to read
 * `text/plain` as US-ASCII, and the em-dashes and curly quotes in the prose
 * above are the first thing to break — on the file whose entire purpose is to
 * be quoted verbatim.
 */
export const dynamic = "force-static";

export function GET(): Response {
  return new Response(llmsTxt(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // A day. The file changes when a price or a page does, which is rarely,
      // and the cost of a stale hour is nil against re-rendering it for every
      // crawler that has started asking for this path.
      "cache-control": "public, max-age=86400",
    },
  });
}
