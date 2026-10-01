import { cache } from "react";
import { GET as readInviteRoute } from "@/app/api/invite/[token]/route";
import { type Flashcard } from "@/lib/pack-shape";

/**
 * An invite link, read on the server for the page that is about to be sent.
 *
 * `/invite/[token]` used to be a client component from the top, so the HTML a
 * classmate's phone received was a spinner: the pack's name and the three cards
 * that are the whole argument for joining arrived only after the framework, the
 * auth SDK and a request to `/api/invite/…` had all landed. On the connection a
 * link in a group chat is usually opened on, that was most of ten seconds of
 * nothing. The page reads the invitation itself now and sends it as HTML.
 *
 * Server-only: it runs the route handler, which holds the service-role client.
 * Nothing a browser loads may import this file — tests/invite-first-paint.test.ts
 * holds that for the view.
 *
 * It calls the route's own GET rather than restating its checks, for the reason
 * app/invite/[token]/layout.tsx gives: that handler is where a token is
 * validated — the length cap, the expiry, and that the invite was minted by the
 * pack's owner — and a second copy that skipped one would hand a stranger's
 * cards to anyone holding a forged token. Called with no Authorization header,
 * so it answers exactly what an anonymous visitor gets from the endpoint today,
 * and nothing wider.
 *
 * And it passes on less than it was told. The body also carries the pack's id
 * and the reader's standing; neither is copied out here. The standing of an
 * anonymous read is always "outsider" and says nothing, and the pack id is not
 * something a signed-out visitor's page has any use for — the reader who can
 * use it asks the route with their own session and is told then. What reaches
 * the HTML is a title, a count and at most the cards the route chose.
 *
 * `cache`, so the layout's metadata and the page share one read per request —
 * the handler goes through supabase-js rather than a bare `fetch`, so nothing
 * else would memoize it. Per request, not across them: see the `dynamic` export
 * on the page for why an answer about a token is never kept.
 *
 * The token goes to the route and nowhere else. It is not logged here, on any
 * branch.
 */

/** What the page may put in HTML about a live invitation. */
export type InvitePreview = {
  title: string;
  cardCount: number;
  previewCards: Flashcard[];
};

/**
 * The three things a read can come back as.
 *
 * `refused` is the route's own verdict that the link is over — 404 for a token
 * it does not know (or one forged for somebody else's pack), 410 for one past
 * its date — and the status is kept because the screen words those two
 * differently. `unavailable` is everything that is ours: the database did not
 * answer, the deployment has no key, the handler threw. The page must never
 * draw the second as the first; an outage that reads as "invalid invite" sends
 * a classmate back to argue about a link that is fine.
 */
export type InviteRead =
  | ({ status: "ok" } & InvitePreview)
  | { status: "refused"; httpStatus: 404 | 410 }
  | { status: "unavailable" };

/** The same cap the route applies, held here too so a wider body is not a wider page. */
const MOST_CARDS = 3;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Read a body the route sent into the three fields the page shows.
 *
 * Field by field, never a spread: whatever else the route's answer grows, it
 * does not reach a stranger's HTML by being there. Null when the body is not an
 * invitation at all, which the caller treats as ours to have got wrong.
 */
export function previewFrom(body: unknown): InvitePreview | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { title?: unknown; cardCount?: unknown; previewCards?: unknown };
  if (typeof b.cardCount !== "number") return null;
  const cards: Flashcard[] = [];
  for (const item of Array.isArray(b.previewCards) ? b.previewCards : []) {
    if (cards.length === MOST_CARDS) break;
    if (!item || typeof item !== "object") continue;
    const c = item as { question?: unknown; answer?: unknown };
    if (typeof c.question !== "string" || typeof c.answer !== "string") continue;
    cards.push({ question: c.question, answer: c.answer });
  }
  return { title: text(b.title), cardCount: b.cardCount, previewCards: cards };
}

/** One answer from the route, as one of the three. Exported for the tests. */
export async function inviteReadFrom(res: Response): Promise<InviteRead> {
  if (res.status === 404 || res.status === 410) return { status: "refused", httpStatus: res.status };
  if (!res.ok) return { status: "unavailable" };
  const preview = previewFrom(await res.json().catch(() => null));
  return preview ? { status: "ok", ...preview } : { status: "unavailable" };
}

export const readInvite = cache(async (token: string): Promise<InviteRead> => {
  try {
    // No Authorization header: the anonymous answer. The URL is a placeholder —
    // the handler reads the token from `params` and only headers off the request.
    const res = await readInviteRoute(new Request("https://stydra.invalid/api/invite"), {
      params: Promise.resolve({ token }),
    });
    return await inviteReadFrom(res);
  } catch (err) {
    // A preview is never worth a failed page. The route logs its own failures;
    // this only catches one that escaped it. The message, never the token.
    console.error("[invite-read] couldn't read the invite:", err instanceof Error ? err.message : err);
    return { status: "unavailable" };
  }
});
